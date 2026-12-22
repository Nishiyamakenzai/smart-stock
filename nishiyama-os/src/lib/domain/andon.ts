/**
 * 案件進捗管理（ANDON方式）
 *
 * - 案件ごとに標準工程（営業・契約／着工準備／完工・アフター）を持ち、
 *   「完了・不要・保留・問題あり」で進める。完了・不要以外で一番早い工程が「現在工程」。
 * - NISHIYAMA OS の中で起きたこと（案件登録・現地調査・見積の保存・契約・発注・入金 など）は、
 *   対応する工程を自動で「完了」にする（日付はその出来事の日付）。
 * - 人が「未完了に戻す」をした工程は、二度と自動で完了にしない。
 */
import type { Case, Contract, Customer, Estimate, Property, PurchaseOrderDraft, Report, SiteSheet, SubOrder, Survey, User } from "./types";

export type AndonStatus = "進行中" | "成約" | "施工中" | "工事完了・最終確認" | "完了" | "保留" | "失注" | "取消";
export const ANDON_STATUSES: AndonStatus[] = ["進行中", "成約", "施工中", "工事完了・最終確認", "完了", "保留", "失注", "取消"];
export const ANDON_STATUS_COLORS: Record<AndonStatus, string> = {
  進行中: "#F59E0B",
  成約: "#10B981",
  施工中: "#F97316",
  "工事完了・最終確認": "#06B6D4",
  完了: "#7C3AED",
  保留: "#3B82F6",
  失注: "#EF4444",
  取消: "#64748B",
};
export const ANDON_STATUS_ICONS: Record<AndonStatus, string> = {
  進行中: "🟡",
  成約: "🟢",
  施工中: "🏗️",
  "工事完了・最終確認": "🔍",
  完了: "🏁",
  保留: "🔵",
  失注: "🔴",
  取消: "⚫",
};

export type ProcStatus = "未完了" | "進行中" | "完了" | "不要" | "保留" | "問題あり";
export const PROC_STATUS_COLORS: Record<ProcStatus, string> = {
  未完了: "#94A3B8",
  進行中: "#3B82F6",
  完了: "#10B981",
  不要: "#94A3B8",
  保留: "#F59E0B",
  問題あり: "#EF4444",
};
export const PROC_STATUS_ICONS: Record<ProcStatus, string> = {
  未完了: "🔜",
  進行中: "▶️",
  完了: "✅",
  不要: "❌",
  保留: "⏸️",
  問題あり: "⚠️",
};

export const SYSTEM_ACTOR = "system";

export interface AndonProcess {
  id: string;
  templateId?: string;
  name: string;
  category: string;
  sortOrder: number;
  status: ProcStatus;
  plannedAssigneeId?: string;
  actualAssigneeId?: string;
  dueDate?: string;
  completedAt?: string;
  note?: string;
  skipReason?: string;
  problemNote?: string;
  /** システムが自動で完了にした */
  auto?: boolean;
  /** 人が「未完了に戻す」をしたので、自動では完了にしない */
  noAuto?: boolean;
  updatedAt: string;
}

export interface AndonLog {
  id: string;
  at: string;
  processId?: string;
  processName?: string;
  fromStatus?: string;
  toStatus?: string;
  detail: string;
  /** ユーザーID（"system" = 自動） */
  by?: string;
}

