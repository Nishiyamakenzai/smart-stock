/**
 * 営業・経営の計算ロジック（AIを使わない確定的な計算）
 * - 契約金額と入金予定の分割
 * - 追客（フォロー）状況の判定
 * - 社長ダッシュボードの集計
 */
import { roundBy } from "./estimate-calc";
import type { Case, ContactLog, Contract, EstimatePlan, EstimateSettings, Goals, InquirySource, MaterialRequirement, Paint, PaymentTerm } from "./types";
import { computePlanTotals } from "./estimate-calc";

export const DEFAULT_GOALS: Goals = {
  monthlyContract: 12_000_000,
  monthlyContractCount: 6,
  monthlyInquiry: 20,
  marginTarget: 0.35,
  followUpDays: 7,
};

// ───────── 契約・入金 ─────────

export const DEFAULT_PAYMENT_PATTERNS: Record<string, { label: string; rate: number }[]> = {
  /** 空＝標準ルール（50万円以上・着工1か月以上先なら着手金30%） */
  "標準（着手金ルール）": [],
  一括: [{ label: "完工時 一括", rate: 1 }],
  "2回（着手金30%）": [
    { label: "着手金", rate: 0.3 },
    { label: "完工金", rate: 0.7 },
  ],
  "3回（3:3:4）": [
    { label: "着手金", rate: 0.3 },
    { label: "中間金", rate: 0.3 },
    { label: "完工金", rate: 0.4 },
  ],
};

/**
 * 支払回数の分割。各回は1,000円未満切捨て、端数は最終回にまとめる。
 * 合計は必ず契約金額（税込）と一致する。
 */
export function splitPayments(total: number, terms: { label: string; rate: number }[]): Omit<PaymentTerm, "id">[] {
  if (!terms.length) return [];
  const out: Omit<PaymentTerm, "id">[] = [];
  let allocated = 0;
  terms.forEach((t, i) => {
    const last = i === terms.length - 1;
    const amount = last ? total - allocated : Math.floor((total * t.rate) / 1000) * 1000;
    allocated += amount;
    out.push({ label: t.label, rate: t.rate, amount });
  });
  return out;
}

/** 契約金額（見積の金額から、契約時の値引きを引いたもの） */
export function contractFigures(plan: EstimatePlan, settings: EstimateSettings) {
  const t = computePlanTotals(plan, settings);
  const fixed = plan.contractTotal && plan.contractTotal > 0 ? Math.round(plan.contractTotal) : 0;
  // 税込で手で決めた金額：税抜は割り戻し（端数は税抜側を切り捨て）、差は「調整」（＋にも－にもなる）
  const fixedSub = fixed ? Math.round(fixed / (1 + settings.taxRate)) : 0;
  const cd = fixed ? t.net - fixedSub : Math.max(0, Math.min(t.net, Math.round(plan.contractDiscount ?? 0)));
  const subtotal = t.net - cd;
  const tax = fixed ? fixed - fixedSub : cd ? roundBy(subtotal * settings.taxRate, settings.taxRounding) : t.tax;
  const cost = t.costKnown ? t.cost : null;
  const profit = subtotal - t.cost;
  return {
    subtotal,
    tax,
    total: subtotal + tax,
    cost,
    /** 原価が全部入っていなくても、入っている分の原価（粗利の目安） */
    costPartial: t.cost,
    costKnown: t.costKnown,
    estimateNet: t.net,
    estimateTotal: t.total,
    contractDiscount: cd,
    profit,
    unresolved: t.unresolved.length,
    unconfirmed: t.unconfirmed.length,
    margin: subtotal > 0 ? profit / subtotal : null,
  };
}

/** 契約金額（税込）を指定したときの、契約時の値引き（税抜）。端数は値引きを多めに */
export function discountForTotal(plan: EstimatePlan, settings: EstimateSettings, targetTotal: number): number {
  const t = computePlanTotals(plan, settings);
  const net = Math.floor(targetTotal / (1 + settings.taxRate));
  // 税の端数で目標を超えないように、1円ずつ確かめる
  for (let n = net + 2; n >= net - 2; n--) {
    const tax = roundBy(n * settings.taxRate, settings.taxRounding);
    if (n + tax <= targetTotal) return Math.max(0, t.net - n);
  }
  return Math.max(0, t.net - net);
}

export function paidTotal(c: Contract): number {
  return c.payments.reduce((s, p) => s + (p.paidAt ? (p.paidAmount ?? p.amount) : 0), 0);
}

