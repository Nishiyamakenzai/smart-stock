/**
 * 建物診断の定義（部位・チェック項目・評価区分・劣化種別・補修工事との対応）
 * 実際の「外装劣化診断報告書」のチェック項目と評価1〜5の区分に準拠。
 */
import type { DeteriorationType, PartKey, PartSurvey, Rating } from "./types";

export interface CheckItemDef {
  id: string;
  label: string;
  measure?: string; // 測定値の単位（mm, %, 箇所）
}

export interface PartDef {
  key: PartKey;
  label: string;
  icon: string;
  group: "主要部位" | "付帯部" | "その他";
  checks: CheckItemDef[];
  typicalDeterioration: DeteriorationType[];
}

export const PARTS: PartDef[] = [
  {
    key: "wall",
    label: "外壁",
    icon: "▦",
    group: "主要部位",
    checks: [
      { id: "wall-damage", label: "外壁基材の破損・欠損" },
      { id: "wall-warp", label: "外壁基材の反り" },
      { id: "wall-crack", label: "外壁基材のひび割れ", measure: "mm" },
      { id: "wall-rust", label: "外壁基材の腐食・サビ" },
      { id: "wall-frost", label: "外壁基材の凍害" },
      { id: "wall-coating", label: "塗膜の劣化（チョーキング）" },
      { id: "wall-peel", label: "塗膜の剥離・浮き" },
      { id: "wall-moss", label: "苔・藻の繁殖" },
      { id: "wall-stain", label: "窓枠周辺のしみ" },
      { id: "wall-moisture", label: "外壁の含水率", measure: "%" },
    ],
    typicalDeterioration: ["チョーキング", "ひび割れ", "塗膜剥離", "色あせ", "コケ・藻・カビ", "反り・浮き"],
  },
  {
    key: "roof",
    label: "屋根",
    icon: "⌂",
    group: "主要部位",
    checks: [
      { id: "roof-damage", label: "屋根葺き材の破損・欠損" },
      { id: "roof-shift", label: "屋根葺き材のずれ" },
      { id: "roof-crack", label: "屋根葺き材のひび割れ" },
      { id: "roof-coating", label: "塗膜の劣化" },
      { id: "roof-peel", label: "塗膜の剥離・浮き" },
      { id: "roof-edge", label: "縁切りの不具合" },
      { id: "roof-moss", label: "苔・藻の繁殖" },
      { id: "ridge-rust", label: "棟板金のサビ" },
      { id: "ridge-nail", label: "棟板金の釘抜け・浮き" },
    ],
    typicalDeterioration: ["屋根材の割れ", "屋根材のずれ・浮き", "色あせ", "コケ・藻・カビ", "錆", "塗膜剥離"],
  },
  {
    key: "sealing",
    label: "シーリング",
    icon: "┃",
    group: "主要部位",
    checks: [
      { id: "seal-joint", label: "外壁目地シーリングの破断・欠損", measure: "mm" },
      { id: "seal-sash", label: "建具廻りシーリングの破断・欠損", measure: "mm" },
      { id: "seal-hard", label: "硬化・痩せ・肉やせ" },
      { id: "seal-adhesion", label: "接着破断（界面剥離）" },
    ],
    typicalDeterioration: ["シーリング破断", "シーリング硬化・痩せ"],
  },
  {
    key: "fascia",
    label: "破風・鼻隠し",
    icon: "◢",
    group: "付帯部",
    checks: [
      { id: "fascia-coating", label: "破風・鼻隠しの劣化・塗装の剥離" },
      { id: "fascia-rot", label: "腐食・欠損" },
    ],
    typicalDeterioration: ["塗膜剥離", "色あせ", "腐食"],
  },
  {
    key: "soffit",
    label: "軒天",
    icon: "▭",
    group: "付帯部",
    checks: [
      { id: "soffit-leak", label: "軒裏天井の雨漏りの跡" },
      { id: "soffit-coating", label: "表面塗装の劣化" },
      { id: "soffit-peel", label: "剥がれ・たわみ" },
    ],
    typicalDeterioration: ["雨漏り跡", "塗膜剥離", "コケ・藻・カビ"],
  },
  {
    key: "gutter",
    label: "雨樋",
    icon: "╤",
    group: "付帯部",
    checks: [
      { id: "gutter-slope", label: "勾配不良" },
      { id: "gutter-clog", label: "詰まり" },
      { id: "gutter-coating", label: "塗装の劣化・剥離" },
      { id: "gutter-fitting", label: "サビ・金具等の不具合" },
    ],
    typicalDeterioration: ["色あせ", "錆", "反り・浮き"],
  },
  {
    key: "shutter",
    label: "雨戸・戸袋",
    icon: "▤",
    group: "付帯部",
    checks: [
      { id: "shutter-rust", label: "サビ・腐食" },
      { id: "shutter-coating", label: "塗膜の劣化" },
    ],
    typicalDeterioration: ["錆", "色あせ"],
  },
  {
    key: "drip",
    label: "水切り",
    icon: "▁",
    group: "付帯部",
    checks: [
      { id: "drip-rust", label: "サビ・腐食" },
      { id: "drip-fitting", label: "水切り金具等の不具合" },
    ],
    typicalDeterioration: ["錆", "色あせ"],
  },
  {
    key: "balcony",
    label: "ベランダ",
    icon: "▬",
    group: "その他",
    checks: [
      { id: "balcony-layer", label: "防水層の劣化・破断" },
      { id: "balcony-drip", label: "水切り金具等の不具合" },
      { id: "balcony-corner", label: "出隅・入隅の劣化" },
      { id: "balcony-pond", label: "不陸・水はけ不良" },
      { id: "balcony-rail", label: "手すり・笠木のサビ" },
    ],
    typicalDeterioration: ["防水層の劣化", "錆", "ひび割れ"],
  },
  {
    key: "waterproof",
    label: "防水（陸屋根等）",
    icon: "≋",
    group: "その他",
    checks: [
      { id: "wp-layer", label: "防水塗膜の劣化" },
      { id: "wp-peel", label: "防水塗膜の浮き・剥離" },
      { id: "wp-pond", label: "不陸・水はけ不良" },
      { id: "wp-drain", label: "ドレン廻りの不具合" },
    ],
    typicalDeterioration: ["防水層の劣化", "塗膜剥離"],
  },
  {
    key: "foundation",
    label: "基礎",
    icon: "▙",
    group: "その他",
    checks: [
      { id: "fd-crack", label: "幅0.5mm以上のひび割れ", measure: "mm" },
      { id: "fd-chip", label: "深さ20mm以上の欠損", measure: "mm" },
      { id: "fd-concrete", label: "コンクリートの劣化" },
      { id: "fd-rustcrack", label: "サビ汁を伴うひび割れ" },
      { id: "fd-rebar", label: "鉄筋の露出" },
    ],
    typicalDeterioration: ["ひび割れ"],
  },
  {
    key: "other",
    label: "その他付帯部",
    icon: "◇",
    group: "その他",
    checks: [
      { id: "other-misc", label: "その他の不具合" },
      { id: "other-env", label: "周辺環境（湿気・樹木・鳥害等）" },
    ],
    typicalDeterioration: ["その他"],
  },
];