export interface AndonTrack {
  id: string;
  caseId: string;
  status: AndonStatus;
  wonAt?: string;
  /** 契約金額（税込） */
  contractAmount?: number;
  lostAt?: string;
  lostReason?: string;
  lostDetail?: string;
  constructionPeriod?: string;
  customerAgeRange?: string;
  buildingAge?: string;
  workContent?: string;
  processes: AndonProcess[];
  logs: AndonLog[];
  /** 既存のANDONの案件とのつながり（procs = 工程ごとの最後に一致していた内容） */
  ext?: { id: string; base: string; procs: Record<string, string>; pushedAt?: string };
  /** ANDONでその案件が登録された日時（取り込んだ日を発生日と間違えないための確認用） */
  extCreatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AndonTemplate {
  id: string;
  name: string;
  category: string;
  sortOrder: number;
  active: boolean;
}
export interface AndonConfig {
  templates: AndonTemplate[];
  lostReasons: string[];
  /** 何日動きが無いと「停滞」にするか */
  alertDays: number;
}

export const PHASES = ["営業・契約", "着工準備", "完工・アフター"];
export const PHASE_ICONS: Record<string, string> = { "営業・契約": "🤝", 着工準備: "🛠️", "完工・アフター": "🏁" };

const T = (n: number, name: string, category: string): AndonTemplate => ({ id: `tp-${n}`, name, category, sortOrder: n, active: true });
export const DEFAULT_ANDON_CONFIG: AndonConfig = {
  templates: [
    ...["初回対応", "案件登録", "現地調査", "CAD", "診断報告書", "見積書", "見積・診断書確認", "保存・印刷", "商談日程調整", "商談", "返待ち連絡", "契約"].map((n, i) => T(i + 1, n, "営業・契約")),
    ...["契約処理", "着手金請求書", "いえサプリ", "足場手配", "協力業者手配", "色決め・打合せ", "材料発注", "発注書作成", "挨拶資料準備", "近隣挨拶"].map((n, i) => T(i + 13, n, "着工準備")),
    ...["完了検査", "完工・近隣挨拶", "完工処理", "HOME SHIELD申請", "完工金請求書", "完了報告書", "入金確認・着手金", "入金確認・完工金", "領収書", "ファイル渡し", "口コミ訴求", "訪販ステッカー", "完了"].map((n, i) => T(i + 23, n, "完工・アフター")),
  ],
  lostReasons: ["予算が合わない", "他社に決定", "タイミングが合わない", "検討中止", "音信不通", "その他"],
  alertDays: 3,
};

// ───────── 判定（ANDONと同じ） ─────────

const resolved = (p: AndonProcess) => p.status === "完了" || p.status === "不要";
const sorted = (ps: AndonProcess[]) => [...ps].sort((a, b) => a.sortOrder - b.sortOrder);

export function currentProcess(ps: AndonProcess[]): AndonProcess | null {
  return sorted(ps).find((p) => !resolved(p)) ?? null;
}

/** 次に必要な工程（間の工程が飛ばされて完了になっていれば、現在工程も含める） */
export function nextNeeded(ps: AndonProcess[]): AndonProcess[] {
  const cur = currentProcess(ps);
  if (!cur) return [];
  const after = sorted(ps).filter((p) => p.sortOrder > cur.sortOrder);
  const next = after.find((p) => !resolved(p));
  if (!next) return [];
  const gap = after.filter((p) => p.sortOrder < next.sortOrder).some((p) => p.status === "完了");
  return gap ? [cur, next] : [next];
}

export function countDone(ps: AndonProcess[]) {
  return { done: ps.filter((p) => p.status === "完了").length, total: ps.filter((p) => p.status !== "不要").length };
}

export function isFullyCompleted(ps: AndonProcess[]): boolean {
  if (!ps.length) return false;
  const fin = ps.find((p) => p.name === "完了");
  if (fin) return fin.status === "完了";
  return currentProcess(ps) === null;
}

export function latestActivityAt(t: AndonTrack): string {
  return [t.updatedAt, ...t.processes.map((p) => p.completedAt ?? p.updatedAt)].filter(Boolean).reduce((a, b) => (b > a ? b : a), "");
}

export function stagnationDays(t: AndonTrack, now = Date.now()): number {
  const at = Date.parse(latestActivityAt(t));
  return Number.isNaN(at) ? 0 : Math.max(0, Math.floor((now - at) / 86400000));
}

/** 工程パート（そのパートの最後の工程が完了・不要になるまでは、そのパートに居る） */
export function phaseOf(ps: AndonProcess[]): string {
  const cats = Array.from(new Set(sorted(ps).map((p) => p.category)));
  for (const c of cats) {
    const last = sorted(ps.filter((p) => p.category === c)).pop()!;
    if (!resolved(last)) return c;
  }
  return cats[cats.length - 1] ?? "";
}

/** 工程の状態が変わったときの案件状態（ANDONと同じ連動） */
export function deriveStatus(processName: string, action: "complete" | "skip" | "hold" | "problem"): AndonStatus | null {
  if (processName === "契約") {
    if (action === "complete") return "成約";
    if (action === "problem") return "失注";
    if (action === "hold") return "保留";
  }
  const fin = action === "complete" || action === "skip";
  if (processName === "近隣挨拶" && fin) return "施工中";
  if (processName === "完工・近隣挨拶" && fin) return "工事完了・最終確認";
  if (processName === "完了" && fin) return "完了";
  return null;
}

export function newTrack(caseId: string, cfg: AndonConfig, now: string): AndonTrack {
  return {
    id: `an-${caseId}`,
    caseId,
    status: "進行中",
    processes: cfg.templates
      .filter((t) => t.active)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((t) => ({ id: `${caseId}-${t.id}`, templateId: t.id, name: t.name, category: t.category, sortOrder: t.sortOrder, status: "未完了", updatedAt: now })),
    logs: [{ id: `log-${caseId}-created`, at: now, detail: "案件登録", by: SYSTEM_ACTOR }],
    createdAt: now,
    updatedAt: now,
  };
}

// ───────── 自動で進める ─────────

export interface AndonContext {
  cases: Case[];
  properties: Property[];
  surveys: Survey[];
  reports: Report[];
  estimates: Estimate[];
  contracts: Contract[];
  subOrders: SubOrder[];
  orders: PurchaseOrderDraft[];
  siteSheets: SiteSheet[];
  /** だれが・いつやったかを工程のメモに残すため */
  users?: Pick<User, "id" | "name">[];
  customers?: Pick<Customer, "id" | "name">[];
}

export interface AutoEvent {
  name: string;
  at: string;
  why: string;
  /** やった人（ユーザーID） */
  by?: string;
  /** 実際にやった日時（分まで） */
  stamp?: string;
  /** 完了ではなく「不要」にする（書類を不要にした） */
  skip?: boolean;
}

/** 「12/19 14:05 佐藤：山田様の見積書を作成」 */
export function stampText(at: string, who: string | undefined, text: string): string {
  const d = new Date(at);
  const f = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${f} ${who ? `${who}：` : ""}${text}`;
}

const iso = (d?: string) => (d ? (d.length === 10 ? `${d}T09:00:00.000Z` : d) : undefined);
const minOf = (xs: (string | undefined)[]) => xs.filter((x): x is string => !!x).sort()[0];
const maxOf = (xs: (string | undefined)[]) => xs.filter((x): x is string => !!x).sort().at(-1);

const AFTER_SURVEY: Case["status"][] = ["診断書作成", "見積作成", "提出済", "商談中", "契約", "施工中", "完工"];
const AFTER_NEGO: Case["status"][] = ["商談中", "契約", "施工中", "完工"];

/** その案件で起きたことから、自動で完了にしてよい工程を求める */
export function autoEvents(caseId: string, ctx: AndonContext, today: string): AutoEvent[] {
  const cs = ctx.cases.find((c) => c.id === caseId);
  if (!cs) return [];
  const ev: AutoEvent[] = [];
  const add = (name: string, at: string | undefined, why: string, by?: string, stamp?: string) => {
    if (at) ev.push({ name, at: iso(at)!, why, by, stamp: stamp ?? (at.length > 10 ? at : undefined) });
  };
  const creator = cs.createdBy ?? cs.salesUserId;
  add("初回対応", iso(cs.inquiryDate) ?? cs.createdAt, "問合せを受付", creator, cs.createdAt);
  add("案件登録", cs.createdAt, "案件を登録", creator, cs.createdAt);

  const sv = ctx.surveys.filter((s) => s.caseId === caseId && (Object.keys(s.parts ?? {}).length > 0 || !!s.overallNote?.trim())).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const svAt = minOf(sv.map((s) => (s.surveyDate && s.surveyDate <= today ? iso(s.surveyDate) : s.createdAt)));
  if (svAt) add("現地調査", svAt, "現地調査を記録", sv[0]?.surveyorId, sv[0]?.createdAt);
  else if (cs.surveyDate && cs.surveyDate <= today && AFTER_SURVEY.includes(cs.status)) add("現地調査", cs.surveyDate, "現地調査日が登録済み");

  const prop = ctx.properties.find((p) => p.id === cs.propertyId);
  if (prop && (prop.drawingMediaIds.length > 0 || Object.values(prop.quantities ?? {}).some((q) => q?.source === "CAD"))) add("CAD", prop.updatedAt, "図面・CADの数量を登録");

  // 報告書：作った人が「承認依頼」した時点、取り込んだ時点、または確定した時点で完了
  const rep = ctx.reports
    .filter((r) => r.caseId === caseId && (r.status === "確定" || r.status === "承認待ち" || r.importedFile))
    .map((r) => ({ r, at: r.importedFile ? r.createdAt : (r.submittedAt ?? r.approvedAt ?? r.updatedAt) }))
    .sort((a, b) => a.at.localeCompare(b.at))[0];
  if (rep) add("診断報告書", rep.at, rep.r.importedFile ? "現地調査報告書を取り込み" : "現地調査報告書を作成", rep.r.createdBy, rep.at);

  const ests = ctx.estimates.filter((e) => e.caseId === caseId && e.status !== "失効").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (ests.length) add("見積書", ests[0].createdAt, ests[0].imported ? "見積書を取り込み" : "見積書を作成", ests[0].createdBy, ests[0].createdAt);
  const ok = ests.filter((e) => e.status === "承認済" || e.status === "提出済").sort((a, b) => (a.approvedAt ?? a.updatedAt).localeCompare(b.approvedAt ?? b.updatedAt));
  if (ok.length) add("見積・診断書確認", ok[0].approvedAt ?? ok[0].updatedAt, "見積を承認", ok[0].approvedBy, ok[0].approvedAt ?? ok[0].updatedAt);
  const sub = ests.filter((e) => e.status === "提出済");
  if (sub.length) add("保存・印刷", minOf(sub.map((e) => e.updatedAt)), "見積をお客様に提出");
  if (AFTER_NEGO.includes(cs.status)) add("商談日程調整", cs.updatedAt, "商談中になった");

  const ct = ctx.contracts.filter((c) => c.caseId === caseId && c.status === "締結済").sort((a, b) => a.contractDate.localeCompare(b.contractDate))[0];
  if (ct) {
    const at = iso(ct.contractDate)!;
    // 契約できた＝その前の営業工程は終わっている
    for (const n of ["初回対応", "案件登録", "現地調査", "CAD", "診断報告書", "見積書", "見積・診断書確認", "保存・印刷", "商談日程調整", "商談", "返待ち連絡"]) add(n, at, "契約が締結されたため");
    add("契約", at, "契約を締結", ct.createdBy);
    add("契約処理", ct.approvedAt ?? at, "契約書を承認", ct.approvedBy, ct.approvedAt);
    if (ct.colors.length && ct.colors.every((c) => c.color.trim())) add("色決め・打合せ", ct.updatedAt, "契約に色を記入");
    const first = ct.payments[0];
    if (first?.paidAt) add("入金確認・着手金", first.paidAt, `${first.label}の入金を確認`);
    const last = ct.payments.length > 1 ? ct.payments[ct.payments.length - 1] : undefined;
    if (last?.paidAt) add("入金確認・完工金", last.paidAt, `${last.label}の入金を確認`);
    const invs = ct.invoices ?? [];
    const dep = invs.filter((i) => i.kind === "着手金");
    if (dep.length) add("着手金請求書", minOf(dep.map((i) => i.createdAt)), "着手金の請求書を作成", dep[0].createdBy);
    const fin = invs.filter((i) => i.kind === "完工金");
    if (fin.length) add("完工金請求書", minOf(fin.map((i) => i.createdAt)), "完工金の請求書を作成", fin[0].createdBy);
    const rcDates = [...invs.flatMap((i) => (i.receipt ? [i.receipt.issueDate] : [])), ...(ct.receipts ?? []).map((r) => r.issueDate)];
    if (rcDates.length && ct.payments.every((p) => p.paidAt)) add("領収書", maxOf(rcDates), "領収書を発行");
  }
  // 書類を「不要」にした（この案件では作らない）
  const skipNames: Record<string, string[]> = { order: ["発注書作成"], invoice: ["着手金請求書", "完工金請求書"], receipt: ["領収書"] };
  for (const [k, v] of Object.entries(cs.docSkip ?? {})) {
    if (!v) continue;
    for (const n of skipNames[k] ?? []) ev.push({ name: n, at: iso(v.at)!, why: v.reason, by: v.by, stamp: v.at, skip: true });
  }

  const review = cs.afterCare?.find((a) => a.key === "review" && !a.skipped);
  if (review) add("口コミ訴求", review.doneAt, "口コミのお願いを送った");
  const so = ctx.subOrders.filter((o) => o.caseId === caseId && o.status !== "取消");
  if (so.length) add("発注書作成", minOf(so.map((o) => o.createdAt)), "外注発注書を作成", [...so].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0].createdBy);
  const placed = so.filter((o) => o.status === "承認済" || o.status === "発注済");
  const scaf = placed.filter((o) => o.trades.includes("足場"));
  if (scaf.length) add("足場手配", minOf(scaf.map((o) => o.orderedAt ?? o.approvedAt ?? o.updatedAt)), "足場の発注書を確定");
  const others = placed.filter((o) => o.trades.some((t) => t !== "足場") || (o.imported && !o.trades.length));
  if (others.length) add("協力業者手配", minOf(others.map((o) => o.orderedAt ?? o.approvedAt ?? o.updatedAt)), "協力業者の発注書を確定");
  const mats = ctx.orders.filter((o) => o.caseId === caseId && o.status === "発注済");
  if (mats.length) add("材料発注", minOf(mats.map((o) => o.orderedAt ?? o.createdAt)), "材料を発注");

  const sheet = ctx.siteSheets.find((x) => x.caseId === caseId);
  if (sheet) {
    const st = (name: string) => [...sheet.steps, ...sheet.extraSteps].find((s) => s.name === name);
    const greet = st("近隣挨拶");
    if (greet?.done && greet.done <= today) add("近隣挨拶", greet.done, "現場シートで近隣挨拶が完了");
    const insp = st("自社完了検査・手直し");
    const inspAt = insp?.done ?? sheet.inspectionDate;
    if (inspAt && inspAt <= today) add("完了検査", inspAt, "現場シートで完了検査");
  }
  return ev;
}

/**
 * 自動の出来事を工程に当てる（変化が無ければ同じオブジェクトを返す）。
 * 完了・不要の工程、人が戻した工程（noAuto）は触らない。
 */
export function applyAuto(track: AndonTrack, ctx: AndonContext, today: string): AndonTrack {
  const evs = autoEvents(track.caseId, ctx, today);
  const cs = ctx.cases.find((c) => c.id === track.caseId);
  if (!evs.length && cs?.status !== "失注") return track;
  let t: AndonTrack | null = null;
  const w = () => (t ??= structuredClone(track));
  const first = new Map<string, AutoEvent>();
  for (const e of evs) {
    const prev = first.get(e.name);
    // 実際に作った・取り込んだものがあれば「完了」を優先（不要より先）
    if (!prev || (prev.skip && !e.skip) || (!!prev.skip === !!e.skip && e.at < prev.at)) first.set(e.name, e);
  }
  const procs = sorted(track.processes);
  for (const p of procs) {
    const e = first.get(p.name);
    if (!e || resolved(p) || p.noAuto) continue;
    const d = w();
    const q = d.processes.find((x) => x.id === p.id)!;
    const from = q.status;
    const actor = e.by ?? SYSTEM_ACTOR;
    const who = e.by ? ctx.users?.find((u) => u.id === e.by)?.name : undefined;
    const cust = cs ? ctx.customers?.find((c) => c.id === cs.customerId)?.name : undefined;
    const stamp = e.stamp ?? e.at;
    if (e.skip) {
      Object.assign(q, { status: "不要", actualAssigneeId: actor, completedAt: e.at, auto: true, skipReason: e.why, updatedAt: e.at });
      d.logs.unshift({ id: `auto-${q.id}`, at: stamp, processId: q.id, processName: q.name, fromStatus: from, toStatus: "不要", detail: `不要：${e.why}（${who ?? "NOS"}）`, by: actor });
    } else {
      const memo = stampText(stamp, who, `${cust ? `${cust}様の` : ""}${e.why}`);
      Object.assign(q, { status: "完了", actualAssigneeId: actor, completedAt: e.at, auto: true, problemNote: undefined, updatedAt: e.at, note: q.note ? q.note : memo });
      d.logs.unshift({ id: `auto-${q.id}`, at: stamp, processId: q.id, processName: q.name, fromStatus: from, toStatus: "完了", detail: `完了：${memo}`, by: actor });
    }
    const ns = deriveStatus(q.name, e.skip ? "skip" : "complete");
    if (ns && canMoveStatus(d.status, ns)) {
      if (d.status !== ns) d.logs.unshift({ id: `auto-st-${q.id}`, at: e.at, fromStatus: d.status, toStatus: ns, detail: `「${q.name}」が完了になったため自動更新`, by: SYSTEM_ACTOR });
      d.status = ns;
    }
  }
  // 契約の内容（成約日・金額・工期）は契約書から入れる
  const ct = ctx.contracts.filter((c) => c.caseId === track.caseId && c.status === "締結済").sort((a, b) => a.contractDate.localeCompare(b.contractDate))[0];
  if (ct) {
    const period = ct.startDate && ct.endDate ? `${fmtDate(ct.startDate)}〜${fmtDate(ct.endDate)}` : undefined;
    const cur = t ?? track;
    // 契約金額は当初＋承認済みの追加工事の合計（税込）
    const amount = ct.total + (ct.additions ?? []).reduce((n, a) => n + a.total, 0);
    if (cur.wonAt !== ct.contractDate || cur.contractAmount !== amount || (period && cur.constructionPeriod !== period)) {
      const d = w();
      d.wonAt = ct.contractDate;
      d.contractAmount = amount;
      if (period) d.constructionPeriod = period;
    }
  }
  // NISHIYAMA OS で失注にした案件
  if (cs?.status === "失注") {
    const cur = t ?? track;
    const c = cur.processes.find((p) => p.name === "契約");
    if (cur.status !== "失注" && c && !resolved(c) && c.status !== "問題あり" && !c.noAuto) {
      const d = w();
      const q = d.processes.find((p) => p.id === c.id)!;
      const at = cs.updatedAt;
      Object.assign(q, { status: "問題あり", problemNote: cs.lostReason ?? "失注", updatedAt: at });
      d.status = "失注";
      d.lostAt = at.slice(0, 10);
      d.lostDetail = cs.lostReason;
      d.logs.unshift({ id: `auto-lost-${q.id}`, at, processId: q.id, processName: "契約", fromStatus: c.status, toStatus: "問題あり", detail: `失注（自動：案件を失注にした）${cs.lostReason ? `：${cs.lostReason}` : ""}`, by: SYSTEM_ACTOR });
    }
  }
  if (!t) return track;
  const d = t as AndonTrack;
  d.logs.sort((a, b) => b.at.localeCompare(a.at));
  if (d.logs.length > 300) d.logs.length = 300;
  d.updatedAt = [d.updatedAt, ...d.processes.map((p) => p.updatedAt)].reduce((a, b) => (b > a ? b : a));
  return d;
}

const STATUS_RANK: Record<AndonStatus, number> = { 進行中: 0, 保留: 0, 成約: 1, 施工中: 2, "工事完了・最終確認": 3, 完了: 4, 失注: -1, 取消: -1 };
/** 自動更新では状態を後戻りさせない（失注・取消にした案件も触らない） */
function canMoveStatus(from: AndonStatus, to: AndonStatus) {
  if (from === "失注" || from === "取消") return false;
  return STATUS_RANK[to] >= STATUS_RANK[from];
}

export function fmtDate(s?: string) {
  if (!s) return "";
  const d = new Date(s.length === 10 ? `${s}T00:00:00` : s);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}
export function fmtDateTime(s?: string) {
  if (!s) return "";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
export function buildingAgeLabel(builtYear?: number, thisYear = new Date().getFullYear()) {
  if (!builtYear) return "";
  return `築${thisYear - builtYear}年（${builtYear}年頃）`;
}
export function mapsUrl(address: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}
