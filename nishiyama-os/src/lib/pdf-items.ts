import type { PosItem } from "@/lib/domain/doc-import";

/** PDFの文字を、ページ上の位置つきで取り出す（ブラウザ・サーバー共通） */
export async function pdfItems(buf: Uint8Array): Promise<PosItem[]> {
  const { getDocumentProxy } = await import("unpdf");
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
