/**
 * 経営管理（MQ会計）
 *
 * - 金額の単位は「万円」（小数1桁）。売上・原価はすべて税抜。
 * - 期は 12月〜翌11月。期の呼び名は決算月の年（例：2026年12月〜2027年11月 → 2027年11月期）。
 * - P（売価）・V（変動費＝原価）・M（粗利）・Q（件数）・F（固定費）・G（利益）
 *   PQ = 売上高、MQ = 粗利総額、G = MQ − F、損益分岐点 = 累計MQ が 累計F に追いつく所
 * - 契約（締結済）になった案件は自動で計上する。手で直した項目は自動更新で上書きしない。
 */
import type { Case, Contract, Estimate, EstimateSettings, Paint, Property, SubOrder } from "./types";
import { contractFigures, materialsFromPlan } from "./sales";
import { lineCost } from "./estimate-calc";
import { looksPaint, suggestLineCost, type ApRow } from "./cost-auto";
import { subOrderTotals } from "./suborder";
import { paintUseFromLines, type PaintUseItem } from "./paint-usage";

// ───────── 型 ─────────

export const VK = ["scaffold", "paint", "sub", "material", "fee", "fixRoy", "varRoy", "other"] as const;
export type VKey = (typeof VK)[number];
export type VBreak = Record<VKey, number>;
export const VL: Record<VKey, string> = {
  scaffold: "足場代",
  paint: "塗装工事",
  sub: "その他外注",
  material: "材料代",
  fee: "手数料",
  fixRoy: "固定ロイ",
  varRoy: "変動ロイ",
  other: "その他",
};

export const MQ_STATUSES = ["見積中", "契約済", "施工中", "完了"] as const;
export type MqStatus = (typeof MQ_STATUSES)[number];

export const WORK_TYPES = [
  "外壁・屋根塗装",
  "外壁塗装",
  "屋根塗装",
  "屋根カバー工法",
  "外壁カバー工法",
  "屋根葺き替え",
  "防水工事",
  "雨漏り修繕",
  "付帯・部分工事",
  "外構工事",
  "給湯器・電気設備",
  "エコキュート・給湯器",
  "蓄電池・太陽光",
  "水回り・内装",
  "その他（外装以外）",
] as const;
export type WorkType = (typeof WORK_TYPES)[number];

/** 変動ロイヤリティがかかる工事種別（塗装・屋根・外壁・カバー・防水など外装の工事） */
export const ROYALTY_WORK_TYPES: ReadonlySet<string> = new Set<WorkType>(["外壁・屋根塗装", "外壁塗装", "屋根塗装", "屋根カバー工法", "外壁カバー工法", "屋根葺き替え", "防水工事", "雨漏り修繕", "付帯・部分工事"]);

/** 変動ロイヤリティ（万円）：外装の工事だけ、税抜売上 × 率 */
export function royaltyOf(p: number, workType: string | undefined, ratePct: number): number {
  if (!workType || !ROYALTY_WORK_TYPES.has(workType)) return 0;
  return r1((p * ratePct) / 100);
}

/** 自動計上の対象になる項目（手で直すとロックされる） */
export type MqField = "name" | "month" | "fy" | "p" | "status" | "area" | "contractDate" | "workType" | VKey;

export interface MqProject {
  id: string;
  /** 期（決算月の年）例 2027 */
  fy: number;
  name: string;
  /** 売上計上月 0=12月 … 11=11月 */
  month: number;
  /** 売価 P（万円・税抜） */
  p: number;
  v: VBreak;
  status: MqStatus;
  /** 市町村ID（シェア率用） */
  area?: string;
  /** 契約年月 "YYYY-MM" */
  contractDate?: string;
  workType?: WorkType;
  /** 工事種別を自動で振り分けたときの根拠（例「ANDONの工事内容」）。手で選んだら消える */
  workTypeFrom?: string;
  memo?: string;
  /** 自動連携元 */
  caseId?: string;
  contractId?: string;
  /** 手で直した項目（自動更新で上書きしない） */
  manual?: Partial<Record<MqField, true>>;
  /** 発注書がまだ無く、見積の原価で仮計上している */
  provisional?: boolean;
  /** 契約前の試算のもとにした見積・プラン */
  estimateId?: string;
  planId?: string;
  /** 自動計上のきまりの版（AUTO_REV）。無ければ前のきまりで入った案件 */
  autoRev?: number;
  /** COATEXの案件とのつながり */
  ext?: { id: number; base: string; pushedAt?: string };
  createdAt: string;
  updatedAt: string;
}

export interface F1Items { exec: number; salary: number; bonus: number; social: number; welfare: number }
export interface F2Items { rent: number; repair: number; fuel: number }
export interface F3Items { adWeb: number; adFlyer: number; adPortal: number; adSign: number; adYoutube: number; system: number; telecom: number; travel: number; training: number; supplies: number; other: number }
export interface F4Items { interest: number }
export interface F5Items { insurance: number; advisor: number; membership: number; misc: number }
export interface FixedCosts { f1: F1Items; f2: F2Items; f3: F3Items; f4: F4Items; f5: F5Items }
export type FKey = keyof FixedCosts;

export const FK: FKey[] = ["f1", "f2", "f3", "f4", "f5"];
export const FL: Record<FKey, string> = { f1: "F1 人件費", f2: "F2 経費", f3: "F3 戦略費", f4: "F4 金利", f5: "F5 保険・顧問等" };
export const FSUB: { [K in FKey]: Record<keyof FixedCosts[K], string> } = {
  f1: { exec: "役員報酬", salary: "給与", bonus: "賞与", social: "社会保険料", welfare: "福利厚生費" },
  f2: { rent: "家賃", repair: "修繕費", fuel: "燃料代" },
  f3: {
    adWeb: "広告費（ウェブ）",
    adFlyer: "広告費（チラシ）",
    adPortal: "広告費（ポータル）",
    adSign: "広告費（看板/広報/その他）",
    adYoutube: "広告費（Youtube/ブログ等）",
    system: "システム利用料",
    telecom: "通信費",
    travel: "旅費交通費",
    training: "研修費",
    supplies: "消耗品",
    other: "その他",
  },
  f4: { interest: "借入金利息" },
  f5: { insurance: "保険料", advisor: "顧問料", membership: "会費", misc: "雑費" },
};

export interface Targets { pq: number; mq: number; g: number; q: number; avgP: number; mRate: number }
export interface BSData { cash: number; receivable: number; inventory: number; fixedAsset: number; otherAsset: number; payable: number; shortLoan: number; longLoan: number; otherDebt: number }
export interface PrevPeriod { pq: number; vq: number; mq: number; f: number; g: number; q: number; avgP: number }

