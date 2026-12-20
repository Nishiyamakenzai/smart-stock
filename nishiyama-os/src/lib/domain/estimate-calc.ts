/**
 * 見積金額計算エンジン
 *
 * 重要：金額計算はAIに任せず、必ずこのモジュール（純粋関数）で行う。
 * - 数量・単価が未確定（null）の行は合計に含めず「未確定項目」として返す
 * - 端数処理・税計算は EstimateSettings で設定可能
 */
import type {
  Discount,
  EstimateLine,
  EstimatePlan,
  EstimateSettings,
  MaterialRequirement,
  Paint,
  RoundingMode,
  WorkCategory,
} from "./types";
import { WORK_CATEGORIES } from "./types";

const EPS = 1e-9;

export function roundBy(value: number, mode: RoundingMode): number {
  switch (mode) {
    case "floor":
      return value >= 0 ? Math.floor(value + EPS) : -Math.floor(-value + EPS);
    case "ceil":
      return value >= 0 ? Math.ceil(value - EPS) : -Math.ceil(-value - EPS);
    default:
      return value >= 0 ? Math.round(value + EPS) : -Math.round(-value + EPS);
  }
}

/** 小数第n位で四捨五入 */
export function roundTo(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f + (value >= 0 ? EPS : -EPS)) / f;
}

export function isLineResolved(line: EstimateLine): boolean {
  return line.qty !== null && line.unitPrice !== null && Number.isFinite(line.qty) && Number.isFinite(line.unitPrice);
}

/** 行金額 = 数量 × 単価（円未満は設定に従い処理） */
export function lineAmount(line: EstimateLine, mode: RoundingMode): number | null {
  if (!isLineResolved(line)) return null;
  // 数量は小数2桁までを想定。浮動小数誤差を避けるため整数化して計算
  const qty100 = Math.round((line.qty as number) * 100);
  return roundBy((qty100 * (line.unitPrice as number)) / 100, mode);
}

/** 原価の数量。塗料（缶）は半端でも丸ごと買うので切り上げ（1.6缶 → 2缶） */
export function costQty(line: Pick<EstimateLine, "qty" | "unit">): number | null {
  if (line.qty === null) return null;
  return line.unit === "缶" ? Math.ceil(line.qty - EPS) : line.qty;
}

export function lineCost(line: EstimateLine, mode: RoundingMode): number | null {
  const q = costQty(line);
  if (q === null || line.costUnitPrice === null) return null;
  const qty100 = Math.round(q * 100);
  return roundBy((qty100 * line.costUnitPrice) / 100, mode);
}

export interface CategoryTotal {
  category: WorkCategory;
  amount: number;
  cost: number;
  lineCount: number;
}

export interface PlanTotals {
  categories: CategoryTotal[];
  gross: number; // 工事金額（値引前・税抜）
  discount: number; // 値引額（正の数）
  net: number; // 工事金額（税抜）
  tax: number;
  total: number; // 税込
  cost: number; // 想定原価
  costKnown: boolean; // すべての確定行に原価があるか
  profit: number; // 想定粗利益（税抜売上 − 原価）
  margin: number | null; // 粗利益率
  unresolved: EstimateLine[]; // 数量または単価が未確定の行
  unconfirmed: EstimateLine[]; // 担当者未確認の行（AI提案など）
  warnings: string[];
}

export function computeDiscount(gross: number, discount: Discount): number {
  if (gross <= 0) return 0;
  if (discount.mode === "amount") return Math.min(Math.max(0, Math.round(discount.amount)), gross);
  if (discount.mode === "roundDown") {
    const unit = Math.max(1, discount.unit);
    return gross - Math.floor(gross / unit) * unit;
  }
  return 0;
}