export const PART_MAP: Record<PartKey, PartDef> = Object.fromEntries(PARTS.map((p) => [p.key, p])) as Record<PartKey, PartDef>;

export const DETERIORATION_TYPES: DeteriorationType[] = [
  "ひび割れ",
  "チョーキング",
  "塗膜剥離",
  "色あせ",
  "コケ・藻・カビ",
  "シーリング破断",
  "シーリング硬化・痩せ",
  "錆",
  "屋根材の割れ",
  "屋根材のずれ・浮き",
  "防水層の劣化",
  "反り・浮き",
  "腐食",
  "雨漏り跡",
  "その他",
];

/** 評価区分（報告書「外部劣化診断事象の評価」） */
export const RATING_DEFS: Record<Rating, { short: string; long: string; tone: "ok" | "info" | "warn" | "alert" | "danger" }> = {
  1: { short: "異常なし", long: "早急な修繕等の対応を要するものでは無いと判断される程度の事象", tone: "ok" },
  2: { short: "修繕歴あり", long: "修繕履歴が確認できる事象", tone: "info" },
  3: { short: "注意", long: "明らかな事象ではないが、周辺の状況等から注意を要する事象", tone: "warn" },
  4: { short: "要修繕", long: "早急ではないが修繕を要する事象", tone: "alert" },
  5: { short: "早急修繕", long: "早急な修繕等の対応が必要とされる程度の事象", tone: "danger" },
};