export const PROMO_CATS = [
  { key: "adWeb", label: "ウェブ広告", color: "#3b82f6", f3: "adWeb" },
  { key: "adFlyer", label: "チラシ・DM", color: "#10b981", f3: "adFlyer" },
  { key: "adPortal", label: "ポータルサイト", color: "#8b5cf6", f3: "adPortal" },
  { key: "adSign", label: "看板・広報", color: "#f59e0b", f3: "adSign" },
  { key: "adYoutube", label: "YouTube・SNS", color: "#ef4444", f3: "adYoutube" },
  { key: "event", label: "イベント・展示", color: "#06b6d4", f3: null },
  { key: "other", label: "その他販促", color: "#94a3b8", f3: "other" },
] as const;
export type PromoKey = (typeof PROMO_CATS)[number]["key"];
export type PromoItem = Record<PromoKey, number>;
export interface PromoPlan { monthly: Record<number, PromoItem>; annualTarget: number }

/** 契約から自動計上するときの、その他の費用のルール */
export interface AutoRules {
  /** 手数料（売価に対する％） */
  feeRate: number;
  /** 固定ロイヤリティ（万円／件） */
  fixRoy: number;
  /** 変動ロイヤリティ（売価に対する％） */
  varRoyRate: number;
  /** 発注書がまだ無いとき、見積の原価で仮計上する */
  provisionalFromEstimate: boolean;
  /** ルールの版（古い既定値を新しい既定値に置き換えるため） */
  rv?: number;
}

/** 1期分の経営数値（固定費・目標・B/S・前期・販促計画・シェア率のお気に入り） */
export interface MqBook {
  id: string;
  fy: number;
  mf: Record<number, FixedCosts>;
  ab: FixedCosts;
  targets: Targets;
  bs: BSData;
  prev: PrevPeriod;
  prev2: PrevPeriod;
  promo: PromoPlan;
  favorites: string[];
  rules: AutoRules;
  /** COATEXと最後に一致していた内容（固定費・目標などの項目ごと） */
  ext?: Record<string, string>;
  updatedAt: string;
}

// ───────── 既定値 ─────────

export const newV = (): VBreak => ({ scaffold: 0, paint: 0, sub: 0, material: 0, fee: 0, fixRoy: 0, varRoy: 0, other: 0 });
export const defaultFixedCosts = (): FixedCosts => ({
  f1: { exec: 0, salary: 0, bonus: 0, social: 0, welfare: 0 },
  f2: { rent: 0, repair: 0, fuel: 0 },
  f3: { adWeb: 0, adFlyer: 0, adPortal: 0, adSign: 0, adYoutube: 0, system: 0, telecom: 0, travel: 0, training: 0, supplies: 0, other: 0 },
  f4: { interest: 0 },
  f5: { insurance: 0, advisor: 0, membership: 0, misc: 0 },
});
export const defaultPromoItem = (): PromoItem => ({ adWeb: 0, adFlyer: 0, adPortal: 0, adSign: 0, adYoutube: 0, event: 0, other: 0 });
export const emptyPrev = (): PrevPeriod => ({ pq: 0, vq: 0, mq: 0, f: 0, g: 0, q: 0, avgP: 0 });
export const DEFAULT_TARGETS: Targets = { pq: 12000, mq: 5760, g: 1500, q: 80, avgP: 150, mRate: 48 };
export const RULES_VERSION = 2;
/** ロイヤリティ：固定0、変動は外装の工事のみ税抜売上の1.2% */
export const DEFAULT_RULES: AutoRules = { feeRate: 0, fixRoy: 0, varRoyRate: 1.2, provisionalFromEstimate: true, rv: RULES_VERSION };

export function newBook(fy: number, base?: MqBook): MqBook {
  const mf: Record<number, FixedCosts> = {};
  for (let i = 0; i < 12; i++) mf[i] = structuredClone(base?.mf[i] ?? defaultFixedCosts());
  const monthly: Record<number, PromoItem> = {};
  for (let i = 0; i < 12; i++) monthly[i] = structuredClone(base?.promo.monthly[i] ?? defaultPromoItem());
  return {
    id: `fy-${fy}`,
    fy,
    mf,
    ab: structuredClone(base?.ab ?? defaultFixedCosts()),
    targets: { ...(base?.targets ?? DEFAULT_TARGETS) },
    bs: structuredClone(base?.bs ?? { cash: 0, receivable: 0, inventory: 0, fixedAsset: 0, otherAsset: 0, payable: 0, shortLoan: 0, longLoan: 0, otherDebt: 0 }),
    prev: emptyPrev(),
    prev2: base ? { ...base.prev } : emptyPrev(),
    promo: { monthly, annualTarget: base?.promo.annualTarget ?? 0 },
    favorites: [...(base?.favorites ?? ["fujiyoshida", "fujikawaguchiko", "tsuru", "otsuki", "nishikatsura", "oshino", "yamanakako", "narusawa"])],
    rules: { ...(base?.rules ?? DEFAULT_RULES) },
    updatedAt: new Date().toISOString(),
  };
}

// ───────── 期・月 ─────────

export const MS = ["12月", "1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月"];

/** 日付（YYYY-MM-DD / YYYY-MM）が属する期（決算月の年） */
export function fyOf(iso: string): number {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return m === 12 ? y + 1 : y;
}
/** 期の中の月番号（0=12月 … 11=11月） */
export function monthIndexOf(iso: string): number {
  const m = Number(iso.slice(5, 7));
  return m === 12 ? 0 : m;
}
/** 期と月番号から "YYYY-MM" */
export function ymOf(fy: number, month: number): string {
  return month === 0 ? `${fy - 1}-12` : `${fy}-${String(month).padStart(2, "0")}`;
}
export function fyLabel(fy: number) {
  return `${fy}年11月期`;
}
export function fyRangeLabel(fy: number) {
  return `${fy - 1}年12月〜${fy}年11月`;
}

// ───────── 集計 ─────────

export const r1 = (n: number) => Math.round(n * 10) / 10;
export const man = (yen: number) => r1(yen / 10000);
/** 万円で小数2けた（いえかるて0.65万円など） */
export const man2 = (yen: number) => Math.round(yen / 100) / 100;
export const totalV = (v: VBreak) => VK.reduce((s, k) => s + (v[k] || 0), 0);
export function sumGroup(o: object) {
  return Object.values(o).reduce((s: number, v) => s + (Number(v) || 0), 0);
}
export const totalF = (f: FixedCosts) => FK.reduce((s, k) => s + sumGroup(f[k]), 0);

export interface MonthData {
  pq: number; vq: number; mq: number; q: number; f: number; g: number;
  avgP: number; avgM: number; mRate: number; fmRatio: number; vBreak: VBreak; label: string;
}
export interface Computed {
  md: MonthData[];
  cum: { cumPQ: number; cumMQ: number; cumF: number }[];
  totalPQ: number; totalVQ: number; totalMQ: number; totalF: number; totalG: number; totalQ: number;
  avgP: number; avgV: number; avgM: number; totalMRate: number; totalFMRatio: number; activeMonths: number;
  pipe: Record<MqStatus, number>;
  pipeA: Record<MqStatus, number>;
  /** 損益分岐点売上高（年間固定費 ÷ 粗利率） */
  bepSales: number | null;
  /** 累計MQ が 年間固定費 に達した月（0〜11）。まだなら null */
  bepMonth: number | null;
}

