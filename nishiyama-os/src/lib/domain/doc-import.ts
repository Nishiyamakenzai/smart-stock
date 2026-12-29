/**
 * 外部の見積書・発注書（PDF）の読み取り
 *
 * PDFの文字を「位置つき」で受け取り、表の見出し（工事名称・備考・数量・単位・単価・金額）の位置から
 * 各行を組み立てる。ペイントブレイン等の見積書や、自社の発注書の書式に対応。
 * - 数値はPDFに書かれている文字だけを使い、推測で作らない
 * - 数量×単価＝金額 になっているか、合計が合っているかをプログラムで照合する
 * - 読めない文字（外字など）は「〓」にして、画面で直してもらう
 */
import type { WorkCategory } from "./types";
import { nfkcJa } from "../util/ja";

export interface PosItem {
  page: number;
  x: number;
  y: number;
  w: number;
  str: string;
}

export interface ImportedLine {
  category: WorkCategory;
  section: string;
  name: string;
  spec: string[];
  qty: number | null;
  unit: string;
  unitPrice: number | null;
  amount: number | null;
  /** 数量×単価＝金額 が合っている */
  ok: boolean;
}

export interface ImportedDoc {
  kind: "estimate" | "order";
  customerName: string;
  title: string;
  siteAddress: string;
  number: string;
  issueDate?: string;
  validUntil?: string;
  planName: string;
  vendorName: string;
  paymentTerms: string;
  startDate?: string;
  endDate?: string;
  lines: ImportedLine[];
  gross: number | null;
  discount: number | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  warranty: { label: string; years: number }[];
  notes: string[];
  warnings: string[];
  unreadable: boolean;
}

export const UNREADABLE = "〓";

export function cleanText(s: string): string {
  return nfkcJa(s.replace(/[\u0000-\u0008\u000b-\u001f\ufffd]/g, UNREADABLE)).replace(/[\u00a0\u3000]/g, " ");
}

/** 単位の表記ゆれをそろえる */
export function normalizeUnit(u: string): string {
  const t = cleanText(u).trim();
  if (/^(m2|m²|平米|平方メートル)$/i.test(t)) return "㎡";
  if (/^(m|M|メートル)$/.test(t)) return "m";
  if (/^(箇所|カ所|ヵ所|ケ所|ヶ所)$/.test(t)) return "ヶ所";
  if (/^(一式)$/.test(t)) return "式";
  return t;
}

