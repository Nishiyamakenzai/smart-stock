/**
 * 見積の工事の行（屋根塗装・付帯部など）の説明に書いてある塗料から、塗料代を出す。
 * 取り込んだ見積は、外壁の塗料は「◯缶」の行で載るが、屋根・付帯部（破風・樋・水切り・シャッターボックス・軒天など）の
 * 塗料と錆止めは「アステックペイント：○○ 2回塗り」「錆止め塗装一回」と説明にしか書いていないことが多い。
 * → 面積（m・枚は目安の幅・面積で㎡に直す）× 塗布量 × 回数 で必要な量を出し、缶数を切り上げて仕入値をかける。
 */
import type { EstimateLine, Paint } from "./types";
import { glossOfText, looksPaint, productBase, type ApRow } from "./cost-auto";
import { normalizeJa } from "./suborder";

export interface PaintUseItem {
  /** 塗料の名前（画面に出す） */
  label: string;
  /** 使う行（例：破風板・鼻隠し塗装 64.43m） */
  lines: string[];
  /** 塗る面積の合計（㎡） */
  area: number;
  /** 必要な量（kg） */
  kg: number;
  cans: number;
  canKg: number;
  pricePerCan: number;
  cost: number;
  source: string;
}
export interface PaintUse {
  items: PaintUseItem[];
  total: number;
  /** 塗料は書いてあるが、仕入値・量が分からないもの */
  missing: string[];
}

/** 1回あたりの塗布量（kg/㎡）。塗料マスターに無い塗料の目安 */
export const DEFAULT_PER_COAT = 0.12;

/** m の行を㎡に直す目安の幅（m） */
const WIDTH: [RegExp, number][] = [
  [/破風|鼻隠/, 0.3],
  [/樋/, 0.3],
  [/水切/, 0.15],
  [/幕板|帯板|胴差/, 0.25],
  [/笠木/, 0.3],
  [/霧除|庇/, 0.6],
  [/配管|ダクト|パイプ/, 0.3],
  [/見切/, 0.1],
];
/** 枚・箇所の行の1つあたりの面積の目安（㎡） */
const PIECE: [RegExp, number][] = [
  [/雨戸/, 1.8],
  [/戸袋/, 1.5],
  [/シャッターボックス|シャッターBOX/i, 0.8],
  [/シャッター/, 3],
  [/換気フード|フード|換気口/, 0.3],
  [/庇/, 1.0],
];

const AREA_UNITS = /^(㎡|m2|m²|平米)$/i;
const LEN_UNITS = /^(m|ｍ|M|メートル)$/;
const PIECE_UNITS = /^(枚|箇所|ヶ所|カ所|か所|本|台|個|基|面)$/;

/** 行の塗る面積（㎡）。分からなければ null */
export function lineArea(l: Pick<EstimateLine, "name" | "qty" | "unit">): { area: number; note: string } | null {
  const q = l.qty ?? 0;
  if (!(q > 0)) return null;
  const u = normalizeJa(l.unit ?? "");
  const n = normalizeJa(l.name);
  if (AREA_UNITS.test(u)) return { area: q, note: `${q}㎡` };
  if (LEN_UNITS.test(u)) {
    const w = WIDTH.find(([re]) => re.test(n))?.[1] ?? 0.2;
    return { area: Math.round(q * w * 100) / 100, note: `${q}m×幅${w}m` };
  }
  if (PIECE_UNITS.test(u)) {
    const a = PIECE.find(([re]) => re.test(n))?.[1] ?? 1;
    return { area: Math.round(q * a * 100) / 100, note: `${q}${u}×${a}㎡` };
  }
  return null;
}

const KANJI_NUM: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5 };
const num = (s: string) => KANJI_NUM[s] ?? Number(s);
const BRAND = /^.*?(アステックペイント|アステック)\s*[:：]?\s*/;
const RUST = /(錆止め?|さび止め?|サビ止め?|防錆)/;

