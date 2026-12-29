/**
 * 見積の原価を自動で入れる（あとから1行ずつ簡単に直せる前提の「たたき台」）。
 * - 塗料：塗料マスターの仕入原価（AP ONLINEの価格を参考）。缶数は半端でも切り上げて計算（estimate-calc の lineCost）
 * - 塗装などの工事：外注費（協力業者の単価表）から
 * - いえかるて：一式 6,500円
 * - HOME SHIELD：一式（金額は本番の設定から。未設定なら原価の漏れとして知らせる）
 * - 足場：㎡あたり 550円（養生シート・階段は込み）
 * - 光触媒（自社で吹付け）：材料 1現場 15,000円（4L 1ボトルで約3棟）
 * - シール材（弊社支給）：打替・増打の合計m を 80m で1箱（ペール缶）として切り上げ × 1箱の値段。シーリングの行の原価に外注費と合わせて入れる
 * - 外注の諸経費：単価表の諸経費。屋根塗装だけの現場は一式5,000円（標準・変更可）
 * 決め方が分からない行は「原価の漏れ」として知らせる。
 * 実在の価格はプログラムに入れない（AP ONLINEの価格は本番の設定から塗料マスターへ入れる）。
 */
import type { EstimateLine, EstimatePlan, Paint, Subcontractor } from "./types";
import { AMADO_PER_SHEET, WALL_PREP_PER_M2, ROOF_ONLY_OVERHEAD, coatsOf, isRoofOnly, normalizeJa, vendorAlwaysTotal, vendorUnitCost } from "./suborder";

export interface CostDefaults {
  /** いえかるて 一式の原価 */
  iekarte: number;
  /** 足場 ㎡あたりの原価（階段・シート込み） */
  scaffoldPerM2: number;
  /** 光触媒の材料 1現場あたり */
  photocat?: number;
  /** シール材 1箱（ペール缶）の値段 */
  sealBox?: number;
  /** シール材 1箱で打てる長さ（m） */
  sealMPerBox?: number;
  /** 屋根塗装だけの現場の外注諸経費（一式） */
  roofOnlyOverhead?: number;
  /** 雨戸・戸袋の外注単価（1枚あたり） */
  amadoPerSheet?: number;
  /** 外壁下地処理の外注単価（1㎡あたり） */
  wallPrepPerM2?: number;
  /** シール材の商品名（表示用） */
  sealLabel?: string;
  /** HOME SHIELD 一式の原価（0＝未設定） */
  homeShield?: number;
}
export const COST_DEFAULTS: Required<CostDefaults> = { iekarte: 6500, scaffoldPerM2: 550, photocat: 15000, sealBox: 16000, sealMPerBox: 80, roofOnlyOverhead: ROOF_ONLY_OVERHEAD, sealLabel: "", homeShield: 0, amadoPerSheet: AMADO_PER_SHEET, wallPrepPerM2: WALL_PREP_PER_M2 };
export const withDefaults = (d?: CostDefaults): Required<CostDefaults> => ({ ...COST_DEFAULTS, ...(d ?? {}) });

const isSealing = (n: string) => /シーリング|コーキング|ｼｰﾘﾝｸﾞ/.test(n.normalize("NFKC"));
/** シール材：打替・増打の合計m と 必要な箱数（切り上げ） */
export function sealMaterial(lines: Pick<EstimateLine, "name" | "qty" | "unit" | "unitPrice">[], d?: CostDefaults) {
  const c = withDefaults(d);
  const m = lines.filter((l) => isSealing(l.name) && (l.unitPrice ?? 0) > 0 && /^m$|^ｍ$|^M$/.test(l.unit.normalize("NFKC").trim())).reduce((s, l) => s + (l.qty ?? 0), 0);
  const boxes = m > 0 ? Math.ceil(m / c.sealMPerBox - 1e-9) : 0;
  return { m: Math.round(m * 100) / 100, boxes, total: boxes * c.sealBox };
}

export interface CostSuggestion {
  lineId: string;
  name: string;
  unitCost: number | null;
  /** どこから決めたか（画面に出す） */
  source: string;
}

