/**
 * 外注発注書の自動作成
 *
 * 1. 見積の各行を工種（足場・塗装・シーリング…）に振り分ける。諸経費・保険・値引は自社分、塗料（缶）は支給材料として除く
 * 2. 工種ごとに発注先の協力業者を決める（業者マスターの並び順が上の業者が標準）
 * 3. 業者の「単価表」に沿って見積の行を拾い、発注書の行をつくる
 *    例）外壁と屋根の高圧洗浄 → 「高圧洗浄（屋根/外壁）」260.45㎡ × 50円 にまとめる／付帯部は 1式 50,000円
 * 4. 単価表にない行は、業者の掛け率（販売単価×掛け率）で仮に載せて「要確認」にする
 * 金額はすべてプログラムで計算する。発注の確定には必ず人の承認を通す。
 */
import { nfkcJa } from "../util/ja";
import type { EstimateLine, EstimatePlan, MatchRule, Subcontractor, SubOrder, SubOrderLine, Trade, VendorPriceItem } from "./types";

export function normalizeJa(s: string): string {
  return nfkcJa(s).replace(/[\s　]+/g, " ").trim();
}

const has = (s: string, re: RegExp) => re.test(s);

export type LineClass = { trade: Trade | null; material: boolean; reason: string };

type LineLike = Pick<EstimateLine, "category" | "name" | "spec" | "unit"> & { paintId?: string };

/** 見積の1行を工種に振り分ける（trade=null は自社分で発注しない） */
export function classifyLine(line: LineLike): LineClass {
  const name = normalizeJa(line.name);
  const all = normalizeJa(`${line.category} ${line.name} ${line.spec.join(" ")}`);
  if (has(name, /値引|出精|端数調整/)) return { trade: null, material: false, reason: "値引" };
  if (has(name, /エコキュート|給湯器|電気温水器|IH|太陽光|蓄電池/)) return { trade: "電気・設備", material: false, reason: "設備" };
  if (line.category === "諸経費" || has(name, /諸経費|管理費|運搬|産廃|廃材|いえかるて|保険|瑕疵|保証料|交通費|駐車場代|HOME ?SHI?E?I?LD/i))
    return { trade: null, material: false, reason: "自社経費" };
  if (has(name, /光触媒/)) return { trade: null, material: false, reason: "自社施工（光触媒は完了検査のときに自社で吹付け）" };
  if (line.paintId || line.unit === "缶" || line.unit === "kg" || has(name, /^アステックペイント|塗料代|材料費/))
    return { trade: "塗装", material: true, reason: "材料（自社手配）" };
  if (has(all, /足場|養生シート|飛散防止|メッシュシート|昇降階段|仮設/)) return { trade: "足場", material: false, reason: "仮設" };
  if (has(name, /防水|ウレタン|FRP|トップコート/)) return { trade: "防水", material: false, reason: "防水" };
  if (has(name, /カバー工法|ガルバ|板金|棟包|ルーフィング|葺き|屋根材交換|金属サイディング|胴縁/) && !has(name, /塗装|釘打/)) return { trade: "板金・屋根", material: false, reason: "板金" };
  if (has(name, /雨樋(交換|取替|修理)|樋(交換|取替|修理)/)) return { trade: "雨樋", material: false, reason: "雨樋" };
  if (has(name, /シーリング|コーキング/)) return { trade: "シーリング", material: false, reason: "シーリング" };
  if (has(name, /電気|アンテナ|エアコン|給湯/)) return { trade: "電気・設備", material: false, reason: "設備" };
  return { trade: "塗装", material: false, reason: "塗装" };
}

/** 単価表の拾い方（見積のどの行が当てはまるか） */
export const MATCH_RULES: Record<MatchRule, { label: string; test: (n: string, l: LineLike) => boolean }> = {
  "sealing-replace": { label: "シーリング打替", test: (n) => has(n, /シーリング|コーキング/) && has(n, /打替|打ち替|打換|撤去/) },
  "sealing-overlay": { label: "シーリング増打", test: (n) => has(n, /シーリング|コーキング/) && has(n, /増打|増し打|打増|打ち増/) },
  wash: { label: "高圧洗浄（外壁・屋根）", test: (n) => has(n, /洗浄/) },
  "wall-prep": { label: "外壁 養生・下地処理", test: (n, l) => l.category !== "屋根工事" && ((has(n, /養生/) && !has(n, /シート/)) || has(n, /下地/)) },
  "wall-paint": { label: "外壁 塗装（施工費）", test: (n, l) => !has(n, /基礎/) && ((l.category === "外壁工事" && has(n, /施工費|塗装|塗り|手間/)) || has(n, /外壁.*塗/)) },
  "roof-prep": { label: "屋根 下地処理（ケレン・目荒らし）", test: (n, l) => l.category === "屋根工事" && has(n, /ケレン|目荒|下地/) && !has(n, /洗浄/) },
  "roof-paint": { label: "屋根 塗装（施工費）", test: (n, l) => (l.category === "屋根工事" && has(n, /施工費|塗装|塗り|手間/) && !has(n, /洗浄|ケレン|目荒/)) || has(n, /屋根.*塗/) },
  accessory: {
    label: "付帯部（軒天・樋・破風・水切など）",
    test: (n, l) => !has(n, /基礎|防水|トップコート/) && (l.category === "付帯塗装工事" || has(n, /軒天|樋|破風|鼻隠|水切|シャッター|雨戸|戸袋|庇|幕板|霧除|ダクト|配管|笠木|胴差/)),
  },
  foundation: { label: "基礎塗装", test: (n) => has(n, /基礎/) },
  // 単価表の防水は「普通のベランダのウレタン防水・トップコート」。シート防水などは単価を入れてもらう
  waterproof: { label: "防水", test: (n, l) => !SPECIAL_WATERPROOF.test(n) && (l.category === "防水工事" || has(n, /防水|ウレタン|FRP|トップコート/)) },
  scaffold: { label: "足場", test: (n) => has(n, /足場/) },
  "scaffold-sheet": { label: "養生シート・ネット", test: (n) => has(n, /シート|ネット|メッシュ/) },
  stairs: { label: "昇降階段", test: (n) => has(n, /階段/) },
  always: { label: "毎回載せる（諸経費など）", test: () => false },
  keywords: { label: "言葉で指定", test: () => false },
};

