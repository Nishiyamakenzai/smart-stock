/**
 * 現場管理マスターシート（NKK-現場-01 第6版の書式）
 * 契約・見積・取り込んだ見積書から「分かる所だけ」自動で埋める。残りは現場で書き足す前提。
 */
import { SITE_FLAGS, type EstimatePlan, type SitePaintRow, type SiteSheet, type SiteStep } from "./types";
import { warrantyLabel } from "./doc-import";
const WARRANTY_ORDER = ["外壁工事", "屋根工事", "付帯部", "防水工事"];
import { normalizeJa } from "./suborder";

const STEP_DEFS: [string, string][] = [
  ["着工前", "近隣挨拶"],
  ["", "足場架設・飛散防止ネット"],
  ["", "高圧洗浄"],
  ["下地処理", "ケレン・目荒らし"],
  ["", "下地補修（クラック・欠損）"],
  ["", "シーリング工事"],
  ["", "養生"],
  ["屋根", "屋根 下塗り"],
  ["", "屋根 中塗り"],
  ["", "屋根 上塗り"],
  ["外壁", "外壁 下塗り"],
  ["", "外壁 中塗り"],
  ["", "外壁 上塗り"],
  ["付帯部", "付帯部 下塗り・中塗り（破風・軒天・雨樋等）"],
  ["", "床部防水"],
  ["検査仕上げ", "自社完了検査・手直し"],
  ["", "養生撤去・清掃"],
  ["", "光触媒コーティング"],
  ["", "お客様立会い検査"],
  ["", "足場解体"],
  ["", "最終清掃・完工写真"],
];

export const emptyStep = (no: string, group: string, name: string): SiteStep => ({ no, group, name, excluded: false, photo: [false, false, false], ok: false, fix: false, checker: "", note: "" });

export const PAINT_PARTS = ["屋根 下塗り", "屋根 中・上塗り", "外壁 下塗り", "外壁 中・上塗り"];

export function blankSiteSheet(id: string, caseId: string, today: string, now: string): SiteSheet {
  return {
    id,
    caseId,
    siteNo: "",
    createdDate: today,
    warranty: "",
    pocketDone: false,
    customer: "",
    siteAddress: "",
    manager: "",
    foreman: "",
    wallColor: "",
    roofColor: "",
    noRoof: false,
    accessoryColor: "",
    steps: STEP_DEFS.flatMap(([g, n], i) => (i === 13 ? [emptyStep("14", g, n), emptyStep("14-2", "", "付帯部 上塗り")] : [emptyStep(String(i + 1), g, n)])),
    extraSteps: ["A", "B", "C", "D", "E", "F", "G"].map((no, i) => emptyStep(no, i === 0 ? "追加" : "", "")),
    flags: Object.fromEntries(SITE_FLAGS.map((f) => [f, false])) as SiteSheet["flags"],
    notes: "",
    changes: [0, 1].map(() => ({ date: "", content: "", by: "", customerOk: false })),
    paints: PAINT_PARTS.map((part) => ({ part, product: "", cans: "", delivered: "", empties: "", lot: "", checker: "" })),
    handover: ["", "", "", "", "", "", ""],
    auto: [],
    createdAt: now,
    updatedAt: now,
  };
}

export interface SiteContext {
  siteNo?: string;
  customerName?: string;
  phone?: string;
  siteAddress?: string;
  startDate?: string;
  endDate?: string;
  manager?: string;
  plan?: EstimatePlan;
  colors?: { part: string; color: string }[];
  /** 契約の特記事項 */
  specialNote?: string;
}

/** 契約の特記事項を、現場シートの注意事項に見やすく入れる（前に入れたかたまりは入れ替え、手で書いた所はそのまま） */
export function specialNoteBlock(note: string | undefined): string {
  const lines = (note ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/^[・●○◆■\-*※]/.test(l) ? l.replace(/^[-*]\s*/, "・") : `・${l}`));
  return lines.length ? `【契約の特記事項】\n${lines.join("\n")}` : "";
}
export function applySpecialNote(sheet: SiteSheet, note: string | undefined): SiteSheet {
  const block = specialNoteBlock(note);
  const old = sheet.specialBlock ?? "";
  if (block === old && (!block || sheet.notes.includes(block))) return sheet;
  let notes = sheet.notes;
  if (old && notes.includes(old)) notes = notes.replace(old, block).replace(/\n{3,}/g, "\n\n").trim();
  else if (block && !notes.includes(block)) notes = notes.trim() ? `${block}\n${notes.trim()}` : block;
  return { ...sheet, notes, specialBlock: block || undefined };
}

const shortPaint = (name: string) =>
  normalizeJa(name)
    .replace(/^アステックペイント\s*/, "")
    .replace(/\s+/g, " ");

