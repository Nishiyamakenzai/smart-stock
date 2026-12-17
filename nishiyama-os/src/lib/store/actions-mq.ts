"use client";
/**
 * 経営管理（MQ会計）の操作
 * 契約（締結済）→ MQ案件への自動計上と、固定費・目標・B/S・販促計画の保存。
 */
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

export function canMq() {
  return can(currentUser().role, "mq.view");
}

function ctxOf(s: AppState): LinkContext {
  return {
    cases: s.cases,
    contracts: s.contracts,
    estimates: s.estimates,
    subOrders: s.subOrders,
    properties: s.properties,
    customers: s.customers,
    paints: s.paints,
    settings: s.settings,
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
  if (r.added || r.updated || r.removed) {
    update(
      (d) => void (d.mqProjects = r.projects),
      r.added || r.removed ? { action: "経営管理に契約を自動計上", entity: "mqProject", detail: `追加${r.added}・更新${r.updated}・除外${r.removed}` } : undefined,
    );
  }
  return r;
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
    if (i >= 0) d.mqProjects[i] = editProject(d.mqProjects[i], patch, nowIso());
  });
}

export function deleteMqProject(id: string) {
  const p = getState().mqProjects.find((x) => x.id === id);
  update((d) => void (d.mqProjects = d.mqProjects.filter((x) => x.id !== id)), { action: "経営管理の案件を削除", entity: "mqProject", entityId: id, detail: p?.name });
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