/** 説明の1行から「塗料名 ◯回塗り」を取り出す */
export function coatPhrases(text: string): { name: string; coats: number; branded: boolean }[] {
  const out: { name: string; coats: number; branded: boolean }[] = [];
  for (const raw of text.split("\n")) {
    const t = normalizeJa(raw);
    const re = /(.*?)\s*([0-9]|[一二三四五])\s*回\s*塗/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      const before = m[1];
      const branded = BRAND.test(before);
      const name = before.replace(BRAND, "").replace(/^[\s:：・\-]+|[\s:：・\-]+$/g, "").trim();
      if (name && !RUST.test(name)) out.push({ name, coats: num(m[2]), branded });
    }
  }
  return out;
}

/** 錆止めの回数（書いてなければ0） */
export function rustCoats(text: string): number {
  const t = normalizeJa(text);
  const m = t.match(/(?:錆止め?|さび止め?|サビ止め?|防錆)[^\n]*?([0-9]|[一二三四五])\s*回/);
  if (m) return num(m[1]);
  return RUST.test(t) && /塗/.test(t) ? 1 : 0;
}

type Offer = { kg: number; price: number; source: string };
const kgOfSize = (size: string) => (/kg/i.test(size) ? parseFloat(size.normalize("NFKC")) : NaN);

/** 塗料の名前に合う 塗料マスター／AP ONLINE の荷姿と仕入値 */
function findPaint(name: string, paints: Paint[], rows: ApRow[]): { label: string; perCoat: number; loss: number; offers: Offer[] } | null {
  const b = productBase(name);
  if (b.length < 3) return null;
  const like = (x: string) => {
    const y = productBase(x);
    return y === b || (y.length >= 4 && b.length >= 4 && (b.includes(y) || y.includes(b)));
  };
  const g = glossOfText(name);
  const master = paints.filter((p) => p.active !== false && like(p.name)).sort((x, y) => Number(productBase(y.name) === b) - Number(productBase(x.name) === b) || Number(!!g && glossOfText(y.name) === g) - Number(!!g && glossOfText(x.name) === g))[0];
  const named = rows.filter((r) => like(r[0]));
  const exact = named.filter((r) => productBase(r[0]) === b);
  const pool = (exact.length ? exact : named).filter((r) => !g || r[3] === g || r[3] === "");
  const offers: Offer[] = [];
  if (master && master.costPerCan > 0 && master.canKg > 0) offers.push({ kg: master.canKg, price: master.costPerCan, source: "塗料マスター" });
  for (const r of pool) {
    const kg = kgOfSize(r[2]);
    if (kg > 0 && r[4] > 0 && !offers.some((o) => o.kg === kg && o.price <= r[4])) offers.push({ kg, price: r[4], source: `AP ONLINE：${r[0]} ${r[2]}${r[3] ? ` ${r[3]}` : ""}` });
  }
  if (!master && !pool.length) return null;
  const perCoat = master && master.coverageMin > 0 ? master.coverageMin / Math.max(1, master.coats || 1) : DEFAULT_PER_COAT;
  return { label: master ? normalizeJa(master.name) : normalizeJa(pool[0][0]), perCoat, loss: master?.lossRate ?? 0, offers };
}

/** 錆止めの塗料：塗料マスター → AP ONLINE の順に「錆止め・防錆」の塗料を探す */
function findRust(paints: Paint[], rows: ApRow[]): { label: string; perCoat: number; loss: number; offers: Offer[] } | null {
  const master = paints.find((p) => p.active !== false && RUST.test(normalizeJa(`${p.name} ${p.description}`)));
  if (master) return findPaint(master.name, paints, rows) ?? { label: normalizeJa(master.name), perCoat: DEFAULT_PER_COAT, loss: 0, offers: [] };
  const row = rows.find((r) => RUST.test(normalizeJa(`${r[0]} ${r[1]}`)));
  return row ? findPaint(row[0], paints, rows) : null;
}

