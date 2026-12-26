"use client";
/**
 * 経営管理（MQ会計）の操作
 * 契約（締結済）→ MQ案件への自動計上と、固定費・目標・B/S・販促計画の保存。
 */
import { apRowsNow } from "@/components/orders/VendorSeed";
import { getState, update, type AppState } from "./state";
import { currentUser } from "./actions";
import { can } from "../domain/permissions";
import {
  applyPromoToF3,
  computeData,
  DEFAULT_RULES,
  RULES_VERSION,
  royaltyOf,
  deriveFromContract,
  deriveFromEstimate,
  AUTO_REV,
  fyOf,
  monthIndexOf,
  editProject,
  newBook,
  newV,
  type MqDraft,
  syncProjects,
  toPrev,
  type LinkContext,
  type MqBook,
  type MqProject,
  type PromoPlan,
} from "../domain/mq";
import { nowIso, uid } from "../util/id";
import { planWorkTypes } from "../domain/worktype";
import type { WorkType } from "../domain/mq";

export function canMq() {
  return can(currentUser().role, "mq.view");
}

export function ctxOf(s: AppState): LinkContext {
  return {
    cases: s.cases,
    contracts: s.contracts,
    estimates: s.estimates,
    subOrders: s.subOrders,
    properties: s.properties,
    customers: s.customers,
    paints: s.paints,
    settings: s.settings,
    apRows: apRowsNow(),
  };
}

/** 期の帳簿を作る（前の期があれば固定費・目標などを引き継ぎ、前期実績は案件から計算） */
function makeBook(s: AppState, fy: number): MqBook {
  const base = s.mqBooks.find((b) => b.fy === fy - 1) ?? [...s.mqBooks].sort((a, b) => b.fy - a.fy)[0];
  const book = newBook(fy, base);
  const prevProjects = s.mqProjects.filter((p) => p.fy === fy - 1);
  const prevBook = s.mqBooks.find((b) => b.fy === fy - 1);
  if (prevProjects.length && prevBook) book.prev = toPrev(computeData(prevProjects, prevBook.mf));
  if (prevBook) book.prev2 = { ...prevBook.prev };
  return book;
}

export function bookOf(s: AppState, fy: number): MqBook {
  return s.mqBooks.find((b) => b.fy === fy) ?? makeBook(s, fy);
}

export function ensureBook(fy: number) {
  const s = getState();
  if (s.mqBooks.some((b) => b.fy === fy)) return;
  const book = makeBook(s, fy);
  update((d) => void d.mqBooks.push(book));
}

export function updateBook(fy: number, fn: (b: MqBook) => void, label?: string) {
  update(
    (d) => {
      let b = d.mqBooks.find((x) => x.fy === fy);
      if (!b) {
        b = makeBook(d, fy);
        d.mqBooks.push(b);
      }
      fn(b);
      b.updatedAt = nowIso();
    },
    label ? { action: label, entity: "mqBook", entityId: `fy-${fy}` } : undefined,
  );
}

/** 販促計画を保存し、固定費の F3（広告費）にも反映する */
export function savePromo(fy: number, promo: PromoPlan) {
  updateBook(fy, (b) => {
    b.promo = promo;
    b.mf = applyPromoToF3(b.mf, promo);
  });
}

/** ロイヤリティの既定値（固定0・変動1.2%）を古い期の帳簿に当てる（1回だけ） */
function migrateRules() {
  const s0 = getState();
  if (!s0.mqBooks.some((b) => (b.rules.rv ?? 1) < RULES_VERSION)) return;
  update(
    (d) => {
      for (const b of d.mqBooks) {
        if ((b.rules.rv ?? 1) >= RULES_VERSION) continue;
        b.rules = { ...b.rules, fixRoy: 0, varRoyRate: 1.2, rv: RULES_VERSION };
        b.updatedAt = nowIso();
      }
      // 手入力の案件も、外装の工事は1.2%・それ以外は0に揃える（手でロイヤリティを直した案件は除く）
      for (const p of d.mqProjects) {
        if (p.contractId || p.manual?.varRoy) continue;
        p.v.fixRoy = 0;
        p.v.varRoy = royaltyOf(p.p, p.workType, 1.2);
      }
    },
    { action: "ロイヤリティの設定を更新（固定0・変動1.2%）", entity: "mqBook" },
  );
}