export function computeData(projects: MqProject[], mf: Record<number, FixedCosts>): Computed {
  const md = MS.map((label, i) => {
    const ps = projects.filter((p) => p.month === i);
    const pq = ps.reduce((s, p) => s + p.p, 0);
    const vq = ps.reduce((s, p) => s + totalV(p.v), 0);
    const mq = pq - vq;
    const q = ps.length;
    const f = totalF(mf[i] ?? defaultFixedCosts());
    const vBreak = newV();
    for (const k of VK) vBreak[k] = ps.reduce((s, p) => s + (p.v[k] || 0), 0);
    return {
      pq, vq, mq, q, f, g: mq - f,
      avgP: q ? pq / q : 0,
      avgM: q ? mq / q : 0,
      mRate: pq > 0 ? (mq / pq) * 100 : 0,
      fmRatio: mq > 0 ? (f / mq) * 100 : 0,
      vBreak,
      label: label.replace("月", ""),
    };
  });
  let cPQ = 0, cMQ = 0, cF = 0, cQ = 0;
  const cum = md.map((d) => {
    cPQ += d.pq; cMQ += d.mq; cF += d.f; cQ += d.q;
    return { cumPQ: cPQ, cumMQ: cMQ, cumF: cF };
  });
  // 損益分岐点の到達月：累計の粗利で「1年分の固定費」を回収した月（以降の粗利はすべて利益）
  const bi = cF > 0 ? cum.findIndex((x) => x.cumMQ >= cF) : -1;
  const bepMonth = bi >= 0 ? bi : null;
  const tVQ = md.reduce((s, d) => s + d.vq, 0);
  const tMRate = cPQ > 0 ? cMQ / cPQ : 0;
  const pipe = { 見積中: 0, 契約済: 0, 施工中: 0, 完了: 0 } as Record<MqStatus, number>;
  const pipeA = { 見積中: 0, 契約済: 0, 施工中: 0, 完了: 0 } as Record<MqStatus, number>;
  for (const p of projects) {
    pipe[p.status] = (pipe[p.status] ?? 0) + 1;
    pipeA[p.status] = (pipeA[p.status] ?? 0) + p.p;
  }
  return {
    md, cum,
    totalPQ: cPQ, totalVQ: tVQ, totalMQ: cMQ, totalF: cF, totalG: cMQ - cF, totalQ: cQ,
    avgP: cQ ? cPQ / cQ : 0,
    avgV: cQ ? tVQ / cQ : 0,
    avgM: cQ ? cMQ / cQ : 0,
    totalMRate: tMRate * 100,
    totalFMRatio: cMQ > 0 ? (cF / cMQ) * 100 : 0,
    activeMonths: md.filter((d) => d.q > 0).length,
    pipe, pipeA,
    bepSales: tMRate > 0 ? cF / tMRate : null,
    bepMonth,
  };
}

// ───────── AIヒント（ルールベース。判断は人が行う） ─────────

export interface Hint { t: "good" | "warn" | "bad" | "info"; s: string }

export function hintsProject(p: MqProject, targetRate = 48): Hint[] {
  const tv = totalV(p.v);
  const mr = p.p > 0 ? ((p.p - tv) / p.p) * 100 : 0;
  const o: Hint[] = [];
  if (mr >= targetRate + 4) o.push({ t: "good", s: `粗利率${mr.toFixed(1)}%は優秀` });
  else if (mr >= targetRate) o.push({ t: "good", s: `粗利率${mr.toFixed(1)}%で目標圏内` });
  else if (mr >= 40) o.push({ t: "warn", s: `粗利率${mr.toFixed(1)}% 目標${targetRate}%に${(targetRate - mr).toFixed(1)}pt不足` });
  else o.push({ t: "bad", s: `粗利率${mr.toFixed(1)}% 要改善` });
  if (tv > 0 && p.v.scaffold / tv > 0.2) o.push({ t: "warn", s: "足場代比率高め 相見積もり推奨" });
  if (p.p >= 250) o.push({ t: "good", s: "高単価案件 MQ最大化に貢献" });
  if (p.provisional) o.push({ t: "info", s: "発注書が未作成のため、見積の原価で仮計上中" });
  return o;
}

export function hintsMonth(d: MonthData | null): Hint[] {
  if (!d || d.q === 0) return [{ t: "info", s: "データなし" }];
  const o: Hint[] = [];
  if (d.mRate >= 50) o.push({ t: "good", s: `粗利率${d.mRate.toFixed(1)}% 高収益月` });
  else if (d.mRate < 45) o.push({ t: "warn", s: `粗利率${d.mRate.toFixed(1)}% 低下` });
  o.push(d.g < 0 ? { t: "bad", s: `月次赤字${fmt1(Math.abs(d.g))}万` } : { t: "good", s: `月次黒字${fmt1(d.g)}万` });
  if (d.fmRatio > 100) o.push({ t: "bad", s: `f/m比率${d.fmRatio.toFixed(0)}% 赤字水域` });
  return o;
}

export function hintsOverall(c: Computed, tgt: Targets, prev: PrevPeriod, elapsedMonths: number): Hint[] {
  const o: Hint[] = [];
  const rem = tgt.pq - c.totalPQ;
  const ml = 12 - elapsedMonths;
  if (rem > 0 && ml > 0) o.push({ t: "info", s: `目標まであと${fmt1(rem)}万 残${ml}ヶ月で月${fmt1(rem / ml)}万必要` });
  else if (rem <= 0) o.push({ t: "good", s: "PQ売上目標を達成！" });
  if (tgt.g - c.totalG > 0) o.push({ t: "warn", s: `利益G目標まであと${fmt1(tgt.g - c.totalG)}万` });
  else o.push({ t: "good", s: "利益G目標を達成！" });
  if (prev.pq > 0) {
    const gr = ((c.totalPQ - prev.pq) / prev.pq) * 100;
    o.push(gr > 0 ? { t: "good", s: `前期比+${gr.toFixed(1)}%` } : { t: "warn", s: `前期比${gr.toFixed(1)}%` });
  }
  if (c.totalMQ > 0) {
    if (c.totalFMRatio <= 59) o.push({ t: "good", s: `f/m比率${c.totalFMRatio.toFixed(1)}% Sランク` });
    else if (c.totalFMRatio <= 79) o.push({ t: "good", s: `f/m比率${c.totalFMRatio.toFixed(1)}% Aランク` });
    else if (c.totalFMRatio > 90) o.push({ t: "bad", s: `f/m比率${c.totalFMRatio.toFixed(1)}% 危険水域` });
  }
  if (c.bepMonth !== null) o.push({ t: "good", s: `${MS[c.bepMonth]}に損益分岐点を突破（累計の粗利で1年分の固定費を回収）` });
  else if (c.bepSales) o.push({ t: "info", s: `損益分岐点売上高は約${fmt1(c.bepSales)}万（あと${fmt1(Math.max(0, c.bepSales - c.totalPQ))}万）` });
  return o;
}