export function parseNum(s: string): number | null {
  const t = cleanText(s).replace(/[円¥,\s]/g, "").replace(/^[▲△]/, "-");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** 「266.81㎡」「4基」「1式」→ 数量と単位 */
export function parseQtyUnit(s: string): { qty: number; unit: string } | null {
  const t = cleanText(s).replace(/\s+/g, "");
  const m = t.match(/^(\d[\d,]*(?:\.\d+)?)([^\d.,].*)?$/);
  if (!m) return null;
  return { qty: Number(m[1].replace(/,/g, "")), unit: normalizeUnit(m[2] ?? "") };
}

export function parseJaDate(s: string): string | undefined {
  const t = cleanText(s);
  const m = t.match(/(\d{4})\s*[年/.\-]\s*(\d{1,2})\s*[月/.\-]\s*(\d{1,2})/);
  if (!m) return undefined;
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

export type Row = { page: number; y: number; items: PosItem[] };

export function toRows(items: PosItem[]): Row[] {
  const rows: Row[] = [];
  const sorted = [...items].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  for (const it of sorted) {
    const r = rows.find((x) => x.page === it.page && Math.abs(x.y - it.y) <= 2.6);
    if (r) r.items.push(it);
    else rows.push({ page: it.page, y: it.y, items: [it] });
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x);
  return rows.sort((a, b) => a.page - b.page || a.y - b.y);
}

/** 行内の文字をつなげる（離れている所だけ空白を入れる） */
export function joinItems(items: PosItem[]): string {
  let out = "";
  let end = -Infinity;
  for (const it of items) {
    if (out && it.x - end > 4) out += " ";
    out += it.str;
    end = it.x + it.w;
  }
  return out.trim();
}

const SECTION_CATEGORY: [RegExp, WorkCategory][] = [
  [/仮設/, "仮設工事"],
  [/カバー/, "カバー工事"],
  [/外壁/, "外壁工事"],
  [/屋根/, "屋根工事"],
  [/付帯/, "付帯塗装工事"],
  [/シーリング|コーキング/, "シーリング工事"],
  [/防水/, "防水工事"],
  [/諸経費|経費/, "諸経費"],
];

export function categoryOf(section: string, name: string): WorkCategory {
  for (const [re, c] of SECTION_CATEGORY) if (re.test(section)) return c;
  for (const [re, c] of SECTION_CATEGORY) if (re.test(name)) return c;
  if (/足場|養生シート|階段/.test(name)) return "仮設工事";
  if (/軒天|樋|破風|鼻隠|水切|シャッター|基礎|庇/.test(name)) return "付帯塗装工事";
  return "外壁工事";
}

interface Cols {
  page: number;
  y: number;
  name: number;
  spec: number | null;
  qty: number;
  unit: number | null;
  price: number | null;
  amount: number;
  no: number | null;
  right: number;
}

function findHeader(rows: Row[]): Cols[] {
  const out: Cols[] = [];
  for (const r of rows) {
    const find = (re: RegExp) => r.items.find((i) => re.test(i.str.replace(/\s/g, "")));
    const qty = find(/^数量$/);
    const amount = find(/^金額/);
    if (!qty || !amount) continue;
    const name = find(/工事名称|品名|項目|名称|工事内容|内容/);
    const spec = find(/^(備考|仕様|摘要)$/);
    const unit = find(/^単位$/);
    const price = find(/^単価/);
    const no = find(/^No\.?$/i);
    const c = (i?: PosItem) => (i ? i.x + i.w / 2 : null);
    out.push({
      page: r.page,
      y: r.y,
      name: name ? name.x : 0,
      spec: spec ? spec.x : null,
      qty: c(qty)!,
      unit: c(unit),
      price: c(price),
      amount: c(amount)!,
      no: no ? no.x + no.w : null,
      right: amount.x + amount.w + 60,
    });
  }
  return out;
}

export function parseDocument(items: PosItem[]): ImportedDoc {
  const clean = items.filter((i) => i.str.trim()).map((i) => ({ ...i, str: cleanText(i.str) }));
  const rows = toRows(clean);
  const text = rows.map((r) => joinItems(r.items)).join("\n");
  const flat = (s: string) => s.replace(/\s+/g, "");
  const kind: ImportedDoc["kind"] = rows.some((r) => /^(発注書|注文書)/.test(flat(joinItems(r.items)))) ? "order" : "estimate";
  const doc: ImportedDoc = {
    kind,
    customerName: "",
    title: "",
    siteAddress: "",
    number: "",
    planName: "",
    vendorName: "",
    paymentTerms: "",
    lines: [],
    gross: null,
    discount: null,
    subtotal: null,
    tax: null,
    total: null,
    warranty: [],
    notes: [],
    warnings: [],
    unreadable: text.includes(UNREADABLE),
  };

  // ── 見出しのラベル → 同じ行の右側の値 ──
  const valueRight = (re: RegExp, opts: { maxGap?: number } = {}): { text: string; row: Row } | null => {
    for (const r of rows) {
      const idx = r.items.findIndex((i) => re.test(flat(i.str)));
      if (idx < 0) continue;
      const label = r.items[idx];
      // ラベルのすぐ右から、間が大きく空くところまでを値とする
      const rest: PosItem[] = [];
      let end = label.x + label.w;
      for (const i of r.items.slice(idx + 1)) {
        const gap = i.x - end;
        if (gap > (rest.length ? 30 : (opts.maxGap ?? 130))) break;
        rest.push(i);
        end = i.x + i.w;
      }
      const v = joinItems(rest).trim();
      if (v) return { text: v, row: r };
    }
    return null;
  };
  doc.number = valueRight(/^(見積番号|見積No\.?|発注No\.?|注文番号)$/)?.text.split(" ")[0] ?? "";
  doc.issueDate = parseJaDate(valueRight(/^(見積作成日|作成日|発行日|発注日|見積日)$/)?.text ?? "");
  doc.validUntil = parseJaDate(valueRight(/^(見積有効期限|有効期限)$/)?.text ?? "");
  const period = valueRight(/^(工期|工\s*期)$/)?.text ?? rows.map((r) => joinItems(r.items)).find((t) => /^工\s*期/.test(t))?.replace(/^工\s*期/, "") ?? "";
  if (period) {
    const ds = [...cleanText(period).matchAll(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?|(\d{4})\/(\d{1,2})\/(\d{1,2})/g)].map((m) =>
      m[1] ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : `${m[4]}-${m[5].padStart(2, "0")}-${m[6].padStart(2, "0")}`,
    );
    doc.startDate = ds[0];
    doc.endDate = ds[1];
  }
  doc.paymentTerms = valueRight(/^支払条件$/)?.text ?? "";
  doc.siteAddress = valueRight(/^(現場住所|工事場所|施工場所|現場所在地)$/)?.text ?? "";
  const workName = valueRight(/^(工事名|件名)$/, { maxGap: 80 })?.text ?? "";
  for (const r of rows) {
    const t = joinItems(r.items);
    if (!doc.vendorName && /御中$/.test(t)) doc.vendorName = t.replace(/御中$/, "").trim();
    if (!doc.customerName && r.page === rows[0].page && /様$/.test(t) && !/様邸/.test(t) && t.length < 30) doc.customerName = t.replace(/\s*様$/, "").replace(/\s+/g, " ").trim();
    if (!doc.title && /様邸/.test(t) && /工事/.test(t)) doc.title = t.replace(/\s{2,}/g, " ");
    const plan = r.items.find((i) => /プラン$/.test(flat(i.str)) && flat(i.str).length < 20);
    if (!doc.planName && plan) doc.planName = flat(plan.str);
  }
  if (workName) doc.title = workName;
  if (!doc.siteAddress) {
    const addr = rows
      .flatMap((r) => r.items)
      .map((i) => i.str.trim())
      .find((s) => /(北海道|東京都|京都府|大阪府|.{2,3}県).{1,6}(市|郡|区|町|村)/.test(s) && !/〒/.test(s) && !/(電話|TEL|Tel)/.test(s));
    if (addr) doc.siteAddress = addr;
  }
  if (!doc.customerName && doc.title) doc.customerName = doc.title.replace(/様邸.*$/, "").trim();

  // ── 金額の集計欄 ──
  const amountOf = (re: RegExp, all = false): number | null => {
    let found: number | null = null;
    for (const r of rows) {
      const idx = r.items.findIndex((i) => re.test(flat(i.str)));
      if (idx < 0) continue;
      const label = r.items[idx];
      // 数字が少し上下にずれて別の行になっていることがあるので、近い行の右側も見る
      const near = rows.filter((o) => o.page === r.page && Math.abs(o.y - r.y) <= 4).flatMap((o) => o.items);
      const right = [...r.items.slice(idx + 1), ...near.filter((i) => !r.items.includes(i) && i.x > label.x + label.w && i.x - label.x < 320)].sort((a, b) => a.x - b.x);
      const nums = right
        .map((i) => parseNum(i.str))
        .filter((n): n is number => n !== null);
      if (!nums.length) {
        // 「合」「計」のように1文字ずつ分かれている場合
        continue;
      }
      found = nums[nums.length - 1];
      if (!all) return found;
    }
    return found;
  };
  /** 行の一番右の数字と、そのすぐ左の見出し（「小」「計」のように分かれていてもつなげる） */
  const nearLabel = (items: PosItem[]): { label: string; value: number | null } => {
    const numIdx = items.map((i, k) => (parseNum(i.str) !== null ? k : -1)).filter((k) => k >= 0);
    const lastNum = numIdx.length ? items[numIdx[numIdx.length - 1]] : null;
    const ref = lastNum ? lastNum.x : Infinity;
    const lab = items.filter((i) => parseNum(i.str) === null && i.x < ref && ref - i.x < 250);
    return { label: flat(joinItems(lab)), value: lastNum ? parseNum(lastNum.str) : null };
  };
  const rowLabel = (r: Row) => nearLabel(r.items).label;
  const totalsBy = (re: RegExp, last = false): number | null => {
    let v: number | null = null;
    for (const r of rows) {
      const { label, value } = nearLabel(r.items);
      if (!re.test(label) || value === null) continue;
      v = value;
      if (!last) return v;
    }
    return v;
  };
  doc.subtotal = amountOf(/^工事金額[(（]税抜[)）]$/) ?? totalsBy(/^小計$/, true);
  doc.tax = amountOf(/^消費税/) ?? totalsBy(/^消費税/);
  doc.total = amountOf(/^工事金額[(（]税込[)）]$|^(御見積金額|総額|合計金額)$/) ?? totalsBy(/^合計$/, true);
  doc.gross = amountOf(/^工事金額$/) ?? totalsBy(/^工事金額$/);
  const disc = amountOf(/^(値引き?|出精値引)$/);
  doc.discount = disc === null ? null : Math.abs(disc);

  // ── 保証 ──
  for (const r of rows) {
    const yi = r.items.findIndex((i) => /^\d+年/.test(flat(i.str)));
    if (yi <= 0) continue;
    // 同じ行に明細（例「1 仮設 125,728」）がくっついていることがあるので、年数のすぐ前の工事の種類だけを使う
    const label = warrantyLabel(joinItems(r.items.slice(Math.max(0, yi - 3), yi)));
    if (!label || doc.warranty.some((w) => w.label === label)) continue;
    doc.warranty.push({ label, years: Number(flat(r.items[yi].str).match(/^(\d+)/)![1]) });
  }

  // ── 注意事項（発注書） ──
  const noteStart = rows.findIndex((r) => r.items.some((i) => flat(i.str) === "注意事項"));
  if (noteStart >= 0) {
    const head = rows[noteStart];
    const labelX = head.items.find((i) => flat(i.str) === "注意事項")!.x;
    for (const r of rows.slice(noteStart + 1)) {
      if (r.page !== head.page || r.y - head.y > 160) break;
      const own = r.items.filter((i) => i.x < labelX + 345);
      const t = joinItems(own).trim();
      if (!t) continue;
      if (/受注者|請書/.test(t)) break;
      if (t.startsWith("・")) doc.notes.push(t.slice(1).trim());
      else if (doc.notes.length) doc.notes[doc.notes.length - 1] += t;
    }
  }

  // ── 明細 ──
  const headers = findHeader(rows);
  if (!headers.length) {
    doc.warnings.push("明細の見出し（数量・金額）が見つかりませんでした。");
    return doc;
  }
  let section = "";
  let last: ImportedLine | null = null;
  const stopWords = /^(小計|合計|消費税|工事金額|値引|総額)/;
  for (const h of headers) {
    const pageRows = rows.filter((r) => r.page === h.page && r.y > h.y + 3);
    // 列の見出しの中心に一番近い列に振り分ける
    const centers: [string, number][] = [
      ["qty", h.qty],
      ["amount", h.amount],
    ];
    if (h.unit !== null) centers.push(["unit", h.unit]);
    if (h.price !== null) centers.push(["price", h.price]);
    const leftOfNumbers = Math.min(h.qty, h.unit ?? Infinity) - 45;
    section = "";
    for (const r of pageRows) {
      const its = r.items.filter((i) => i.x < h.right);
      if (!its.length) continue;
      const label = flat(joinItems(its.filter((i) => parseNum(i.str) === null && i.x + i.w > leftOfNumbers - 160)));
      if (stopWords.test(label) && !its.some((i) => i.x < (h.spec ?? leftOfNumbers) && /工事|塗装/.test(i.str))) {
        last = null;
        if (/^(合計|総額)/.test(label)) break;
        continue;
      }
      const cells: Record<string, PosItem[]> = { qty: [], amount: [], unit: [], price: [] };
      const textLeft: PosItem[] = [];
      for (const i of its) {
        const c = i.x + i.w / 2;
        if (i.x + i.w > leftOfNumbers && c > leftOfNumbers) {
          const near = centers.reduce((a, b) => (Math.abs(b[1] - c) < Math.abs(a[1] - c) ? b : a));
          cells[near[0]].push(i);
        } else textLeft.push(i);
      }
      // 行番号（No.列）を除く
      const left = textLeft.filter((i) => !(h.no !== null && i.x + i.w <= h.no + 6 && /^\d+$/.test(i.str.trim())));
      const amount = cells.amount.length ? parseNum(joinItems(cells.amount)) : null;
      const qu = cells.qty.length ? parseQtyUnit(joinItems(cells.qty)) : null;
      const price = cells.price.length ? parseNum(joinItems(cells.price)) : null;
      if (amount !== null && (qu || price !== null)) {
        const nameItems = h.spec !== null ? left.filter((i) => i.x < h.spec! - 5) : left;
        const specItems = h.spec !== null ? left.filter((i) => i.x >= h.spec! - 5) : [];
        const name = joinItems(nameItems);
        const unit = normalizeUnit(cells.unit.length ? joinItems(cells.unit) : (qu?.unit ?? ""));
        const qty = qu?.qty ?? null;
        const ok = qty === null || price === null ? true : Math.abs(Math.floor(qty * price + 1e-9) - amount) <= 1;
        const line: ImportedLine = { category: categoryOf(section, name), section, name, spec: specItems.length ? [joinItems(specItems)] : [], qty, unit, unitPrice: price, amount, ok };
        doc.lines.push(line);
        last = line;
        continue;
      }
      if (amount !== null || qu || price !== null) continue; // 小計など
      const t = joinItems(left);
      if (!t) continue;
      const startsLeft = left[0].x < (h.spec ?? leftOfNumbers) - 5;
      if (startsLeft && (/^[①-⑳]/.test(t) || /^\d+[.．)）]\s*\S/.test(t) || (/(工事|経費)$/.test(t) && t.length < 16 && !last))) {
        section = t.replace(/^[①-⑳\d.．)）\s]+/, "");
        last = null;
        continue;
      }
      if (startsLeft && /(工事|経費)$/.test(t) && t.length < 16 && left.every((i) => i.x < (h.spec ?? Infinity) - 5)) {
        section = t.replace(/^[①-⑳\d.．)）\s]+/, "");
        last = null;
        continue;
      }
      // 備考の折り返し
      if (last) {
        const specPart = h.spec !== null ? joinItems(left.filter((i) => i.x >= h.spec! - 5)) : "";
        const namePart = h.spec !== null ? joinItems(left.filter((i) => i.x < h.spec! - 5)) : t;
        if (specPart) {
          // 1文字だけの折り返し（「置）」「材」など）は直前の行につなげる
          if (last.spec.length && specPart.length <= 3) last.spec[last.spec.length - 1] += specPart;
          else last.spec.push(specPart);
        }
        if (namePart) last.name += namePart;
      }
    }
  }

  // ── 表記を見積書らしく戻す（NFKCで半角になった括弧・㎡） ──
  const tidy = (t: string) => t.replace(/\(/g, "（").replace(/\)/g, "）").replace(/(\d)m2(?![\d])/g, "$1㎡").replace(/:/g, "：");
  for (const l of doc.lines) {
    l.name = tidy(l.name);
    l.spec = l.spec.map(tidy);
  }
  doc.title = tidy(doc.title);
  doc.notes = doc.notes.map(tidy);

  // ── 照合 ──
  const bad = doc.lines.filter((l) => !l.ok);
  if (bad.length) doc.warnings.push(`数量×単価が金額と合わない行が${bad.length}行あります（${bad.map((l) => l.name).join("、")}）。`);
  const sum = doc.lines.reduce((s, l) => s + (l.amount ?? 0), 0);
  const expectGross = doc.gross ?? (doc.subtotal !== null ? doc.subtotal + (doc.discount ?? 0) : null);
  if (expectGross !== null && Math.abs(sum - expectGross) > 1) doc.warnings.push(`明細の合計 ${sum.toLocaleString()}円 が、書類の工事金額 ${expectGross.toLocaleString()}円 と合いません。読み落としがないか確認してください。`);
  if (doc.subtotal !== null && doc.tax !== null && doc.total !== null && Math.abs(doc.subtotal + doc.tax - doc.total) > 1) doc.warnings.push("税抜＋消費税＝税込 になっていません。");
  if (doc.unreadable) doc.warnings.push(`読めない文字（${UNREADABLE}）があります。お名前などを確認して直してください。`);
  if (!doc.lines.length) doc.warnings.push("明細を読み取れませんでした。");
  return doc;
}

