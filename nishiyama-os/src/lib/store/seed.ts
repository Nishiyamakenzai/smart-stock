import { DEFAULT_ANDON_CONFIG } from "../domain/andon";
/**
 * サンプルデータ（すべて架空の顧客・物件です。実在の顧客情報は含みません）
 */
import type { AppState } from "./state";
import { SCHEMA_VERSION } from "./state";
import { DEFAULT_GOALS } from "../domain/sales";
import { DEFAULT_SETTINGS, SEED_PAINTS, SEED_PLANS, SEED_WORK_ITEMS } from "../domain/masters-seed";
import { buildPlan, DEFAULT_SCOPE } from "../domain/estimate-builder";
import type { Finding, Media, PartKey, PartSurvey, Quantities, DeteriorationType, Direction } from "../domain/types";
import { idb } from "./idb";
import { addDays, nowIso, todayIso } from "../util/id";

/** サンプル写真（SVGで描いた模式図。実写真の代わり） */
function svgPhoto(kind: string, label: string): string {
  const bg: Record<string, string> = {
    house: "#cfe3f5",
    chalk: "#e9e6df",
    crack: "#ddd8cc",
    seal: "#d9d4c8",
    moss: "#5f7a5a",
    rust: "#8a8f96",
    balcony: "#9aa0a6",
  };
  let body = "";
  switch (kind) {
    case "house":
      body = `<rect x="0" y="300" width="800" height="300" fill="#7fa36b"/>
      <polygon points="180,230 400,90 620,230" fill="#3d4f63"/>
      <rect x="210" y="230" width="380" height="250" fill="#efe9dc" stroke="#b9b1a2"/>
      <rect x="250" y="270" width="90" height="70" fill="#9cc3e4" stroke="#666"/><rect x="460" y="270" width="90" height="70" fill="#9cc3e4" stroke="#666"/>
      <rect x="360" y="380" width="70" height="100" fill="#6b4f3a"/><rect x="250" y="380" width="90" height="60" fill="#9cc3e4" stroke="#666"/>
      <line x1="205" y1="232" x2="595" y2="232" stroke="#8a6d4a" stroke-width="8"/>`;
      break;
    case "chalk":
      body = `<rect width="800" height="600" fill="#e9e6df"/>${Array.from({ length: 140 }, (_, i) => `<circle cx="${(i * 97) % 800}" cy="${(i * 53) % 600}" r="${2 + (i % 4)}" fill="#fff" opacity="0.7"/>`).join("")}
      <path d="M330 260 q40 -20 90 0 q30 30 0 60 q-60 20 -90 -10z" fill="#fff" opacity=".95"/><text x="300" y="380" font-size="22" fill="#777">指でこすると白い粉が付着</text>`;
      break;
    case "crack":
      body = `<rect width="800" height="600" fill="#ddd8cc"/><path d="M120 120 L220 200 L260 190 L330 300 L360 290 L420 380 L480 400 L560 520" stroke="#3c3a36" stroke-width="5" fill="none"/>
      <path d="M330 300 L300 360" stroke="#3c3a36" stroke-width="3"/><rect x="560" y="80" width="120" height="380" fill="#fff" stroke="#333"/>${Array.from({ length: 12 }, (_, i) => `<line x1="560" y1="${100 + i * 30}" x2="${i % 2 ? 600 : 620}" y2="${100 + i * 30}" stroke="#333" stroke-width="2"/>`).join("")}<text x="600" y="500" font-size="20" fill="#333">0.5mm</text>`;
      break;
    case "seal":
      body = `<rect width="800" height="600" fill="#d9d4c8"/><rect x="0" y="0" width="370" height="600" fill="#e3ddcf"/><rect x="430" y="0" width="370" height="600" fill="#e3ddcf"/>
      <rect x="370" y="0" width="60" height="600" fill="#a59d8c"/><path d="M370 180 L430 200 L430 260 L370 240z" fill="#3b3833"/><path d="M372 330 L428 350 L428 420 L372 395z" fill="#3b3833"/>
      <path d="M380 0 V170 M420 0 V190" stroke="#8b8577" stroke-width="3"/>`;
      break;
    case "moss":
      body = `<rect width="800" height="600" fill="#6d7c7a"/>${Array.from({ length: 10 }, (_, i) => `<rect x="0" y="${i * 60}" width="800" height="56" fill="#5a6866"/>`).join("")}${Array.from({ length: 90 }, (_, i) => `<circle cx="${(i * 131) % 800}" cy="${(i * 71) % 600}" r="${8 + (i % 14)}" fill="#4d7a3a" opacity=".75"/>`).join("")}`;
      break;
    case "rust":
      body = `<rect width="800" height="600" fill="#c9c6bf"/><rect x="0" y="260" width="800" height="70" fill="#8a8f96"/>${Array.from({ length: 40 }, (_, i) => `<ellipse cx="${(i * 89) % 800}" cy="${280 + (i % 5) * 9}" rx="${10 + (i % 9) * 3}" ry="${6 + (i % 4) * 2}" fill="#8b4a1f" opacity=".85"/>`).join("")}`;
      break;
    case "balcony":
      body = `<rect width="800" height="600" fill="#9aa0a6"/><path d="M80 140 L720 140 L760 520 L40 520z" fill="#7d8a7f"/>${Array.from({ length: 16 }, (_, i) => `<path d="M${120 + i * 38} ${200 + (i % 3) * 60} l20 30 l-14 24" stroke="#3c4040" stroke-width="3" fill="none"/>`).join("")}<ellipse cx="420" cy="430" rx="160" ry="40" fill="#5b6b74" opacity=".6"/>`;
      break;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="800" height="600" fill="${bg[kind] ?? "#ccc"}"/>${body}
  <rect x="0" y="548" width="800" height="52" fill="rgba(0,0,0,.55)"/><text x="20" y="582" font-size="24" fill="#fff" font-family="sans-serif">サンプル画像：${label}</text></svg>`;
}

export async function createSeedState(): Promise<AppState> {
  const base = await createBaseSeed();
  const { addSalesSamples } = await import("./seed-sales");
  addSalesSamples(base);
  const { SAMPLE_SUBCONTRACTORS } = await import("./seed-orders");
  base.subcontractors = structuredClone(SAMPLE_SUBCONTRACTORS);
  const { addMqSamples } = await import("./seed-mq");
  addMqSamples(base);
  return base;
}

async function createBaseSeed(): Promise<AppState> {
  const t = nowIso();
  const today = todayIso();
  const storeId = "st-fujiyoshida";

  const users = [
    { id: "u-president", name: "代表（管理者）", role: "admin" as const, storeId, title: "代表取締役" },
    { id: "u-manager", name: "田中 店長", role: "manager" as const, storeId, title: "店長" },
    { id: "u-sales", name: "佐藤 営業", role: "sales" as const, storeId, title: "外装診断士" },
    { id: "u-const", name: "鈴木 施工管理", role: "construction" as const, storeId, title: "施工管理" },
  ];

  // ── 顧客1：山田様邸（現地調査済み・AI診断の確認待ち） ──
  const q1: Quantities = {
    wallArea: { value: 172.4, source: "CAD" },
    roofArea: { value: 98.5, source: "CAD" },
    scaffoldArea: { value: 268.9, source: "CAD" },
    soffitArea: { value: 30.12, source: "CAD" },
    gutterLength: { value: 68.2, source: "CAD" },
    fasciaLength: { value: 48.6, source: "CAD" },
    dripLength: { value: 44.8, source: "CAD" },
    sealingReplace: { value: 128.5, source: "CAD" },
    sealingOverlay: { value: 152.3, source: "CAD" },
    balconyArea: { value: 6.2, source: "実測" },
    balconyRise: { value: 12.4, source: "実測" },
    perimeter: { value: 44.2, source: "CAD" },
  };

  const photos: { id: string; kind: string; label: string; part: PartKey; dir: Direction; types: DeteriorationType[]; caption: string }[] = [
    { id: "md-1", kind: "house", label: "建物全景（南面）", part: "other", dir: "南", types: [], caption: "建物全景。木造2階建て、外壁は窯業系サイディング。" },
    { id: "md-2", kind: "chalk", label: "外壁 チョーキング", part: "wall", dir: "南", types: ["チョーキング"], caption: "南面外壁。指触で白色粉が付着。" },
    { id: "md-3", kind: "crack", label: "外壁 ひび割れ", part: "wall", dir: "西", types: ["ひび割れ"], caption: "西面外壁。クラックスケールで約0.5mm。" },
    { id: "md-4", kind: "seal", label: "目地シーリング破断", part: "sealing", dir: "東", types: ["シーリング破断"], caption: "東面の縦目地。シーリングの破断・剥離。" },
    { id: "md-5", kind: "moss", label: "屋根 コケ・藻", part: "roof", dir: "北", types: ["コケ・藻・カビ", "色あせ"], caption: "北面屋根（化粧スレート）。コケの繁殖と退色。" },
    { id: "md-6", kind: "rust", label: "水切り 錆", part: "drip", dir: "南", types: ["錆"], caption: "土台水切り。表面に点錆。" },
    { id: "md-7", kind: "balcony", label: "ベランダ防水", part: "balcony", dir: "南", types: ["防水層の劣化"], caption: "ベランダ床。トップコートの摩耗とひび割れ。" },
  ];

  const media: Media[] = [];
  for (const p of photos) {
    const blobKey = `blob-${p.id}`;
    await idb.putBlob(blobKey, new Blob([svgPhoto(p.kind, p.label)], { type: "image/svg+xml" }));
    media.push({
      id: p.id,
      caseId: "cs-1",
      kind: "photo",
      blobKey,
      mimeType: "image/svg+xml",
      fileName: `${p.label}.svg`,
      part: p.part,
      direction: p.dir,
      deteriorationTypes: p.types,
      caption: p.caption,
      takenAt: addDays(today, -3) + "T10:00:00.000Z",
      uploadedAt: t,
      uploadedBy: "u-sales",
      useInReport: true,
      width: 800,
      height: 600,
    });
  }

  const ps = (status: PartSurvey["status"], checks: PartSurvey["checks"], note = ""): PartSurvey => ({ status, checks, note, voiceNotes: [] });
  const parts: Partial<Record<PartKey, PartSurvey>> = {
    wall: ps(
      "調査済",
      {
        "wall-crack": { presence: "有", rating: 4, value: "0.5" },
        "wall-coating": { presence: "有", rating: 5 },
        "wall-peel": { presence: "無", rating: 1 },
        "wall-moss": { presence: "有", rating: 3 },
        "wall-warp": { presence: "無", rating: 1 },
      },
      "南面・西面の日当たりの良い面でチョーキングが顕著。西面に幅約0.5mmのクラック。",
    ),
    roof: ps("調査済", { "roof-moss": { presence: "有", rating: 3 }, "roof-coating": { presence: "有", rating: 4 }, "ridge-nail": { presence: "有", rating: 3 } }, "北面にコケ。棟板金の釘浮きが数か所。"),
    sealing: ps("調査済", { "seal-joint": { presence: "有", rating: 5 }, "seal-sash": { presence: "有", rating: 4 } }, "縦目地の破断が複数箇所。"),
    drip: ps("調査済", { "drip-rust": { presence: "有", rating: 3 } }),
    balcony: ps("調査中", { "balcony-layer": { presence: "有", rating: 4 } }, "トップコート摩耗。"),
    gutter: ps("未調査", {}),
  };
  parts.wall!.voiceNotes.push({ id: "vn-1", text: "西面2階窓下、縦方向にクラックあり。幅0.5ミリ程度。", createdAt: t, mediaId: "md-3" });

  const F = (f: Omit<Finding, "createdAt" | "caseId" | "additionalChecks"> & { additionalChecks?: string[] }): Finding => ({ caseId: "cs-1", createdAt: t, additionalChecks: [], ...f });
  const findings: Finding[] = [
    F({ id: "fd-1", mediaId: "md-2", part: "wall", type: "チョーキング", severity: 5, evidence: "指触により白色の粉が付着（写真・調査記録）", source: "担当者", status: "承認", reviewedBy: "u-sales", reviewedAt: t }),
    F({ id: "fd-2", mediaId: "md-3", part: "wall", type: "ひび割れ", severity: 4, evidence: "クラックスケールで幅約0.5mm（調査記録）", location: "西面2階窓下", source: "担当者", status: "承認", reviewedBy: "u-sales", reviewedAt: t }),
    F({ id: "fd-3", mediaId: "md-4", part: "sealing", type: "シーリング破断", severity: 5, confidence: 0.82, evidence: "目地中央部に黒い隙間が連続して見える", uncertainty: "破断の深さ・下地の状態は画像からは判断できない", additionalChecks: ["目地の奥まで破断しているか触診で確認", "他面の目地も同様か確認"], source: "AI", aiMode: "demo", status: "候補" }),
    F({ id: "fd-4", mediaId: "md-5", part: "roof", type: "コケ・藻・カビ", severity: 3, confidence: 0.76, evidence: "屋根面に緑色の斑点状の付着物が広がっている", uncertainty: "屋根材自体の割れ・反りは画像の解像度では判断できない", additionalChecks: ["屋根材の割れ・欠けの有無を近接で確認"], source: "AI", aiMode: "demo", status: "候補" }),
    F({ id: "fd-5", mediaId: "md-6", part: "drip", type: "錆", severity: 3, confidence: 0.7, evidence: "金属部材表面に茶褐色の点状変色", uncertainty: "腐食による穴あきの有無は確認できない", additionalChecks: ["裏面・端部の腐食の有無"], source: "AI", aiMode: "demo", status: "候補" }),
  ];

  // ── 顧客3：富士見ハイツ（見積作成中） ──
  const q3: Quantities = {
    wallArea: { value: 412.8, source: "CAD" },
    roofArea: { value: 185.0, source: "図面" },
    scaffoldArea: { value: 598.0, source: "図面" },
    sealingReplace: { value: 320.0, source: "実測" },
    sealingOverlay: { value: 210.0, source: "実測" },
    soffitArea: { value: 64.0, source: "図面" },
    gutterLength: { value: 120.0, source: "図面" },
    fasciaLength: { value: null, source: "未確定" },
    dripLength: { value: 88.0, source: "図面" },
  };
  const masters = { workItems: SEED_WORK_ITEMS, paints: SEED_PAINTS, plans: SEED_PLANS, settings: DEFAULT_SETTINGS };
  const est3Plans = [buildPlan(SEED_PLANS[1], q3, masters, DEFAULT_SCOPE), buildPlan(SEED_PLANS[2], q3, masters, DEFAULT_SCOPE)];

  return {
    schemaVersion: SCHEMA_VERSION,
    env: "demo",
    company: {
      companyName: "株式会社西山建材工業",
      brandName: "プロタイムズ富士吉田店",
      postalCode: "403-0004",
      address: "山梨県富士吉田市下吉田6丁目26-48",
      tel: "0120-574-348",
      fax: "050-3398-1537",
      invoiceNumber: "T9090001017877",
      reportFooterNote: "本報告書は目視・触診・計測器による調査結果に基づくもので、内部構造の状態を保証するものではありません。",
      estimateNote: "材料価格の変動により、見積有効期限後は金額が変更になる場合があります。",
    },
    stores: [{ id: storeId, name: "プロタイムズ富士吉田店" }],
    users,
    currentUserId: "u-president",
    customers: [
      { id: "cu-1", storeId, name: "山田 一郎", kana: "ヤマダ イチロウ", phone: "090-0000-0001", email: "sample1@example.com", address: "山梨県富士吉田市サンプル町1-2-3", note: "【架空のサンプル顧客】築22年、初めての塗り替え。", createdAt: t, updatedAt: t },
      { id: "cu-2", storeId, name: "佐藤 花子", kana: "サトウ ハナコ", phone: "090-0000-0002", address: "山梨県南都留郡富士河口湖町サンプル456", note: "【架空】屋根の雨漏りが心配とのお問合せ", createdAt: t, updatedAt: t },
      { id: "cu-3", storeId, name: "富士見ハイツ管理組合", kana: "フジミハイツ", phone: "0555-00-0003", address: "山梨県都留市サンプル7-8", note: "【架空】アパート2棟", createdAt: t, updatedAt: t },
    ],
    properties: [
      { id: "pr-1", customerId: "cu-1", name: "山田 一郎 様邸", address: "山梨県富士吉田市サンプル町1-2-3", buildingType: "戸建", structure: "木造（在来工法）", builtYear: new Date().getFullYear() - 22, floors: 2, roofMaterial: "化粧スレート", wallMaterial: "窯業系サイディング", paintHistory: "新築時のまま（塗装歴なし）", totalFloorArea: 128.4, quantities: q1, drawingMediaIds: [], createdAt: t, updatedAt: t },
      { id: "pr-2", customerId: "cu-2", name: "佐藤 花子 様邸", address: "山梨県南都留郡富士河口湖町サンプル456", buildingType: "戸建", structure: "木造", builtYear: new Date().getFullYear() - 31, floors: 2, roofMaterial: "瓦棒（金属）", wallMaterial: "モルタル", quantities: {}, drawingMediaIds: [], createdAt: t, updatedAt: t },
      { id: "pr-3", customerId: "cu-3", name: "富士見ハイツ A棟", address: "山梨県都留市サンプル7-8", buildingType: "アパート", structure: "軽量鉄骨造", builtYear: new Date().getFullYear() - 18, floors: 2, roofMaterial: "化粧スレート", wallMaterial: "窯業系サイディング", quantities: q3, drawingMediaIds: [], createdAt: t, updatedAt: t },
    ],
    cases: [
      { id: "cs-1", storeId, customerId: "cu-1", propertyId: "pr-1", title: "山田 一郎 様邸 外装リフォーム工事", status: "診断書作成", salesUserId: "u-sales", inquiryDate: addDays(today, -10), surveyDate: addDays(today, -3), createdAt: t, updatedAt: t },
      { id: "cs-2", storeId, customerId: "cu-2", propertyId: "pr-2", title: "佐藤 花子 様邸 屋根改修工事", status: "問合せ", salesUserId: "u-sales", inquiryDate: addDays(today, -1), createdAt: t, updatedAt: t },
      { id: "cs-3", storeId, customerId: "cu-3", propertyId: "pr-3", title: "富士見ハイツ A棟 外装改修工事", status: "見積作成", salesUserId: "u-manager", inquiryDate: addDays(today, -20), surveyDate: addDays(today, -12), createdAt: t, updatedAt: t },
    ],
    surveys: [{ id: "sv-1", caseId: "cs-1", surveyDate: addDays(today, -3), surveyorId: "u-sales", weather: "晴れ", parts, overallNote: "築22年で初回の塗り替え時期。外壁の塗膜劣化とシーリングの破断が進行しており、防水機能の回復が必要。", createdAt: t, updatedAt: t }],
    media,
    findings,
    reports: [],
    estimates: [
      {
        id: "es-3",
        caseId: "cs-3",
        number: "NK-" + today.replace(/-/g, "").slice(2) + "-003",
        revision: 1,
        title: "富士見ハイツ A棟 外装改修工事",
        status: "下書き",
        workType: "外壁・屋根塗装工事",
        issueDate: today,
        validUntil: addDays(today, DEFAULT_SETTINGS.validDays),
        plans: est3Plans,
        parseNotes: ["破風の長さが未確定です（図面に記載なし）"],
        createdBy: "u-manager",
        createdAt: t,
        updatedAt: t,
      },
    ],
    workItems: SEED_WORK_ITEMS,
    paints: SEED_PAINTS,
    plans: SEED_PLANS,
    settings: DEFAULT_SETTINGS,
    priceHistory: [],
    audit: [{ id: "log-seed", at: t, userId: "u-president", action: "サンプルデータ作成", entity: "system" }],
    aiUsage: [],
    contacts: [],
    contracts: [],
    orders: [],
    goals: { ...DEFAULT_GOALS },
    stock: { [SEED_PAINTS[0].id]: 3, [SEED_PAINTS[1].id]: 1 },
    subcontractors: [],
    subOrders: [],
    siteSheets: [],
    mqProjects: [],
    mqBooks: [],
    andonTracks: [],
    tasks: demoTasks(t),
    promos: demoPromos(t),
    andonConfig: structuredClone(DEFAULT_ANDON_CONFIG),
  };
}

/** デモ用のタスク（架空） */
/** デモ用の販促予定（架空） */
function demoPromos(t: string): import("../domain/promo").PromoEvent[] {
  const d = (n: number) => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const P = (id: string, p: Partial<import("../domain/promo").PromoEvent>) => ({ id, date: d(14), area: "富士吉田市", flyer: "外壁塗装キャンペーン", method: "折込" as const, cost: 0, createdAt: t, updatedAt: t, ...p });
  return [
    P("pr-demo1", { date: d(5), area: "富士吉田市 下吉田", flyer: "冬の外壁塗装キャンペーン", method: "折込", qty: 8000, cost: 48000, vendor: "架空印刷", ordered: true, orderedAt: t }),
    P("pr-demo2", { date: d(12), area: "富士河口湖町", flyer: "屋根点検無料", method: "ポスティング", qty: 3000, cost: 27000, vendor: "架空ポスティング" }),
    P("pr-demo3", { date: d(30), area: "都留市", flyer: "見学会のお知らせ", method: "折込", qty: 6000, cost: 36000 }),
  ];
}

function demoTasks(t: string): import("../domain/tasks").Task[] {
  const d = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const T = (id: string, title: string, p: Partial<import("../domain/tasks").Task>) => ({ id, title, assigneeId: "u-president", requestedById: "u-president", createdAt: t, updatedAt: t, ...p });
  return [
    T("tk-1", "銀行へ決算書類を提出", { due: d(2), priority: "高" }),
    T("tk-2", "来月のチラシ原稿を確認", { due: d(6) }),
    T("tk-3", "協力業者の単価表を見直す", {}),
    T("tk-4", "山田様邸の色見本を準備してほしい", { requestedById: "u-sales", due: d(1), caseId: "cs-1" }),
    T("tk-5", "足場業者に来週の空きを確認", { assigneeId: "u-const", due: d(3) }),
  ];
}