export type Rank = { label: string; rank: string; color: string };
export function fmRank(ratio: number): Rank {
  if (ratio <= 59) return { label: "超優良", rank: "S", color: "#1d4ed8" };
  if (ratio <= 79) return { label: "優良", rank: "A", color: "#059669" };
  if (ratio <= 89) return { label: "普通", rank: "B", color: "#3b82f6" };
  if (ratio <= 99) return { label: "危険", rank: "C", color: "#d97706" };
  if (ratio <= 199) return { label: "赤字", rank: "D", color: "#dc2626" };
  return { label: "倒産路線", rank: "DD", color: "#7f1d1d" };
}

export function fmt1(v: number): string {
  return r1(v).toLocaleString("ja-JP", { maximumFractionDigits: 1 });
}
export const fmtPct = (v: number) => r1(v).toFixed(1);

// ───────── 山梨県 市町村（戸建て棟数） ─────────

export interface Municipality { id: string; name: string; homes: number }
export const YAMANASHI: Municipality[] = [
  { id: "kofu", name: "甲府市", homes: 48977 },
  { id: "fujiyoshida", name: "富士吉田市", homes: 13379 },
  { id: "tsuru", name: "都留市", homes: 8285 },
  { id: "yamanashi", name: "山梨市", homes: 10666 },
  { id: "otsuki", name: "大月市", homes: 7885 },
  { id: "nirasaki", name: "韮崎市", homes: 8565 },
  { id: "minami-alps", name: "南アルプス市", homes: 21312 },
  { id: "hokuto", name: "北杜市", homes: 16136 },
  { id: "kai", name: "甲斐市", homes: 21854 },
  { id: "fuefuki", name: "笛吹市", homes: 19908 },
  { id: "uenohara", name: "上野原市", homes: 7775 },
  { id: "koshu", name: "甲州市", homes: 9601 },
  { id: "chuo", name: "中央市", homes: 8768 },
  { id: "ichikawamisato", name: "市川三郷町", homes: 5099 },
  { id: "hayakawa", name: "早川町", homes: 410 },
  { id: "minobu", name: "身延町", homes: 3983 },
  { id: "nanbu", name: "南部町", homes: 2576 },
  { id: "fujikawa", name: "富士川町", homes: 4494 },
  { id: "showa", name: "昭和町", homes: 4732 },
  { id: "nishikatsura", name: "西桂町", homes: 1269 },
  { id: "fujikawaguchiko", name: "富士河口湖町", homes: 7350 },
  { id: "doushi", name: "道志村", homes: 565 },
  { id: "oshino", name: "忍野村", homes: 1800 },
  { id: "yamanakako", name: "山中湖村", homes: 1527 },
  { id: "narusawa", name: "鳴沢村", homes: 988 },
  { id: "kosuge", name: "小菅村", homes: 298 },
  { id: "tabayama", name: "丹波山村", homes: 223 },
];
/** 年間の塗装需要（戸建て棟数 × 0.8%） */
export const demandOf = (homes: number) => Math.max(1, Math.round(homes * 0.008));

/** 住所から市町村を判定（見つからなければ undefined） */
export function areaFromAddress(address: string | undefined): string | undefined {
  if (!address) return undefined;
  const a = address.replace(/\s/g, "").replace(/^〒?[\d-]+/, "").replace(/^山梨県/, "");
  const hit = [...YAMANASHI].sort((x, y) => y.name.length - x.name.length).find((m) => a.includes(m.name));
  if (hit) return hit.id;
  if (/河口湖|勝山|足和田|上九一色/.test(a)) return "fujikawaguchiko";
  return undefined;
}
export const areaName = (id?: string) => YAMANASHI.find((m) => m.id === id)?.name;

export interface ShareStat { done: number; forecast: number; contract: number }
/** シェア率の集計（完工済み＝完了、完工見込み＝登録全件、契約＝今期に契約年月がある案件） */
export function shareStats(projects: MqProject[], fy: number): Map<string, ShareStat> {
  const m = new Map<string, ShareStat>();
  for (const p of projects) {
    if (!p.area) continue;
    const s = m.get(p.area) ?? { done: 0, forecast: 0, contract: 0 };
    if (p.fy === fy) {
      s.forecast++;
      if (p.status === "完了") s.done++;
    }
    if (p.contractDate && fyOf(p.contractDate) === fy) s.contract++;
    m.set(p.area, s);
  }
  return m;
}

// ───────── 工事種別 ─────────

interface PlanLike { name: string; lines: { category: string; name: string; spec?: string[] }[] }

export function workTypeOf(plan: PlanLike | undefined, estimateWorkType?: string): WorkType {
  const text = (estimateWorkType ?? "") + " " + (plan?.name ?? "");
  const lines = plan?.lines ?? [];
  const has = (re: RegExp, cats?: string[]) => lines.some((l) => (!cats || cats.includes(l.category)) && re.test(l.name + (l.spec ?? []).join("")));
  if (has(/カバー/, ["外壁工事"]) || has(/外壁.{0,4}カバー/) || /外壁.{0,6}カバー|サイディング.{0,4}(張|貼)/.test(text)) return "外壁カバー工法";
  if (has(/カバー/) || /カバー/.test(text)) return "屋根カバー工法";
  if (has(/葺き?替/) || /葺き?替/.test(text)) return "屋根葺き替え";
  const wall = has(/塗|クリヤー|クリアー/, ["外壁工事"]);
  const roof = has(/塗|クリヤー|クリアー/, ["屋根工事"]);
  if (wall && roof) return "外壁・屋根塗装";
  if (wall) return "外壁塗装";
  if (roof) return "屋根塗装";
  if (/外壁/.test(text) && /屋根/.test(text)) return "外壁・屋根塗装";
  if (/外壁/.test(text)) return "外壁塗装";
  if (/屋根/.test(text)) return "屋根塗装";
  if (has(/防水/) || /防水/.test(text)) return "防水工事";
  const exterior = lines.some((l) => ["外壁工事", "屋根工事", "付帯塗装工事", "シーリング工事", "防水工事", "カバー工事"].includes(l.category)) || /塗装|塗り|雨樋|破風|雨漏|板金|シーリング|コーキング/.test(text);
  if (exterior) return "付帯・部分工事";
  const all = text + lines.map((l) => l.name + (l.spec ?? []).join("")).join(" ");
  if (/蓄電|太陽光|ソーラー|パワコン|V2H/.test(all)) return "蓄電池・太陽光";
  if (/給湯|エコキュート/.test(all)) return "エコキュート・給湯器";
  if (/電気|IH|照明|エアコン|コンセント|分電盤/.test(all)) return "給湯器・電気設備";
  if (/ユニットバス|浴室|風呂|キッチン|トイレ|洗面|内装|クロス|フローリング|水回り/.test(all)) return "水回り・内装";
  if (/外構|フェンス|カーポート|門扉|ブロック|土間|ウッドデッキ|駐車場|物置|テラス/.test(all)) return "外構工事";
  if (!lines.length && !text.trim()) return "付帯・部分工事";
  return "その他（外装以外）";
}