/** 契約した見積プランから、塗料の発注数量を算出（ロス率込み・切上げ） */
export function materialsFromPlan(plan: EstimatePlan, paints: Paint[], stock?: Record<string, number>): MaterialRequirement[] {
  const byId = new Map(paints.map((p) => [p.id, p]));
  const merged = new Map<string, MaterialRequirement>();
  for (const l of plan.lines) {
    if (!l.paintId || l.qty === null || l.unit !== "缶") continue;
    const p = byId.get(l.paintId);
    if (!p) continue;
    const prev = merged.get(p.id);
    const theoretical = (prev?.theoreticalCans ?? 0) + l.qty;
    const area = (prev?.area ?? 0) + Math.round(((l.qty * p.canKg) / p.coverageMin) * 100) / 100;
    const orderCans = Math.ceil(theoretical * (1 + p.lossRate) - 1e-9);
    const stockCans = stock?.[p.id];
    merged.set(p.id, {
      paintId: p.id,
      paintName: `${p.maker} ${p.name}`,
      area,
      coverage: p.coverageMin,
      theoreticalCans: Math.round(theoretical * 100) / 100,
      lossRate: p.lossRate,
      orderCans,
      stockCans,
      shortageCans: stockCans === undefined ? undefined : Math.max(0, orderCans - stockCans),
    });
  }
  return [...merged.values()];
}

// ───────── 追客 ─────────

export const FOLLOW_STATUSES: Case["status"][] = ["問合せ", "現地調査", "診断書作成", "見積作成", "提出済", "商談中"];

export interface FollowState {
  lastContactAt?: string;
  daysSinceContact: number | null;
  overdue: boolean; // 次回予定日を過ぎている、または一定日数連絡なし
  reason?: string;
}

function daysBetween(fromIso: string, today: string): number {
  const a = new Date(fromIso.slice(0, 10) + "T00:00:00").getTime();
  const b = new Date(today + "T00:00:00").getTime();
  return Math.round((b - a) / 86400000);
}

export function followState(c: Case, logs: ContactLog[], today: string, goals: Goals): FollowState {
  const mine = logs.filter((l) => l.caseId === c.id).sort((a, b) => b.at.localeCompare(a.at));
  const last = mine[0]?.at ?? c.inquiryDate;
  const days = last ? daysBetween(last, today) : null;
  if (!FOLLOW_STATUSES.includes(c.status)) return { lastContactAt: mine[0]?.at, daysSinceContact: days, overdue: false };
  if (c.nextActionDate && c.nextActionDate <= today) {
    return { lastContactAt: mine[0]?.at, daysSinceContact: days, overdue: true, reason: c.nextActionDate === today ? "今日が予定日" : `予定日を${daysBetween(c.nextActionDate, today)}日超過` };
  }
  if (!c.nextActionDate && days !== null && days >= goals.followUpDays) {
    return { lastContactAt: mine[0]?.at, daysSinceContact: days, overdue: true, reason: `${days}日連絡なし` };
  }
  return { lastContactAt: mine[0]?.at, daysSinceContact: days, overdue: false };
}

