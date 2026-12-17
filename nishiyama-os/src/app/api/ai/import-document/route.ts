/**
 * 外部の見積書・発注書（PDF・画像）の読み取り
 * 1. PDFは文字を位置つきで取り出し、表の形から読み取る（AIを使わない・無料・数値は原文のまま）
 * 2. 読み取れないとき（画像・スキャンPDF）だけ、AIが有効なら Claude で読み取る
 *    → AIが出した数値は、数量×単価＝金額・合計の照合でプログラムが検証する
 * 取り込みの確定は必ず担当者が画面で確認してから行う。
 */
import { aiGuard } from "@/lib/server/guard";
import { z } from "zod";
import { getDocumentProxy } from "unpdf";
import { aiEnabled, callStructured, errorResponse } from "@/lib/ai/server";
import { categoryOf, normalizeUnit, parseDocument, type ImportedDoc, type PosItem } from "@/lib/domain/doc-import";

const MAX = 20 * 1024 * 1024;

async function pdfItems(buf: Uint8Array): Promise<PosItem[]> {
  const pdf = await getDocumentProxy(buf);
  const items: PosItem[] = [];
  for (let p = 1; p <= Math.min(pdf.numPages, 30); p++) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    for (const it of tc.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      items.push({ page: p, x: it.transform[4], y: vp.height - it.transform[5], w: it.width, str: it.str });
    }
  }
  return items;
}

const AiLine = z.object({
  section: z.string().describe("見出し（例：仮設工事・外壁工事）"),
  name: z.string(),
  spec: z.array(z.string()).describe("備考・仕様の各行"),
  qty: z.number().nullable(),
  unit: z.string(),
  unitPrice: z.number().nullable(),
  amount: z.number().nullable(),
});
const AiDoc = z.object({
  kind: z.enum(["estimate", "order"]),
  customerName: z.string(),
  title: z.string(),
  siteAddress: z.string(),
  number: z.string(),
  issueDate: z.string().describe("YYYY-MM-DD。なければ空文字"),
  planName: z.string(),
  vendorName: z.string().describe("発注書の発注先（御中）。見積書なら空文字"),
  paymentTerms: z.string(),
  startDate: z.string().describe("工期の開始 YYYY-MM-DD。なければ空文字"),
  endDate: z.string(),
  lines: z.array(AiLine),
  gross: z.number().nullable(),
  discount: z.number().nullable().describe("値引額（正の数）"),
  subtotal: z.number().nullable().describe("税抜の工事金額（値引後）"),
  tax: z.number().nullable(),
  total: z.number().nullable(),
  warranty: z.array(z.object({ label: z.string(), years: z.number() })),
  notes: z.array(z.string()).describe("発注書の注意事項。見積書なら空"),
});

const SYSTEM = `あなたは外装リフォーム会社の事務担当です。見積書または発注書の画像・PDFから、書かれている内容をそのまま書き写します。
厳守事項：
- 書類に書かれている文字・数値だけを書き写す。計算・推測・補完をしない。読めない数値は null。
- 明細は1行ずつ、書類の順番どおりに。小計・合計の行は明細に含めない。
- 備考欄が複数行のときは spec に1行ずつ入れる。
- 金額はカンマなしの数値。値引は正の数で discount に。`;

export async function POST(req: Request) {
  const denied = await aiGuard();
  if (denied) return denied;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "ファイルを選んでください" }, { status: 400 });
  if (file.size > MAX) return Response.json({ error: "ファイルが大きすぎます（20MBまで）" }, { status: 413 });
  const type = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
  const buf = new Uint8Array(await file.arrayBuffer());

  let ruleDoc: ImportedDoc | null = null;
  if (type === "application/pdf") {
    try {
      ruleDoc = parseDocument(await pdfItems(buf));
    } catch {
      ruleDoc = null;
    }
    if (ruleDoc && ruleDoc.lines.length) return Response.json({ mode: "rule", doc: ruleDoc });
  } else if (!type.startsWith("image/")) {
    return Response.json({ error: "PDFまたは画像（写真）を選んでください" }, { status: 415 });
  }

  if (!aiEnabled()) {
    return Response.json(
      { error: type.startsWith("image/") ? "写真の見積書を読むにはAIの設定（APIキー）が必要です。PDFなら設定なしで読み取れます。" : "このPDFは文字の情報がなく（スキャン等）、AIの設定（APIキー）がないと読み取れません。" },
      { status: 422 },
    );
  }
  try {
    const b64 = Buffer.from(buf).toString("base64");
    const block =
      type === "application/pdf"
        ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } } as const)
        : ({ type: "image", source: { type: "base64", media_type: type as "image/jpeg" | "image/png" | "image/webp" | "image/gif", data: b64 } } as const);
    const { data, usage } = await callStructured({ system: SYSTEM, schema: AiDoc, effort: "medium", maxTokens: 16000, content: [block, { type: "text", text: "この書類を書き写してください。" }] });
    const lines = data.lines.map((l) => {
      const ok = l.qty === null || l.unitPrice === null || l.amount === null ? true : Math.abs(Math.floor(l.qty * l.unitPrice + 1e-9) - l.amount) <= 1;
      return { ...l, unit: normalizeUnit(l.unit), category: categoryOf(l.section, l.name), ok };
    });
    const doc: ImportedDoc = {
      ...data,
      issueDate: data.issueDate || undefined,
      startDate: data.startDate || undefined,
      endDate: data.endDate || undefined,
      lines,
      warnings: ["AIで読み取りました。数量・単価・金額を必ず原本と見比べてください。"],
      unreadable: false,
    };
    const bad = lines.filter((l) => !l.ok);
    if (bad.length) doc.warnings.push(`数量×単価が金額と合わない行が${bad.length}行あります。`);
    const sum = lines.reduce((s, l) => s + (l.amount ?? 0), 0);
    const gross = doc.gross ?? (doc.subtotal !== null ? doc.subtotal + (doc.discount ?? 0) : null);
    if (gross !== null && Math.abs(sum - gross) > 1) doc.warnings.push(`明細の合計 ${sum.toLocaleString()}円 が工事金額 ${gross.toLocaleString()}円 と合いません。`);
    return Response.json({ mode: "claude", doc, usage });
  } catch (e) {
    return errorResponse(e);
  }
}