// ───────── 契約からの自動計上 ─────────

export interface LinkContext {
  cases: Case[];
  contracts: Contract[];
  estimates: Estimate[];
  subOrders: SubOrder[];
  properties: Property[];
  customers: { id: string; name: string }[];
  paints: Paint[];
  settings: EstimateSettings;
  /** AP ONLINE の価格表（塗料マスターにも見積の原価にも無い塗料の原価に使う） */
  apRows?: ApRow[];
}

/** 粗利に入れる発注書：取消でなく、金額が入っているもの（作った時点・取り込んだ時点ですぐ反映） */
export function countsOrder(o: Pick<SubOrder, "status" | "lines">): boolean {
  return o.status !== "取消" && o.lines.some((l) => (l.unitPrice ?? 0) * (l.qty ?? 0) > 0);
}

/** 発注書の工種から、どのVに入れるか */
export function vKeyOfOrder(o: Pick<SubOrder, "trades">, legacy = false): VKey {
  if (o.trades.length && o.trades.every((t) => t === "足場")) return "scaffold";
  if (legacy) return o.trades.includes("塗装") ? "paint" : "sub";
  // 外注へ出す金額は「塗装工事」にまとめる
  return "paint";
}

const PORTAL_FEE_RATE = 8;
/** 手数料：ポータルサイトの案件は税抜売上の8%、それ以外は設定の率 */
export function feeOf(p: number, source: string | undefined, rules: AutoRules) {
  return r1((p * (source === "ポータルサイト" ? PORTAL_FEE_RATE : rules.feeRate)) / 100);
}

const lineText = (l: { name: string; spec?: string[] }) => [l.name, ...(l.spec ?? [])].join(" ");
const isScaffoldLine = (l: { name: string; spec?: string[] }) => /足場|仮設|養生シート|飛散防止|メッシュシート|昇降階段/.test(l.name);
const isM2 = (u: string) => ["㎡", "m2", "m²", "平米"].includes(String(u).trim());

/**
 * 見積から自動で入れる原価の内訳（円）。
 * - 材料：塗料の缶数×原価
 * - 足場：足場の㎡ × 足場㎡単価（標準550円）。足場の行が無ければ物件の足場架面積
 * - いえかるて：見積のどこかに「いえかるて」があれば一式（標準6,500円）→「その他」
 * - 残り：見積の原価から上の分を引いたもの（発注書ができるまでの仮の外注費）
 */
const describeUse = (it: PaintUseItem) => `${it.lines.join("・")} → 計${it.area}㎡・約${it.kg}kg → ${it.cans}缶（${it.canKg}kg）× ${it.pricePerCan.toLocaleString()}円（${it.source}）`;

export function estimateCostParts(plan: Estimate["plans"][number], ctx: Pick<LinkContext, "paints" | "settings" | "apRows">, prop?: Pick<Property, "quantities">, fallbackCost?: number | null) {
  const d = ctx.settings.costDefaults;
  const perM2 = d?.scaffoldPerM2 ?? 550;
  const iekarteYen = d?.iekarte ?? 6500;
  const byId = new Map(ctx.paints.map((x) => [x.id, x]));
  const rounding = ctx.settings.lineRounding;
  const isIekarte = (l: { name: string; spec?: string[] }) => /いえかるて|家カルテ|家かるて|イエカルテ/.test(lineText(l));
  // 塗料（材料）の行：見積の金額があるもの（値引・サービス行は除く）
  const paintLines = plan.lines.filter((l) => (l.paintId || looksPaint(l)) && !isScaffoldLine(l) && !isIekarte(l) && (l.qty ?? 0) > 0);
  let material = 0;
  const materialMissing: string[] = [];
  /** 塗料代の内訳（画面に出す） */
  const materialItems: { label: string; detail: string; cost: number }[] = [];
  // ① 塗料マスターに仕入値がある塗料：ロス込みで缶数を切り上げ × 1缶の仕入値
  const priced = new Set<string>();
  for (const m of materialsFromPlan(plan, ctx.paints)) {
    const cost = byId.get(m.paintId)?.costPerCan ?? 0;
    if (cost > 0) {
      material += m.orderCans * cost;
      priced.add(m.paintId);
      materialItems.push({ label: (byId.get(m.paintId)?.name ?? m.paintName).normalize("NFKC"), detail: `${m.orderCans}缶 × ${cost.toLocaleString()}円（塗料マスター）`, cost: m.orderCans * cost });
    }
  }
  // ② それ以外の塗料の行：見積の原価 → 無ければ 塗料マスター・AP ONLINE から求める
  for (const l of paintLines) {
    if (l.paintId && priced.has(l.paintId) && l.unit === "缶") continue;
    const known = lineCost(l, rounding);
    if (known != null) {
      material += known;
      materialItems.push({ label: l.name.normalize("NFKC"), detail: `見積の原価 ${l.qty ?? ""}${l.unit}`, cost: known });
      continue;
    }
    const sg = suggestLineCost(l, { paints: ctx.paints, apRows: ctx.apRows, lines: plan.lines });
    if (sg.unitCost != null && l.qty != null) {
      const c = Math.ceil(l.qty - 1e-9) * sg.unitCost;
      material += c;
      materialItems.push({ label: l.name, detail: `${Math.ceil(l.qty - 1e-9)}${l.unit} × ${sg.unitCost.toLocaleString()}円（${sg.source}）`, cost: c });
    } else materialMissing.push(l.name);
  }
  // ③ 屋根・付帯部などの工事の行の説明に書いてある塗料（「アステックペイント：○○ 2回塗り」「錆止め塗装一回」）
  const use = paintUseFromLines(plan.lines, ctx.paints, ctx.apRows ?? []);
  material += use.total;
  for (const it of use.items) materialItems.push({ label: it.label, detail: describeUse(it), cost: it.cost });
  materialMissing.push(...use.missing);
  material = Math.round(material);
  const iekarte = plan.lines.some((l) => /いえかるて|家カルテ|家かるて|イエカルテ/.test(lineText(l))) ? iekarteYen : 0;
  let area = plan.lines.filter((l) => /足場/.test(l.name) && isM2(l.unit)).reduce((n, l) => n + (l.qty ?? 0), 0);
  if (!area) area = prop?.quantities?.scaffoldArea?.value ?? 0;
  const scaffold = Math.round(area * perM2);
  // 施工など（塗料・足場・いえかるて以外）の行の原価 ＝ 外注するまでの仮の塗装工事
  const paintIds = new Set(paintLines.map((l) => l.id));
  const others = plan.lines.filter((l) => !paintIds.has(l.id) && !isScaffoldLine(l) && !isIekarte(l));
  let rest = others.reduce((n, l) => n + (lineCost(l, rounding) ?? 0), 0);
  const f = contractFigures(plan, ctx.settings);
  // 見積に原価が1つも入っていないときは、契約の原価から塗料などを引いた分
  if (!f.costPartial && fallbackCost != null && fallbackCost > 0) rest = Math.max(0, fallbackCost - material - scaffold - iekarte);
  return { material, scaffold, iekarte, rest: Math.max(0, Math.round(rest)), costKnown: f.costKnown, materialMissing, materialItems };
}

