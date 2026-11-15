/**
 * 自然言語の見積指示 → 構造化データ（ルールベース解析）
 *
 * 例:「外壁150㎡、屋根80㎡。外壁はシリコンプランとフッ素プランの2種類。
 *      シーリングは打ち替え120m、増し打ち40m。付帯部は標準仕様。」
 *
 * 方針：
 * - 指示文に「明記された数値」だけを数量として採用する（推測しない）
 * - 解析できなかった項目・不足情報は notes / missing として返し、画面で未確定表示する
 * - Claude API を使う場合も、出力された数値が原文に存在するかを validateAgainstSource で検証する
 */
import type { QtyKey } from "./types";
import type { BuildScope } from "./estimate-builder";

export interface ParsedInstruction {
  quantities: Partial<Record<QtyKey, number>>;
  planIds: string[];
  scope: Partial<BuildScope>;
  workType: string;
  notes: string[];
  missing: QtyKey[];
  evidence: Partial<Record<QtyKey, string>>; // 数量の根拠となった原文
}

const NUM = "([0-9]+(?:\\.[0-9]+)?)";
const AREA_UNIT = "(?:m2|平米|平方メートル|へいべい)";
const LEN_UNIT = "(?:m|メートル|ｍ)(?!2)";

export function normalize(text: string): string {
  return text
    .normalize("NFKC") // 全角数字・㎡ → 半角・m2
    .replace(/m²/g, "m2")
    .replace(/[,，](?=\d{3})/g, "")
    .replace(/\s+/g, " ");
}

interface QtyRule {
  key: QtyKey;
  labels: string[];
  unit: "area" | "len";
}

const QTY_RULES: QtyRule[] = [
  { key: "scaffoldArea", labels: ["足場"], unit: "area" },
  { key: "soffitArea", labels: ["軒天", "軒裏"], unit: "area" },
  { key: "balconyArea", labels: ["ベランダ防水", "バルコニー防水", "ベランダ", "バルコニー", "防水"], unit: "area" },
  { key: "wallArea", labels: ["外壁"], unit: "area" },
  { key: "roofArea", labels: ["屋根"], unit: "area" },
  { key: "gutterLength", labels: ["雨樋", "樋"], unit: "len" },
  { key: "fasciaLength", labels: ["破風", "鼻隠し"], unit: "len" },
  { key: "makuitaLength", labels: ["幕板"], unit: "len" },
  { key: "dripLength", labels: ["水切り", "水切"], unit: "len" },
  { key: "balconyRise", labels: ["立上り", "立ち上がり", "立上"], unit: "len" },
  { key: "sealingReplace", labels: ["打ち替え", "打ち換え", "打替え", "打替", "打換"], unit: "len" },
  { key: "sealingOverlay", labels: ["増し打ち", "増打ち", "増打", "増し打"], unit: "len" },
];

const PLAN_KEYWORDS: { id: string; words: string[] }[] = [
  { id: "pl-white", words: ["ホワイト", "ラジカル"] },
  { id: "pl-bronze", words: ["ブロンズ", "シリコン"] },
  { id: "pl-silver", words: ["シルバー", "フッ素", "ふっ素"] },
  { id: "pl-gold", words: ["ゴールド", "無機"] },
  { id: "pl-platinum", words: ["プラチナ", "光触媒"] },
];