/** 単価表の「ベランダ防水一式」では拾わない防水（単価をその都度入れる） */
export const SPECIAL_WATERPROOF = /シート|塩ビ|ゴム|アスファルト|改修用|脱気|通気緩衝|密着工法/;
/** 普段ない工事・補修が多そうな工事（単価表で拾っても、単価を確認してもらう） */
export const SPECIAL_WORK = /ウッドデッキ|デッキ|木部補修|腐食|張替|張り替|交換|撤去|新設|大規模|補修/;

/** 発注書の品名から拾い方を推定（過去の発注書PDFから単価表をつくるとき） */
export function guessRule(name: string): MatchRule {
  const n = normalizeJa(name);
  if (has(n, /諸経費|管理費/)) return "always";
  if (has(n, /シーリング|コーキング/) && has(n, /増|打増/)) return "sealing-overlay";
  if (has(n, /シーリング|コーキング/)) return "sealing-replace";
  if (has(n, /洗浄/)) return "wash";
  if (has(n, /屋根/) && has(n, /下地|目荒|ケレン/)) return "roof-prep";
  if (has(n, /下地|養生/) && !has(n, /シート/)) return "wall-prep";
  if (has(n, /基礎/)) return "foundation";
  if (has(n, /付帯/)) return "accessory";
  if (has(n, /屋根.*塗|屋根塗装/)) return "roof-paint";
  if (has(n, /外壁.*塗|外壁塗装/)) return "wall-paint";
  if (has(n, /防水/)) return "waterproof";
  if (has(n, /階段/)) return "stairs";
  if (has(n, /シート|ネット|メッシュ/)) return "scaffold-sheet";
  if (has(n, /足場/)) return "scaffold";
  return "keywords";
}

/** 塗装の回数（見積の「ローラー4回塗り」「3回塗り」など）。書いていなければ標準の3回 */
export function coatsOf(line: Pick<LineLike, "name" | "spec">): number {
  const t = normalizeJa(`${line.name} ${line.spec.join(" ")}`).replace(/二回/g, "2回").replace(/三回/g, "3回").replace(/四回/g, "4回");
  const m = t.match(/(\d)\s*回\s*塗/);
  if (m) return Number(m[1]);
  if (/下塗り?\s*[→>＞・]\s*中塗り?\s*[→>＞・]\s*上塗/.test(t)) return 3;
  return 3;
}

/** 発注書で選んだ塗り回数（選ばなければ見積の書き方から。書いていなければ3回） */
export interface CoatsChoice {
  wall?: 2 | 3 | 4;
  roof?: 2 | 3 | 4;
}

function matches(item: VendorPriceItem, line: LineLike, coats: CoatsChoice = {}): boolean {
  const n = normalizeJa(line.name);
  if (item.rule === "keywords") return item.keywords.some((k) => k.trim() && n.includes(normalizeJa(k)));
  if (!MATCH_RULES[item.rule].test(n, line)) return false;
  if (item.coats && (item.rule === "wall-paint" || item.rule === "roof-paint")) {
    const c = (item.rule === "wall-paint" ? coats.wall : coats.roof) ?? coatsOf(line);
    return c === item.coats;
  }
  return true;
}

/**
 * 発注書に並べる順番（拾う順番とは別）：
 * シーリング打替 → 打増 → シリコン処理 → 高圧洗浄 → 外壁下地 → 外壁塗装 → 屋根下地（目荒らし・グラインダー・タスペーサー）
 * → 屋根塗装 → 付帯部 → 雨戸・戸袋 → 防水 → その他 → 諸経費（毎回）
 */