/** 契約1件から、MQ案件の自動の値を求める */
export function deriveFromContract(ct: Contract, ctx: LinkContext, rules: AutoRules, legacy = false): Omit<MqProject, "id" | "createdAt" | "updatedAt" | "manual"> {
  const cs = ctx.cases.find((c) => c.id === ct.caseId);
  const est = ctx.estimates.find((e) => e.id === ct.estimateId);
  const plan = est?.plans.find((p) => p.id === ct.planId);
  const prop = ctx.properties.find((p) => p.id === cs?.propertyId);
  const cust = ctx.customers.find((c) => c.id === cs?.customerId);
  const salesDate = ct.endDate || ct.startDate || ct.contractDate;
  const p = man(ct.subtotal + (ct.additions ?? []).reduce((n, a) => n + a.subtotal, 0));

  if (legacy) return legacyDerive(ct, ctx, rules);
  const v = newV();
  // 作った・取り込んだ発注書を数える（取消は除く。金額の無い下書きは数えない）。足場だけの発注書は足場代、ほかは塗装工事
  const orders = ctx.subOrders.filter((o) => o.caseId === ct.caseId && countsOrder(o) && (!o.contractId || o.contractId === ct.id));
  for (const o of orders) v[vKeyOfOrder(o)] += subOrderTotals(o.lines, ctx.settings.taxRate).subtotal;
  const hasScaffoldOrder = orders.some((o) => vKeyOfOrder(o) === "scaffold");
  const hasWorkOrder = orders.some((o) => vKeyOfOrder(o) !== "scaffold");
  let provisional = false;
  // 追加工事の原価（追加見積で分かっているもの）
  const addCost = (ct.additions ?? []).reduce((n, a) => n + (a.cost ?? 0), 0);
  if (plan) {
    // 原価は見積の今の原価（契約のあとで原価を直しても反映する）
    const parts = estimateCostParts(plan, ctx, prop, ct.cost);
    v.material += parts.material;
    v.other += parts.iekarte;
    if (!hasScaffoldOrder) v.scaffold += parts.scaffold;
    if (!hasWorkOrder && rules.provisionalFromEstimate && parts.rest + addCost > 0) {
      v.paint += parts.rest + addCost;
      provisional = true;
    }
  } else if (!hasWorkOrder && rules.provisionalFromEstimate && (ct.cost ?? 0) + addCost > 0) {
    v.paint += (ct.cost ?? 0) + addCost;
    provisional = true;
  }
  for (const k of ["scaffold", "paint", "sub", "material"] as const) v[k] = man(v[k]);
  v.other = man2(v.other);
  v.fee = feeOf(p, cs?.source, rules);
  const picked = cs?.workType && (WORK_TYPES as readonly string[]).includes(cs.workType) ? (cs.workType as WorkType) : undefined;
  const wt = picked ?? workTypeOf(plan, est?.workType || cs?.title);
  v.fixRoy = ROYALTY_WORK_TYPES.has(wt) ? r1(rules.fixRoy) : 0;
  v.varRoy = royaltyOf(p, wt, rules.varRoyRate);

  const status: MqStatus = cs?.status === "完工" ? "完了" : cs?.status === "施工中" ? "施工中" : "契約済";
  const name = `${cust?.name ?? cs?.title ?? "お客様"}様邸 ${wt}`.replace("様様", "様");
  return {
    fy: fyOf(salesDate),
    name,
    month: monthIndexOf(salesDate),
    p,
    v,
    status,
    area: areaFromAddress(prop?.address),
    contractDate: ct.contractDate.slice(0, 7),
    workType: wt,
    caseId: ct.caseId,
    contractId: ct.id,
    provisional,
    autoRev: AUTO_REV,
  };
}

/** 今の自動計上のきまり（いえかるて・足場㎡単価・発注書→塗装工事・ポータル手数料8%）の版 */
export const AUTO_REV = 2;

/** 前のきまりで入った案件（AUTO_REV より前）は、前の計算のまま更新する（すでに入っている数字を変えない） */
function legacyDerive(ct: Contract, ctx: LinkContext, rules: AutoRules): Omit<MqProject, "id" | "createdAt" | "updatedAt" | "manual"> {
  const base = deriveFromContract(ct, ctx, rules);
  const est = ctx.estimates.find((e) => e.id === ct.estimateId);
  const plan = est?.plans.find((p) => p.id === ct.planId);
  const v = newV();
  const orders = ctx.subOrders.filter((o) => o.caseId === ct.caseId && o.status !== "取消" && (!o.contractId || o.contractId === ct.id));
  for (const o of orders) v[vKeyOfOrder(o, true)] += subOrderTotals(o.lines, ctx.settings.taxRate).subtotal;
  if (plan) {
    const byId = new Map(ctx.paints.map((x) => [x.id, x]));
    for (const m of materialsFromPlan(plan, ctx.paints)) v.material += m.orderCans * (byId.get(m.paintId)?.costPerCan ?? 0);
    for (const l of plan.lines) if (!l.paintId && l.unit === "缶") v.material += lineCost(l, ctx.settings.lineRounding) ?? 0;
  }
  const liveCost = plan ? contractFigures(plan, ctx.settings).cost : null;
  const ctCost = liveCost ?? ct.cost;
  let provisional = false;
  const addCost = (ct.additions ?? []).reduce((n, a) => n + (a.cost ?? 0), 0);
  if (!orders.length && rules.provisionalFromEstimate && ctCost !== null && ctCost > 0) {
    v.sub = Math.max(0, ctCost + addCost - v.material);
    provisional = true;
  }
  for (const k of ["scaffold", "paint", "sub", "material"] as const) v[k] = man(v[k]);
  v.fee = r1((base.p * rules.feeRate) / 100);
  v.fixRoy = base.v.fixRoy;
  v.varRoy = base.v.varRoy;
  const { autoRev: _r, ...rest } = base;
  void _r;
  return { ...rest, v, provisional };
}