/** 読み取った明細の合計（照合表示用） */
export function importedSum(doc: Pick<ImportedDoc, "lines">): number {
  return doc.lines.reduce((s, l) => s + (l.amount ?? 0), 0);
}

/**
 * 1つのPDFに複数のプラン（ホワイト・ゴールド…）が入っているとき、プランごとに分けて読む。
 * ページ右上の見積番号（…-001-1, …-001-2 …）が同じページを1プランとみなす。
 * 明細のないページ（表紙・プラン一覧・解説書など）は除く。
 */
export function parseDocuments(items: PosItem[]): ImportedDoc[] {
  const pages = [...new Set(items.map((i) => i.page))].sort((a, b) => a - b);
  const numberOf = (p: number): string => {
    const its = items.filter((i) => i.page === p && i.y < 90);
    const label = its.find((i) => /^(見積番号|見積No\.?)$/.test(cleanText(i.str).replace(/\s+/g, "")));
    if (!label) return "";
    const v = its.filter((i) => i.x > label.x + label.w - 1 && Math.abs(i.y - label.y) < 3).sort((a, b) => a.x - b.x)[0];
    return v ? cleanText(v.str).trim() : "";
  };
  const groups: { key: string; pages: number[] }[] = [];
  for (const p of pages) {
    const key = numberOf(p);
    const last = groups.at(-1);
    if (last && last.key === key) last.pages.push(p);
    else groups.push({ key, pages: [p] });
  }
  if (groups.length <= 1) return [parseDocument(items)];
  const docs = groups.map((g) => parseDocument(items.filter((i) => g.pages.includes(i.page)))).filter((d) => d.lines.length > 0);
  if (!docs.length) return [parseDocument(items)];
  // 表紙など、プランのページにない情報（お客様名・住所・工事名）を補う
  const whole = parseDocument(items);
  for (const d of docs) {
    d.customerName ||= whole.customerName;
    d.siteAddress ||= whole.siteAddress;
    d.title ||= whole.title;
    d.unreadable ||= d.customerName.includes(UNREADABLE);
  }
  return docs;
}

/**
 * 保証の行の見出しから、工事の種類だけを取り出す（外壁工事・屋根工事・付帯部・防水工事）。
 * 種類が分からないもの（仮設・足場など）は null。いちばん後ろ（年数に近い方）の種類を使う。
 */
export function warrantyLabel(raw: string): string | null {
  const t = raw.normalize("NFKC").replace(/\s/g, "");
  const all = [...t.matchAll(/外壁|屋根|付帯|防水/g)];
  const k = all.at(-1)?.[0];
  if (!k) return null;
  return k === "付帯" ? "付帯部" : `${k}工事`;
}