export function emptyPartSurvey(): PartSurvey {
  return { status: "未調査", checks: {}, note: "", voiceNotes: [] };
}

/** 部位の総合評価 = チェック項目の最大評価 */
export function partRating(ps: PartSurvey | undefined): Rating | null {
  if (!ps || ps.status === "対象外") return null;
  let max = 0;
  for (const c of Object.values(ps.checks)) if (c.presence === "有" && c.rating && c.rating > max) max = c.rating;
  return max > 0 ? (max as Rating) : null;
}

/**
 * 劣化種別 → 推奨補修方法・見積項目コード（マスターの WorkItem.code）
 * 診断結果から見積の「AI提案」行を作る際の対応表。確定は必ず担当者が行う。
 */
export const REPAIR_MAP: Record<DeteriorationType, { method: string; workCodes: string[] }> = {
  ひび割れ: { method: "Vカット・Uカット後のシーリング充填、または微弾性フィラーによる下地調整を行います。構造クラックは別途補修を検討します。", workCodes: ["W-REPAIR"] },
  チョーキング: { method: "高圧洗浄で粉化物を除去し、下塗りで素地を固めたうえで上塗り2回の塗装を行います。", workCodes: ["W-WASH"] },
  塗膜剥離: { method: "脆弱な旧塗膜をケレンで除去し、密着性を高める下塗材を選定して再塗装します。", workCodes: ["W-REPAIR"] },
  色あせ: { method: "耐候性の高い上塗材による塗り替えで美観と保護機能を回復します。", workCodes: [] },
  "コケ・藻・カビ": { method: "高圧洗浄・バイオ洗浄で除去し、防藻・防カビ性のある塗料を選定します。", workCodes: ["W-WASH"] },
  シーリング破断: { method: "既存シーリングを撤去し、プライマー塗布後に高耐候シーリング材で打ち替えます。", workCodes: ["S-REPLACE"] },
  "シーリング硬化・痩せ": { method: "目地部は打ち替え、サッシ廻りは増し打ちで防水性を回復します。", workCodes: ["S-REPLACE", "S-OVERLAY"] },
  錆: { method: "ケレンで錆を除去し、錆止め塗装の上に付帯部用上塗材を2回塗りします。", workCodes: ["A-DRIP", "A-FASCIA"] },
  屋根材の割れ: { method: "割れ・欠損部の差し替えまたは補修を行い、劣化が広範囲の場合はカバー工法を検討します。", workCodes: ["R-REPAIR"] },
  "屋根材のずれ・浮き": { method: "固定状態を確認し、ずれの補修・棟板金の釘打ち直しを行います。", workCodes: ["R-REPAIR"] },
  防水層の劣化: { method: "既存防水層の状態に応じてトップコート塗り替え、またはウレタン防水を施工します。", workCodes: ["WP-URETHANE", "WP-RISE"] },
  "反り・浮き": { method: "ビス留めによる固定・部分張替えを行ったうえで塗装します。", workCodes: ["W-REPAIR"] },
  腐食: { method: "腐食部の交換または補修後に塗装します。", workCodes: ["W-REPAIR"] },
  雨漏り跡: { method: "雨水の浸入経路を特定する追加調査（散水調査等）を推奨します。", workCodes: [] },
  その他: { method: "現地で詳細を確認のうえ、適切な補修方法をご提案します。", workCodes: [] },
};

export function partLabel(key: PartKey | undefined): string {
  return key ? PART_MAP[key]?.label ?? key : "未分類";
}