/** 契約前：見積（プラン）から粗利を試算する。原価は見積に入っている分（入っていない行があれば costKnown=false） */
export function deriveFromEstimate(est: Estimate, planId: string | undefined, ctx: LinkContext, rules: AutoRules) {
  const cs = ctx.cases.find((c) => c.id === est.caseId);
  const plan = est.plans.find((p) => p.id === planId) ?? est.plans.find((p) => p.id === est.chosenPlanId) ?? est.plans[0];
  const prop = ctx.properties.find((p) => p.id === cs?.propertyId);
  const cust = ctx.customers.find((c) => c.id === cs?.customerId);
  const v = newV();
  let p = 0;
  let costKnown = true;
  let materialMissing: string[] = [];
  let materialItems: { label: string; detail: string; cost: number }[] = [];
  if (plan) {
    p = man(contractFigures(plan, ctx.settings).subtotal);
    const parts = estimateCostParts(plan, ctx, prop);
    costKnown = parts.costKnown;
    materialMissing = parts.materialMissing;
    materialItems = parts.materialItems;
    // 発注済みの発注書があれば、その金額を塗装工事に（契約前に発注することはまず無いが念のため）
    const orders = ctx.subOrders.filter((o) => o.caseId === est.caseId && countsOrder(o) && (!o.estimateId || o.estimateId === est.id));
    for (const o of orders) v[vKeyOfOrder(o)] += subOrderTotals(o.lines, ctx.settings.taxRate).subtotal;
    v.material += parts.material;
    v.other += parts.iekarte;
    if (!orders.some((o) => vKeyOfOrder(o) === "scaffold")) v.scaffold += parts.scaffold;
    if (!orders.some((o) => vKeyOfOrder(o) !== "scaffold")) v.paint += parts.rest;
    for (const k of ["scaffold", "paint", "sub", "material"] as const) v[k] = man(v[k]);
  v.other = man2(v.other);
  }
  const picked = cs?.workType && (WORK_TYPES as readonly string[]).includes(cs.workType) ? (cs.workType as WorkType) : undefined;
  const wt = picked ?? workTypeOf(plan, est.workType || cs?.title);
  v.fee = feeOf(p, cs?.source, rules);
  v.fixRoy = ROYALTY_WORK_TYPES.has(wt) ? r1(rules.fixRoy) : 0;
  v.varRoy = royaltyOf(p, wt, rules.varRoyRate);
  const name = `${cust?.name ?? cs?.title ?? "お客様"}様邸 ${wt}`.replace("様様", "様");
  return { name, p, v, workType: wt, area: areaFromAddress(prop?.address), caseId: est.caseId, planId: plan?.id, planName: plan?.name, costKnown, materialMissing, materialItems };
}

/**
 * 締結済みの契約をMQ案件に反映する（追加・更新・取消の削除）。
 * 手で直した項目（manual）はそのまま残す。変更が無ければ同じ配列を返す。
 */
export function syncProjects(projects: MqProject[], ctx: LinkContext, rulesFor: (fy: number) => AutoRules, now: string, newId: (contractId: string) => string): { projects: MqProject[]; added: number; updated: number; removed: number } {
  const live = ctx.contracts.filter((c) => c.status === "締結済");
  const liveIds = new Set(live.map((c) => c.id));
  let added = 0, updated = 0, removed = 0;
  const out: MqProject[] = [];
  const byContract = new Map(projects.filter((p) => p.contractId).map((p) => [p.contractId!, p]));
  for (const p of projects) {
    if (p.contractId && !liveIds.has(p.contractId)) {
      // 契約が取消・削除された：手入力が無ければ外す
      if (!p.manual || !Object.keys(p.manual).length) {
        removed++;
        continue;
      }
    }
    out.push(p);
  }
  for (const ct of live) {
    const cur = byContract.get(ct.id);
    const fy0 = cur?.fy ?? fyOf(ct.endDate || ct.startDate || ct.contractDate);
    if (!cur) {
      const auto = deriveFromContract(ct, ctx, rulesFor(fy0));
      // 登録のときに「COATEXにすでにある案件を使う」を選んでいたら、新しく作らずにその案件につなぐ（COATEXでダブらない）
      const useId = ctx.cases.find((c) => c.id === ct.caseId)?.mqProjectId;
      const k = useId ? out.findIndex((x) => x.id === useId && !x.contractId) : -1;
      if (k >= 0) {
        const auto2 = (out[k].autoRev ?? 0) >= AUTO_REV ? auto : deriveFromContract(ct, ctx, rulesFor(fy0), true);
        out[k] = { ...mergeAuto({ ...out[k], contractId: ct.id, caseId: ct.caseId }, auto2, rulesFor(fy0)), updatedAt: now };
        updated++;
        continue;
      }
      out.push({ ...auto, id: newId(ct.id), createdAt: now, updatedAt: now });
      added++;
      continue;
    }
    const auto = deriveFromContract(ct, ctx, rulesFor(fy0), (cur.autoRev ?? 0) < AUTO_REV);
    const next = mergeAuto(cur, auto, rulesFor(fy0));
    if (JSON.stringify(next) !== JSON.stringify(cur)) {
      const i = out.findIndex((x) => x.id === cur.id);
      if (i >= 0) out[i] = { ...next, updatedAt: now };
      updated++;
    }
  }
  if (!added && !updated && !removed) return { projects, added, updated, removed };
  return { projects: out, added, updated, removed };
}

/** 自動の値を、手で直していない項目だけに当てる */
export function mergeAuto(cur: MqProject, auto: ReturnType<typeof deriveFromContract>, rules?: AutoRules): MqProject {
  const m = cur.manual ?? {};
  const next: MqProject = { ...cur, v: { ...cur.v } };
  const keep = <K extends keyof MqProject>(k: K & MqField) => {
    if (!m[k]) (next as unknown as Record<string, unknown>)[k] = auto[k as keyof typeof auto];
  };
  keep("name");
  keep("p");
  keep("status");
  keep("area");
  keep("contractDate");
  keep("workType");
  if (!m.month && !m.fy) {
    next.month = auto.month;
    next.fy = auto.fy;
  }
  for (const k of VK) if (!m[k]) next.v[k] = auto.v[k];
  // 売価・工事種別を手で直した場合も、ロイヤリティは直した値で計算する
  if (rules && !m.varRoy) next.v.varRoy = royaltyOf(next.p, next.workType, rules.varRoyRate);
  if (rules && !m.fixRoy) next.v.fixRoy = next.workType && ROYALTY_WORK_TYPES.has(next.workType) ? r1(rules.fixRoy) : 0;
  next.provisional = auto.provisional && !m.sub && !m.paint ? true : undefined;
  if (!next.provisional) delete next.provisional;
  if (next.area === undefined) delete next.area;
  return next;
}

/** 手入力した項目を記録して値を更新する */
export function editProject(cur: MqProject, patch: Partial<Omit<MqProject, "v">> & { v?: Partial<VBreak> }, now: string): MqProject {
  const next: MqProject = { ...cur, ...patch, v: { ...cur.v, ...(patch.v ?? {}) }, updatedAt: now };
  if (cur.contractId || cur.caseId) {
    const manual = { ...(cur.manual ?? {}) };
    for (const k of Object.keys(patch) as (keyof typeof patch)[]) {
      if (k === "v") continue;
      if (k === "memo") continue;
      if (JSON.stringify(patch[k]) !== JSON.stringify(cur[k as keyof MqProject])) manual[k as MqField] = true;
    }
    for (const k of Object.keys(patch.v ?? {}) as VKey[]) if (patch.v![k] !== cur.v[k]) manual[k] = true;
    next.manual = manual;
    if (manual.sub || manual.paint) delete next.provisional;
  }
  return next;
}

