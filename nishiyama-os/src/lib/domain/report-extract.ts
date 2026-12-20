/**
 * 取り込んだ調査報告書（PDF）から、書いてある情報を拾う。
 * - 建物：建築年（築年数・和暦も）、構造、階数、建物種別、外壁材、屋根材、延床面積、塗装履歴、所在地
 * - 調査：調査日、天候、総合所見
 * - 数量：外壁・屋根・足場などの面積、シーリングの長さなど
 * - 診断：部位ごとのチェック項目の 有/無・評価1〜5・測定値（「外装劣化診断報告書」の項目名で照合）
 * 書いてある文字だけを使い、推測で作らない。拾った根拠（元の行）を残し、記入するかは担当者が選ぶ。
 */
import { PARTS, RATING_DEFS } from "./diagnosis";
import { cleanText, joinItems, toRows, type PosItem, type Row } from "./doc-import";
import type { PartKey, Presence, QtyKey, Rating } from "./types";

export interface FoundCheck {
  presence: Presence | null;
  rating: Rating | null;
  value?: string;
  evidence: string;
}
export interface Found<T> {
  value: T;
  evidence: string;
  /** 書いてある値から計算したもの（例：築年数→建築年） */
  derived?: string;
}
export interface ReportFacts {
  customerName?: Found<string>;
  address?: Found<string>;
  buildingType?: Found<string>;
  structure?: Found<string>;
  floors?: Found<number>;
  builtYear?: Found<number>;
  totalFloorArea?: Found<number>;
  wallMaterial?: Found<string>;
  roofMaterial?: Found<string>;
  paintHistory?: Found<string>;
  surveyDate?: Found<string>;
  weather?: Found<string>;
  overall?: Found<string>;
  quantities: Partial<Record<QtyKey, Found<number>>>;
  checks: Partial<Record<PartKey, Record<string, FoundCheck>>>;
  partRatings: Partial<Record<PartKey, Found<Rating>>>;
  /** 読み取った文字の行数（0なら文字のないPDF＝スキャン） */
  lineCount: number;
}

const flat = (s: string) => cleanText(s).replace(/\s+/g, "");
const LABEL_STOP =
  /(建物名称|物件名|所在地|住所|建物種別|建物用途|構造|建築年|築年|竣工|新築年|延床面積|延べ床面積|外壁(?:仕上|材|の種類)|屋根(?:仕上|材|の種類)|塗装履歴|塗り替え履歴|調査日|診断日|天候|天気|調査会社|調査担当|診断士|階数)/;

/** 「ラベル：値」の値（同じ行で次のラベルが来たらそこまで。行にラベルしかなければ次の行） */
function labeled(lines: string[], label: RegExp, maxLen = 40): Found<string> | undefined {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = new RegExp(`(?:${label.source})\\s*[:：]?\\s*(.*)$`).exec(line);
    if (!m) continue;
    let v = (m[1] ?? "").trim();
    if (!v && i + 1 < lines.length && !LABEL_STOP.test(lines[i + 1]!)) v = lines[i + 1]!.trim();
    const stop = LABEL_STOP.exec(v);
    if (stop && stop.index > 0) v = v.slice(0, stop.index).trim();
    else if (stop && stop.index === 0) continue;
    v = v.replace(/^[:：\s]+/, "").replace(/[、,。\s]+$/, "");
    if (!v || v.length > maxLen || /^(不明|未確認|―|ー|-|—|なし)$/.test(v)) continue;
    return { value: v.replace(/\(/g, "（").replace(/\)/g, "）"), evidence: line + (m[1]?.trim() ? "" : ` ${v}`) };
  }
  return undefined;
}