/** いちばん安くなる荷姿で缶数を決める */
function bestCans(kg: number, loss: number, offers: Offer[]) {
  let best: { cans: number; canKg: number; price: number; cost: number; source: string } | null = null;
  for (const o of offers) {
    const cans = Math.ceil((kg * (1 + loss)) / o.kg - 1e-9);
    const cost = cans * o.price;
    if (!best || cost < best.cost) best = { cans, canKg: o.kg, price: o.price, cost, source: o.source };
  }
  return best;
}

/**
 * 工事の行の説明から塗料代を出す。
 * すでに「◯缶」の行がある塗料（外壁の塗料など）は、二重に数えない。
 */
export function paintUseFromLines(lines: EstimateLine[], paints: Paint[], rows: ApRow[] = []): PaintUse {
  const canLines = lines.filter((l) => l.paintId || looksPaint(l));
  const canBases = canLines.flatMap((l) => {
    const p = l.paintId ? paints.find((x) => x.id === l.paintId) : undefined;
    return [productBase(l.name), p ? productBase(p.name) : ""].filter((x) => x.length >= 3);
  });
  const already = (label: string) => {
    const b = productBase(label);
    return canBases.some((c) => c === b || (c.length >= 4 && b.length >= 4 && (c.includes(b) || b.includes(c))));
  };
  const acc = new Map<string, { info: NonNullable<ReturnType<typeof findPaint>>; kg: number; area: number; lines: string[] }>();
  const missing = new Set<string>();
  const add = (key: string, info: NonNullable<ReturnType<typeof findPaint>>, area: number, coats: number, lineLabel: string) => {
    const a = acc.get(key) ?? { info, kg: 0, area: 0, lines: [] };
    a.kg += area * info.perCoat * coats;
    a.area += area;
    if (!a.lines.includes(lineLabel)) a.lines.push(lineLabel);
    acc.set(key, a);
  };
  for (const l of lines) {
    if (l.paintId || looksPaint(l)) continue;
    if (/足場|仮設|養生シート|飛散防止/.test(l.name)) continue;
    const text = [l.name, ...(l.spec ?? [])].join("\n");
    const phrases = coatPhrases(text);
    const rust = rustCoats(text);
    if (!phrases.length && !rust) continue;
    const ar = lineArea(l);
    const lineLabel = ar ? `${normalizeJa(l.name)}（${ar.note}）` : normalizeJa(l.name);
    for (const ph of phrases) {
      const info = findPaint(ph.name, paints, rows);
      if (!info) {
        if (ph.branded) missing.add(`${ph.name}（${normalizeJa(l.name)}）：仕入値が分かりません`);
        continue;
      }
      if (already(info.label) || already(ph.name)) continue;
      if (!ar) {
        missing.add(`${info.label}（${normalizeJa(l.name)}）：数量が「${l.unit}」のため量が分かりません`);
        continue;
      }
      add(`p:${productBase(info.label)}`, info, ar.area, ph.coats, lineLabel);
    }
    if (rust) {
      const info = findRust(paints, rows);
      if (!info) {
        missing.add("錆止め塗料：塗料マスターに錆止めの塗料（仕入値つき）を登録してください");
        continue;
      }
      if (!ar) {
        missing.add(`${info.label}（${normalizeJa(l.name)}）：数量が「${l.unit}」のため量が分かりません`);
        continue;
      }
      add(`r:${productBase(info.label)}`, info, ar.area, rust, lineLabel);
    }
  }
  const items: PaintUseItem[] = [];
  for (const a of acc.values()) {
    const kg = Math.round(a.kg * 100) / 100;
    const best = bestCans(kg, a.info.loss, a.info.offers);
    if (!best) {
      missing.add(`${a.info.label}：仕入値が分かりません（塗料マスターに仕入値を入れてください）`);
      continue;
    }
    items.push({ label: a.info.label, lines: a.lines, area: Math.round(a.area * 100) / 100, kg, cans: best.cans, canKg: best.canKg, pricePerCan: best.price, cost: best.cost, source: best.source });
  }
  return { items, total: items.reduce((n, i) => n + i.cost, 0), missing: [...missing] };
}