export function computePlanTotals(plan: EstimatePlan, settings: EstimateSettings): PlanTotals {
  const byCat = new Map<WorkCategory, CategoryTotal>();
  const unresolved: EstimateLine[] = [];
  const unconfirmed: EstimateLine[] = [];
  let gross = 0;
  let cost = 0;
  let costKnown = true;

  for (const line of plan.lines) {
    if (!line.confirmed) unconfirmed.push(line);
    const amt = lineAmount(line, settings.lineRounding);
    if (amt === null) {
      unresolved.push(line);
      continue;
    }
    const c = lineCost(line, settings.lineRounding);
    if (c === null) costKnown = false;
    gross += amt;
    cost += c ?? 0;
    const cur = byCat.get(line.category) ?? { category: line.category, amount: 0, cost: 0, lineCount: 0 };
    cur.amount += amt;
    cur.cost += c ?? 0;
    cur.lineCount += 1;
    byCat.set(line.category, cur);
  }

  const discount = computeDiscount(gross, plan.discount);
  const net = gross - discount;
  const tax = roundBy(net * settings.taxRate, settings.taxRounding);
  const total = net + tax;
  const profit = net - cost;
  const margin = net > 0 ? profit / net : null;

  const warnings: string[] = [];
  if (unresolved.length > 0) warnings.push(`未確定の項目が${unresolved.length}件あります（合計に含まれていません）`);
  if (unconfirmed.length > 0) warnings.push(`担当者未確認の項目が${unconfirmed.length}件あります`);
  if (!costKnown) warnings.push("原価未設定の項目があり、粗利益は参考値です");
  if (margin !== null && margin < settings.marginBlockBelow)
    warnings.push(`粗利益率が${pct(settings.marginBlockBelow)}を下回っています（承認者の確認が必須）`);
  else if (margin !== null && margin < settings.marginWarnBelow)
    warnings.push(`粗利益率が警告ライン${pct(settings.marginWarnBelow)}を下回っています`);
  if (gross > 0 && discount / gross > 0.1) warnings.push(`値引率が${pct(discount / gross)}と大きくなっています`);

  const categories = WORK_CATEGORIES.map((c) => byCat.get(c)).filter((x): x is CategoryTotal => !!x);
  return { categories, gross, discount, net, tax, total, cost, costKnown, profit, margin, unresolved, unconfirmed, warnings };
}

export function pct(v: number, digits = 1): string {
  return `${(v * 100).toFixed(digits)}%`;
}

/**
 * 塗料缶数 = 塗装面積 × 基準塗布量(kg/㎡) ÷ 荷姿(kg/缶)
 * 例: 169.06㎡ × 0.25 ÷ 15kg = 2.82缶
 */
export function paintCans(area: number, coverage: number, canKg: number, decimals = 2): number {
  if (area <= 0 || coverage <= 0 || canKg <= 0) return 0;
  return roundTo((area * coverage) / canKg, decimals);
}

/** 発注用の必要材料（ロス率を加味し切上げ）。将来の自動発注で使用 */
export function materialRequirement(paint: Paint, area: number): MaterialRequirement {
  const theoretical = (area * paint.coverageMin) / paint.canKg;
  return {
    paintId: paint.id,
    paintName: paint.name,
    area,
    coverage: paint.coverageMin,
    theoreticalCans: roundTo(theoretical, 2),
    lossRate: paint.lossRate,
    orderCans: Math.ceil(theoretical * (1 + paint.lossRate) - EPS),
  };
}

/** 元利均等返済の月額（10円未満切捨て） */
export function loanMonthly(principal: number, annualRate: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  const r = annualRate / 12;
  const m = r === 0 ? principal / months : (principal * r) / (1 - Math.pow(1 + r, -months));
  return Math.floor(m / 10) * 10;
}

export function yen(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return n.toLocaleString("ja-JP");
}

export function qtyFmt(n: number | null | undefined): string {
  if (n === null || n === undefined) return "未確定";
  return Number.isInteger(n) ? n.toLocaleString("ja-JP") : n.toLocaleString("ja-JP", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
