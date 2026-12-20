/**
 * ソラ：画面に出ている明細（発注書・見積など）の数量・単価を、話し言葉で直す提案をつくる
 * 例）「屋根の高圧洗浄も入っているので、その分の平米数も足して」
 *     「高圧洗浄を200平米にして」「足場を30平米減らして」「シーリングの単価を900円に」
 * 提案をつくるだけ。人が「実行」を押すまで明細は変わらない。
 */
import type { QtyKey } from "./types";

export interface VoiceLine {
  key: string;
  name: string;
  qty: number | null;
  unit: string;
  unitPrice: number | null;
  /** どの書類の行か（業者名など） */
  group?: string;
}

export interface LineEdit {
  key: string;
  name: string;
  group?: string;
  field: "qty" | "unitPrice";
  from: number | null;
  to: number;
  unit: string;
  /** 例：「屋根の面積 62.5㎡ を足す」 */
  reason: string;
}

/** 面積・長さを表すことば → 物件の数量のどれか */
const AREA_WORDS: [RegExp, QtyKey, string][] = [
  [/屋根/, "roofArea", "屋根の面積"],
  [/外壁|壁/, "wallArea", "外壁の面積"],
  [/軒天|軒裏/, "soffitArea", "軒天の面積"],
  [/足場/, "scaffoldArea", "足場の面積"],
  [/ベランダ|バルコニー/, "balconyArea", "ベランダの面積"],
  [/雨樋|雨どい/, "gutterLength", "雨樋の長さ"],
  [/破風|鼻隠/, "fasciaLength", "破風の長さ"],
  [/幕板/, "makuitaLength", "幕板の長さ"],
  [/水切/, "dripLength", "水切りの長さ"],
];

/** 工事を表すことば（行を特定する手がかり。長いものから） */
const WORK_WORDS = [
  "高圧洗浄", "バイオ洗浄", "洗浄", "足場", "養生", "飛散防止", "下地補修", "下地処理", "下地", "ケレン", "クラック",
  "シーリング", "コーキング", "打ち替え", "打替", "増し打ち", "増打", "縁切り", "縁切", "タスペーサー",
  "外壁塗装", "屋根塗装", "外壁", "屋根", "軒天", "破風", "鼻隠し", "雨樋", "幕板", "水切", "付帯", "雨戸", "戸袋",
  "ベランダ", "バルコニー", "防水", "トップコート", "棟", "板金", "カバー", "ルーフィング", "諸経費", "運搬", "廃材", "清掃",
];

const nz = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/コーキング/g, "シーリング")
    .replace(/打ち?替え?/g, "打替")
    .replace(/増し?打ち?/g, "増打")
    .replace(/[\s　・／/（）()「」、,。]/g, "");

const round2 = (n: number) => Math.round(n * 100) / 100;

function numberIn(t: string): { value: number; unit?: string; yen: boolean } | null {
  const m = t.match(/(\d+(?:[.,]\d+)?)\s*(平方メートル|平米|㎡|m2|m²|メートル|m|本|箇所|ヶ所|か所|カ所|式|缶|円)?/i);
  if (!m) return null;
  const unit = m[2];
  return { value: Number(m[1].replace(",", ".")), unit, yen: unit === "円" };
}

/**
 * @param areas 物件の数量（屋根面積など）。分かっているものだけ
 */