/** 契約（締結済）を MQ 案件に反映する。変化が無ければ何もしない */
export function syncMqFromContracts(): { added: number; updated: number; removed: number } {
  const s = getState();
  if (!can(s.users.find((u) => u.id === s.currentUserId)?.role, "mq.view")) return { added: 0, updated: 0, removed: 0 };
  migrateRules();
  const rulesFor = (fy: number) => s.mqBooks.find((b) => b.fy === fy)?.rules ?? [...s.mqBooks].sort((a, b) => b.fy - a.fy)[0]?.rules ?? DEFAULT_RULES;
  const r = syncProjects(s.mqProjects, ctxOf(s), rulesFor, nowIso(), (cid) => `mq-${cid}`);
  if (r.removed) {
    const keep = new Set(r.projects.map((p) => p.id));
    for (const p of s.mqProjects) if (!keep.has(p.id) && p.ext?.id) void import("./extsync").then((m) => m.deleteMqExt(p));
  }
  if (r.added || r.updated || r.removed) {
    update(
      (d) => void (d.mqProjects = r.projects),
      r.added || r.removed ? { action: "経営管理に契約を自動計上", entity: "mqProject", detail: `追加${r.added}・更新${r.updated}・除外${r.removed}` } : undefined,
    );
  }
  refreshEstimateMq();
  autoClassifyMq();
  return r;
}

/** 契約前の試算（見積から作った案件）を、見積の今の数字で自動で入れ直す（手で直した項目はそのまま） */
function refreshEstimateMq() {
  const s = getState();
  for (const p of s.mqProjects) {
    if (p.contractId || !p.caseId || !p.estimateId || (p.autoRev ?? 0) < AUTO_REV) continue;
    const est = s.estimates.find((e) => e.id === p.estimateId);
    if (!est) continue;
    const a = deriveFromEstimate(est, p.planId, ctxOf(s), bookOf(s, p.fy).rules);
    const m = p.manual ?? {};
    const changed = (!m.p && a.p !== p.p) || (["material", "sub", "paint", "scaffold", "other", "fee", "fixRoy", "varRoy"] as const).some((k) => !m[k] && a.v[k] !== p.v[k]);
    if (changed) estimateToMq(p.caseId, p.estimateId, p.planId, { quiet: true });
  }
}

/**
 * 工事種別を自動で振り分ける（さかのぼって全案件）。
 * 案件画面で選んだ種別・見積の工事項目・ANDONの工事内容・案件名から判別し、手で選んだものは変えない。
 */
export function autoClassifyMq(): number {
  const s = getState();
  const changes = planWorkTypes(s.mqProjects, { cases: s.cases, customers: s.customers, estimates: s.estimates, contracts: s.contracts, andonTracks: s.andonTracks ?? [] });
  if (!changes.length) return 0;
  const by = new Map(changes.map((c) => [c.id, c]));
  const t = nowIso();
  update(
    (d) => {
      for (const p of d.mqProjects) {
        const c = by.get(p.id);
        if (!c) continue;
        p.workType = c.workType;
        p.workTypeFrom = c.from;
        p.updatedAt = t;
      }
    },
    { action: "工事種別を自動で振り分け", entity: "mqProject", detail: `${changes.length}件` },
  );
  return changes.length;
}

/** 工事種別を手で選ぶ（自動の振り分けで上書きしない）。空なら「未分類」に固定 */
export function setMqWorkType(id: string, workType: WorkType | undefined) {
  update(
    (d) => {
      const p = d.mqProjects.find((x) => x.id === id);
      if (!p) return;
      p.workType = workType;
      delete p.workTypeFrom;
      p.manual = { ...(p.manual ?? {}), workType: true };
      p.updatedAt = nowIso();
    },
    { action: "工事種別を変更", entity: "mqProject", entityId: id, detail: workType ?? "未分類" },
  );
}

/** 案件画面で工事種別を選ぶ（空＝自動）。経営管理の案件にもすぐ反映する */
export function setCaseWorkType(caseId: string, workType: string | undefined) {
  update(
    (d) => {
      const c = d.cases.find((x) => x.id === caseId);
      if (!c) return;
      if (workType) c.workType = workType;
      else delete c.workType;
      c.updatedAt = nowIso();
    },
    { action: "案件の工事種別を変更", entity: "case", entityId: caseId, detail: workType ?? "自動" },
  );
  syncMqFromContracts();
}

