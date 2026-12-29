/**
 * NISHIYAMA OS ドメインモデル
 *
 * すべての業務データは 顧客ID(customerId) / 物件ID(propertyId) / 案件ID(caseId) で連携する。
 * ここでの型は docs/schema.sql（PostgreSQL / Supabase）のテーブル定義と1対1で対応させている。
 */

export type ID = string;
export type ISODate = string; // YYYY-MM-DD
export type ISODateTime = string;

// ───────── 組織・ユーザー ─────────
export type Role = "admin" | "subadmin" | "manager" | "sales" | "construction" | "craftsman";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "管理者（社長）",
  subadmin: "管理者（その他）",
  manager: "店長・承認者",
  sales: "営業",
  construction: "施工管理",
  craftsman: "職人（在庫のみ）",
};
export const ROLES = Object.keys(ROLE_LABEL) as Role[];
/** 役職でできること（承認するときに見る） */
export const ROLE_DESC: Record<Role, string> = {
  admin: "すべて。社員の承認・役職決めもできる",
  subadmin: "すべて見られて直せる（社員の承認・役職決めは社長だけ）",
  manager: "全部見られて直せる。単価マスター・会社情報・設定・連携は変えられない",
  sales: "全部見られて直せる。単価マスター・会社情報・設定・連携は変えられない",
  construction: "全部見られて直せる。単価マスター・会社情報・設定・連携は変えられない",
  craftsman: "在庫だけ見られて直せる（入庫・出庫・品目）。ほかの画面は開けない",
};

export interface Store {
  id: ID;
  name: string;
}

export interface User {
  id: ID;
  name: string;
  role: Role;
  storeId: ID;
  title?: string;
  phone?: string;
  email?: string;
}

export interface CompanyProfile {
  companyName: string;
  brandName: string; // 屋号
  postalCode: string;
  address: string;
  tel: string;
  fax: string;
  invoiceNumber: string; // 適格請求書発行事業者登録番号
  logoDataUrl?: string;
  reportFooterNote: string;
  estimateNote: string;
  /** 発注書に載せる本社（空欄なら上の住所） */
  hqPostalCode?: string;
  hqAddress?: string;
  /** 代表者（例：代表取締役　〇〇 〇〇） */
  representative?: string;
  /** 社印・代表印の画像（発注書の印影欄） */
  sealDataUrl?: string;
  repSealDataUrl?: string;
  /** Googleの口コミ投稿ページのURL（口コミ依頼の文面に入れる） */
  reviewUrl?: string;
  /** 請求書の振込先（例：〇〇銀行 〇〇支店 普通 1234567） */
  bankName?: string;
  bankBranch?: string;
  bankAccountType?: string;
  bankAccountNumber?: string;
  /** 現場管理シートの「現場責任者」にいつも入れる名前（空なら案件の施工担当） */
  siteManager?: string;
  /** 口座名義（空なら会社名＋代表者） */
  bankAccountHolder?: string;
}