export function parseLineEdit(text: string, lines: VoiceLine[], areas: Partial<Record<QtyKey, number>>): { edits: LineEdit[]; notes: string[] } | null {
  const raw = text.normalize("NFKC");
  const add = /足して|足す|追加|加え|加算|プラス|増やし|含め|入れて|上乗せ/.test(raw);
  const sub = /引いて|引く|減らし|マイナス|除いて|抜いて|差し引/.test(raw);
  const set = /にして|に変更|に直し|に修正|にする|にしといて|に変えて|でお願い/.test(raw);
  const priceWord = /単価|円/.test(raw);
  if (!add && !sub && !set) return null;
  const t = nz(raw);
  if (!lines.length) return null;

  // ── どの行か ──
  const workHits = WORK_WORDS.map(nz).filter((w) => t.includes(w));
  const scored = lines
    .map((l) => {
      const n = nz(l.name);
      let score = 0;
      for (const w of workHits) if (n.includes(w)) score += w.length * 2;
      // 行の名前のかたまりが文中にあるか（例：「アステック」「フッ素」）
      for (const part of l.name.normalize("NFKC").split(/[\s　・／/（）()「」、,]+/).map(nz).filter((x) => x.length >= 3)) if (t.includes(part)) score += part.length;
      return { l, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return { edits: [], notes: ["どの行を直すか分かりませんでした。「高圧洗浄」「足場」のように行の名前を入れて話してください。"] };
  const top = scored.filter((x) => x.score === scored[0].score).map((x) => x.l);

  // ── いくつにするか ──
  const num = numberIn(raw);
  const field: "qty" | "unitPrice" = priceWord && (num?.yen || /単価/.test(raw)) ? "unitPrice" : "qty";
  let delta: number | null = null;
  let reasonBase = "";
  if (num && !(field === "qty" && num.yen)) {
    delta = num.value;
    reasonBase = `${num.value}${field === "unitPrice" ? "円" : num.unit ?? ""}`;
  } else if (field === "qty") {
    // 数字がないとき：「屋根の…分」→ 物件の屋根面積を使う。行の名前にすでに入っている工事のことばは除いて、面積のことばを探す
    const targetName = nz(top[0].name);
    const cands = AREA_WORDS.filter(([re]) => re.test(raw));
    const pick = cands.find(([re]) => !re.test(targetName) || cands.length === 1) ?? cands[0];
    if (!pick) return { edits: [], notes: ["いくつ足すか分かりませんでした。「60平米足して」「屋根の分を足して」のように話してください。"] };
    const v = areas[pick[1]];
    if (!v) return { edits: [], notes: [`${pick[2]}が物件の数量に登録されていません。「${pick[2].replace(/の(面積|長さ)/, "")}の分 60平米を足して」のように数字で話すか、物件の数量に入れてください。`] };
    delta = v;
    reasonBase = `${pick[2]} ${v}${pick[1].endsWith("Length") ? "m" : "㎡"}`;
  }
  if (delta === null) return { edits: [], notes: ["いくらにするか分かりませんでした。「単価を900円にして」のように話してください。"] };

  const edits: LineEdit[] = top.map((l) => {
    const from = field === "qty" ? l.qty : l.unitPrice;
    const op = add && !set ? "add" : sub && !set ? "sub" : "set";
    const to = op === "add" ? round2((from ?? 0) + delta!) : op === "sub" ? round2(Math.max(0, (from ?? 0) - delta!)) : round2(delta!);
    const verb = op === "add" ? "を足す" : op === "sub" ? "を引く" : "にする";
    return { key: l.key, name: l.name, group: l.group, field, from, to, unit: field === "qty" ? l.unit : "円", reason: `${reasonBase}${verb}` };
  });
  const already = !num && top.some((l) => /内|込/.test(l.name) && AREA_WORDS.some(([re]) => re.test(l.name) && re.test(raw)));
  const notes = already ? [`「${top[0].name}」は、名前を見ると すでにその分が入っているかもしれません。数量を確かめてから実行してください。`] : [];
  if (top.length > 1) notes.push(`「${top[0].name}」に当てはまる行が${top.length}つあります。直す行だけチェックを残してください。`);
  return { edits, notes };
}

/** 見積・物件から、面積・長さの分かる値を集める（物件の数量を優先、なければ見積の行から） */
export function areasFrom(quantities: Partial<Record<QtyKey, { value: number | null } | undefined>>, estLines: { name: string; qty: number | null; unit: string }[] = []): Partial<Record<QtyKey, number>> {
  const out: Partial<Record<QtyKey, number>> = {};
  for (const [k, v] of Object.entries(quantities) as [QtyKey, { value: number | null } | undefined][]) if (v?.value) out[k] = v.value;
  if (!out.roofArea) {
    const l = estLines.find((x) => /屋根/.test(x.name) && /塗装|上塗|中塗|下塗|洗浄/.test(x.name) && !/外壁/.test(x.name) && /㎡|m2|平米/.test(x.unit) && x.qty);
    if (l?.qty) out.roofArea = l.qty;
  }
  if (!out.wallArea) {
    const l = estLines.find((x) => /外壁/.test(x.name) && !/屋根/.test(x.name) && /㎡|m2|平米/.test(x.unit) && x.qty);
    if (l?.qty) out.wallArea = l.qty;
  }
  return out;
}
