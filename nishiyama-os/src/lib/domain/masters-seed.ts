/**
 * 見積マスターの初期データ（サンプル）
 *
 * ※ 単価・原価はすべてプロトタイプ用のサンプル値です。実運用前に必ず
 *    マスター管理画面（管理者のみ）で自社の単価に置き換えてください。
 */
import type { EstimateSettings, Paint, PlanTemplate, WorkItem } from "./types";

const c = (material: number, labor: number, subcontract = 0) => ({ material, labor, subcontract });

export const SEED_WORK_ITEMS: WorkItem[] = [
  // 仮設工事
  { id: "wi-scaffold", code: "T-SCAFFOLD", category: "仮設工事", name: "足場", spec: ["防犯足場（警告表示、センサーライト、ダミーカメラ設置）"], unit: "㎡", unitPrice: 700, cost: c(0, 0, 480), qtyKey: "scaffoldArea", active: true },
  { id: "wi-sheet", code: "T-SHEET", category: "仮設工事", name: "養生シート", spec: [], unit: "㎡", unitPrice: 200, cost: c(0, 0, 120), qtyKey: "scaffoldArea", active: true },
  { id: "wi-stairs", code: "T-STAIRS", category: "仮設工事", name: "昇降階段", spec: [], unit: "基", unitPrice: 5000, cost: c(0, 0, 3000), active: true },
  // 外壁工事
  { id: "wi-w-wash", code: "W-WASH", category: "外壁工事", name: "高圧洗浄", spec: ["150kg圧の高圧洗浄機を使用"], unit: "㎡", unitPrice: 200, cost: c(10, 90), qtyKey: "wallArea", productivity: 0.004, active: true },
  { id: "wi-w-cure", code: "W-CURE", category: "外壁工事", name: "養生", spec: ["窓・ドア・床などの非塗装箇所"], unit: "㎡", unitPrice: 200, cost: c(30, 80), qtyKey: "wallArea", productivity: 0.004, active: true },
  { id: "wi-w-repair", code: "W-REPAIR", category: "外壁工事", name: "下地処理/下地補修", spec: ["クラック補修/脆弱部除去/モルタル補修 等", "付帯部目荒らし作業"], unit: "式", unitPrice: 40000, cost: c(8000, 16000), active: true },
  { id: "wi-s-replace", code: "S-REPLACE", category: "外壁工事", name: "ｼｰﾘﾝｸﾞ(打替)", spec: ["高耐候シーリング材", "目地部分", "専用プライマー塗布"], unit: "m", unitPrice: 1000, cost: c(250, 350), qtyKey: "sealingReplace", active: true },
  { id: "wi-s-overlay", code: "S-OVERLAY", category: "外壁工事", name: "ｼｰﾘﾝｸﾞ(増打)", spec: ["高耐候シーリング材", "サッシ部・幕板上部", "専用プライマー塗布"], unit: "m", unitPrice: 700, cost: c(180, 250), qtyKey: "sealingOverlay", active: true },
  { id: "wi-w-labor3", code: "W-LABOR3", category: "外壁工事", name: "施工費", spec: ["ローラー3回塗り"], unit: "㎡", unitPrice: 2100, cost: c(0, 1300), qtyKey: "wallArea", productivity: 0.02, active: true },
  { id: "wi-w-photocat", code: "W-PHOTOCAT", category: "外壁工事", name: "光触媒コーティング", spec: ["光触媒コーティング剤", "23〜28年耐久"], unit: "㎡", unitPrice: 800, cost: c(300, 200), qtyKey: "wallArea", active: true },
  // 屋根工事
  { id: "wi-r-wash", code: "R-WASH", category: "屋根工事", name: "高圧洗浄", spec: ["150kg圧の高圧洗浄機を使用"], unit: "㎡", unitPrice: 200, cost: c(10, 90), qtyKey: "roofArea", active: true },
  { id: "wi-r-keren", code: "R-KEREN", category: "屋根工事", name: "ｹﾚﾝ作業", spec: ["目荒らし作業"], unit: "㎡", unitPrice: 250, cost: c(20, 130), qtyKey: "roofArea", active: true },
  { id: "wi-r-repair", code: "R-REPAIR", category: "屋根工事", name: "屋根材補修・棟板金釘打ち直し", spec: ["割れ・ずれ部の補修", "棟板金の固定"], unit: "式", unitPrice: 30000, cost: c(6000, 12000), active: true },
  { id: "wi-r-labor2", code: "R-LABOR2", category: "屋根工事", name: "施工費", spec: ["ローラー2回塗り"], unit: "㎡", unitPrice: 1500, cost: c(0, 950), qtyKey: "roofArea", active: true },
  { id: "wi-r-labor3", code: "R-LABOR3", category: "屋根工事", name: "施工費", spec: ["ローラー3回塗り"], unit: "㎡", unitPrice: 2100, cost: c(0, 1300), qtyKey: "roofArea", active: true },
  // 付帯塗装工事
  { id: "wi-a-soffit", code: "A-SOFFIT", category: "付帯塗装工事", name: "軒天塗装", spec: ["水性形一液内外壁用アクリル系上塗材", "2回塗り"], unit: "㎡", unitPrice: 1200, cost: c(250, 450), qtyKey: "soffitArea", active: true },
  { id: "wi-a-gutter", code: "A-GUTTER", category: "付帯塗装工事", name: "雨樋塗装", spec: ["弱溶剤形一液付帯部用フッ素系上塗材", "2回塗り"], unit: "m", unitPrice: 900, cost: c(150, 380), qtyKey: "gutterLength", active: true },
  { id: "wi-a-fascia", code: "A-FASCIA", category: "付帯塗装工事", name: "破風板・鼻隠し塗装", spec: ["弱溶剤形一液付帯部用フッ素系上塗材", "下塗り1回・上塗り2回"], unit: "m", unitPrice: 1000, cost: c(160, 420), qtyKey: "fasciaLength", active: true },
  { id: "wi-a-drip", code: "A-DRIP", category: "付帯塗装工事", name: "水切り", spec: ["錆止め塗装一回", "弱溶剤形一液付帯部用フッ素系上塗材 二回塗り"], unit: "m", unitPrice: 400, cost: c(60, 170), qtyKey: "dripLength", active: true },
  { id: "wi-a-makuita", code: "A-MAKUITA", category: "付帯塗装工事", name: "幕板塗装", spec: ["破風仕様"], unit: "m", unitPrice: 1000, cost: c(160, 420), qtyKey: "makuitaLength", active: true },
  // 防水工事
  { id: "wi-wp-remove", code: "WP-REMOVE", category: "防水工事", name: "既存シート撤去", spec: [], unit: "㎡", unitPrice: 5000, cost: c(0, 0, 3200), qtyKey: "balconyArea", active: true },
  { id: "wi-wp-urethane", code: "WP-URETHANE", category: "防水工事", name: "ウレタン防水密着工法（平場）", spec: ["プライマー込み3工程"], unit: "㎡", unitPrice: 9800, cost: c(2500, 0, 4000), qtyKey: "balconyArea", active: true },
  { id: "wi-wp-rise", code: "WP-RISE", category: "防水工事", name: "ウレタン防水密着工法（立上）", spec: [], unit: "m", unitPrice: 2300, cost: c(500, 0, 1000), qtyKey: "balconyRise", active: true },
  // カバー工事
  { id: "wi-c-roof", code: "C-ROOF", category: "カバー工事", name: "屋根カバー工法（金属屋根）", spec: ["改質アスファルトルーフィング", "ガルバリウム鋼板 横葺き", "役物・棟板金一式含む"], unit: "㎡", unitPrice: 12000, cost: c(5200, 0, 3000), qtyKey: "roofArea", active: true },
  { id: "wi-c-wall", code: "C-WALL", category: "カバー工事", name: "外壁カバー工法（金属サイディング）", spec: ["胴縁下地", "金属サイディング張り", "役物一式含む"], unit: "㎡", unitPrice: 11000, cost: c(4800, 0, 3000), qtyKey: "wallArea", active: true },
  // 諸経費
  { id: "wi-e-misc", code: "E-MISC", category: "諸経費", name: "諸経費", spec: ["現場管理費、運搬費、廃材処理費", "いえかるて発行費（国土交通省推奨住宅履歴情報サービス）"], unit: "式", unitPrice: 80000, cost: c(0, 30000, 10000), active: true },
];

