/**
 * ホームの「営業速報・実績・発生源別案件数」（PAINT BRAINのTOPと同じ集計）
 *
 * - 月は日本時間で区切る
 * - 今期（2026年12月）から集計する。それより前の月は「－」
 * - 金額はすべて税抜
 * - 値の取り方（上が優先）
 *   案件発生日 … 案件の発生日（ANDONから取り込んだ日を発生日にしてしまったものは使わない）
 *   見積提出日 … 手入力 ＞ 見積を作った日・「見積書」の工程を完了した日の早い方
 *   契約日・金額 … 手入力 ＞ NOSの契約（締結済） ＞ ANDONの成約日・契約金額（税込→税抜） ＞ 「契約」の工程の完了日
 *   完工日・金額 … 完工ボタン ＞ 手入力 ＞ 「完工処理」「完工・近隣挨拶」の工程の完了日（金額は契約金額）
 */
import type { AndonTrack } from "./andon";
import type { Case, Contract, Customer, Estimate } from "./types";
import { nameKey } from "./extsync";

export const KPI_START = "2026-12";
export const NO_SOURCE = "未設定";

type Src = "NOS" | "ANDON" | "手入力" | "完工ボタン";
export interface CaseFacts {
  caseId: string;
  /** お客様（名前で比べる）。同じお客様の案件が2つあっても、契約は1件に数える */
  who?: string;
  inquiry?: string;
  /** 発生日が「ANDONから取り込んだ日」になっている（使わない） */
  inquirySuspect?: boolean;
  source: string;
  estimate?: { date: string; src: Src };
  contract?: { date?: string; amount?: number; src: Src; cancelled?: boolean };
  completion?: { date?: string; amount?: number; src: Src };
}

