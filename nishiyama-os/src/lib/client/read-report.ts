/**
 * 取り込んだ調査報告書（PDF）から、建物の情報・診断結果などを読み取る（この端末の中だけで読む。送信しない）
 * 写真・スキャンPDFなど文字の情報がないものは読めない（lineCount = 0）
 */
import { extractReportFacts, type ReportFacts } from "@/lib/domain/report-extract";
import { pdfItems } from "@/lib/pdf-items";

export async function readReportFacts(file: Blob, name = ""): Promise<ReportFacts | null> {
  const isPdf = file.type === "application/pdf" || name.toLowerCase().endsWith(".pdf");
  if (!isPdf) return null;
  try {
    return extractReportFacts(await pdfItems(new Uint8Array(await file.arrayBuffer())));
  } catch {
    return null;
  }
}