/** 手で選んだ工事種別をやめて、自動の振り分けに戻す */
export function resetMqWorkType(id: string) {
  update((d) => {
    const p = d.mqProjects.find((x) => x.id === id);
    if (!p?.manual?.workType) return;
    const { workType: _w, ...rest } = p.manual;
    void _w;
    p.manual = rest;
    p.updatedAt = nowIso();
  });
  autoClassifyMq();
}

export function addMqProject(fy: number, month: number): string {
  const id = uid("mq");
  const t = nowIso();
  const p: MqProject = { id, fy, name: "", month, p: 0, v: newV(), status: "見積中", createdAt: t, updatedAt: t };
  update((d) => void d.mqProjects.unshift(p), { action: "経営管理の案件を追加", entity: "mqProject", entityId: id });
  return id;
}

/** 手入力の案件を登録（システムの見積・契約に無い工事も入れられる） */
export function createMqProjects(drafts: MqDraft[]): string[] {
  const t = nowIso();
  const ps: MqProject[] = drafts.map((d) => ({ ...d, id: uid("mq"), createdAt: t, updatedAt: t }));
  update((d) => void d.mqProjects.unshift(...ps), { action: "経営管理に手入力で案件を追加", entity: "mqProject", detail: ps.length === 1 ? ps[0].name : `${ps.length}件` });
  return ps.map((p) => p.id);
}

export function saveMqProject(id: string, patch: Parameters<typeof editProject>[1]) {
  update((d) => {
    const i = d.mqProjects.findIndex((x) => x.id === id);
    if (i < 0) return;
    const next = editProject(d.mqProjects[i], patch, nowIso());
    if ("workType" in patch) {
      // 手で選んだ種別は自動の振り分けで変えない
      next.manual = { ...(next.manual ?? {}), workType: true };
      delete next.workTypeFrom;
    }
    d.mqProjects[i] = next;
  });
}

export function deleteMqProject(id: string) {
  const p = getState().mqProjects.find((x) => x.id === id);
  update((d) => void (d.mqProjects = d.mqProjects.filter((x) => x.id !== id)), { action: "経営管理の案件を削除", entity: "mqProject", entityId: id, detail: p?.name });
  // COATEXとつながっていれば、COATEXからも消す
  if (p?.ext?.id) void import("./extsync").then((m) => m.deleteMqExt(p));
}

/** 手で直した値を捨てて、契約・発注書からの自動の値に戻す */
export function resetMqProject(id: string) {
  const s = getState();
  const cur = s.mqProjects.find((x) => x.id === id);
  const ct = s.contracts.find((c) => c.id === cur?.contractId);
  if (!cur || !ct) return;
  const auto = deriveFromContract(ct, ctxOf(s), bookOf(s, cur.fy).rules);
  update((d) => {
    const i = d.mqProjects.findIndex((x) => x.id === id);
    if (i >= 0) {
      const next: MqProject = { ...d.mqProjects[i], ...auto, manual: {}, updatedAt: nowIso() };
      if (!auto.provisional) delete next.provisional;
      d.mqProjects[i] = next;
    }
  });
}

/** 前期の案件から前期実績を入れ直す */
export function recalcPrev(fy: number) {
  const s = getState();
  const prevBook = s.mqBooks.find((b) => b.fy === fy - 1);
  const ps = s.mqProjects.filter((p) => p.fy === fy - 1);
  if (!prevBook || !ps.length) return false;
  const prev = toPrev(computeData(ps, prevBook.mf));
  updateBook(fy, (b) => {
    b.prev = prev;
    b.prev2 = { ...prevBook.prev };
  }, "前期実績を計算");
  return true;
}

/** バックアップ用（JSON） */
export function exportMq() {
  const s = getState();
  return { kind: "nishiyama-os/mq", version: 1, exportedAt: nowIso(), projects: s.mqProjects, books: s.mqBooks };
}