export function parseInstruction(raw: string): ParsedInstruction {
  const text = normalize(raw);
  const quantities: Partial<Record<QtyKey, number>> = {};
  const evidence: Partial<Record<QtyKey, string>> = {};
  const notes: string[] = [];

  // 文を「、。,.;」で区切って順に解釈（「シーリングは打ち替え120m、増し打ち40m」に対応）
  const consumed: [number, number][] = [];
  for (const rule of QTY_RULES) {
    for (const label of rule.labels) {
      const unit = rule.unit === "area" ? AREA_UNIT : LEN_UNIT;
      // ラベル の後 12文字以内に 数値+単位
      const re = new RegExp(`${escapeRe(label)}[^0-9、。,;]{0,12}?${NUM}\\s*${unit}`, "g");
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const start = m.index;
        const end = start + m[0].length;
        if (consumed.some(([s, e]) => start < e && end > s)) continue;
        // 「屋根」が「屋根カバー」等の一部の場合でも数量は屋根面積として扱う
        if (quantities[rule.key] === undefined) {
          quantities[rule.key] = Number(m[1]);
          evidence[rule.key] = m[0].trim();
          consumed.push([start, end]);
        }
      }
      if (quantities[rule.key] !== undefined) break;
    }
  }

  // プラン
  const planIds: string[] = [];
  if (/(全プラン|全て?のプラン|5プラン|5種類)/.test(text)) {
    planIds.push(...PLAN_KEYWORDS.map((p) => p.id));
  } else {
    // 「ラジカルシリコン」はホワイト。それ以外の「シリコン」はブロンズとして扱う
    const t2 = text.replace(/ラジカルシリコン/g, "ラジカル");
    for (const p of PLAN_KEYWORDS) {
      if (p.words.some((w) => t2.includes(w))) planIds.push(p.id);
    }
  }

  // 工事範囲
  const roofCover = /屋根.{0,4}カバー|カバー工法.{0,6}屋根/.test(text);
  const wallCover = /外壁.{0,4}カバー/.test(text);
  const mentionsWall = /外壁/.test(text) || wallCover;
  const mentionsRoof = /屋根/.test(text);
  const scope: Partial<BuildScope> = {
    wall: mentionsWall && !wallCover,
    wallCover,
    roof: mentionsRoof && !roofCover,
    roofCover,
    sealing: /シーリング|コーキング|打ち?替|増し?打/.test(text),
    accessories: /付帯/.test(text) || /軒天|雨樋|破風|水切/.test(text),
    waterproof: /防水/.test(text),
    scaffold: !/足場(不要|なし|無し)/.test(text),
  };
  if (/足場(不要|なし|無し)/.test(text)) notes.push("足場不要の指示があります");
  if (/付帯[^。]{0,6}標準/.test(text)) notes.push("付帯部は標準仕様（軒天・雨樋・破風・水切り）で作成しました");

  let workType = "外装リフォーム工事";
  if (roofCover && mentionsWall) workType = "外壁塗装・屋根カバー工事";
  else if (roofCover) workType = "屋根カバー工事";
  else if (wallCover) workType = "外壁カバー工事";
  else if (mentionsWall && mentionsRoof) workType = "外壁・屋根塗装工事";
  else if (mentionsWall) workType = "外壁塗装工事";
  else if (mentionsRoof) workType = "屋根塗装工事";
  else if (scope.waterproof) workType = "防水工事";
  else if (scope.sealing) workType = "シーリング工事";

  // 不足情報の検出
  const missing: QtyKey[] = [];
  const need = (k: QtyKey, cond: boolean | undefined) => {
    if (cond && quantities[k] === undefined) missing.push(k);
  };
  need("wallArea", scope.wall || scope.wallCover);
  need("roofArea", scope.roof || scope.roofCover);
  need("sealingReplace", scope.sealing && /打ち?替|打ち?換/.test(text));
  need("sealingOverlay", scope.sealing && /増し?打/.test(text));
  need("scaffoldArea", scope.scaffold && (scope.wall || scope.roof || scope.roofCover || scope.wallCover));
  if (scope.accessories) {
    for (const k of ["soffitArea", "gutterLength", "fasciaLength", "dripLength"] as QtyKey[]) need(k, true);
  }
  need("balconyArea", scope.waterproof);

  if (planIds.length === 0) notes.push("プランの指定が見つかりませんでした。プランを選択してください");

  return { quantities, planIds, scope, workType, notes, missing, evidence };
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * AI（Claude）が抽出した数量が原文に実在するか検証する。
 * 原文に存在しない数値は「根拠なし」として破棄する。
 */
export function validateAgainstSource(raw: string, quantities: Partial<Record<QtyKey, number>>) {
  const text = normalize(raw);
  const numbers = new Set((text.match(/[0-9]+(?:\.[0-9]+)?/g) ?? []).map(Number));
  const accepted: Partial<Record<QtyKey, number>> = {};
  const rejected: { key: QtyKey; value: number }[] = [];
  for (const [k, v] of Object.entries(quantities) as [QtyKey, number][]) {
    if (typeof v === "number" && numbers.has(v)) accepted[k] = v;
    else rejected.push({ key: k, value: v });
  }
  return { accepted, rejected };
}