const P = (p: Omit<Paint, "active" | "lossRate"> & { lossRate?: number }): Paint => ({ lossRate: 0.05, active: true, ...p });

export const SEED_PAINTS: Paint[] = [
  P({ id: "pt-sealer", maker: "アステックペイント", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ ｴﾎﾟﾊﾟﾜｰｼｰﾗｰ", role: "下塗", target: "外壁", resin: "エポキシ", description: "水性形一液屋根外壁用エポキシ系下塗材", coats: 1, canKg: 15, coverageMin: 0.13, coverageMax: 0.2, pricePerCan: 21000, costPerCan: 13000 }),
  P({ id: "pt-radical-z", maker: "アステックペイント", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ ｽｰﾊﾟｰﾗｼﾞｶﾙｼﾘｺﾝZ(艶有)", role: "上塗", target: "外壁", resin: "ラジカル制御シリコン", description: "水性形一液外壁用シリコン系上塗材", coats: 2, canKg: 15, coverageMin: 0.25, coverageMax: 0.35, pricePerCan: 16000, costPerCan: 9500, durability: "10〜12年耐久" }),
  P({ id: "pt-pt-silicon", maker: "アステックペイント", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ ﾌﾟﾗﾁﾅｼﾘｺﾝREVO2000-IR(艶有)", role: "上塗", target: "外壁", resin: "シリコン", description: "水性形一液外壁用遮熱シリコン系上塗材", coats: 2, canKg: 15, coverageMin: 0.25, coverageMax: 0.35, pricePerCan: 34000, costPerCan: 21000, durability: "14〜17年耐久" }),
  P({ id: "pt-pt-fluoro", maker: "アステックペイント", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ ﾌﾟﾗﾁﾅﾌｯ素REVO2000-IR(艶有)", role: "上塗", target: "外壁", resin: "フッ素", description: "水性形一液外壁用遮熱フッ素系上塗材", coats: 2, canKg: 15, coverageMin: 0.25, coverageMax: 0.35, pricePerCan: 63000, costPerCan: 40000, durability: "17〜21年耐久" }),
  P({ id: "pt-refine-mf", maker: "アステックペイント", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ 超低汚染ﾌﾟﾗﾁﾅﾘﾌｧｲﾝ2000MF-IR(艶有)", role: "上塗", target: "外壁", resin: "無機", description: "水性形二液外壁用低汚染遮熱無機上塗材", coats: 2, canKg: 15, coverageMin: 0.3, coverageMax: 0.4, pricePerCan: 95000, costPerCan: 60000, durability: "21〜26年耐久" }),
  P({ id: "pt-metal-jy", maker: "アステックペイント", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ ｴﾎﾟﾊﾟﾜｰﾒﾀﾙJY", role: "下塗", target: "屋根", resin: "変性エポキシ", description: "弱溶剤形二液金属屋根外壁用変性エポキシ系下塗材", coats: 1, canKg: 16, coverageMin: 0.14, coverageMax: 0.17, pricePerCan: 47000, costPerCan: 29000 }),
  P({ id: "pt-shanetsu-one", maker: "アステックペイント", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ ｼｬﾈﾂﾄｯﾌﾟﾜﾝSi-JY", role: "上塗", target: "屋根", resin: "シリコン", description: "弱溶剤形二液金属屋根外壁用遮熱シリコン系上塗材", coats: 2, canKg: 16, coverageMin: 0.24, coverageMax: 0.32, pricePerCan: 84000, costPerCan: 52000 }),
  P({ id: "pt-super-shanetsu", maker: "アステックペイント", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ ｽｰﾊﾟｰｼｬﾈﾂｻｰﾓSi", role: "上塗", target: "屋根", resin: "シリコン", description: "弱溶剤形二液屋根用遮熱シリコン系上塗材", coats: 2, canKg: 15, coverageMin: 0.25, coverageMax: 0.36, pricePerCan: 57000, costPerCan: 35000 }),
  P({ id: "pt-ex-coat", maker: "アステックペイント", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ 超耐候無機EXｺｰﾄJY-IR", role: "上塗", target: "屋根", resin: "無機", description: "弱溶剤形二液屋根用遮熱変性無機系上塗材", coats: 2, canKg: 16, coverageMin: 0.24, coverageMax: 0.28, pricePerCan: 125000, costPerCan: 80000 }),
];

export const SEED_PLANS: PlanTemplate[] = [
  { id: "pl-white", name: "ホワイトプラン", color: "#9ca3af", description: "価格と性能のバランスに優れたベーシックな塗料。汎用性が高く使い勝手に優れている。", wallPaintIds: ["pt-sealer", "pt-radical-z"], roofPaintIds: ["pt-shanetsu-one"], wallLaborItemId: "wi-w-labor3", roofLaborItemId: "wi-r-labor2", warrantyWallYears: 5, warrantyRoofYears: 5, durabilityText: "10年〜12年", sortOrder: 1, active: true },
  { id: "pl-bronze", name: "ブロンズプラン", color: "#a07a2c", description: "シロキサン結合のコントロールにより、塗膜の緻密化と親水化を向上させた遮熱シリコン塗料。", wallPaintIds: ["pt-sealer", "pt-pt-silicon"], roofPaintIds: ["pt-metal-jy", "pt-super-shanetsu"], wallLaborItemId: "wi-w-labor3", roofLaborItemId: "wi-r-labor3", warrantyWallYears: 6, warrantyRoofYears: 6, durabilityText: "14年〜17年", sortOrder: 2, active: true },
  { id: "pl-silver", name: "シルバープラン", color: "#15924a", description: "炭素とフッ素の強い結合力により、優れた耐久性・耐候性を持つフッ素塗料。塗り替え頻度を減らせる。", wallPaintIds: ["pt-sealer", "pt-pt-fluoro"], roofPaintIds: ["pt-metal-jy", "pt-ex-coat"], wallLaborItemId: "wi-w-labor3", roofLaborItemId: "wi-r-labor3", warrantyWallYears: 7, warrantyRoofYears: 7, durabilityText: "17年〜21年", sortOrder: 3, active: true },
  { id: "pl-gold", name: "ゴールドプラン", color: "#f39800", description: "無機成分と光安定剤を配合し、超低汚染性と高い耐候性・遮熱性を兼ね備えた最上位クラスの塗料。", wallPaintIds: ["pt-sealer", "pt-refine-mf"], roofPaintIds: ["pt-metal-jy", "pt-ex-coat"], wallLaborItemId: "wi-w-labor3", roofLaborItemId: "wi-r-labor3", warrantyWallYears: 10, warrantyRoofYears: 10, durabilityText: "21年〜26年", sortOrder: 4, active: true },
  { id: "pl-platinum", name: "プラチナプラン", color: "#8e1b8e", description: "ゴールドプランの仕様に光触媒コーティングを加え、美観を長期間維持する最上位プラン。", wallPaintIds: ["pt-sealer", "pt-refine-mf"], roofPaintIds: ["pt-metal-jy", "pt-ex-coat"], wallLaborItemId: "wi-w-labor3", roofLaborItemId: "wi-r-labor3", warrantyWallYears: 10, warrantyRoofYears: 10, durabilityText: "23年〜28年", sortOrder: 5, active: true },
];

export const DEFAULT_SETTINGS: EstimateSettings = {
  taxRate: 0.1,
  taxRounding: "floor",
  lineRounding: "floor",
  canDecimals: 2,
  discountUnit: 10000,
  marginWarnBelow: 0.3,
  marginBlockBelow: 0.2,
  loanRate: 0.03375,
  loanMonths: [60, 84, 120],
  validDays: 31,
};