export function importMq(data: unknown): { projects: number; books: number } {
  const d = data as { kind?: string; projects?: MqProject[]; books?: MqBook[] };
  if (d?.kind !== "nishiyama-os/mq" || !Array.isArray(d.projects) || !Array.isArray(d.books)) throw new Error("経営管理のバックアップファイルではありません");
  update(
    (s) => {
      const pIds = new Set(d.projects!.map((p) => p.id));
      s.mqProjects = [...d.projects!, ...s.mqProjects.filter((p) => !pIds.has(p.id))];
      const fys = new Set(d.books!.map((b) => b.fy));
      s.mqBooks = [...d.books!, ...s.mqBooks.filter((b) => !fys.has(b.fy))];
    },
    { action: "経営管理のバックアップを読み込み", entity: "mqBook" },
  );
  return { projects: d.projects.length, books: d.books.length };
}

/**
 * COATEX のデータを写す。前に取り込んだ COATEX の案件は置き換える（二重にしない）。
 * システム連動（契約から自動）の案件はそのまま残す。
 */
export function applyCoatexImport(
  plan: import("../domain/mq-coatex").CoatexPlan,
  opts: { projectIds: Set<string>; parts: Partial<Record<keyof import("../domain/mq-coatex").CoatexPlan["has"] | "favorites", boolean>>; removeOtherManual: boolean },
) {
  const { fy } = plan;
  const pick = plan.projects.filter((p) => opts.projectIds.has(p.id));
  update(
    (d) => {
      d.mqProjects = d.mqProjects.filter((p) => {
        if (p.id.startsWith(`coatex-${fy}-`)) return false;
        if (opts.removeOtherManual && p.fy === fy && !p.contractId) return false;
        return true;
      });
      d.mqProjects.unshift(...pick);
      let b = d.mqBooks.find((x) => x.fy === fy);
      if (!b) {
        b = makeBook(d, fy);
        d.mqBooks.push(b);
      }
      const src = plan.book;
      if (opts.parts.mf) b.mf = src.mf;
      if (opts.parts.ab) b.ab = src.ab;
      if (opts.parts.targets) b.targets = src.targets;
      if (opts.parts.bs) b.bs = src.bs;
      if (opts.parts.prev) b.prev = src.prev;
      if (opts.parts.prev2) b.prev2 = src.prev2;
      if (opts.parts.promo) b.promo = src.promo;
      if (opts.parts.favorites && src.favorites?.length) b.favorites = src.favorites;
      b.updatedAt = nowIso();
    },
    { action: "旧COATEXのデータを経営管理に取り込み", entity: "mqBook", entityId: `fy-${fy}`, detail: `案件${pick.length}件` },
  );
  return pick.length;
}

// ───── 同じお客様の契約が2つ（このシステムの契約から作った案件と、前からある案件） ─────
/** 前からある案件を残して1つにする：このシステムの契約から作った方を消し、契約を前からある案件につなぐ */
export function mergeMqDup(mineId: string, keepId: string) {
  const s = getState();
  const mine = s.mqProjects.find((p) => p.id === mineId);
  const keep = s.mqProjects.find((p) => p.id === keepId);
  if (!mine?.contractId || !keep || keep.contractId) throw new Error("まとめる案件が見つかりません");
  update(
    (d) => {
      const c = d.cases.find((x) => x.id === mine.caseId);
      if (c) c.mqProjectId = keepId;
      d.mqProjects = d.mqProjects.filter((x) => x.id !== mineId);
    },
    { action: "経営管理のダブりを1つにまとめる", entity: "mqProject", entityId: keepId, detail: `${keep.name}を残し、${mine.name}（契約から自動）を削除` },
  );
  if (mine.ext?.id) void import("./extsync").then((m) => m.deleteMqExt(mine));
  syncMqFromContracts();
}

/** 「別の工事なので両方残す」 */
export function dismissMqDup(mineId: string, otherId: string) {
  update((d) => {
    const k = `${mineId}|${otherId}`;
    d.settings.mqNotDup = [...new Set([...(d.settings.mqNotDup ?? []), k])];
  });
}

// ───── 経営管理の案件と、案件（お客様・見積・契約）のつながり ─────
/** 経営管理の案件につながっている案件（無ければ undefined） */
export function caseOfMq(s: AppState, p: { id: string; caseId?: string }) {
  return s.cases.find((c) => c.id === p.caseId) ?? s.cases.find((c) => c.mqProjectId === p.id);
}