// ───────── 前期実績を作る ─────────

export function toPrev(c: Computed): PrevPeriod {
  return { pq: r1(c.totalPQ), vq: r1(c.totalVQ), mq: r1(c.totalMQ), f: r1(c.totalF), g: r1(c.totalG), q: c.totalQ, avgP: r1(c.avgP) };
}

/** 販促計画を F3（広告費）に反映した月別固定費を返す */
export function applyPromoToF3(mf: Record<number, FixedCosts>, promo: PromoPlan): Record<number, FixedCosts> {
  const next: Record<number, FixedCosts> = {};
  for (let i = 0; i < 12; i++) {
    const base = structuredClone(mf[i] ?? defaultFixedCosts());
    const item = promo.monthly[i] ?? defaultPromoItem();
    for (const c of PROMO_CATS) if (c.f3) (base.f3 as unknown as Record<string, number>)[c.f3] = item[c.key] ?? 0;
    next[i] = base;
  }
  return next;
}

// ───────── 手入力（まとめて貼り付け） ─────────

export type MqDraft = Omit<MqProject, "id" | "createdAt" | "updatedAt">;

/** 手入力の新しい案件（システムの見積・契約と関係ないもの） */
export function blankDraft(fy: number, month: number, rules: AutoRules): MqDraft {
  return { fy, name: "", month, p: 0, v: { ...newV(), fixRoy: rules.fixRoy }, status: "完了" };
}

/** 売価・工事種別から自動で決まる原価（手数料・ロイヤリティ） */
export function autoCosts(p: number, wt: WorkType | undefined, rules: AutoRules): Pick<VBreak, "fee" | "varRoy" | "fixRoy"> {
  return { fee: r1((p * rules.feeRate) / 100), varRoy: royaltyOf(p, wt, rules.varRoyRate), fixRoy: rules.fixRoy };
}

const BULK_COLS: { key: string; labels: RegExp }[] = [
  { key: "month", labels: /計上|月|完工/ },
  { key: "name", labels: /案件|お客様|顧客|名/ },
  { key: "p", labels: /売上|売価|金額|P/ },
  { key: "scaffold", labels: /足場/ },
  { key: "paint", labels: /塗装/ },
  { key: "sub", labels: /外注/ },
  { key: "material", labels: /材料/ },
  { key: "other", labels: /その他|諸経費|経費/ },
  { key: "workType", labels: /種別|工事内容|工種/ },
  { key: "area", labels: /エリア|地域|住所|市町村/ },
  { key: "status", labels: /状況|ステータス/ },
];
export const BULK_HEADER = "計上月\t案件名\t売上(万円・税抜)\t足場代\t塗装工事\tその他外注\t材料代\tその他\t工事種別\tエリア・住所\t状況";

const num = (s: string | undefined) => {
  if (!s) return 0;
  const t = s.replace(/[,，円¥￥\s]/g, "").replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const man = t.endsWith("万");
  const n = Number(man ? t.slice(0, -1) : t);
  if (!Number.isFinite(n)) return NaN;
  // 1万円単位で入れていなければ（例 1650000）、万円に直す
  return r1(!man && Math.abs(n) >= 10000 ? n / 10000 : n);
};

/** 「2027-03」「3月」「3」などを期・月に。分からなければ null */
function parseMonth(s: string, fy: number): { fy: number; month: number } | null {
  const t = s.trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const ym = t.match(/^(\d{4})[-/年.](\d{1,2})/);
  if (ym) {
    const iso = `${ym[1]}-${ym[2].padStart(2, "0")}`;
    return { fy: fyOf(iso), month: monthIndexOf(iso) };
  }
  const m = t.match(/^(\d{1,2})月?$/);
  if (m) {
    const mm = Number(m[1]);
    if (mm >= 1 && mm <= 12) return { fy, month: mm === 12 ? 0 : mm };
  }
  return null;
}

/**
 * Excel・スプレッドシートからコピーした表（タブ区切り）や、カンマ区切りを読み取る。
 * 1行目が見出しなら列を見出しで判断し、無ければ BULK_HEADER の並びとみなす。
 */
export function parseMqBulk(text: string, fy: number, rules: AutoRules): { rows: MqDraft[]; errors: string[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { rows: [], errors: [] };
  const split = (l: string) => (l.includes("\t") ? l.split("\t") : l.split(/[,，]/)).map((x) => x.trim());
  let order = BULK_COLS.map((c) => c.key);
  const head = split(lines[0]);
  const isHead = head.some((h) => /案件|売上|計上|お客様/.test(h)) && !head.some((h) => parseMonth(h, fy));
  if (isHead) {
    const used = new Set<string>();
    order = head.map((h) => {
      const c = BULK_COLS.find((x) => !used.has(x.key) && x.labels.test(h));
      if (c) used.add(c.key);
      return c?.key ?? "";
    });
  }
  const rows: MqDraft[] = [];
  const errors: string[] = [];
  lines.slice(isHead ? 1 : 0).forEach((l, i) => {
    const cells = split(l);
    const get = (k: string) => {
      const j = order.indexOf(k);
      return j >= 0 ? cells[j] : undefined;
    };
    const lineNo = i + (isHead ? 2 : 1);
    const name = get("name") ?? "";
    const when = parseMonth(get("month") ?? "", fy);
    const p = num(get("p"));
    if (!name) return void errors.push(`${lineNo}行目：案件名がありません`);
    if (!when) return void errors.push(`${lineNo}行目：計上月が読めません（例 2027-03 / 3月）`);
    if (Number.isNaN(p)) return void errors.push(`${lineNo}行目：売上が数字ではありません`);
    const wtRaw = get("workType") ?? "";
    const workType = (WORK_TYPES as readonly string[]).includes(wtRaw) ? (wtRaw as WorkType) : wtRaw ? workTypeOf(undefined, wtRaw) : undefined;
    const areaRaw = get("area") ?? "";
    const area = YAMANASHI.find((a) => a.id === areaRaw || a.name === areaRaw)?.id ?? areaFromAddress(areaRaw);
    const stRaw = get("status") ?? "";
    const status = (MQ_STATUSES as readonly string[]).includes(stRaw) ? (stRaw as MqStatus) : "完了";
    const v = newV();
    for (const k of ["scaffold", "paint", "sub", "material", "other"] as const) {
      const n = num(get(k));
      v[k] = Number.isNaN(n) ? 0 : n;
    }
    Object.assign(v, autoCosts(p, workType, rules));
    rows.push({ fy: when.fy, month: when.month, name, p, v, status, workType, area });
  });
  return { rows, errors };
}
