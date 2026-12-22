/**
 * 在庫の見やすい区分け（外壁用上塗材・屋根用上塗材・下塗材…）と、塗料の種類（商品名）・艶の読み取り。
 * スマートストックの「区分」と「メモ（塗料名）」の文字から判断する。こちらで直した区分があればそれを優先。
 * スマートストック側のデータは変えない。
 */
import type { SsCatalog, SsItem } from "./stock";

export const STOCK_GROUPS = ["外壁用上塗材", "屋根用上塗材", "下塗材", "付帯部用塗料", "シーリング材", "防水材", "その他"] as const;
export type StockGroup = (typeof STOCK_GROUPS)[number];

const n = (s: string | undefined) => (s ?? "").normalize("NFKC").toLowerCase();

const RULES: [StockGroup, RegExp][] = [
  ["シーリング材", /シーリング|ｼｰﾘﾝｸﾞ|コーキング|コーク|変成シリコン|オートンイクシード|シール材/],
  ["下塗材", /下塗|シーラー|プライマー|フィラー|サーフェーサー|サフェーサー|微弾性|ベースコート|中塗/],
  ["防水材", /防水|トップコート/],
  ["付帯部用塗料", /付帯|鉄部|木部|破風|軒天|雨樋|錆止|さび止|サビ止|ケンエース|ラスト/],
  ["屋根用上塗材", /屋根|ルーフ|roof|瓦|シャネツ|遮熱/],
  ["外壁用上塗材", /外壁|上塗|シリコン|フッ素|無機|ウレタン|アクリル|ラジカル|revo|超低汚染|クリヤー|クリアー/],
];

/** 区分の文字そのものが分け方を表しているとき（スマートストックで付けた区分） */
function fromCategory(cat: string): StockGroup | undefined {
  const c = n(cat);
  if (!c) return;
  if (/外壁.*屋根|屋根.*外壁/.test(c)) return "外壁用上塗材"; // 「外壁・屋根用」はまず外壁の上塗りとみる（メモで屋根とわかれば屋根）
  for (const [g, re] of RULES) if (re.test(c)) return g;
  return;
}

export function stockGroupOf(item: Pick<SsItem, "category" | "note" | "colorCode" | "colorName" | "paintName">, override?: string, catalogCategory?: string): string {
  if (override) return override;
  // スマートストックの塗料カタログで決めた区分がいちばん確か
  if (catalogCategory?.trim()) return catalogCategory.trim();
  const cat = n(item.category);
  // 塗料名（新しいスマートストック）。古いデータはメモに塗料名が入っている
  const note = item.paintName !== undefined ? n(item.paintName) : n(item.note);
  const code = n(`${item.colorCode} ${item.colorName}`);
  // メモ（塗料名）がいちばん確か。下塗・シーリングなどは色番号の欄に書かれていることもある
  for (const [g, re] of RULES) if (re.test(note)) return mixed(g, cat);
  for (const [g, re] of RULES.slice(0, 4)) if (re.test(code)) return g;
  const byCat = fromCategory(item.category);
  if (byCat) return byCat;
  if (!cat || cat === "カスタム") return note ? "外壁用上塗材" : "その他"; // 調色の色は上塗りのことが多い
  return item.category.trim(); // 知らない区分名はそのまま見出しにする
}
/** 「外壁・屋根用」の区分で、メモからは外壁か屋根か決まらないときは区分の「屋根専用」を優先 */
function mixed(g: StockGroup, cat: string): string {
  if (g === "外壁用上塗材" && /屋根/.test(cat) && !/外壁/.test(cat)) return "屋根用上塗材";
  return g;
}

const GLOSS = /[(（]?\s*(艶有り?|艶あり|つや有り?|つやあり|艶消し?|つや消し?|[0-9０-９一二三五七][分部]艶|[0-9０-９一二三五七]分つや|半艶|全艶)\s*[)）]?/;

/** 塗料の種類（商品名）と艶 */
/**
 * 新しいスマートストック（塗料名の欄がある在庫）に、古い形の品目が混ざっていたら
 * スマートストックと同じ読み替えをする（メモを塗料名にしない）。古い在庫だけならそのまま。
 */
export function modernize(items: SsItem[]): SsItem[] {
  if (!items.some((i) => typeof i.paintName === "string")) return items;
  const fb: Record<string, string> = { 外壁用: "外壁用塗料", 屋根専用: "屋根用塗料", カスタム: "カスタム塗料" };
  return items.map((i) => (typeof i.paintName === "string" ? i : { ...i, paintName: fb[i.category] ?? "その他塗料", gloss: i.gloss ?? "艶有" }));
}

