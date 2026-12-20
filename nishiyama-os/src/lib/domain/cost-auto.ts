/**
 * 見積の原価を自動で入れる（あとから1行ずつ簡単に直せる前提の「たたき台」）。
 * - 塗料：塗料マスターの仕入原価（AP ONLINEの価格を参考）。缶数は半端でも切り上げて計算（estimate-calc の lineCost）
 * - 塗装などの工事：外注費（協力業者の単価表）から
 * - いえかるて：一式 6,500円
 * - 足場：㎡あたり 550円（養生シート・階段は込み）
 * 決め方が分からない行は「原価の漏れ」として知らせる。
 * 実在の価格はプログラムに入れない（AP ONLINEの価格は本番の設定から塗料マスターへ入れる）。
 */
import type { EstimateLine, EstimatePlan, Paint, Subcontractor } from "./types";
import { coatsOf, normalizeJa, vendorAlwaysTotal, vendorUnitCost } from "./suborder";

export interface CostDefaults {
  /** いえかるて 一式の原価 */
  iekarte: number;
  /** 足場 ㎡あたりの原価（階段・シート込み） */
  scaffoldPerM2: number;
}
export const COST_DEFAULTS: CostDefaults = { iekarte: 6500, scaffoldPerM2: 550 };

export interface CostSuggestion {
  lineId: string;
  name: string;
  unitCost: number | null;
  /** どこから決めたか（画面に出す） */
  source: string;
}

export function suggestLineCost(line: EstimateLine, ctx: { paints: Paint[]; vendor?: Subcontractor; defaults?: CostDefaults }): CostSuggestion {
  const d = ctx.defaults ?? COST_DEFAULTS;
  const n = normalizeJa(line.name);
  const all = normalizeJa(`${line.category} ${line.name}`);
  const out = (unitCost: number | null, source: string): CostSuggestion => ({ lineId: line.id, name: n, unitCost, source });
  const q = line.qty ?? 0;
  if (/値引|出精|端数調整/.test(n) || (line.unitPrice ?? 0) <= 0) return out(0, "金額0・値引のため原価なし");
  if (/いえかるて/i.test(n)) return out(q > 0 ? Math.round((d.iekarte / q) * 100) / 100 : d.iekarte, `いえかるて 一式${d.iekarte.toLocaleString()}円`);
  if (/足場|仮設/.test(all) || /養生シート|飛散防止|メッシュシート|昇降階段/.test(n)) {
    if (/養生シート|飛散防止|メッシュ|ネット|階段/.test(n)) return out(0, "足場代に込み");
    if (/足場/.test(n) && ["㎡", "m2", "平米"].includes(normalizeJa(line.unit))) return out(d.scaffoldPerM2, `足場 ㎡${d.scaffoldPerM2}円（階段・シート込み）`);
  }
  const paint = line.paintId ? ctx.paints.find((p) => p.id === line.paintId) : undefined;
  if (paint || line.unit === "缶") {
    if (paint && paint.costPerCan > 0) return out(paint.costPerCan, "塗料の仕入原価（AP ONLINE参考）・缶数は切り上げ");
    return out(null, "塗料の仕入原価が塗料マスターにありません");
  }
  if (/光触媒/.test(n)) return out(null, "自社施工（材料代などの原価を入れてください）");
  if (line.category === "諸経費" && /諸経費|管理費/.test(n) && ctx.vendor) {
    const t = vendorAlwaysTotal(ctx.vendor);
    if (t > 0) return out(q > 0 ? Math.round((t / q) * 100) / 100 : t, `外注の諸経費（${ctx.vendor.name}）`);
  }
  if (ctx.vendor) {
    const coats = { wall: coatsOf(line) as 2 | 3 | 4, roof: coatsOf(line) as 2 | 3 | 4 };
    const v = vendorUnitCost(ctx.vendor, line, coats);
    if (v) return out(v.unitCost, `外注費（${ctx.vendor.name}：${v.item}）`);
  }
  return out(null, "原価の決め方が分かりません");
}

/** プランの全行の原価案。現在の原価が空の行、または前回自動で入れた行が対象（overwrite なら全部） */
export function planCostSuggestions(plan: EstimatePlan, ctx: Parameters<typeof suggestLineCost>[1]) {
  return plan.lines.map((l) => ({ line: l, s: suggestLineCost(l, ctx) }));
}

/** 原価が入っていない（漏れている）行 */
export function missingCostLines(plan: EstimatePlan): EstimateLine[] {
  return plan.lines.filter((l) => (l.unitPrice ?? 0) > 0 && l.qty !== null && l.costUnitPrice === null);
}

/** 塗料マスターの商品名を AP ONLINE の価格表と突き合わせる（1缶あたり税抜） */
export type ApRow = [name: string, category: string, size: string, gloss: string, price: number];
const base = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/アステックペイント|アステック/g, "")
    .replace(/[(（][^)）]*[)）]/g, "")
    .replace(/[\s・]/g, "")
    .toLowerCase();
const glossOf = (s: string) => {
  const t = s.normalize("NFKC");
  if (/艶有|艶あり/.test(t)) return "艶有";
  if (/3分艶|三分艶/.test(t)) return "3分艶";
  if (/5分艶|五分艶/.test(t)) return "5分艶";
  if (/7分艶|七分艶/.test(t)) return "7分艶";
  if (/艶消/.test(t)) return "艶消";
  return "";
};
export function apCostFor(p: Pick<Paint, "name" | "canKg">, rows: ApRow[]): { price: number; label: string } | undefined {
  const b = base(p.name);
  if (b.length < 3) return;
  const g = glossOf(p.name);
  const kgOf = (r: ApRow) => (/kg/i.test(r[2]) ? parseFloat(r[2].normalize("NFKC")) : NaN);
  const pick = (cands: ApRow[]) => {
    const named = cands.filter((r) => base(r[0]) === b);
    return named.length ? named : cands.filter((r) => base(r[0]).length >= 4 && (b.includes(base(r[0])) || base(r[0]).includes(b))).sort((x, y) => Math.abs(base(x[0]).length - b.length) - Math.abs(base(y[0]).length - b.length));
  };
  let pool = pick(rows.filter((r) => Math.abs(kgOf(r) - p.canKg) < 0.01));
  // 荷姿の数字が少し違う（例：マスターは15kg、実際は16kgセット）ときは、同じ商品のいちばん近い荷姿（±20%）で
  if (!pool.length) {
    const near = pick(rows.filter((r) => Math.abs(kgOf(r) - p.canKg) / p.canKg <= 0.2));
    const best = near.sort((x, y) => Math.abs(kgOf(x) - p.canKg) - Math.abs(kgOf(y) - p.canKg))[0];
    pool = best ? near.filter((r) => kgOf(r) === kgOf(best)) : [];
  }
  if (!pool.length) return;
  const top = pool.filter((r) => base(r[0]) === base(pool[0][0]));
  const hit = top.find((r) => r[3] === g) ?? top.find((r) => r[3] === "") ?? (g ? undefined : (top.find((r) => r[3] === "艶有") ?? top[0]));
  if (!hit) return;
  return { price: hit[4], label: `${hit[0]} ${hit[2]}${hit[3] ? ` ${hit[3]}` : ""}` };
}