const ERA: Record<string, number> = { 明治: 1867, 大正: 1911, 昭和: 1925, 平成: 1988, 令和: 2018, M: 1867, T: 1911, S: 1925, H: 1988, R: 2018 };
/** 西暦・和暦の年（「平成17年」「H17」「2005年」） */
export function parseYear(s: string): number | undefined {
  const t = cleanText(s).replace(/\s+/g, "");
  const w = /(明治|大正|昭和|平成|令和|(?<![A-Za-z])[MTSHR])(元|\d{1,2})年?/.exec(t);
  if (w) return ERA[w[1]!]! + (w[2] === "元" ? 1 : Number(w[2]));
  const y = /((?:19|20)\d{2})\s*年?/.exec(t);
  return y ? Number(y[1]) : undefined;
}
/** 西暦・和暦の日付 → YYYY-MM-DD */
export function parseAnyDate(s: string): string | undefined {
  const t = cleanText(s).replace(/\s+/g, "");
  const m = /(明治|大正|昭和|平成|令和|(?:19|20)\d{2}|(?<![A-Za-z])[SHR])(元|\d{1,2})?[年/.\-](\d{1,2})[月/.\-](\d{1,2})/.exec(t);
  if (!m) return undefined;
  const y = /^\d{4}$/.test(m[1]!) ? Number(m[1]) : ERA[m[1]!]! + (m[2] === "元" ? 1 : Number(m[2] ?? NaN));
  if (!Number.isFinite(y)) return undefined;
  const [mo, d] = [Number(m[3]), Number(m[4])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const NUM = "([\\d,]+(?:\\.\\d+)?)";
const AREA_UNIT = "(㎡|m2|m²|平米|平方メートル|坪)";
const LEN_UNIT = "(m|メートル)(?![2²])";
const num = (s: string) => Number(s.replace(/,/g, ""));

const QTY_RULES: [QtyKey, RegExp, "area" | "len"][] = [
  ["wallArea", /外壁(?:塗装|塗り替え)?(?:面積|施工面積)/, "area"],
  ["roofArea", /屋根(?:塗装|塗り替え)?(?:面積|施工面積)/, "area"],
  ["scaffoldArea", /足場(?:架設|設置)?(?:面積)?|架面積/, "area"],
  ["soffitArea", /(?:軒天|軒裏)(?:井)?(?:面積)?/, "area"],
  ["balconyArea", /(?:ベランダ|バルコニー)(?:防水)?(?:面積|平場)/, "area"],
  ["sealingReplace", /打ち?替え?/, "len"],
  ["sealingOverlay", /増し?打ち?/, "len"],
  ["gutterLength", /雨樋(?:長さ)?/, "len"],
  ["fasciaLength", /破風(?:・鼻隠し?)?(?:長さ)?|鼻隠し?(?:長さ)?/, "len"],
  ["perimeter", /外周(?:長)?/, "len"],
];

const WALL_WORDS = /(窯業系サイディング|金属サイディング|樹脂サイディング|木質系サイディング|サイディング|モルタル|ALC|タイル|コンクリート打ち?放し|RC|吹付けタイル|リシン|スタッコ|ジョリパット|板張り|トタン)/;
const ROOF_WORDS = /(化粧スレート|スレート|コロニアル|カラーベスト|ガルバリウム鋼板|ガルバリウム|トタン|瓦棒|折板|日本瓦|陶器瓦|和瓦|セメント瓦|モニエル瓦|乾式コンクリート瓦|瓦|アスファルトシングル|陸屋根|金属屋根)/;
const STRUCT_WORDS = /(木造(?:軸組|在来|枠組壁)?(?:工法)?|ツーバイフォー|2×4|2x4|軽量鉄骨(?:造)?|重量鉄骨(?:造)?|鉄骨造|鉄骨|鉄筋コンクリート(?:造)?|RC造|SRC造|ブロック造)/;
const TYPE_WORDS = /(戸建(?:て)?住宅|戸建(?:て)?|一戸建て|アパート|マンション|店舗併用住宅|店舗|事務所|工場|倉庫|共同住宅)/;

/** 部位の見出しの言い方 */
const PART_ALIASES: [RegExp, PartKey][] = [
  [/^(?:陸屋根|屋上防水|防水\b|防水[（(]|防水工事)/, "waterproof"],
  [/^(?:外壁目地|シーリング|コーキング)/, "sealing"],
  [/^外壁/, "wall"],
  [/^屋根/, "roof"],
  [/^(?:破風|鼻隠し|破風・鼻隠し)/, "fascia"],
  [/^(?:軒天|軒裏)/, "soffit"],
  [/^(?:雨樋|樋)/, "gutter"],
  [/^(?:雨戸|戸袋|シャッター)/, "shutter"],
  [/^水切/, "drip"],
  [/^(?:ベランダ|バルコニー)/, "balcony"],
  [/^基礎/, "foundation"],
  [/^その他/, "other"],
];
const stripHead = (s: string) => s.replace(/^[\s■□●○◆◇▼▽▶・\-‐―【「［(（]*(?:\d+[.．)）]|[（(]\d+[)）]|[①-⑳])?[\s■□●○◆◇【「［]*/, "");
const partOfHeading = (s: string): PartKey | undefined => {
  const t = stripHead(flat(s));
  for (const [re, k] of PART_ALIASES) if (re.test(t)) return k;
  return undefined;
};

const CHECKS = PARTS.flatMap((p) => p.checks.map((c) => ({ part: p.key, id: c.id, key: flat(c.label).replace(/[（）()]/g, "") }))).sort((a, b) => b.key.length - a.key.length);
const RATING_WORDS = (Object.entries(RATING_DEFS) as [string, { short: string }][])
  .map(([r, d]) => ({ r: Number(r) as Rating, w: d.short }))
  .sort((a, b) => b.w.length - a.w.length);
const MARK = /^[○◯〇●◎✓✔✕×レ]$/;

interface Header {
  page: number;
  cols: { x: number; tag: string }[];
}
/** 「有 無」「1 2 3 4 5」のような列見出し */
function headerOf(r: Row): Header | null {
  const cols = r.items.map((i) => ({ x: i.x + i.w / 2, tag: flat(i.str) })).filter((c) => /^(有|無|対象外|[1-5])$/.test(c.tag));
  const hasPres = cols.some((c) => c.tag === "有") && cols.some((c) => c.tag === "無");
  const nums = cols.filter((c) => /^[1-5]$/.test(c.tag));
  const hasNums = nums.length >= 3;
  if (!hasPres && !hasNums) return null;
  if (r.items.length - cols.length > 4) return null; // 普通の文の行
  return { page: r.page, cols: cols.filter((c) => (hasPres || !/^(有|無|対象外)$/.test(c.tag)) && (hasNums || !/^[1-5]$/.test(c.tag))) };
}

function readCheck(r: Row, labelEndX: number, rest: string, header: Header | null): Omit<FoundCheck, "evidence"> {
  let presence: Presence | null = null;
  let rating: Rating | null = null;
  let value: string | undefined;
  const toks = rest.split(/\s+/).filter(Boolean);
  for (const t of toks) {
    if (/^対象外$/.test(t)) presence = "対象外";
    else if (/^有り?$|^あり$/.test(t)) presence ??= "有";
    else if (/^無し?$|^なし$/.test(t)) presence ??= "無";
    else if (/^[1-5]$/.test(t)) rating = Number(t) as Rating;
    else if (/^[①-⑤]$/.test(t)) rating = (t.charCodeAt(0) - 0x2460 + 1) as Rating;
    else if (/^\d+(?:\.\d+)?(?:mm|%|％|箇所|ヶ所|か所)$/.test(t)) value = t.replace("％", "%");
  }
  if (!rating) for (const { r: rr, w } of RATING_WORDS) if (rest.replace(/\s/g, "").includes(w)) {
    rating = rr;
    break;
  }
  // ○印などが列の下にあるとき
  if (header) {
    for (const it of r.items) {
      if (it.x < labelEndX || !MARK.test(flat(it.str))) continue;
      const cx = it.x + it.w / 2;
      const near = header.cols.reduce<{ x: number; tag: string } | null>((b, c) => (Math.abs(c.x - cx) < 14 && (!b || Math.abs(c.x - cx) < Math.abs(b.x - cx)) ? c : b), null);
      if (!near) continue;
      if (/^[1-5]$/.test(near.tag)) rating ??= Number(near.tag) as Rating;
      else presence ??= near.tag as Presence;
    }
  }
  // 評価だけ書いてあるとき：2以上は「有」、1（異常なし）は「無」
  if (!presence && rating) presence = rating >= 2 ? "有" : "無";
  if (presence === "無" && rating && rating >= 2) presence = "有";
  return { presence, rating, value };
}

export function extractReportFacts(items: PosItem[]): ReportFacts {
  const clean = items.filter((i) => i.str.trim()).map((i) => ({ ...i, str: cleanText(i.str) }));
  const rows = toRows(clean);
  const lines = rows.map((r) => joinItems(r.items));
  const facts: ReportFacts = { quantities: {}, checks: {}, partRatings: {}, lineCount: lines.length };
  if (!lines.length) return facts;

  // ── 建物・調査 ──
  const cust = lines.map((l) => /^\s*(\S(?:.{0,18}\S)?)\s*様\s*邸/.exec(l)).find(Boolean);
  if (cust) facts.customerName = { value: cust[1]!, evidence: cust.input };
  facts.address = labeled(lines, /所在地|現場住所|建物住所|住所/, 80);
  const bt = labeled(lines, /建物種別|建物用途|建物の種類/);
  if (bt) {
    const w = TYPE_WORDS.exec(bt.value)?.[1] ?? bt.value;
    // NOSの言い方にそろえる
    facts.buildingType = { ...bt, value: /^(戸建(て)?(住宅)?|一戸建て)$/.test(w) ? "戸建" : w === "共同住宅" ? "アパート" : w };
  }

  const st = labeled(lines, /建物構造|構造/);
  if (st && STRUCT_WORDS.test(st.value)) {
    const v = st.value.replace(/[・\s]*(?:地上)?\d+\s*階(?:建て?)?.*$/, "").trim();
    facts.structure = { value: v || STRUCT_WORDS.exec(st.value)![1]!, evidence: st.evidence };
  } else {
    const l = lines.find((x) => STRUCT_WORDS.test(x) && /\d\s*階建|地上\s*\d\s*階/.test(x));
    if (l) facts.structure = { value: STRUCT_WORDS.exec(l)![1]!, evidence: l };
  }
  const fl = lines.map((l) => /(?:地上\s*)?(\d)\s*階建て?|地上\s*(\d)\s*階|階数\s*[:：]?\s*(\d)\s*(?:階)?/.exec(l)).find(Boolean);
  if (fl) facts.floors = { value: Number(fl[1] ?? fl[2] ?? fl[3]), evidence: fl.input };

  const sd = labeled(lines, /調査日|診断日|調査実施日|調査年月日/);
  const sdv = sd && parseAnyDate(sd.value);
  if (sd && sdv) facts.surveyDate = { value: sdv, evidence: sd.evidence };
  const refYear = sdv ? Number(sdv.slice(0, 4)) : new Date().getFullYear();

  const by = labeled(lines, /建築年月日|建築年月|建築年|新築年月?|竣工年月?日?|竣工|築年月/);
  const byv = by && parseYear(by.value);
  if (by && byv && byv > 1900 && byv <= refYear) facts.builtYear = { value: byv, evidence: by.evidence };
  else {
    const ag = lines.map((l) => /築\s*(?:年数\s*[:：]?\s*)?(?:約\s*)?(\d{1,3})\s*年/.exec(l)).find(Boolean);
    if (ag) facts.builtYear = { value: refYear - Number(ag[1]), evidence: ag.input, derived: `築${ag[1]}年から計算（${refYear}年基準）` };
  }

  const fa = lines.map((l) => new RegExp(`(?:延床面積|延べ床面積|延床)\\s*[:：]?\\s*(?:約\\s*)?${NUM}\\s*${AREA_UNIT}`).exec(l)).find(Boolean);
  if (fa) {
    const tsubo = fa[2] === "坪";
    facts.totalFloorArea = { value: tsubo ? Math.round(num(fa[1]!) * 3.30579 * 100) / 100 : num(fa[1]!), evidence: fa.input, derived: tsubo ? `${fa[1]}坪を㎡に換算` : undefined };
  }

  const wm = labeled(lines, /外壁(?:の)?(?:仕上げ材|仕上材|仕上げ|材質|材料|の種類|種類|材)/);
  if (wm) facts.wallMaterial = wm;
  else {
    const l = lines.find((x) => /外壁/.test(x) && WALL_WORDS.test(x) && x.length < 40);
    if (l) facts.wallMaterial = { value: WALL_WORDS.exec(l)![1]!, evidence: l };
  }
  const rm = labeled(lines, /屋根(?:の)?(?:仕上げ材|仕上材|仕上げ|材質|材料|の種類|種類|材)/);
  if (rm) facts.roofMaterial = rm;
  else {
    const l = lines.find((x) => /屋根/.test(x) && ROOF_WORDS.test(x) && x.length < 40);
    if (l) facts.roofMaterial = { value: ROOF_WORDS.exec(l)![1]!, evidence: l };
  }
  const ph = labeled(lines, /過去の塗装履歴|塗装履歴|塗り替え履歴|前回塗装|前回の塗装/, 60);
  if (ph) facts.paintHistory = ph;
  const we = labeled(lines, /天候|天気/, 12);
  if (we && /晴|曇|雨|雪/.test(we.value)) facts.weather = { value: /^[^\s・/）)]+/.exec(we.value)![0], evidence: we.evidence };

  // 総合所見（見出しの次の数行）
  const oi = lines.findIndex((l) => /^(?:[■□●【\d.\s]*)(総合所見|総合評価|総評|総合診断|所見)(?:[】\s:：]|$)/.test(l.trim()));
  if (oi >= 0) {
    const out: string[] = [];
    const head = lines[oi]!.replace(/^.*?(総合所見|総合評価|総評|総合診断|所見)[】\s:：]*/, "").trim();
    if (head) out.push(head);
    for (let i = oi + 1; i < lines.length && out.length < 6; i++) {
      const l = lines[i]!.trim();
      if (!l || partOfHeading(l) || /^(写真|部位|No\.?|評価)/.test(l)) break;
      out.push(l);
    }
    const t = out.join("").slice(0, 400);
    if (t.length >= 6) facts.overall = { value: t, evidence: lines[oi]! };
  }

  // ── 数量 ──
  for (const l of lines) {
    for (const [k, re, kind] of QTY_RULES) {
      if (facts.quantities[k]) continue;
      if ((k === "sealingReplace" || k === "sealingOverlay") && !/シーリング|コーキング|目地|打ち?替|増し?打/.test(l)) continue;
      const m = new RegExp(`(?:${re.source})\\s*[:：]?\\s*(?:約\\s*)?${NUM}\\s*${kind === "area" ? AREA_UNIT : LEN_UNIT}`).exec(l);
      if (!m) continue;
      const v = num(m[1]!);
      if (!(v > 0) || v > 100000) continue;
      facts.quantities[k] = { value: m[2] === "坪" ? Math.round(v * 3.30579 * 100) / 100 : v, evidence: l };
    }
  }

  // ── 診断（部位ごとのチェック項目） ──
  let part: PartKey | undefined;
  const headers = new Map<number, Header>();
  for (const r of rows) {
    const text = joinItems(r.items);
    const f = flat(text).replace(/[（）()]/g, "");
    const h = headerOf(r);
    if (h) {
      headers.set(r.page, h);
      continue;
    }
    const hits = CHECKS.filter((c) => f.includes(c.key));
    const ph = partOfHeading(text);
    if (ph) part = ph;
    if (!hits.length) {
      // 「外壁 総合評価 4」「屋根：要修繕」
      if (ph && /評価|判定|劣化度/.test(text)) {
        const rest = text.replace(/^.*?(評価|判定|劣化度)[\s:：]*/, "");
        const rr = /(?:^|\s)([1-5])(?:\s|$)/.exec(rest)?.[1];
        const rating = (rr ? Number(rr) : RATING_WORDS.find((x) => rest.replace(/\s/g, "").includes(x.w))?.r) as Rating | undefined;
        if (rating) facts.partRatings[ph] = { value: rating, evidence: text };
      }
      continue;
    }
    // 同じ名前の項目が複数の部位にあるときは、今の見出しの部位を優先
    const longest = hits.filter((c) => c.key.length === hits[0]!.key.length);
    const best = longest.find((c) => c.part === part) ?? longest[0]!;
    // ラベルの終わり（ここより右の○印・数字を読む）
    let acc = "";
    let endX = 0;
    for (const it of r.items) {
      acc += flat(it.str).replace(/[（）()]/g, "");
      endX = it.x + it.w;
      if (acc.includes(best.key)) break;
    }
    const norm = text.replace(/[（）()]/g, "");
    const chars: { ch: string; i: number }[] = [];
    for (let i = 0; i < norm.length; i++) if (!/\s/.test(norm[i]!)) chars.push({ ch: norm[i]!, i });
    const at = chars.map((x) => x.ch).join("").indexOf(best.key);
    const after = at < 0 ? "" : norm.slice(chars[at + best.key.length - 1]!.i + 1);
    const c = readCheck(r, endX - 0.5, after, headers.get(r.page) ?? null);
    if (!c.presence && !c.rating && !c.value) continue;
    (facts.checks[best.part] ??= {})[best.id] = { ...c, evidence: text };
    part = best.part;
  }
  return facts;
}

/** 読み取った件数（何も拾えなかったかの判定用） */
export function factCount(f: ReportFacts): number {
  const top = (["customerName", "address", "buildingType", "structure", "floors", "builtYear", "totalFloorArea", "wallMaterial", "roofMaterial", "paintHistory", "surveyDate", "weather", "overall"] as const).filter((k) => f[k]).length;
  return top + Object.keys(f.quantities).length + Object.values(f.checks).reduce((s, c) => s + Object.keys(c ?? {}).length, 0) + Object.keys(f.partRatings).length;
}
