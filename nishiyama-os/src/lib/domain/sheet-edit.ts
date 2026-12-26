/**
 * 取り込んだシート（PDF・写真）への書き込み。
 * 原本はそのまま残し、書き込み（文字・線・修正テープ）は別に持つ → あとから文字を直す・消すことができる。
 * 位置と大きさはページの幅・高さに対する割合（0〜1）で持つので、画面の大きさが変わってもずれない。
 */
export type EditTool = "pen" | "tape";
export interface EditStroke {
  tool: EditTool;
  color: string;
  /** 線の太さ（ページ幅に対する割合） */
  width: number;
  pts: { x: number; y: number }[];
}
export interface EditText {
  id: string;
  x: number;
  y: number;
  text: string;
  /** 文字の大きさ（ページ幅に対する割合） */
  size: number;
  color: string;
}
export interface EditPage {
  strokes: EditStroke[];
  texts: EditText[];
}
export interface SheetEdits {
  pages: EditPage[];
}

export const emptyPage = (): EditPage => ({ strokes: [], texts: [] });

/** 書き込みがあるか（空の文字は数えない） */
export function hasEdits(e: SheetEdits | undefined): boolean {
  return !!e?.pages.some((p) => p.strokes.length > 0 || p.texts.some((t) => t.text.trim()));
}

/** 空の文字を消して保存用にする */
export function cleanEdits(e: SheetEdits): SheetEdits {
  return { pages: e.pages.map((p) => ({ strokes: p.strokes.filter((s) => s.pts.length > 0), texts: p.texts.filter((t) => t.text.trim()) })) };
}

/** 修正テープは2点で囲んだ四角 */
export function tapeRect(s: EditStroke): { x: number; y: number; w: number; h: number } {
  const xs = s.pts.map((p) => p.x);
  const ys = s.pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/**
 * JPEG画像を1ページずつ並べたPDFを作る（ライブラリなし）。
 * w,h はページの大きさ（ポイント。1pt = 1/72インチ）、px は画像の画素数。
 */
export function jpegsToPdf(pages: { jpeg: Uint8Array; pxW: number; pxH: number; w: number; h: number }[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (b: Uint8Array | string) => {
    const u = typeof b === "string" ? enc.encode(b) : b;
    chunks.push(u);
    len += u.length;
  };
  const n = pages.length;
  // 1: カタログ, 2: ページの一覧, 以降 ページごとに [ページ, 画像, 描画命令]
  const pageId = (i: number) => 3 + i * 3;
  const obj = (id: number, body: () => void) => {
    offsets[id] = len;
    push(`${id} 0 obj\n`);
    body();
    push("\nendobj\n");
  };
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  obj(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] /Count ${n} >>`));
  pages.forEach((p, i) => {
    const id = pageId(i);
    const w = round(p.w);
    const h = round(p.h);
    obj(id, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im${i} ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`));
    obj(id + 1, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push("\nendstream");
    });
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im${i} Do Q`;
    obj(id + 2, () => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  });
  const total = 3 + n * 3;
  const xref = len;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let id = 1; id < total; id++) push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
const round = (v: number) => Math.round(v * 100) / 100;