/** 見積のプランから、工程の対象外・塗料・保証を読み取る */
export function planFacts(plan: EstimatePlan | undefined) {
  const lines = plan?.lines ?? [];
  const n = (s: string) => normalizeJa(s);
  const priced = (l: (typeof lines)[number]) => (l.unitPrice ?? 0) > 0;
  const roofPaint = lines.some((l) => l.category === "屋根工事" && priced(l) && (/施工費|塗|ケレン/.test(n(l.name)) || l.unit === "缶"));
  const wallPaint = lines.some((l) => l.category === "外壁工事" && (/施工費|塗/.test(n(l.name)) || l.unit === "缶"));
  const sealing = lines.some((l) => /シーリング|コーキング/.test(n(l.name)));
  const accessory = lines.some((l) => l.category === "付帯塗装工事");
  const waterproof = lines.some((l) => l.category === "防水工事" || /防水/.test(n(l.name)));
  const photocat = lines.some((l) => /光触媒/.test(n(l.name)) && l.category !== "屋根工事");
  const scaffold = lines.some((l) => /足場/.test(n(l.name)));
  const paints: Record<string, { product: string[]; cans: number }> = {};
  for (const l of lines) {
    if (l.unit !== "缶" || l.qty === null) continue;
    const text = n(`${l.name} ${l.spec.join(" ")}`);
    const roof = l.category === "屋根工事";
    const under = /下塗|シーラー|プライマー|フィラー|サーフェーサー/.test(text);
    const part = `${roof ? "屋根" : "外壁"} ${under ? "下塗り" : "中・上塗り"}`;
    const p = (paints[part] ??= { product: [], cans: 0 });
    p.product.push(shortPaint(l.name));
    p.cans = Math.round((p.cans + l.qty) * 100) / 100;
  }
  // 保証は「外壁工事〇年／屋根工事〇年／付帯部〇年」だけ（仮設・足場などや、明細の金額はのせない）
  const seen = new Set<string>();
  const warranty = (plan?.warranty ?? [])
    .filter((w) => w.years > 0 && w.years <= 30)
    .map((w) => ({ label: warrantyLabel(w.label), years: w.years }))
    .filter((w): w is { label: string; years: number } => !!w.label && !seen.has(w.label) && !!seen.add(w.label))
    .sort((a, b) => WARRANTY_ORDER.indexOf(a.label) - WARRANTY_ORDER.indexOf(b.label))
    .map((w) => `${w.label}${w.years}年`)
    .join("／");
  return { roofPaint, wallPaint, sealing, accessory, waterproof, photocat, scaffold, paints, warranty };
}

/**
 * 自動で埋める。overwrite=false のときは空欄と、前回自動で入れた項目だけを入れ直す
 * （現場で書き換えた内容は消さない）
 */
export function autoFillSiteSheet(sheet: SiteSheet, ctx: SiteContext, overwrite = false, replan = false): SiteSheet {
  const s = structuredClone(sheet);
  const auto = new Set(s.auto);
  const put = <K extends keyof SiteSheet>(key: K, value: SiteSheet[K] | undefined) => {
    if (value === undefined || value === "" || value === null) return;
    const cur = s[key];
    if (overwrite || cur === "" || cur === undefined || auto.has(String(key))) {
      s[key] = value;
      auto.add(String(key));
    }
  };
  put("siteNo", ctx.siteNo);
  if (ctx.customerName) put("customer", `${ctx.customerName.replace(/\s*様$/, "")}様${ctx.phone ? `　${ctx.phone}` : ""}`);
  put("siteAddress", ctx.siteAddress);
  put("startDate", ctx.startDate);
  put("endDate", ctx.endDate);
  put("manager", ctx.manager);
  const color = (part: RegExp) => ctx.colors?.find((c) => part.test(c.part) && c.color.trim())?.color;
  put("wallColor", color(/外壁/));
  put("roofColor", color(/屋根/));
  put("accessoryColor", color(/付帯/));

  if (ctx.plan) {
    const f = planFacts(ctx.plan);
    // replan = プランを選び直したとき。プランから決まる欄（保証・対象外・塗料）を入れ直す
    const po = overwrite || replan;
    if (po) s.warranty = f.warranty;
    else if (!f.warranty && auto.has("warranty")) s.warranty = "";
    else put("warranty", f.warranty);
    if (po || auto.has("noRoof") || !s.auto.length) {
      s.noRoof = !f.roofPaint;
      auto.add("noRoof");
    }
    // 契約に無い工程は「対象外」に（現場で外したものは触らない）
    if (po || !auto.has("excluded")) {
      const ex: Record<string, boolean> = {
        "2": !f.scaffold,
        "6": !f.sealing,
        "8": !f.roofPaint,
        "9": !f.roofPaint,
        "10": !f.roofPaint,
        "11": !f.wallPaint,
        "12": !f.wallPaint,
        "13": !f.wallPaint,
        "14": !f.accessory,
        "14-2": !f.accessory,
        "15": !f.waterproof,
        "18": !f.photocat,
        "20": !f.scaffold,
      };
      for (const st of s.steps) if (st.no in ex) st.excluded = ex[st.no];
      auto.add("excluded");
    }
    // 塗料名と必要缶数
    s.paints = s.paints.map((row: SitePaintRow) => {
      const p = f.paints[row.part];
      const fill = po || !row.product || auto.has(`paint:${row.part}`);
      if (!fill) return row;
      if (!p) {
        if (!auto.has(`paint:${row.part}`)) return row;
        auto.delete(`paint:${row.part}`);
        return { ...row, product: "", cans: "" };
      }
      auto.add(`paint:${row.part}`);
      return { ...row, product: p.product.join("・"), cans: `${p.cans}缶` };
    });
    const line = "・外壁には光触媒コーティングを施工します。";
    if (f.photocat && !s.notes.includes(line)) s.notes = s.notes ? `${s.notes}\n${line}` : line;
    if (!f.photocat && replan && s.notes.includes(line)) s.notes = s.notes.split("\n").filter((x) => x !== line).join("\n");
  }
  s.auto = [...auto];
  return ctx.specialNote !== undefined ? applySpecialNote(s, ctx.specialNote) : s;
}