// ───────── 社長ダッシュボード ─────────

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function lastMonths(today: string, n: number): string[] {
  const [y, m] = today.split("-").map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export interface MonthStat {
  month: string;
  inquiries: number;
  contracts: number;
  contractAmount: number; // 税込
  profit: number; // 税抜売上 − 原価（原価不明の契約は除外）
  net: number;
}

/** 有効な契約（取消・下書きを除く） */
export function liveContracts(contracts: Contract[]): Contract[] {
  return contracts.filter((c) => c.status === "締結済" || c.status === "承認待ち");
}

export function monthlyStats(cases: Case[], contracts: Contract[], months: string[]): MonthStat[] {
  const live = liveContracts(contracts);
  return months.map((m) => {
    const cs = live.filter((c) => monthKey(c.contractDate) === m);
    return {
      month: m,
      inquiries: cases.filter((c) => c.inquiryDate && monthKey(c.inquiryDate) === m).length,
      contracts: cs.length,
      contractAmount: cs.reduce((s, c) => s + c.total, 0),
      net: cs.reduce((s, c) => s + c.subtotal, 0),
      profit: cs.reduce((s, c) => s + (c.cost === null ? 0 : c.subtotal - c.cost), 0),
    };
  });
}

export interface FunnelStep {
  label: string;
  count: number;
}

const ORDER: Case["status"][] = ["問合せ", "現地調査", "診断書作成", "見積作成", "提出済", "商談中", "契約", "施工中", "完工"];
function reached(c: Case, s: Case["status"]): boolean {
  if (c.status === "失注") {
    // 失注案件は「どこまで進んだか」が不明なため、見積提出まで到達したとみなす（失注理由で上書き可能）
    return ORDER.indexOf(s) <= ORDER.indexOf("提出済");
  }
  return ORDER.indexOf(c.status) >= ORDER.indexOf(s);
}

export function funnel(cases: Case[]): FunnelStep[] {
  return [
    { label: "問合せ", count: cases.length },
    { label: "現地調査", count: cases.filter((c) => reached(c, "現地調査")).length },
    { label: "見積提出", count: cases.filter((c) => reached(c, "提出済")).length },
    { label: "契約", count: cases.filter((c) => reached(c, "契約")).length },
  ];
}

export interface SourceStat {
  source: InquirySource | "未設定";
  inquiries: number;
  contracts: number;
  amount: number;
  rate: number | null;
}

export function sourceStats(cases: Case[], contracts: Contract[]): SourceStat[] {
  const live = liveContracts(contracts);
  const map = new Map<SourceStat["source"], SourceStat>();
  for (const c of cases) {
    const k = c.source ?? "未設定";
    const s = map.get(k) ?? { source: k, inquiries: 0, contracts: 0, amount: 0, rate: null };
    s.inquiries++;
    const ct = live.filter((x) => x.caseId === c.id);
    if (ct.length) {
      s.contracts++;
      s.amount += ct.reduce((a, b) => a + b.total, 0);
    }
    map.set(k, s);
  }
  return [...map.values()].map((s) => ({ ...s, rate: s.inquiries ? s.contracts / s.inquiries : null })).sort((a, b) => b.amount - a.amount || b.inquiries - a.inquiries);
}

/** 今月の着地見込み：契約済 + 見込みA案件の見積額 × 確度 */
export function forecast(contractedThisMonth: number, hotPipeline: { amount: number; heat?: "A" | "B" | "C" }[]): number {
  const w = { A: 0.7, B: 0.3, C: 0.05 } as const;
  return contractedThisMonth + Math.round(hotPipeline.reduce((s, p) => s + p.amount * (p.heat ? w[p.heat] : 0.1), 0));
}

// ───────── 追客メッセージ（テンプレート。AI未接続でも使える） ─────────

export type FollowPurpose = "お礼" | "見積フォロー" | "日程調整" | "季節のご案内" | "契約後のご挨拶";

export function followMessageTemplate(opts: { purpose: FollowPurpose; customerName: string; staffName: string; brandName: string; caseTitle?: string; candidateDates?: string[] }): string {
  const name = opts.customerName.replace(/\s*様$/, "");
  const sign = `\n\n${opts.brandName}\n${opts.staffName}`;
  switch (opts.purpose) {
    case "お礼":
      return `${name}様\n\n先日はお忙しいところ、建物診断のお時間をいただきありがとうございました。\n調査の結果は診断報告書にまとめ、写真付きで分かりやすくご説明いたします。\n気になる点がございましたら、いつでもお気軽にご連絡ください。${sign}`;
    case "見積フォロー":
      return `${name}様\n\nお世話になっております。先日お渡ししたお見積りについて、ご不明な点はございませんでしょうか。\nプランの違いや塗料の耐久性、ご予算に合わせた調整など、遠慮なくご相談ください。\nご家族様にもご説明が必要でしたら、改めてお伺いすることも可能です。${sign}`;
    case "日程調整": {
      const dates = opts.candidateDates?.length ? `\n\n下記の日程はいかがでしょうか。\n${opts.candidateDates.map((d) => `・${d}`).join("\n")}` : "\n\nご都合のよい日時をお知らせください。";
      return `${name}様\n\nお世話になっております。次回のお打ち合わせの日程をご相談させてください。${dates}${sign}`;
    }
    case "季節のご案内":
      return `${name}様\n\nお世話になっております。\n富士北麓は冬の凍害や春先の強風で外装が傷みやすい季節です。気になる箇所があれば、無料で点検に伺います。\nお住まいのことで何かございましたら、お気軽にご連絡ください。${sign}`;
    case "契約後のご挨拶":
      return `${name}様\n\nこの度は${opts.caseTitle ? `「${opts.caseTitle}」を` : ""}ご契約いただき、誠にありがとうございます。\n着工前にはご近所様へのご挨拶と、工程のご説明に伺います。\n工事中も毎日の作業内容をご報告いたしますので、安心してお任せください。${sign}`;
  }
}

/** 契約金額が変わったとき、まだ入金のない支払予定を同じ割合で配り直す（端数は最後の回で調整） */
export function rescalePayments(payments: PaymentTerm[], oldTotal: number, newTotal: number): PaymentTerm[] {
  if (oldTotal === newTotal || !payments.length) return payments;
  const paid = payments.filter((p) => p.paidAt).reduce((s, p) => s + (p.paidAmount ?? p.amount), 0);
  const open = payments.filter((p) => !p.paidAt);
  if (!open.length) return payments;
  const base = open.reduce((s, p) => s + p.amount, 0);
  const target = Math.max(0, newTotal - paid);
  let left = target;
  const lastId = open[open.length - 1]!.id;
  return payments.map((p) => {
    if (p.paidAt) return p;
    if (p.id === lastId) return { ...p, amount: left };
    const a = base > 0 ? Math.round((p.amount / base) * target) : 0;
    left -= a;
    return { ...p, amount: a };
  });
}
