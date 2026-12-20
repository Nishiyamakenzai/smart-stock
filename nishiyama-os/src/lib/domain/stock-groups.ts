/**
 * 在庫の見やすい区分け（外壁用上塗材・屋根用上塗材・下塗材…）と、塗料の種類（商品名）・艶の読み取り。
 * スマートストックの「区分」と「メモ（塗料名）」の文字から判断する。こちらで直した区分があればそれを優先。
 * スマートストック側のデータは変えない。
 */
import type { SsItem } from "./stock";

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

export function stockGroupOf(item: Pick<SsItem, "category" | "note" | "colorCode" | "colorName">, override?: string): string {
  if (override) return override;
  const cat = n(item.category);
  const note = n(item.note);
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
export function productOf(item: Pick<SsItem, "note" | "category">): { name: string; gloss?: string } {
  const raw = (item.note ?? "").normalize("NFKC").trim();
  if (!raw) return { name: "（塗料名なし）" };
  const m = raw.match(GLOSS);
  const name = (m ? raw.replace(m[0], " ") : raw).replace(/[()（）]\s*[()（）]/g, "").replace(/\s+/g, " ").trim();
  return { name: name || "（塗料名なし）", gloss: m?.[1] };
}

export interface ProductBucket {
  name: string;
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
export function groupStock(items: SsItem[], overrides: Record<string, string> = {}): GroupBucket[] {
  const g = new Map<string, Map<string, SsItem[]>>();
  for (const it of items) {
    const gk = stockGroupOf(it, overrides[it.id]);
    const pk = productOf(it).name;
    if (!g.has(gk)) g.set(gk, new Map());
    const pm = g.get(gk)!;
    pm.set(pk, [...(pm.get(pk) ?? []), it]);
  }
  const rank = (x: string) => {
    const i = (STOCK_GROUPS as readonly string[]).indexOf(x);
    return i < 0 ? (x === "その他" ? 99 : 50) : i === STOCK_GROUPS.length - 1 ? 99 : i;
  };
  return [...g]
    .map(([group, pm]) => {
      const products = [...pm]
        .map(([name, xs]) => {
          const sorted = [...xs].sort((a, b) => a.colorCode.localeCompare(b.colorCode, "ja", { numeric: true }));
          const unit = mainUnit(sorted);
          return { name, items: sorted, unit, total: r2(sorted.filter((i) => i.unit === unit).reduce((s, i) => s + i.stock, 0)), low: sorted.filter(isLow).length };
        })
        .sort((a, b) => (a.name.startsWith("（") ? 1 : 0) - (b.name.startsWith("（") ? 1 : 0) || a.name.localeCompare(b.name, "ja"));
      const all = products.flatMap((p) => p.items);
      const unit = mainUnit(all);
      return { group, products, count: all.length, unit, total: r2(all.filter((i) => i.unit === unit).reduce((s, i) => s + i.stock, 0)), low: all.filter(isLow).length };
    })
    .sort((a, b) => rank(a.group) - rank(b.group) || a.group.localeCompare(b.group, "ja"));
}