export interface CostContext {
  paints: Paint[];
  vendor?: Subcontractor;
  defaults?: CostDefaults;
  /** プランの全行（シール材の箱数・屋根だけの現場の判定に使う） */
  lines?: EstimateLine[];
  /** シール材を弊社で支給するか（標準：する） */
  sealSupplied?: boolean;
  /** AP ONLINE の価格表（塗料マスターにない塗料の原価に使う） */
  apRows?: ApRow[];
}

/** 塗料の行か（取り込んだ見積は paintId がないので、名前・単位で見る） */
/** 単位が塗料の数え方か（缶・セット・kg。取り込みで「⽸」などの字が来ても同じに見る） */
export const paintUnit = (u: string) => /^(缶|セット|缶セット|kg|ｋｇ|KG|set)$/i.test(normalizeJa(u ?? ""));
export const looksPaint = (line: Pick<EstimateLine, "unit" | "name">) =>
  paintUnit(line.unit) || (/^アステックペイント|^アステック(?!シール)|塗料代|材料費/.test(normalizeJa(line.name)) && !/^(㎡|m2|平米|m|ｍ)$/i.test(normalizeJa(line.unit ?? "")));
/** 荷姿（15kg など）。書いてなければ undefined */
export const kgOfLine = (line: Pick<EstimateLine, "name" | "spec">) => {
  const m = normalizeJa(`${line.name} ${line.spec.join(" ")}`).match(/(\d+(?:\.\d+)?)\s*kg(?!\/)/i);
  return m ? Number(m[1]) : undefined;
};
/** 名前で塗料マスターを探す（取り込んだ見積の塗料の行用） */
export function paintForLine(line: Pick<EstimateLine, "name" | "spec" | "paintId">, paints: Paint[]): Paint | undefined {
  if (line.paintId) return paints.find((p) => p.id === line.paintId);
  const b = base(line.name);
  if (b.length < 3) return;
  const g = glossOf(`${line.name} ${line.spec.join(" ")}`);
  const kg = kgOfLine(line);
  const cands = paints.filter((p) => p.active !== false && (base(p.name) === b || (base(p.name).length >= 4 && (b.includes(base(p.name)) || base(p.name).includes(b)))));
  const score = (p: Paint) => (base(p.name) === b ? 0 : 1) + (g && glossOf(p.name) !== g ? 2 : 0) + (kg && Math.abs(p.canKg - kg) > 0.01 ? 1 : 0);
  return cands.sort((x, y) => score(x) - score(y))[0];
}