// ───────── 顧客・物件・案件 ─────────
export interface Customer {
  id: ID;
  storeId: ID;
  name: string;
  kana?: string;
  phone?: string;
  email?: string;
  postalCode?: string;
  address?: string;
  note?: string;
  externalRefs?: ExternalRef[];
  /** 公式LINEの友だち（Messaging API の userId）と表示名。紐付けると「確認して送信」できる */
  lineUserId?: string;
  lineName?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/** 外部システムのIDとの対応表（現場ポケット・ペイントブレイン等） */
export interface ExternalRef {
  system: ExternalSystemKey;
  externalId: string;
  syncedAt?: ISODateTime;
}

export type ExternalSystemKey = "genba_pocket" | "paint_brain" | "smart_stock" | "coatex" | "andon";

export type QtySource = "図面" | "実測" | "CAD" | "推定" | "未確定";

export interface QtyValue {
  value: number | null;
  source: QtySource;
  note?: string;
}

/** 積算数量（外装リフォーム図面・実測から） */
export type QtyKey =
  | "wallArea"
  | "roofArea"
  | "scaffoldArea"
  | "soffitArea"
  | "gutterLength"
  | "fasciaLength"
  | "makuitaLength"
  | "dripLength"
  | "sealingReplace"
  | "sealingOverlay"
  | "balconyArea"
  | "balconyRise"
  | "perimeter";

export const QTY_DEFS: Record<QtyKey, { label: string; unit: "㎡" | "m"; hint?: string }> = {
  wallArea: { label: "外壁 塗装面積", unit: "㎡" },
  roofArea: { label: "屋根 塗装面積", unit: "㎡" },
  scaffoldArea: { label: "足場 架面積", unit: "㎡", hint: "図面または実測で確定してください" },
  soffitArea: { label: "軒天 面積", unit: "㎡" },
  gutterLength: { label: "雨樋 長さ（軒樋＋竪樋）", unit: "m" },
  fasciaLength: { label: "破風・鼻隠し 長さ", unit: "m" },
  makuitaLength: { label: "幕板 長さ", unit: "m" },
  dripLength: { label: "水切り 長さ", unit: "m" },
  sealingReplace: { label: "シーリング 打替え", unit: "m" },
  sealingOverlay: { label: "シーリング 増し打ち", unit: "m" },
  balconyArea: { label: "ベランダ防水 平場", unit: "㎡" },
  balconyRise: { label: "ベランダ防水 立上り", unit: "m" },
  perimeter: { label: "1F 外周長", unit: "m" },
};

export type Quantities = Partial<Record<QtyKey, QtyValue>>;

export interface Property {
  id: ID;
  customerId: ID;
  name: string; // 〇〇様邸
  address: string;
  buildingType: string; // 戸建・アパート・店舗 等
  structure: string; // 木造（在来工法）等
  builtYear?: number;
  floors?: number;
  roofMaterial?: string;
  wallMaterial?: string;
  paintHistory?: string;
  totalFloorArea?: number;
  quantities: Quantities;
  drawingMediaIds: ID[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type CaseStatus =
  | "問合せ"
  | "現地調査"
  | "診断書作成"
  | "見積作成"
  | "提出済"
  | "商談中"
  | "契約"
  | "施工中"
  | "完工"
  | "失注";

export const CASE_STATUSES: CaseStatus[] = [
  "問合せ",
  "現地調査",
  "診断書作成",
  "見積作成",
  "提出済",
  "商談中",
  "契約",
  "施工中",
  "完工",
  "失注",
];

export interface Case {
  id: ID;
  storeId: ID;
  customerId: ID;
  propertyId: ID;
  title: string;
  status: CaseStatus;
  salesUserId: ID;
  constructionUserId?: ID;
  inquiryDate?: ISODate;
  surveyDate?: ISODate;
  memo?: string;
  /** 反響媒体（どこから問合せが来たか） */
  source?: InquirySource;
  /** 下請け案件（元請けから請けた工事）。目標粗利率が変わる */
  /** 登録のときに「COATEXにすでにある案件を使う」を選んだ：経営管理のこの案件（ID）を、契約したときに使う */
  /** 発注書・請求書・領収書を「不要」にした（この案件では作らない） */
  docSkip?: Partial<Record<DocKind, DocSkip>>;
  mqProjectId?: string;
  subcontract?: boolean;
  /** アフターフォロー（点検・口コミ依頼）の記録 */
  afterCare?: { key: string; doneAt: string; skipped?: boolean; note?: string }[];
  /** 次回アクション（追客）予定日と内容 */
  nextActionDate?: ISODate;
  nextAction?: string;
  /** 見込み度 A=今月契約見込み B=検討中 C=長期 */
  heat?: "A" | "B" | "C";
  /** 見込み金額（税込）。見積がまだない案件の着地見込みに使う */
  expectedAmount?: number;
  lostReason?: string;
  /**
   * 営業速報・実績の集計に使う値（NOSで手入力したもの）。自動で取れる値（見積・契約・ANDONの工程）より優先する
   * 金額はすべて税抜
   */
  kpi?: CaseKpi;
  /** 登録した人 */
  createdBy?: ID;
  /** 工事種別（手で選んだもの）。経営管理の種別の振り分けで一番に使う */
  workType?: string;
  /** OneDrive（共有ドキュメント）でのこの案件のフォルダ（ライブラリの一番上からの場所） */
  driveFolder?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/** 発生源（PAINT BRAINと同じ分け方）。以前の選択肢（チラシ・紹介 など）で入っているものはそのまま残す */
export type InquirySource = string;
export const INQUIRY_SOURCES: InquirySource[] = [
  "PQAセミナー",
  "自社勉強会",
  "リフォーム相談会",
  "郵便局相談会",
  "スーパーイベント",
  "キャンペーンチラシ",
  "定番チラシ",
  "その他チラシ",
  "地域情報誌広告",
  "広報誌広告",
  "来店",
  "野立て看板",
  "ホームページ",
  "ランディングページ（LP）",
  "WEB広告",
  "ポータルサイト",
  "LINE",
  "YouTube",
  "Instagram",
  "現場見学会",
  "現場近隣",
  "営業活動（TP）",
  "知人からの紹介",
  "社員からの紹介",
  "顧客からの紹介",
  "本部からの紹介",
  "法人からの紹介",
  "OB顧客",
  "追加工事依頼",
  "カイゼンREペイント",
  "自社テレアポ",
  "紹介サイト等（塗装以外）",
  "その他",
];

// ───────── 追客・連絡履歴 ─────────
export type ContactChannel = "電話" | "LINE" | "訪問" | "メール" | "来店" | "その他";
export const CONTACT_CHANNELS: ContactChannel[] = ["電話", "LINE", "訪問", "メール", "来店", "その他"];

export interface ContactLog {
  id: ID;
  caseId: ID;
  at: ISODateTime;
  userId: ID;
  channel: ContactChannel;
  note: string;
  /** お客様の反応 */
  reaction?: "前向き" | "検討中" | "保留" | "断り";
}

// ───────── 契約・入金 ─────────
export interface PaymentTerm {
  id: ID;
  label: string; // 着手金・中間金・完工金
  rate: number; // 0〜1（税込契約金額に対する割合）
  amount: number; // 税込
  dueDate?: ISODate;
  paidAt?: ISODate;
  paidAmount?: number;
}

export type ContractStatus = "下書き" | "承認待ち" | "締結済" | "取消";

export interface CaseKpi {
  estimateDate?: ISODate;
  contractDate?: ISODate;
  contractAmount?: number;
  /** 「完工」ボタンで確定した完工（取り消すと消える） */
  completion?: { date: ISODate; amount: number; at: ISODateTime; by: ID; prevStatus?: CaseStatus; closedProcess?: boolean };
  /** 完工ボタンを使わずに入れた完工日・金額 */
  completedDate?: ISODate;
  completedAmount?: number;
  /** 「前期に終わった案件など、今期の集計に関係ない」とした（足りない項目の一覧に出さない） */
  outOfScope?: boolean;
}

export interface Contract {
  id: ID;
  caseId: ID;
  estimateId: ID;
  planId: ID;
  number: string;
  status: ContractStatus;
  planName: string;
  contractDate: ISODate;
  /** 契約日を人が入れた（または確かめた）。無い古い契約は、作った日が入っているだけのことがある */
  contractDateSet?: boolean;
  startDate?: ISODate; // 着工予定
  endDate?: ISODate; // 完工予定
  subtotal: number; // 税抜（値引後）
  tax: number;
  total: number; // 税込
  cost: number | null; // 原価（承認者のみ閲覧）
  payments: PaymentTerm[];
  /** 契約仕様（塗料・色） */
  colors: { part: string; color: string }[];
  specialNote: string;
  /** 契約後の追加工事（完工金に上乗せして請求） */
  additions?: AdditionalWork[];
  /** 発行した請求書（領収書もここに付く） */
  invoices?: Invoice[];
  /** 請求書とは別に作った・取り込んだ領収書 */
  receipts?: Receipt[];
  createdBy: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  approvedBy?: ID;
  approvedAt?: ISODateTime;
}

export interface AdditionalWork {
  id: ID;
  name: string;
  date: ISODate;
  subtotal: number; // 税抜
  tax: number;
  total: number; // 税込
  /** 追加見積から入ったもの（その見積のID・番号） */
  estimateId?: ID;
  no?: number;
  /** 原価（税抜）。分かるときだけ（経営管理の仮計上に使う） */
  cost?: number;
}

/** 追加見積の状態。「承認済み」だけが契約金額（売上）に入る */
export type AdditionState = "作成中" | "提出済み" | "承認済み" | "見送り";
export const ADDITION_STATES: AdditionState[] = ["作成中", "提出済み", "承認済み", "見送り"];

export interface InvoiceLine {
  label: string;
  /** 税込 */
  amount: number;
}

/** 外部から取り込んだ書類のファイル（PDF・画像） */
export interface ImportedFile {
  blobKey: string;
  fileName: string;
  mimeType: string;
}

/** 取り込んだ現場シート：原本＋書き込み（あとから直せる）＋書き込みを焼き込んだPDF */
export interface ImportedSheetFile extends ImportedFile {
  at: ISODateTime;
  by: ID;
  edits?: import("./sheet-edit").SheetEdits;
  editedBlobKey?: string;
  editedAt?: ISODateTime;
  editedBy?: ID;
}

/** 書類を「不要」にした記録（発注書・請求書・領収書） */
export type DocKind = "order" | "invoice" | "receipt";
export interface DocSkip {
  reason: string;
  by: ID;
  at: ISODateTime;
}

/** 請求書とは別に作る領収書（現金で受け取った・請求書なしで入金があった・外部で作った領収書を取り込んだ など） */
export interface Receipt {
  id: ID;
  number: string;
  issueDate: ISODate;
  paidAt: ISODate;
  /** 税込 */
  amount: number;
  proviso: string;
  /** お支払方法（銀行振込・現金 など） */
  method?: string;
  /** この入金で受け取った支払条件 */
  paymentId?: ID;
  imported?: ImportedFile;
  createdBy: ID;
  createdAt: ISODateTime;
}

export interface Invoice {
  id: ID;
  /** 請求書No.（例 2612-261218-01） */
  number: string;
  kind: "着手金" | "完工金" | "その他";
  issueDate: ISODate;
  dueDate: ISODate;
  /** 今回請求金額の内訳（税込） */
  lines: InvoiceLine[];
  /** この請求で受け取る支払条件（入金記録と結びつける） */
  paymentIds: ID[];
  /** 工事内容（空なら契約のプラン名。追加工事があるときは「内訳をご参照ください」） */
  workContent?: string;
  note?: string;
  createdBy: ID;
  createdAt: ISODateTime;
  /** 領収書（入金後に発行） */
  receipt?: { number: string; issueDate: ISODate; paidAt: ISODate; amount: number; proviso: string };
  /** 外部で作った請求書を取り込んだもの */
  imported?: ImportedFile;
}

export interface Goals {
  /** 月間契約金額の目標（税込） */
  monthlyContract: number;
  /** 月間契約件数の目標 */
  monthlyContractCount: number;
  /** 月間問合せ件数の目標 */
  monthlyInquiry: number;
  /** 粗利率の目標 */
  marginTarget: number;
  /** 何日連絡がないと追客アラートを出すか */
  followUpDays: number;
}

// ───────── 現地調査 ─────────
export type PartKey =
  | "wall"
  | "roof"
  | "sealing"
  | "fascia"
  | "soffit"
  | "gutter"
  | "shutter"
  | "drip"
  | "balcony"
  | "waterproof"
  | "foundation"
  | "other";

export type Presence = "有" | "無" | "対象外";
export type Rating = 1 | 2 | 3 | 4 | 5;

export interface CheckResult {
  presence: Presence | null;
  rating: Rating | null;
  value?: string; // 幅・深さ・含水率などの測定値
}

export interface VoiceNote {
  id: ID;
  text: string;
  createdAt: ISODateTime;
  mediaId?: ID; // 紐付けた写真
  audioMediaId?: ID;
}

export interface PartSurvey {
  status: "未調査" | "調査中" | "調査済" | "対象外";
  checks: Record<string, CheckResult>;
  note: string;
  voiceNotes: VoiceNote[];
}

export interface Survey {
  id: ID;
  caseId: ID;
  surveyDate: ISODate;
  surveyorId: ID;
  weather?: string;
  parts: Partial<Record<PartKey, PartSurvey>>;
  overallNote: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type Direction = "北" | "北東" | "東" | "南東" | "南" | "南西" | "西" | "北西" | "全景" | "上空" | "-";

export interface Media {
  id: ID;
  caseId: ID;
  kind: "photo" | "video" | "audio" | "drawing" | "document";
  blobKey: ID; // IndexedDB / Storage のキー
  annotatedBlobKey?: ID; // Apple Pencil 書き込み後の画像（原本は保持）
  mimeType: string;
  fileName?: string;
  part?: PartKey;
  direction?: Direction;
  deteriorationTypes: DeteriorationType[];
  caption: string;
  takenAt: ISODateTime;
  uploadedAt: ISODateTime;
  uploadedBy: ID;
  useInReport: boolean;
  transcript?: string;
  width?: number;
  height?: number;
}

export type DeteriorationType =
  | "ひび割れ"
  | "チョーキング"
  | "塗膜剥離"
  | "色あせ"
  | "コケ・藻・カビ"
  | "シーリング破断"
  | "シーリング硬化・痩せ"
  | "錆"
  | "屋根材の割れ"
  | "屋根材のずれ・浮き"
  | "防水層の劣化"
  | "反り・浮き"
  | "腐食"
  | "雨漏り跡"
  | "その他";

export type FindingStatus = "候補" | "承認" | "修正済" | "却下";

/** 劣化所見。AIの候補と担当者の確定を status / source で明確に区別する */
export interface Finding {
  id: ID;
  caseId: ID;
  mediaId?: ID;
  part: PartKey;
  type: DeteriorationType;
  severity: Rating; // 1〜5（報告書の評価区分）
  confidence?: number; // 0〜1（AIのみ）
  evidence: string; // 確認根拠
  uncertainty?: string; // 不確実性
  additionalChecks: string[]; // 追加確認事項
  location?: string;
  source: "AI" | "担当者";
  aiMode?: "claude" | "demo";
  status: FindingStatus;
  reviewedBy?: ID;
  reviewedAt?: ISODateTime;
  createdAt: ISODateTime;
}

// ───────── 診断報告書 ─────────
export type ReportSectionKey =
  | "cover"
  | "overview"
  | "surveySummary"
  | "overall"
  | "wall"
  | "roof"
  | "sealing"
  | "accessories"
  | "waterproof"
  | "photos"
  | "repairMethods"
  | "proposal"
  | "conclusion";

export interface ReportSection {
  key: ReportSectionKey;
  title: string;
  body: string;
  photoIds: ID[];
  include: boolean;
}

export type DocStatus = "下書き" | "承認待ち" | "確定";

export interface Report {
  id: ID;
  caseId: ID;
  version: number;
  status: DocStatus;
  orientation: "portrait" | "landscape";
  title: string;
  reportDate: ISODate;
  sections: ReportSection[];
  ratings: Partial<Record<PartKey, Rating | null>>;
  generatedBy: "AI" | "テンプレート" | "手入力" | "取り込み";
  /** 取り込んだ報告書（PDF・画像）。sections は空でもよい */
  importedFile?: { blobKey: string; fileName: string; mimeType: string };
  aiMode?: "claude" | "demo";
  createdBy: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  submittedAt?: ISODateTime;
  approvedBy?: ID;
  approvedAt?: ISODateTime;
}

// ───────── 見積マスター ─────────
export type WorkCategory = "仮設工事" | "外壁工事" | "屋根工事" | "付帯塗装工事" | "シーリング工事" | "防水工事" | "カバー工事" | "諸経費";

export const WORK_CATEGORIES: WorkCategory[] = [
  "仮設工事",
  "外壁工事",
  "屋根工事",
  "付帯塗装工事",
  "シーリング工事",
  "防水工事",
  "カバー工事",
  "諸経費",
];

export type Unit = "㎡" | "m" | "式" | "基" | "缶" | "枚" | "ヶ所" | "本" | "個" | "台" | "セット" | "日" | "kg";
export const UNITS: Unit[] = ["㎡", "m", "式", "基", "缶", "枚", "ヶ所", "本", "個", "台", "セット", "日", "kg"];

export interface CostBreakdown {
  material: number; // 材料原価
  labor: number; // 労務費
  subcontract: number; // 外注費
}

export interface WorkItem {
  id: ID;
  code: string;
  category: WorkCategory;
  name: string;
  spec: string[]; // 備考・仕様（見積書の備考欄）
  unit: Unit;
  unitPrice: number; // 標準単価（販売）
  cost: CostBreakdown; // 単位あたり原価内訳
  qtyKey?: QtyKey; // 数量の自動連携元
  productivity?: number; // 歩掛（人工/単位）
  active: boolean;
}

export interface Paint {
  id: ID;
  maker: string;
  name: string;
  role: "下塗" | "上塗";
  target: "外壁" | "屋根" | "付帯";
  resin: string; // シリコン / フッ素 / 無機 等
  description: string; // 見積備考に出す一行説明
  coats: number; // 塗回数
  canKg: number; // 荷姿（kg/缶）
  coverageMin: number; // 基準塗布量 最低 (kg/㎡) ※缶数計算に使用
  coverageMax: number; // 基準塗布量 最高 (kg/㎡)
  pricePerCan: number; // 販売単価
  costPerCan: number; // 仕入原価
  lossRate: number; // 発注時ロス率
  durability?: string;
  active: boolean;
}

export interface PlanTemplate {
  id: ID;
  name: string; // ホワイトプラン 等
  color: string;
  description: string;
  wallPaintIds: ID[]; // 下塗→上塗の順
  roofPaintIds: ID[];
  wallLaborItemId: ID;
  roofLaborItemId: ID;
  warrantyWallYears: number;
  warrantyRoofYears: number;
  durabilityText: string;
  sortOrder: number;
  active: boolean;
}

export interface EstimateSettings {
  taxRate: number; // 0.10
  taxRounding: RoundingMode;
  lineRounding: RoundingMode;
  canDecimals: number; // 缶数の小数桁
  discountUnit: number; // 端数値引きの単位（10,000円 等）
  marginWarnBelow: number; // 粗利率警告ライン
  marginBlockBelow: number; // 承認必須ライン
  /** 工事種別ごとの目標粗利率（%）。未設定なら既定値（margin.ts） */
  marginRules?: { targets?: Partial<Record<string, number>>; portalCut?: number };
  /** スマートストックの品目 → このシステムの塗料（在庫の引当に使う） */
  stockLinks?: Record<string, { paintId?: string; ignore?: boolean }>;
  /** 在庫の区分をこちらで直したもの（品目ID → 区分名）。スマートストック側の区分は変えない */
  stockGroups?: Record<string, string>;
  /** 販促：エリアごとの部数・単価（折込・ポスティング）と印刷代 */
  promoRates?: import("./promo").PromoRates;
  /** 本番に置いた協力業者の単価表を自動で登録した日時（2回目からは自動で入れない） */
  vendorSeedAt?: string;
  /** 自動で取り込んだ単価表の版（新しい版が来たら、足りない業者・単価の行だけ足す） */
  vendorSeedVer?: number;
  /** 原価の自動計算に使う標準値（いえかるて一式・足場㎡単価） */
  costDefaults?: { iekarte: number; scaffoldPerM2: number; photocat?: number; sealBox?: number; sealMPerBox?: number; roofOnlyOverhead?: number; sealLabel?: string; homeShield?: number; amadoPerSheet?: number; wallPrepPerM2?: number };
  /** 本番の設定から入れた原価の標準値の版 */
  costSeedVer?: number;
  /** 本番に置いた会社のロゴ・代表印・原価の標準値を入れた版 */
  companySeedVer?: number;
  /** ログインしない社員も含めた名前の一覧（案件進捗の対応者などで選ぶ）。from=andon はANDONの社員から自動で入れたもの */
  staff?: { id: string; name: string; from?: "andon" | "manual" }[];
  /** 塗料原価（AP ONLINE）を塗料マスターに入れた版 */
  paintCostVer?: string;
  /** 既存システム（COATEX・ANDON）との双方向連携の設定 */
  extLink?: ExtLinkSettings;
  /** 経営管理で「別の工事なので両方残す」にした組み合わせ（このシステムの案件ID|前からある案件ID） */
  mqNotDup?: string[];
  loanRate: number; // 年利
  loanMonths: number[];
  validDays: number; // 見積有効期間
}

export type RoundingMode = "floor" | "round" | "ceil";

export interface PriceHistory {
  id: ID;
  masterType: "workItem" | "paint" | "settings";
  masterId: ID;
  masterName: string;
  field: string;
  oldValue: string;
  newValue: string;
  reason?: string;
  changedBy: ID;
  changedAt: ISODateTime;
}

// ───────── 見積 ─────────
export type LineOrigin = "マスター" | "手入力" | "AI提案" | "診断連携" | "外部取込";

export interface EstimateLine {
  id: ID;
  category: WorkCategory;
  name: string;
  spec: string[];
  qty: number | null; // null = 未確定
  unit: Unit;
  unitPrice: number | null; // null = 未確定
  costUnitPrice: number | null;
  /** 原価を自動で入れたときの決め方（手で直すと消える） */
  costAuto?: string;
  origin: LineOrigin;
  confirmed: boolean; // 担当者が数量・単価を確認済み
  qtySource?: QtySource | "缶数計算";
  workItemId?: ID;
  paintId?: ID;
  findingIds?: ID[];
  note?: string;
}

export interface Discount {
  mode: "none" | "amount" | "roundDown";
  amount: number; // mode=amount の値引額
  unit: number; // mode=roundDown の単位
}

export interface EstimatePlan {
  id: ID;
  name: string;
  templateId?: ID;
  color: string;
  lines: EstimateLine[];
  discount: Discount;
  warranty: { label: string; years: number; item?: string }[];
  /** 原価を初めて自動計算した日時（このとき、マスターから入っていた原価も外注費・AP ONLINEの値に入れ替える） */
  costAutoAt?: string;
  /** シール材を弊社で支給しない現場（例外）なら false */
  sealSupplied?: boolean;
  /** 原価の計算に使う外注先（協力業者）。決めたら原価を一気に計算し直す */
  costVendorId?: string;
  /** 契約時の値引き（税抜・円）。見積書の金額はそのままで、契約金額だけ下げる */
  contractDiscount?: number;
  /** 契約金額（税込）を手で決めたとき（取り込んだ見積で1円ずれた時など）。税抜・消費税はここから割り戻す */
  contractTotal?: number;
}

export type EstimateStatus = "下書き" | "承認待ち" | "承認済" | "差戻し" | "提出済" | "失効";

export interface Estimate {
  id: ID;
  caseId: ID;
  number: string;
  revision: number; // 版数
  parentId?: ID; // 改訂元
  title: string;
  status: EstimateStatus;
  workType: string; // 外壁・屋根セット 等
  issueDate: ISODate;
  validUntil: ISODate;
  plans: EstimatePlan[];
  instruction?: string; // 自然言語の指示
  parseNotes: string[]; // 解析時の注意・未確定事項
  linkedReportId?: ID;
  /** 外部の見積書（他システムで作ったPDF・Excel）から取り込んだもの */
  imported?: { mediaId?: ID; fileName: string; importedAt: ISODateTime; mode: "claude" | "rule"; originalTotal?: number | null };
  /** 契約後の追加見積（当初の契約に足す見積）。無ければ通常の見積 */
  addition?: { contractId: ID; no: number; state: AdditionState; date: ISODate; stateAt?: ISODateTime; stateBy?: ID };
  /** 複数プランのうち、進めるプラン（発注書・現場シートの元になる。契約があれば契約のプランが優先） */
  chosenPlanId?: ID;
  createdBy: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  submittedAt?: ISODateTime;
  approvedBy?: ID;
  approvedAt?: ISODateTime;
  rejectReason?: string;
}

// ───────── 将来：発注（データ構造のみ） ─────────
export interface MaterialRequirement {
  paintId: ID;
  paintName: string;
  area: number;
  coverage: number;
  theoreticalCans: number;
  lossRate: number;
  orderCans: number; // 発注缶数（切上げ）
  stockCans?: number; // スマートストック在庫（連携後）
  shortageCans?: number;
}

export interface PurchaseOrderDraft {
  id: ID;
  caseId: ID;
  estimateId: ID;
  planId: ID;
  contractId?: ID;
  status: "案" | "承認待ち" | "承認済" | "発注済" | "取消";
  supplier?: string;
  lines: MaterialRequirement[];
  createdAt: ISODateTime;
  approvedBy?: ID; // 承認なしで発注確定しない
  approvedAt?: ISODateTime;
  orderedAt?: ISODateTime;
  note?: string;
}

// ───────── 監査・AI利用 ─────────
export interface AuditLog {
  id: ID;
  at: ISODateTime;
  userId: ID;
  action: string;
  entity: string;
  entityId?: ID;
  detail?: string;
}

export interface AiUsage {
  id: ID;
  at: ISODateTime;
  userId: ID;
  feature: "photo-analysis" | "report-draft" | "estimate-parse" | "assistant" | "follow-message" | "estimate-import";
  mode: "claude" | "demo";
  model?: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

// ───────── 協力業者・外注発注 ─────────
/** 外注の工種（発注書をまとめる単位） */
export type Trade = "足場" | "塗装" | "シーリング" | "板金・屋根" | "防水" | "雨樋" | "電気・設備" | "その他";
export const TRADES: Trade[] = ["足場", "塗装", "シーリング", "板金・屋根", "防水", "雨樋", "電気・設備", "その他"];

/** 単価表の行が、見積のどの行を拾うか */
export type MatchRule =
  | "sealing-replace"
  | "sealing-overlay"
  | "wash"
  | "wall-prep"
  | "wall-paint"
  | "roof-prep"
  | "roof-paint"
  | "accessory"
  | "foundation"
  | "waterproof"
  | "scaffold"
  | "scaffold-sheet"
  | "stairs"
  | "always"
  | "keywords";

/** 協力業者の単価表（発注書の1行の作り方） */
export interface VendorPriceItem {
  id: ID;
  /** 発注書に出す品名・工事内容 */
  name: string;
  rule: MatchRule;
  /** rule = keywords のときの拾う言葉（どれか1つを含む行） */
  keywords: string[];
  unit: string;
  unitPrice: number;
  /** sum = 拾った行の数量を合計 ／ lump = 1式（金額固定） */
  mode: "sum" | "lump";
  /** 外壁・屋根の塗装：何回塗りの単価か（見積の「ローラー4回塗り」等で選ぶ。未設定ならどの回数にも使う） */
  coats?: 2 | 3 | 4;
}

export interface Subcontractor {
  id: ID;
  name: string;
  /** 担当する工種（工種ごとの標準の発注先は、並び順が上の業者） */
  trades: Trade[];
  person?: string;
  phone?: string;
  fax?: string;
  email?: string;
  address?: string;
  /** 支払条件（例：月末締め　翌月末払い） */
  paymentTerms: string;
  /** 単価表にない行を発注するときの、販売単価に対する掛け率（0 = 発注書に載せない） */
  rate: number;
  priceList: VendorPriceItem[];
  /** 発注書の注意事項（毎回載せる文） */
  standardNotes: string[];
  note?: string;
  sortOrder: number;
  active: boolean;
}

export interface SubOrderLine {
  id: ID;
  name: string;
  qty: number | null;
  unit: string;
  unitPrice: number | null;
  /** 根拠（拾った見積行・単価表・掛け率） */
  basis: string;
  /** 単価表にない行（確認が必要） */
  needsCheck?: boolean;
  /** 「一式」に切り替える前の数量・単位・単価（戻すとき用） */
  lumpFrom?: { qty: number | null; unit: string; unitPrice: number | null };
  /** 備考（発注書の右の欄に出す。注意事項など） */
  remark?: string;
}

export type SubOrderStatus = "案" | "承認待ち" | "承認済" | "発注済" | "取消";

/** 協力業者への発注書（外注発注書） */
export interface SubOrder {
  id: ID;
  caseId: ID;
  contractId?: ID;
  estimateId?: ID;
  planId?: ID;
  /** 発注No.（例 20261130-01） */
  number: string;
  status: SubOrderStatus;
  subcontractorId?: ID;
  subcontractorName: string;
  trades: Trade[];
  issueDate: ISODate;
  workName: string;
  siteAddress: string;
  startDate?: ISODate;
  endDate?: ISODate;
  paymentTerms: string;
  lines: SubOrderLine[];
  notes: string[];
  createdBy: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  approvedBy?: ID;
  approvedAt?: ISODateTime;
  orderedAt?: ISODateTime;
  /** 外部で作った発注書を取り込んだもの */
  imported?: ImportedFile;
}

// ───────── 現場管理マスターシート ─────────
export interface SiteStep {
  /** 1〜21（標準工程）／A〜G（追加工程） */
  no: string;
  group: string;
  name: string;
  excluded: boolean;
  planned?: ISODate;
  /** 工程表で手で決めた日数（0.5＝半日。無ければ段取りの標準日数） */
  days?: number;
  done?: ISODate;
  photo: [boolean, boolean, boolean];
  ok: boolean;
  fix: boolean;
  checker: string;
  note: string;
}

export interface SitePaintRow {
  part: string;
  product: string;
  cans: string;
  delivered: string;
  empties: string;
  lot: string;
  checker: string;
}

export const SITE_FLAGS = ["飛散注意", "駐車", "ペット", "在宅", "植木", "車両カバー", "近隣配慮", "鍵・水道"] as const;
export type SiteFlag = (typeof SITE_FLAGS)[number];

/** 現場管理マスターシート（NKK-現場-01）。分かる所だけ自動で埋め、残りは現場で書き足す */
export interface SiteSheet {
  /** どの見積・プランを元に自動入力するか（未設定なら 契約 → 採用プラン の順） */
  source?: { estimateId: ID; planId: ID };
  id: ID;
  caseId: ID;
  siteNo: string;
  createdDate: ISODate;
  warranty: string;
  pocketDone: boolean;
  customer: string;
  siteAddress: string;
  startDate?: ISODate;
  endDate?: ISODate;
  manager: string;
  foreman: string;
  wallColor: string;
  roofColor: string;
  noRoof: boolean;
  accessoryColor: string;
  steps: SiteStep[];
  extraSteps: SiteStep[];
  /** 工程表：日曜も作業する（基本は休み）・土曜も休み */
  workSunday?: boolean;
  offSaturday?: boolean;
  flags: Record<SiteFlag, boolean>;
  notes: string;
  changes: { date: string; content: string; by: string; customerOk: boolean }[];
  paints: SitePaintRow[];
  handover: string[];
  inspectionDate?: ISODate;
  customerInspectionDate?: ISODate;
  /** 自動で埋めた項目（画面で印を付ける） */
  auto: string[];
  /** 注意事項に自動で入れた「契約の特記事項」のかたまり（契約を直したら入れ替える） */
  specialBlock?: string;
  /** 外部で作った現場シートを取り込んだもの（PDF・写真。何枚でも） */
  imported?: ImportedSheetFile[];
  /** 取り込んだシートを使う（COATEXのシートは開いたときに隠す） */
  useImported?: boolean;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/** 既存システムとの双方向連携の設定（つなぎ方の合言葉はサーバー側だけに保存し、ここには入れない） */
export interface ExtLinkSettings {
  mq?: {
    on: boolean;
    /** COATEXの「今期」をこちらのどの期として扱うか */
    fy: number;
    /** 突き合わせで「つながない」にしたCOATEXの案件ID（こちらの案件は ext.id=0 で印をつける） */
    ignore: number[];
    since: string;
  };
  andon?: {
    on: boolean;
    /** 突き合わせで「つながない」にしたANDONの案件ID（こちらの案件は ext.id="" で印をつける） */
    ignore: string[];
    since: string;
    /** 「別の案件です（ダブりではない）」にした組み合わせ */
    notDup?: string[];
  };
}