const JST = 9 * 3600_000;
/** 日時・日付 → 日本時間の日付（YYYY-MM-DD） */
export function jstDate(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? undefined : new Date(t + JST).toISOString().slice(0, 10);
}
export function jstMonth(now: Date = new Date()): string {
  return new Date(now.getTime() + JST).toISOString().slice(0, 7);
}
export function addMonth(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const ym = (d?: string) => d?.slice(0, 7);
const r0 = (n: number) => Math.round(n);
const procDone = (t: AndonTrack | undefined, names: string[]) => {
  for (const n of names) {
    const p = t?.processes.find((x) => x.name === n && x.status === "完了");
    if (p) return jstDate(p.completedAt ?? p.updatedAt);
  }
  return undefined;
};

export interface KpiInput {
  cases: Case[];
  contracts: Contract[];
  estimates: Estimate[];
  andonTracks: AndonTrack[];
  customers?: Customer[];
}

export function caseFacts(c: Case, inp: KpiInput): CaseFacts {
  const t = inp.andonTracks.find((x) => x.caseId === c.id);
  const k = c.kpi ?? {};
  const nm = inp.customers?.find((x) => x.id === c.customerId)?.name;
  const who = nm ? nameKey(nm) : "";
  const f: CaseFacts = { caseId: c.id, source: c.source?.trim() || NO_SOURCE, ...(who.length >= 2 ? { who } : {}) };

  // 発生日：ANDONから取り込んだ案件で、発生日＝取り込んだ日（ANDONの登録日とは違う）なら使わない
  const inq = jstDate(c.inquiryDate);
  if (inq && c.id.startsWith("cs-ax-") && inq === jstDate(c.createdAt) && t?.extCreatedAt && jstDate(t.extCreatedAt) !== inq) f.inquirySuspect = true;
  else f.inquiry = inq;

  // 見積
  if (k.estimateDate) f.estimate = { date: k.estimateDate, src: "手入力" };
  else {
    const cands: { date: string; src: Src }[] = [];
    for (const e of inp.estimates) if (e.caseId === c.id && !e.addition) cands.push({ date: jstDate(e.createdAt)!, src: "NOS" });
    const pd = procDone(t, ["見積書"]);
    if (pd) cands.push({ date: pd, src: t?.ext?.id ? "ANDON" : "NOS" });
    const first = cands.filter((x) => x.date).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (first) f.estimate = first;
  }

  // 契約
  const cancelled = t?.status === "取消";
  const signed = inp.contracts.filter((x) => x.caseId === c.id && x.status === "締結済").sort((a, b) => a.contractDate.localeCompare(b.contractDate))[0];
  let con: CaseFacts["contract"];
  if (signed) {
    con = { date: jstDate(signed.contractDate), amount: signed.subtotal, src: "NOS" };
    // 契約日を入れずに作った古い契約は「作った日」が入っているだけなので、ANDONで先に成約していればその日を使う
    const ax = signed.contractDateSet ? undefined : jstDate(t?.wonAt) ?? procDone(t, ["契約"]);
    if (ax && con.date && ax < con.date) con = { ...con, date: ax, src: "ANDON" };
  }
  else if (t?.wonAt || t?.contractAmount != null) con = { date: jstDate(t?.wonAt), amount: t?.contractAmount != null ? r0(t.contractAmount / 1.1) : undefined, src: "ANDON" };
  else {
    const pd = procDone(t, ["契約"]);
    if (pd) con = { date: pd, src: t?.ext?.id ? "ANDON" : "NOS" };
    else if (["契約", "施工中", "完工"].includes(c.status)) con = { src: "NOS" };
  }
  if (k.contractDate || k.contractAmount != null) con = { ...(con ?? { src: "手入力" }), ...(k.contractDate ? { date: k.contractDate } : {}), ...(k.contractAmount != null ? { amount: k.contractAmount } : {}), src: "手入力" };
  if (con) f.contract = { ...con, cancelled: cancelled || undefined };

  // 完工
  if (k.completion) f.completion = { date: k.completion.date, amount: k.completion.amount, src: "完工ボタン" };
  else {
    let comp: CaseFacts["completion"];
    const pd = procDone(t, ["完工処理", "完工・近隣挨拶", "完了検査", "完了"]);
    if (pd) comp = { date: pd, amount: f.contract?.amount, src: t?.ext?.id ? "ANDON" : "NOS" };
    else if (c.status === "完工") comp = { amount: f.contract?.amount, src: "NOS" };
    if (k.completedDate || k.completedAmount != null) comp = { ...(comp ?? { src: "手入力" }), ...(k.completedDate ? { date: k.completedDate } : {}), ...(k.completedAmount != null ? { amount: k.completedAmount } : {}), src: "手入力" };
    if (comp) f.completion = comp;
  }
  return f;
}

export type KpiMetric = "cases" | "estimates" | "contracts" | "completions";
/** その月にその数字に入る案件か */
export function inMonth(f: CaseFacts, m: KpiMetric, month: string): boolean {
  if (month < KPI_START) return false;
  if (m === "cases") return ym(f.inquiry) === month;
  if (m === "estimates") return ym(f.estimate?.date) === month;
  if (m === "contracts") return !!f.contract && !f.contract.cancelled && ym(f.contract.date) === month;
  return ym(f.completion?.date) === month;
}

/** 当月を除く直前3ヶ月のうち、今期（12月〜）の月。無ければ空 */
export function pastMonths(month: string): string[] {
  return [1, 2, 3].map((n) => addMonth(month, -n)).filter((x) => x >= KPI_START);
}

export interface KpiCell {
  /** 集計しない（前期） */
  none: boolean;
  ids: string[];
  amount: number;
  /** 金額が分からない件数 */
  noAmount: number;
}
function cell(facts: CaseFacts[], m: KpiMetric, months: string[]): KpiCell {
  if (!months.length) return { none: true, ids: [], amount: 0, noAmount: 0 };
  let hit = facts.filter((f) => months.some((mo) => inMonth(f, m, mo)));
  // 同じお客様の案件が2つ（ANDONから取り込んだ方と、こちらで作った方）あっても、契約・完工は1件に数える
  if (m === "contracts" || m === "completions") {
    const seen = new Set<string>();
    hit = hit.filter((f) => !f.who || (seen.has(f.who) ? false : (seen.add(f.who), true)));
  }
  const amt = (f: CaseFacts) => (m === "contracts" ? f.contract?.amount : m === "completions" ? f.completion?.amount : undefined);
  return { none: false, ids: hit.map((f) => f.caseId), amount: hit.reduce((n, f) => n + (amt(f) ?? 0), 0), noAmount: hit.filter((f) => amt(f) == null).length };
}

export interface SalesKpi {
  month: string;
  past: string[];
  flash: Record<"cases" | "estimates" | "contracts", { cur: KpiCell; past: KpiCell }>;
  /** 契約率（契約数 ÷ 見積提出数）。見積が0なら null */
  rate: { cur: number | null; past: number | null };
  results: { contracts: KpiCell; completions: KpiCell };
  /** 発生源別（古い月から順に4ヶ月） */
  sources: { month: string; none: boolean; total: number; bySource: { source: string; ids: string[] }[] }[];
  facts: Map<string, CaseFacts>;
}

export function computeSalesKpi(inp: KpiInput, now: Date = new Date()): SalesKpi {
  const month = jstMonth(now);
  const past = pastMonths(month);
  const facts = inp.cases.map((c) => caseFacts(c, inp));
  const flash = {
    cases: { cur: cell(facts, "cases", [month]), past: cell(facts, "cases", past) },
    estimates: { cur: cell(facts, "estimates", [month]), past: cell(facts, "estimates", past) },
    contracts: { cur: cell(facts, "contracts", [month]), past: cell(facts, "contracts", past) },
  };
  const rate = (con: KpiCell, est: KpiCell) => (con.none || !est.ids.length ? null : con.ids.length / est.ids.length);
  const sources = [3, 2, 1, 0].map((n) => {
    const mo = addMonth(month, -n);
    if (mo < KPI_START) return { month: mo, none: true, total: 0, bySource: [] };
    const hit = facts.filter((f) => inMonth(f, "cases", mo));
    const by = new Map<string, string[]>();
    for (const f of hit) by.set(f.source, [...(by.get(f.source) ?? []), f.caseId]);
    return { month: mo, none: false, total: hit.length, bySource: [...by.entries()].map(([source, ids]) => ({ source, ids })) };
  });
  return {
    month,
    past,
    flash,
    rate: { cur: rate(flash.contracts.cur, flash.estimates.cur), past: rate(flash.contracts.past, flash.estimates.past) },
    results: { contracts: flash.contracts.cur, completions: cell(facts, "completions", [month]) },
    sources,
    facts: new Map(facts.map((f) => [f.caseId, f])),
  };
}

export type KpiNeed = "inquiry" | "source" | "contractDate" | "contractAmount" | "completedDate" | "completedAmount";
export const NEED_LABEL: Record<KpiNeed, string> = { inquiry: "発生日", source: "発生源", contractDate: "契約日", contractAmount: "契約金額", completedDate: "完工日", completedAmount: "完工金額" };

/** 集計に足りない項目がある案件（今期に入りうるものだけ） */
export function kpiMissing(inp: KpiInput, now: Date = new Date()): { caseId: string; need: KpiNeed[] }[] {
  const out: { caseId: string; need: KpiNeed[] }[] = [];
  const inPeriod = (d?: string) => !d || d.slice(0, 7) >= KPI_START;
  for (const c of inp.cases) {
    if (c.kpi?.outOfScope) continue;
    const f = caseFacts(c, inp);
    const need: KpiNeed[] = [];
    const ended = c.status === "完工" || c.status === "失注";
    const recent = [f.estimate?.date, f.contract?.date, f.completion?.date].some((d) => d && d.slice(0, 7) >= KPI_START);
    // 今期に入ってから一度も動いていない（最後の更新が前期）案件は、日付が無くても前期のものとみなす
    const t = inp.andonTracks.find((x) => x.caseId === c.id);
    const last = [c.kpi?.completion?.at, ...(t?.processes ?? []).map((p) => p.completedAt)].filter(Boolean).sort().pop();
    // 工程の記録がある案件は最後に工程が動いた日、無ければ案件の更新日で見る
    const stale = ((last ? jstDate(last) : jstDate(c.updatedAt)) ?? "").slice(0, 7) < KPI_START && !recent;
    if (stale) continue;
    if (!f.inquiry && (!ended || recent)) need.push("inquiry");
    if (f.source === NO_SOURCE && f.inquiry && f.inquiry.slice(0, 7) >= KPI_START) need.push("source");
    if (f.contract && !f.contract.cancelled && inPeriod(f.contract.date)) {
      if (!f.contract.date) need.push("contractDate");
      if (f.contract.amount == null) need.push("contractAmount");
    }
    if (f.completion && inPeriod(f.completion.date)) {
      if (!f.completion.date) need.push("completedDate");
      if (f.completion.amount == null) need.push("completedAmount");
    }
    if (need.length) out.push({ caseId: c.id, need });
  }
  void now;
  return out;
}