export function productOf(item: Pick<SsItem, "note" | "category" | "paintName" | "gloss">): { name: string; gloss?: string } {
  // 新しいスマートストック：塗料名・艶はそれぞれの欄にある（メモは置き場所などのメモ）
  if (item.paintName !== undefined) {
    const name = item.paintName.normalize("NFKC").replace(/\s+/g, " ").trim();
    return { name: name || "（塗料名なし）", gloss: item.gloss?.trim() || undefined };
  }
  const raw = (item.note ?? "").normalize("NFKC").trim();
  if (!raw) return { name: "（塗料名なし）" };
  const m = raw.match(GLOSS);
  const name = (m ? raw.replace(m[0], " ") : raw).replace(/[()（）]\s*[()（）]/g, "").replace(/\s+/g, " ").trim();
  return { name: name || "（塗料名なし）", gloss: m?.[1] };
}

export interface ProductBucket {
  name: string;
  /** スマートストックの塗料の写真 */
  image?: string;
  items: SsItem[];
  total: number;
  unit: string;
  low: number;
}
export interface GroupBucket {
  group: string;
  products: ProductBucket[];
  count: number;
  total: number;
  unit: string;
  low: number;
}

const isLow = (i: SsItem) => i.minStock !== undefined && i.minStock > 0 && i.stock <= i.minStock;
const r2 = (x: number) => Math.round(x * 100) / 100;
const mainUnit = (xs: SsItem[]) => {
  const c = new Map<string, number>();
  for (const i of xs) c.set(i.unit, (c.get(i.unit) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "缶";
};

/** 区分 → 塗料の種類 → 色 の順にまとめる（区分は決まった順、種類は名前順、色は色番号順） */
export function groupStock(items: SsItem[], overrides: Record<string, string> = {}, catalog?: SsCatalog): GroupBucket[] {
  const g = new Map<string, Map<string, SsItem[]>>();
  const cat = new Map((catalog?.products ?? []).map((p) => [p.name.normalize("NFKC").trim(), p]));
  const catOf = (it: SsItem) => (it.paintName ? cat.get(it.paintName.normalize("NFKC").trim()) : undefined);
  for (const it of items) {
    const gk = stockGroupOf(it, overrides[it.id], catOf(it)?.category);
    const pk = productOf(it).name;
    if (!g.has(gk)) g.set(gk, new Map());
    const pm = g.get(gk)!;
    pm.set(pk, [...(pm.get(pk) ?? []), it]);
  }
  const order = catalog?.categories ?? [];
  const rank = (x: string) => {
    const k = order.indexOf(x);
    if (k >= 0) return k - 1000; // スマートストックの区分の並び
    const i = (STOCK_GROUPS as readonly string[]).indexOf(x);
    return i < 0 ? (x === "その他" ? 99 : 50) : i === STOCK_GROUPS.length - 1 ? 99 : i;
  };
  return [...g]
    .map(([group, pm]) => {
      const products = [...pm]
        .map(([name, xs]) => {
          // スマートストックと同じ：色は在庫の多い順
          const sorted = [...xs].sort((a, b) => b.stock - a.stock || a.colorCode.localeCompare(b.colorCode, "ja", { numeric: true }));
          const unit = mainUnit(sorted);
          const image = xs.map(catOf).find((p) => p?.image)?.image;
          return { name, image, items: sorted, unit, total: r2(sorted.filter((i) => i.unit === unit).reduce((s, i) => s + i.stock, 0)), low: sorted.filter(isLow).length };
        })
        // 塗料は在庫の多い順（塗料名なしは最後）
        .sort((a, b) => (a.name.startsWith("（") ? 1 : 0) - (b.name.startsWith("（") ? 1 : 0) || b.total - a.total || a.name.localeCompare(b.name, "ja"));
      const all = products.flatMap((p) => p.items);
      const unit = mainUnit(all);
      return { group, products, count: all.length, unit, total: r2(all.filter((i) => i.unit === unit).reduce((s, i) => s + i.stock, 0)), low: all.filter(isLow).length };
    })
    .sort((a, b) => rank(a.group) - rank(b.group) || a.group.localeCompare(b.group, "ja"));
}