/** 経営管理の案件と、すでにある案件をつなぐ（あとでこの案件を契約しても、経営管理でダブらない） */
export function linkMqToCase(mqId: string, caseId: string) {
  const s = getState();
  const p = s.mqProjects.find((x) => x.id === mqId);
  const c = s.cases.find((x) => x.id === caseId);
  if (!p || !c) throw new Error("つなぐ案件が見つかりません");
  update(
    (d) => {
      for (const x of d.cases) if (x.mqProjectId === mqId && x.id !== caseId) x.mqProjectId = undefined;
      const cs = d.cases.find((x) => x.id === caseId);
      const mp = d.mqProjects.find((x) => x.id === mqId);
      if (!cs || !mp) return;
      cs.mqProjectId = mqId;
      mp.caseId = caseId;
    },
    { action: "経営管理の案件と案件をつなぐ", entity: "mqProject", entityId: mqId, detail: `${p.name} ⇔ ${c.title}` },
  );
}

/** つながりを外す（契約から自動で入った案件は外せない） */
export function unlinkMqCase(mqId: string) {
  update(
    (d) => {
      const mp = d.mqProjects.find((x) => x.id === mqId);
      if (!mp || mp.contractId) return;
      for (const x of d.cases) if (x.mqProjectId === mqId) x.mqProjectId = undefined;
      delete mp.caseId;
    },
    { action: "経営管理の案件と案件のつながりを外す", entity: "mqProject", entityId: mqId },
  );
}

// ───── 契約前の粗利の試算（案件の「粗利」ページ） ─────
/** 案件につながっている経営管理の案件 */
export function mqOfCase(s: AppState, caseId: string): MqProject | undefined {
  const c = s.cases.find((x) => x.id === caseId);
  return s.mqProjects.find((p) => p.id === c?.mqProjectId) ?? s.mqProjects.find((p) => p.caseId === caseId);
}

/**
 * 見積の数字で経営管理の案件を作る・入れ直す（契約前の試算）。
 * 手で直した項目はそのまま。あとで契約すると、この案件にまとまる（ダブらない）。
 */
export function estimateToMq(caseId: string, estimateId: string, planId?: string, opts?: { month?: string; reset?: boolean; quiet?: boolean }): string {
  const s = getState();
  const est = s.estimates.find((e) => e.id === estimateId);
  if (!est) throw new Error("見積が見つかりません");
  const cur = mqOfCase(s, caseId);
  const ym = opts?.month ?? (cur ? undefined : nextMonthIso());
  const fy = ym ? fyOf(`${ym}-01`) : cur!.fy;
  const rules = bookOf(s, fy).rules;
  const a = deriveFromEstimate(est, planId, ctxOf(s), rules);
  const t = nowIso();
  const id = cur?.id ?? uid("mq");
  update(
    (d) => {
      const i = d.mqProjects.findIndex((x) => x.id === id);
      if (i >= 0 && opts?.reset) d.mqProjects[i] = { ...d.mqProjects[i], manual: {} };
      const m = (i >= 0 ? d.mqProjects[i].manual : undefined) ?? {};
      const base: MqProject = i >= 0 ? d.mqProjects[i] : { id, fy, name: a.name, month: monthIndexOf(`${ym}-01`), p: 0, v: newV(), status: "見積中", createdAt: t, updatedAt: t };
      const next: MqProject = { ...base, caseId, estimateId, planId: a.planId, autoRev: AUTO_REV, updatedAt: t };
      if (!m.name && !next.contractId) next.name = a.name;
      if (!m.p) next.p = a.p;
      if (!m.workType) next.workType = a.workType;
      if (!m.area && a.area) next.area = a.area;
      if (ym && !m.month) {
        next.fy = fyOf(`${ym}-01`);
        next.month = monthIndexOf(`${ym}-01`);
      }
      next.v = { ...next.v };
      for (const k of ["material", "sub", "paint", "scaffold", "other", "fee", "fixRoy", "varRoy"] as const) if (!m[k]) next.v[k] = a.v[k];
      if (!next.contractId) next.provisional = !(m.paint || m.sub);
      if (i >= 0) d.mqProjects[i] = next;
      else d.mqProjects.unshift(next);
      const c = d.cases.find((x) => x.id === caseId);
      if (c) c.mqProjectId = id;
    },
    opts?.quiet ? undefined : { action: cur ? "見積の数字で粗利の試算を入れ直す" : "見積から粗利を試算（経営管理に登録）", entity: "mqProject", entityId: id, detail: `${a.name}${a.planName ? `（${a.planName}）` : ""}` },
  );
  return id;
}

function nextMonthIso() {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