export function suggestLineCost(line: EstimateLine, ctx: CostContext): CostSuggestion {
  const d = withDefaults(ctx.defaults);
  const n = normalizeJa(line.name);
  const all = normalizeJa(`${line.category} ${line.name}`);
  const out = (unitCost: number | null, source: string): CostSuggestion => ({ lineId: line.id, name: n, unitCost, source });
  const q = line.qty ?? 0;
  if (/HOME\s*SHIELD|ホーム\s*シールド/i.test(n) && d.homeShield > 0) return out(q > 0 ? Math.round((d.homeShield / q) * 100) / 100 : d.homeShield, `HOME SHIELD 一式${d.homeShield.toLocaleString()}円`);  // サービス（0円）で載せても原価はかかる
  if (/値引|出精|端数調整/.test(n) || (line.unitPrice ?? 0) <= 0) return out(0, "金額0・値引のため原価なし");
  if (/いえかるて/i.test(n)) return out(q > 0 ? Math.round((d.iekarte / q) * 100) / 100 : d.iekarte, `いえかるて 一式${d.iekarte.toLocaleString()}円`);
  if (/足場|仮設/.test(all) || /養生シート|飛散防止|メッシュシート|昇降階段/.test(n)) {
    if (/養生シート|飛散防止|メッシュ|ネット|階段/.test(n)) return out(0, "足場代に込み");
    if (/足場/.test(n) && ["㎡", "m2", "平米"].includes(normalizeJa(line.unit))) return out(d.scaffoldPerM2, `足場 ㎡${d.scaffoldPerM2}円（階段・シート込み）`);
  }
  const paint = line.paintId || looksPaint(line) ? paintForLine(line, ctx.paints) : undefined;
  if (paint || looksPaint(line)) {
    if (paint && paint.costPerCan > 0) {
      // 1缶の大きさが違う（例：見積は16kgセット、マスターは15kg）ときは kg 割りで
      const kg = kgOfLine(line);
      const per = kg && paint.canKg > 0 && Math.abs(kg - paint.canKg) > 0.01 && !/kg/i.test(normalizeJa(line.unit)) ? Math.round((paint.costPerCan / paint.canKg) * kg) : paint.costPerCan;
      return out(/^kg$/i.test(normalizeJa(line.unit)) && paint.canKg > 0 ? Math.round((paint.costPerCan / paint.canKg) * 100) / 100 : per, `塗料の仕入原価（${line.paintId ? "" : "塗料マスターの「" + normalizeJa(paint.name) + "」・"}AP ONLINE参考）・缶数は切り上げ`);
    }
    const kg = kgOfLine(line) ?? (paint?.canKg || undefined);
    if (ctx.apRows?.length && paintUnit(line.unit) && !/kg/i.test(normalizeJa(line.unit))) {
      const hit = apCostFor({ name: line.name, canKg: kg ?? 15 }, ctx.apRows);
      if (hit) return out(hit.price, `塗料の仕入原価（AP ONLINE：${hit.label}）・缶数は切り上げ`);
    }
    return out(null, "塗料の仕入原価が分かりません（塗料マスターに登録するか、原価欄に入れてください）");
  }
  if (/光触媒/.test(n)) return out(q > 0 ? Math.round((d.photocat / q) * 100) / 100 : d.photocat, `光触媒の材料 1現場${d.photocat.toLocaleString()}円（自社で吹付け）`);
  if (line.category === "諸経費" && /諸経費|管理費/.test(n) && ctx.vendor) {
    const roofOnly = isRoofOnly(ctx.lines ?? [line]);
    const t = vendorAlwaysTotal(ctx.vendor, roofOnly, d.roofOnlyOverhead);
    if (t > 0) return out(q > 0 ? Math.round((t / q) * 100) / 100 : t, `外注の諸経費（${ctx.vendor.name}${roofOnly ? "・屋根塗装のみ" : ""} ${t.toLocaleString()}円）`);
  }
  // シーリング：外注費 ＋ シール材（弊社支給。合計mを80mで1箱として切り上げ、m数で按分）
  if (isSealing(n) && ctx.vendor && ctx.sealSupplied !== false) {
    const v = vendorUnitCost(ctx.vendor, line, {});
    const seal = sealMaterial(ctx.lines ?? [line], d);
    if (v && seal.m > 0 && /^m$/i.test(line.unit.normalize("NFKC").trim())) {
      const mat = seal.total / seal.m;
      return out(Math.round((v.unitCost + mat) * 100) / 100, `外注費${v.unitCost}円＋シール材（計${seal.m}m→${seal.boxes}箱×${d.sealBox.toLocaleString()}円をm割り）`);
    }
  }
  if (ctx.vendor) {
    const coats = { wall: coatsOf(line) as 2 | 3 | 4, roof: coatsOf(line) as 2 | 3 | 4 };
    const v = vendorUnitCost(ctx.vendor, line, coats, ctx.lines, { amadoPerSheet: d.amadoPerSheet, wallPrepPerM2: d.wallPrepPerM2 });
    if (v) return out(v.unitCost, `外注費（${ctx.vendor.name}：${v.item}）`);
  }
  return out(null, "原価の決め方が分かりません");
}

/** プランの全行の原価案。現在の原価が空の行、または前回自動で入れた行が対象（overwrite なら全部） */
export function planCostSuggestions(plan: EstimatePlan, ctx: CostContext) {
  return plan.lines.map((l) => ({ line: l, s: suggestLineCost(l, { ...ctx, lines: plan.lines }) }));
}

/** 原価が入っていない（漏れている）行 */
export function missingCostLines(plan: EstimatePlan): EstimateLine[] {
  return plan.lines.filter((l) => (l.unitPrice ?? 0) > 0 && l.qty !== null && l.costUnitPrice === null);
}

/** 塗料マスターの商品名を AP ONLINE の価格表と突き合わせる（1缶あたり税抜） */
export type ApRow = [name: string, category: string, size: string, gloss: string, price: number];
export const productBase = (s: string) => base(s);
const base = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/アステックペイント|アステック/g, "")
    .replace(/[(（][^)）]*[)）]/g, "")
    .replace(/[\s・]/g, "")
    .toLowerCase();
export const glossOfText = (s: string) => glossOf(s);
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
