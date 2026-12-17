/**
 * 見積書・発注書ファイルの読み取り（画面側）
 * - 文字の入ったPDFは、この端末の中で読む（大きいPDFでも送信不要・AI不要）
 * - 写真・スキャンPDFだけサーバー（AI）へ送る。サーバーが受け取れるのは 4MB まで
 */
import { parseDocument, type ImportedDoc } from "@/lib/domain/doc-import";
import { pdfItems } from "@/lib/pdf-items";

export type ReadResult = { doc: ImportedDoc; mode: "claude" | "rule"; usage?: { model: string; inputTokens: number; outputTokens: number; costUsd: number } };

const SERVER_LIMIT = 4 * 1024 * 1024;

export async function readDocumentFile(f: File): Promise<ReadResult> {
  const isPdf = f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
  if (!isPdf && !f.type.startsWith("image/")) throw new Error("PDFまたは画像（写真）を選んでください");
  if (isPdf) {
    try {
      const doc = parseDocument(await pdfItems(new Uint8Array(await f.arrayBuffer())));
      if (doc.lines.length) return { doc, mode: "rule" };
    } catch {
      // 読めなければ AI へ
    }
  }
  if (f.size > SERVER_LIMIT) {
    throw new Error(
      isPdf
        ? "このPDFは文字の情報がなく（スキャン等）、AIで読むには4MB以下にする必要があります。ページを減らすか、元のソフトからPDFを出し直してください。"
        : "写真が大きすぎます（4MBまで）。スマホの写真なら、サイズを小さくして選び直してください。",
    );
  }
  const fd = new FormData();
  fd.append("file", f);
  let res: Response;
  try {
    res = await fetch("/api/ai/import-document", { method: "POST", body: fd });
  } catch {
    throw new Error("サーバーに接続できませんでした。通信状態を確認してください。");
  }
  const j = (await res.json().catch(() => null)) as (Partial<ReadResult> & { error?: string }) | null;
  if (!j) throw new Error(`読み取りに失敗しました（${res.status}）`);
  if (!res.ok || !j.doc) throw new Error(j.error ?? "読み取れませんでした");
  return { doc: j.doc, mode: j.mode ?? "claude", usage: j.usage };
}