export function displayRank(item: Pick<VendorPriceItem, "rule" | "keywords" | "name">): number {
  const kw = normalizeJa(`${item.name} ${item.keywords.join(" ")}`);
  switch (item.rule) {
    case "scaffold":
      return 1;
    case "scaffold-sheet":
      return 2;
    case "stairs":
      return 3;
    case "sealing-replace":
      return 10;
    case "sealing-overlay":
      return 20;
    case "wash":
      return 40;
    case "wall-prep":
      return 50;
    case "wall-paint":
      return 60;
    case "roof-prep":
      return 70;
    case "roof-paint":
      return 80;
    case "accessory":
      return 90;
    case "waterproof":
      return 110;
    case "foundation":
      return 115;
    case "always":
      return 200;
    case "keywords":
      if (/シリコン/.test(kw)) return 30;
      if (/グラインダー|タスペーサー|目荒|ケレン/.test(kw)) return 70;
      if (/雨戸|戸袋/.test(kw)) return 100;
      return 118;
  }
  return 118;
}

const sameUnit = (a: string, b: string) => {
  const f = (u: string) => normalizeJa(u).replace(/^m2$/, "㎡").replace(/^平米$/, "㎡").replace(/^箇所$/, "ヶ所");
  return f(a) === f(b);
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const floor10 = (n: number) => Math.floor(n / 10) * 10;

export function subLineAmount(l: Pick<SubOrderLine, "qty" | "unitPrice">): number | null {
  if (l.qty === null || l.unitPrice === null) return null;
  return Math.floor(l.qty * l.unitPrice + 1e-9);
}

export function subOrderTotals(lines: SubOrderLine[], taxRate: number) {
  let subtotal = 0;
  let unresolved = 0;
  for (const l of lines) {
    const a = subLineAmount(l);
    if (a === null) unresolved++;
    else subtotal += a;
  }
  const tax = Math.floor(subtotal * taxRate);
  return { subtotal, tax, total: subtotal + tax, unresolved };
}

/** 工種の標準の発注先 */
export function defaultVendor(trade: Trade, subs: Subcontractor[]): Subcontractor | undefined {
  return subs.filter((s) => s.active && s.trades.includes(trade)).sort((a, b) => a.sortOrder - b.sortOrder)[0];
}

export interface Assignment {
  /** 見積行ID → 工種（null = 発注しない） */
  lineTrade: Record<string, Trade | null>;
  /** 工種 → 業者ID（"" = 未定） */
  tradeVendor: Partial<Record<Trade, string>>;
  /** 発注書を作らない工種（足場・板金など、塗装以外は作らないことが多い） */
  noOrder?: Trade[];
  /** 塗り回数（選ばなければ見積どおり） */
  coats?: CoatsChoice;
  /** 屋根塗装だけの現場の外注諸経費（一式）。未指定なら ROOF_ONLY_OVERHEAD */
  roofOnlyOverhead?: number;
  /** 雨戸・戸袋の外注単価（1枚あたり）。未指定なら AMADO_PER_SHEET */
  amadoPerSheet?: number;
  /** 外壁下地処理（養生含む）の外注単価（1㎡あたり）。未指定なら WALL_PREP_PER_M2 */
  wallPrepPerM2?: number;
}

/** 屋根塗装だけの現場の外注諸経費（現場管理費・廃材処分費 一式）の標準 */
export const ROOF_ONLY_OVERHEAD = 5000;
/** 雨戸・戸袋の外注単価（1枚あたり）。業者の単価表に関係なくこの単価（設定で変えられる） */
export const AMADO_PER_SHEET = 1000;
/** 外壁下地処理（養生含む）の外注単価（1㎡あたり）。全社で業者の単価表に関係なくこの単価（設定で変えられる） */
export const WALL_PREP_PER_M2 = 50;
/** 業者に関係なく全社で決めている外注単価 */
export interface FixedPrices {
  amadoPerSheet?: number;
  wallPrepPerM2?: number;
}
const fixedOf = (f: FixedPrices | number = {}): Required<FixedPrices> => {
  const o = typeof f === "number" ? { amadoPerSheet: f } : f;
  return { amadoPerSheet: (o.amadoPerSheet ?? 0) > 0 ? o.amadoPerSheet! : AMADO_PER_SHEET, wallPrepPerM2: o.wallPrepPerM2 != null && o.wallPrepPerM2 >= 0 ? o.wallPrepPerM2 : WALL_PREP_PER_M2 };
};
const isAmadoItem = (it: VendorPriceItem) => it.rule === "keywords" && it.keywords.some((k) => /雨戸|戸袋/.test(k));

/**
 * 見積の行を拾う順の単価表：
 * 雨戸・戸袋は付帯部一式に混ぜず、必ず別の行で 1枚あたりの単価（標準1,000円）にする。業者の単価表の雨戸の単価は使わない。
 */
export function pickOrder(vendor: Pick<Subcontractor, "priceList">, fixed: FixedPrices | number = {}): VendorPriceItem[] {
  const f = fixedOf(fixed);
  const amado: VendorPriceItem = { id: "amado", name: "雨戸・戸袋", rule: "keywords", keywords: ["雨戸", "戸袋"], unit: "枚", unitPrice: f.amadoPerSheet, mode: "sum" };
  // 外壁下地処理は全社で1㎡いくら（業者の単価表の値段は使わない。単価表に無い業者にも足す）
  const list = vendor.priceList.filter((it) => !isAmadoItem(it)).map((it) => (it.rule === "wall-prep" ? { ...it, unitPrice: f.wallPrepPerM2, mode: "sum" as const } : it));
  if (!list.some((it) => it.rule === "wall-prep")) {
    const at = list.findIndex((it) => it.rule === "wall-paint");
    const prep: VendorPriceItem = { id: "wall-prep", name: "外壁下地処理（養生含む）", rule: "wall-prep", keywords: [], unit: "㎡", unitPrice: f.wallPrepPerM2, mode: "sum" };
    list.splice(at < 0 ? list.length : at, 0, prep);
  }
  return [amado, ...list];
}
/** 雨戸・戸袋は「枚」のほか、箇所・本・面・セットで数えた見積も枚数として扱う */
const AMADO_UNITS = /^(枚|箇所|ヶ所|カ所|か所|本|面|セット|組|個|台)$/;

/** 付帯部一式の名前に、見積に書いてある項目を入れる（例：付帯部一式（軒天/破風板・鼻隠し/水切り）） */
export function lumpName(itemName: string, hit: Pick<EstimateLine, "name">[]): string {
  const base = itemName.replace(/[（(].*$/, "").trim() || itemName;
  const names = [...new Set(hit.map((l) => normalizeJa(l.name).replace(/(塗装|塗り替え|塗替え?)$/, "").trim()).filter(Boolean))];
  return names.length ? `${base}（${names.join("/")}）` : itemName;
}
const isOverhead = (name: string) => /諸経費|管理費|廃材|処分費/.test(normalizeJa(name));
/** 外壁の塗装がなく、屋根の塗装だけの現場か */
export function isRoofOnly(est: Pick<EstimateLine, "name" | "category" | "spec" | "unit" | "paintId" | "qty" | "unitPrice">[]): boolean {
  const paid = est.filter((l) => (l.unitPrice ?? 0) > 0);
  const roof = paid.some((l) => MATCH_RULES["roof-paint"].test(normalizeJa(l.name), l as EstimateLine));
  const wall = paid.some((l) => MATCH_RULES["wall-paint"].test(normalizeJa(l.name), l as EstimateLine));
  return roof && !wall;
}

/**
 * 高圧洗浄の行の名前を現場に合わせる：
 * 屋根の工事が無い現場は「（外壁）」、屋根の塗装だけの現場は「（屋根）」。両方あれば単価表の名前のまま（屋根/外壁）
 */
export function washName(name: string, est: Pick<EstimateLine, "name" | "category" | "spec" | "unit" | "paintId" | "qty" | "unitPrice">[]): string {
  const re = /[（(]\s*(屋根\s*[/／・、]\s*外壁|外壁\s*[/／・、]\s*屋根)\s*[）)]/;
  if (!re.test(name)) return name;
  const paid = est.filter((l) => (l.unitPrice ?? 0) > 0 && (l.qty ?? 0) > 0);
  if (isRoofOnly(est)) return name.replace(re, "（屋根）");
  const roofWork = paid.some((l) => {
    const n = normalizeJa(l.name);
    // 洗浄の行は「屋根工事」の区分のときだけ屋根の工事とみなす（「高圧洗浄（屋根/外壁）」の名前だけでは数えない）
    return l.category === "屋根工事" || (!MATCH_RULES.wash.test(n, l as EstimateLine) && /屋根/.test(n));
  });
  return roofWork ? name : name.replace(re, "（外壁）");
}

export function initialAssignment(plan: EstimatePlan, subs: Subcontractor[]): Assignment {
  const lineTrade: Record<string, Trade | null> = {};
  const tradeVendor: Partial<Record<Trade, string>> = {};
  for (const l of plan.lines) {
    const c = classifyLine(l);
    lineTrade[l.id] = c.material ? null : c.trade;
    if (c.trade && !c.material && tradeVendor[c.trade] === undefined) tradeVendor[c.trade] = defaultVendor(c.trade, subs)?.id ?? "";
  }
  // ふだんは塗装の発注書だけ（塗装業者が受け持つシーリング・防水は同じ発注書に入れる）。足場・板金などは作らない
  const noOrder = (Object.keys(tradeVendor) as Trade[]).filter((t) => !PAINT_ORDER_TRADES.includes(t));
  return { lineTrade, tradeVendor, noOrder };
}

/** 「塗装だけ発注する」ときに発注書に入れる工種 */
export const PAINT_ORDER_TRADES: Trade[] = ["塗装", "シーリング", "防水"];

export interface VendorDraft {
  vendor: Subcontractor;
  trades: Trade[];
  lines: SubOrderLine[];
  notes: string[];
  /** どの単価表の行にも当てはまらず、掛け率でも載せなかった見積行 */
  skipped: { name: string; reason: string }[];
}

export interface DraftResult {
  drafts: VendorDraft[];
  /** 工種は決まったが業者が未定の行 */
  unassigned: { trade: Trade; lines: EstimateLine[] }[];
  /** 自社分・材料など、発注書に載せない行 */
  excluded: { line: EstimateLine; reason: string }[];
}

/** 割り当てと各業者の単価表から、業者ごとの発注書の中身をつくる */
export function buildDrafts(plan: EstimatePlan, a: Assignment, subs: Subcontractor[]): DraftResult {
  const byVendor = new Map<string, { trades: Trade[]; lines: EstimateLine[] }>();
  const unassigned = new Map<Trade, EstimateLine[]>();
  const excluded: DraftResult["excluded"] = [];
  for (const l of plan.lines) {
    // 見積を途中で直して増えた行（振り分けがまだ無い行）は、行の中身から工種を決める
    const trade = l.id in a.lineTrade ? a.lineTrade[l.id] : (() => {
      const c = classifyLine(l);
      return c.material ? null : c.trade;
    })();
    if (!trade) {
      excluded.push({ line: l, reason: classifyLine(l).reason });
      continue;
    }
    if (a.noOrder?.includes(trade)) {
      excluded.push({ line: l, reason: `${trade}は発注書を作らない` });
      continue;
    }
    const vid = a.tradeVendor[trade] ?? "";
    if (!vid || !subs.some((s) => s.id === vid)) {
      unassigned.set(trade, [...(unassigned.get(trade) ?? []), l]);
      continue;
    }
    const g = byVendor.get(vid) ?? { trades: [], lines: [] };
    if (!g.trades.includes(trade)) g.trades.push(trade);
    g.lines.push(l);
    byVendor.set(vid, g);
  }
  const drafts: VendorDraft[] = [];
  for (const [vid, g] of byVendor) {
    const vendor = subs.find((s) => s.id === vid)!;
    drafts.push({ vendor, trades: g.trades, ...linesForVendor(vendor, g.lines, a.coats, a.roofOnlyOverhead ?? ROOF_ONLY_OVERHEAD, { amadoPerSheet: a.amadoPerSheet, wallPrepPerM2: a.wallPrepPerM2 }) });
  }
  drafts.sort((x, y) => x.vendor.sortOrder - y.vendor.sortOrder);
  return { drafts, unassigned: [...unassigned].map(([trade, lines]) => ({ trade, lines })), excluded };
}

export function linesForVendor(vendor: Subcontractor, est: EstimateLine[], coats: CoatsChoice = {}, roofOnlyOverhead = ROOF_ONLY_OVERHEAD, fixed: FixedPrices | number = {}): Omit<VendorDraft, "vendor" | "trades"> {
  const roofOnly = isRoofOnly(est);
  const used = new Set<string>();
  const lines: SubOrderLine[] = [];
  const rank = new Map<string, number>();
  const skipped: VendorDraft["skipped"] = [];
  let roofWash = 0;
  let roofPaint = false;
  for (const item of pickOrder(vendor, fixed)) {
    if (item.rule === "always") {
      // 諸経費は現場によって変える（屋根塗装だけなら標準 一式5,000円）。発注書の案・作成後のどちらでも直せる
      if (roofOnly && isOverhead(item.name) && roofOnlyOverhead < item.unitPrice) {
        lines.push({ id: `sol-${item.id}`, name: item.name, qty: 1, unit: item.unit || "式", unitPrice: roofOnlyOverhead, basis: "単価表（毎回）屋根塗装のみのため減額・直せます" });
        continue;
      }
      lines.push({ id: `sol-${item.id}`, name: item.name, qty: 1, unit: item.unit || "式", unitPrice: item.unitPrice, basis: "単価表（毎回）・直せます" });
      continue;
    }
    rank.set(`sol-${item.id}`, displayRank(item));
    const hit = est.filter((l) => !used.has(l.id) && matches(item, l, coats));
    if (!hit.length) continue;
    hit.forEach((l) => used.add(l.id));
    const basis = `見積：${hit.map((l) => normalizeJa(l.name)).join("・")}`;
    if (item.rule === "roof-paint") roofPaint = true;
    if (item.mode === "lump") {
      lines.push({ id: `sol-${item.id}`, name: item.rule === "accessory" ? lumpName(item.name, hit) : item.name, qty: 1, unit: item.unit || "式", unitPrice: item.unitPrice, basis });
      continue;
    }
    const counted = hit.filter((l) => l.qty !== null && (sameUnit(l.unit, item.unit) || (item.id === "amado" && AMADO_UNITS.test(normalizeJa(l.unit)))));
    const qty = round2(counted.reduce((s, l) => s + (l.qty ?? 0), 0));
    if (!counted.length) {
      lines.push({ id: `sol-${item.id}`, name: item.name, qty: null, unit: item.unit, unitPrice: item.unitPrice, basis: `${basis}（単位が合わないため数量を入れてください）`, needsCheck: true });
      continue;
    }
    let name = item.name;
    if (item.rule === "wash") {
      name = washName(name, est);
      const roof = round2(counted.filter((l) => l.category === "屋根工事").reduce((s, l) => s + (l.qty ?? 0), 0));
      const wall = counted.some((l) => l.category !== "屋根工事");
      if (roof > 0) roofWash = roof;
      if (roof > 0 && wall && !name.includes("※")) name = `${name}※内屋根面積${roof}${item.unit}`;
    }
    lines.push({ id: `sol-${item.id}`, name, qty, unit: item.unit, unitPrice: item.unitPrice, basis: item.id === "amado" ? `${basis}（雨戸・戸袋は1枚${item.unitPrice.toLocaleString()}円・直せます）` : basis });
  }
  // 単価表にない行
  for (const l of est) {
    if (used.has(l.id)) continue;
    const sale = l.unitPrice ?? 0;
    if (!sale || !l.qty) {
      skipped.push({ name: normalizeJa(l.name), reason: "金額0（サービス等）のため載せていません" });
      continue;
    }
    if (!vendor.rate) {
      // 単価表にない工事（ウッドデッキ・シート防水・補修など）は、単価を空けて載せる（入れ忘れ防止の警告を出す）
      lines.push({ id: `sol-x-${l.id}`, name: normalizeJa(l.name), qty: l.qty, unit: l.unit, unitPrice: null, basis: "単価表にない工事です。単価を入れてください", needsCheck: true });
      continue;
    }
    lines.push({
      id: `sol-x-${l.id}`,
      name: normalizeJa(l.name),
      qty: l.qty,
      unit: l.unit,
      unitPrice: floor10(sale * vendor.rate),
      basis: `単価表にないため 販売単価${sale.toLocaleString()}円×${Math.round(vendor.rate * 100)}%`,
      needsCheck: true,
    });
  }
  // 発注書の並び（シーリング → 洗浄 → 外壁 → 屋根 → 付帯 → 雨戸 → 防水 → その他 → 諸経費）
  const order = new Map(lines.map((l, i) => [l.id, i]));
  const rk = (l: SubOrderLine) => (l.basis.startsWith("単価表（毎回）") ? 200 : (rank.get(l.id) ?? 119));
  lines.sort((x, y) => rk(x) - rk(y) || order.get(x.id)! - order.get(y.id)!);
  const notes = [...vendor.standardNotes];
  for (const n of COMMON_ORDER_NOTES) if (!notes.some((x) => x.trim() === n)) notes.push(n);
  // 単価表に屋根塗装の行がなくても、見積に屋根の塗装があれば「洗浄のみ」とは書かない
  if (!roofPaint) roofPaint = est.some((l) => MATCH_RULES["roof-paint"].test(normalizeJa(l.name), l) && !has(normalizeJa(l.name), /洗浄/));
  if (roofWash > 0 && !roofPaint) notes.push(`屋根は高圧洗浄のみ（屋根面積${roofWash}㎡）。屋根塗装は含まない。`);
  return { lines, notes, skipped };
}

/** 発注書の工事名（例：山田太郎様邸 外壁塗装工事） */
export function defaultWorkName(customerName: string, trades: Trade[], plan?: EstimatePlan): string {
  const who = `${customerName.replace(/[\s　]+/g, "").replace(/様$/, "")}様邸`;
  let work = "外装工事";
  if (trades.includes("足場") && trades.length === 1) work = "仮設足場工事";
  else if (trades.includes("塗装")) {
    const roof = plan?.lines.some((l) => l.category === "屋根工事" && (l.unitPrice ?? 0) > 0 && /施工費|塗/.test(normalizeJa(l.name)));
    const wall = plan?.lines.some((l) => l.category === "外壁工事" && (l.unitPrice ?? 0) > 0);
    work = roof && wall ? "外壁・屋根塗装工事" : roof ? "屋根塗装工事" : "外壁塗装工事";
  } else if (trades.includes("防水")) work = "防水工事";
  else if (trades.includes("板金・屋根")) work = "板金工事";
  else if (trades.includes("シーリング")) work = "シーリング工事";
  return `${who} ${work}`;
}

/** 発注No.（発注日＋連番：20261130-01） */
export function nextSubOrderNumber(issueDate: string, existing: string[]): string {
  const base = issueDate.replace(/-/g, "");
  let n = 1;
  while (existing.includes(`${base}-${String(n).padStart(2, "0")}`)) n++;
  return `${base}-${String(n).padStart(2, "0")}`;
}

/** 新しい業者の単価表の初期値（塗装業者向けのひな形。単価は0にしておき、業者ごとに入れる） */
/**
 * 塗装業者の単価表のひな形（単価は0。業者ごとに入れる）
 * 上から順に見積の行を拾うので、細かい項目（グラインダー・タスペーサー・雨戸）を先に置く
 */
export function painterTemplate(uid: (p: string) => string): VendorPriceItem[] {
  const t = (name: string, rule: MatchRule, unit: string, o: { mode?: "sum" | "lump"; keywords?: string[]; coats?: 2 | 3 | 4 } = {}): VendorPriceItem => ({
    id: uid("vp"),
    name,
    rule,
    keywords: o.keywords ?? [],
    unit,
    unitPrice: 0,
    mode: o.mode ?? "sum",
    ...(o.coats ? { coats: o.coats } : {}),
  });
  return [
    t("シーリング打替（目地部撤去打替）", "sealing-replace", "m"),
    t("シーリング打増（コーナー/サッシ廻り）", "sealing-overlay", "m"),
    t("シリコン処理", "keywords", "m", { keywords: ["シリコン処理"] }),
    t("高圧洗浄（屋根/外壁）", "wash", "㎡"),
    t("外壁下地処理（養生含む）", "wall-prep", "㎡"),
    t("屋根下地処理（グラインダー）", "keywords", "㎡", { keywords: ["グラインダー"] }),
    t("タスペーサー挿入", "keywords", "㎡", { keywords: ["タスペーサー"] }),
    t("屋根下地処理（目荒らし）", "roof-prep", "㎡"),
    t("外壁塗装（2回塗り）", "wall-paint", "㎡", { coats: 2 }),
    t("外壁塗装（下塗り→中塗り→上塗り）", "wall-paint", "㎡", { coats: 3 }),
    t("外壁塗装（4回塗り）", "wall-paint", "㎡", { coats: 4 }),
    t("屋根塗装（2回塗り）", "roof-paint", "㎡", { coats: 2 }),
    t("屋根塗装（下塗り→中塗り→上塗り）", "roof-paint", "㎡", { coats: 3 }),
    t("屋根塗装（4回塗り）", "roof-paint", "㎡", { coats: 4 }),
    t("雨戸・戸袋", "keywords", "枚", { keywords: ["雨戸", "戸袋"] }),
    t("ベランダ防水一式", "waterproof", "式", { mode: "lump" }),
    t("基礎塗装工事一式", "foundation", "式", { mode: "lump" }),
    t("付帯部一式（軒天/樋/破風/水切/シャッターボックス/庇など）", "accessory", "式", { mode: "lump" }),
    t("諸経費（現場管理費・廃材処分費・運搬費）", "always", "式", { mode: "lump" }),
  ];
}

export function scaffoldTemplate(uid: (p: string) => string): VendorPriceItem[] {
  const t = (name: string, rule: MatchRule, unit: string): VendorPriceItem => ({ id: uid("vp"), name, rule, keywords: [], unit, unitPrice: 0, mode: "sum" });
  return [t("足場架払い", "scaffold", "㎡"), t("養生シート（飛散防止）", "scaffold-sheet", "㎡"), t("昇降階段", "stairs", "基")];
}

/** どの業者の発注書にも必ず載せる注意事項 */
export const COMMON_ORDER_NOTES = [
  "塗布量の不足、工程の省略・不備、乾燥時間を守らないなどの施工不良が原因で、完工後3年以内に剥がれ等の不具合が発生した場合は、貴社にて補修をお願いします。",
  "ヘルメットの着用など、最低限の安全対策は必ず行ってください。",
];

export const DEFAULT_ORDER_NOTES = [
  "工事内容は別途、仕様書で指示する。",
  "上記内容と現場に、大きな差異がある場合は、別途協議とします。",
  "塗料の材料のみ弊社で準備致しますが補修材、シンナー、養生備品、刷毛やローラーなどの関連する備品類は、全て準備してください。",
  "工事の増減ほか内容に変更等が発生した場合は、別途協議と致します。",
  "その他疑義がある場合は、遅滞なく申し出る事。",
  "指定された缶数を必ず使用してください。",
  "取り外しができるものは必ず取り外して塗装してください。",
];

/**
 * 見積の1行を、この業者に出したときの原価（1単位あたり）。単価表で拾えなければ null。
 * 1式の項目は「金額 ÷ 見積の数量」にして1単位あたりに直す。
 */
export function vendorUnitCost(vendor: Subcontractor, line: EstimateLine, coats: CoatsChoice = {}, allLines?: EstimateLine[], fixed: FixedPrices | number = {}): { unitCost: number; item: string } | null {
  const items = pickOrder(vendor, fixed);
  const first = (l: EstimateLine) => items.find((it) => it.rule !== "always" && matches(it, l, coats));
  for (const item of items) {
    if (item.rule === "always") continue;
    if (!matches(item, line, coats)) continue;
    const q = line.qty ?? 0;
    if (item.mode === "lump") {
      if (!(q > 0)) return null;
      // 1式の項目（例：付帯部一式5万円）は、同じ項目に入る行（軒天・雨樋・破風…）ぜんぶで1回だけ。見積の金額の割合で割り振る
      const group = (allLines ?? [line]).filter((l) => (l.qty ?? 0) > 0 && first(l) === item);
      const amt = (l: EstimateLine) => Math.max(0, (l.qty ?? 0) * (l.unitPrice ?? 0));
      const sum = group.reduce((n, l) => n + amt(l), 0);
      const share = group.length <= 1 ? 1 : sum > 0 ? amt(line) / sum : 1 / group.length;
      return { unitCost: Math.round(((item.unitPrice * share) / q) * 100) / 100, item: group.length > 1 ? `${item.name}（${group.length}行で${item.unitPrice.toLocaleString()}円を割り振り）` : item.name };
    }
    if (!sameUnit(line.unit, item.unit) && !(item.id === "amado" && AMADO_UNITS.test(normalizeJa(line.unit)))) return null;
    return { unitCost: item.unitPrice, item: item.id === "amado" ? `雨戸・戸袋 1枚${item.unitPrice.toLocaleString()}円` : item.name };
  }
  return null;
}
/** 業者の「毎回載せる」項目（諸経費など）の合計 */
export function vendorAlwaysTotal(vendor: Subcontractor, roofOnly = false, roofOnlyOverhead = ROOF_ONLY_OVERHEAD): number {
  return vendor.priceList.filter((p) => p.rule === "always").reduce((s, p) => s + (roofOnly && isOverhead(p.name) ? Math.min(p.unitPrice, roofOnlyOverhead) : p.unitPrice), 0);
}

export interface OrderRefresh {
  lines: SubOrderLine[];
  notes: string[];
  added: string[];
  removed: string[];
  changed: { name: string; from: string; to: string }[];
}

/**
 * 作った発注書を、見積の今の内容と業者の今の単価表（雨戸・戸袋の単価など今のきまり）で作り直す。
 * - その発注書の工種（塗装・シーリング・防水など）に入る見積の行だけを使う
 * - 塗り回数は、発注書で選んだ回数（「外壁塗装（2回塗り）」などの行の名前）を引き継ぐ
 * - keepManual のときは、発注書で手で足した行を残す。注意事項は今のものを残し、足りない標準の注意事項だけ足す
 */
export function refreshOrderLines(
  order: Pick<SubOrder, "lines" | "notes" | "trades">,
  plan: EstimatePlan,
  vendor: Subcontractor,
  opts: { keepManual?: boolean; roofOnlyOverhead?: number; amadoPerSheet?: number; wallPrepPerM2?: number } = {},
): OrderRefresh {
  const trades = order.trades.length ? order.trades : PAINT_ORDER_TRADES;
  const est = plan.lines.filter((l) => {
    const c = classifyLine(l);
    return !c.material && !!c.trade && trades.includes(c.trade);
  });
  const coats: CoatsChoice = {};
  for (const l of order.lines) {
    const n = normalizeJa(l.name);
    const c = coatsOf({ name: n, spec: [] }) as 2 | 3 | 4;
    if (/^外壁塗装/.test(n) && /回塗|中塗/.test(n)) coats.wall = c;
    if (/^屋根塗装/.test(n) && /回塗|中塗/.test(n)) coats.roof = c;
  }
  const draft = linesForVendor(vendor, est, coats, opts.roofOnlyOverhead ?? ROOF_ONLY_OVERHEAD, { amadoPerSheet: opts.amadoPerSheet, wallPrepPerM2: opts.wallPrepPerM2 });
  const lines = structuredClone(draft.lines);
  // 備考は同じ名前の行に引き継ぐ
  for (const l of lines) {
    const old = order.lines.find((o) => normalizeJa(o.name) === normalizeJa(l.name) && o.remark);
    if (old) l.remark = old.remark;
  }
  if (opts.keepManual) for (const l of order.lines) if (l.basis === "手入力" && l.name.trim() && !lines.some((x) => normalizeJa(x.name) === normalizeJa(l.name))) lines.push(structuredClone(l));
  const key = (l: SubOrderLine) => normalizeJa(l.name);
  const show = (l: SubOrderLine) => `${l.qty ?? "—"}${l.unit} × ${l.unitPrice == null ? "—" : `${l.unitPrice.toLocaleString()}円`}`;
  const before = new Map(order.lines.map((l) => [key(l), l]));
  const after = new Map(lines.map((l) => [key(l), l]));
  const added = lines.filter((l) => !before.has(key(l))).map((l) => normalizeJa(l.name));
  const removed = order.lines.filter((l) => !after.has(key(l))).map((l) => normalizeJa(l.name));
  const changed = lines.flatMap((l) => {
    const o = before.get(key(l));
    return o && (o.qty !== l.qty || o.unitPrice !== l.unitPrice || o.unit !== l.unit) ? [{ name: normalizeJa(l.name), from: show(o), to: show(l) }] : [];
  });
  const notes = [...order.notes];
  for (const n of draft.notes) if (!notes.some((x) => x.trim() === n.trim())) notes.push(n);
  return { lines, notes, added, removed, changed };
}
