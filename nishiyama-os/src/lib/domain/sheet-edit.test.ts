import { describe, expect, it } from "vitest";
import { cleanEdits, hasEdits, jpegsToPdf, tapeRect } from "./sheet-edit";

describe("取り込んだシートへの書き込み", () => {
  it("空の文字は書き込みに数えず、保存のときに消す", () => {
    const e = { pages: [{ strokes: [], texts: [{ id: "a", x: 0.1, y: 0.1, text: "  ", size: 0.02, color: "#000" }] }] };
    expect(hasEdits(e)).toBe(false);
    e.pages[0].texts.push({ id: "b", x: 0.2, y: 0.2, text: "足場 5/10", size: 0.02, color: "#000" });
    expect(hasEdits(e)).toBe(true);
    expect(cleanEdits(e).pages[0].texts.map((t) => t.id)).toEqual(["b"]);
  });
  it("修正テープは2点の向きに関係なく四角になる", () => {
    expect(tapeRect({ tool: "tape", color: "#fff", width: 0, pts: [{ x: 0.5, y: 0.4 }, { x: 0.2, y: 0.1 }] })).toEqual({ x: 0.2, y: 0.1, w: 0.3, h: 0.30000000000000004 });
  });
  it("JPEGを並べたPDFを作る（ページ数・大きさ・目次の位置が正しい）", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const pdf = jpegsToPdf([
      { jpeg, pxW: 10, pxH: 7, w: 842, h: 595 },
      { jpeg, pxW: 10, pxH: 7, w: 595, h: 842 },
    ]);
    const s = new TextDecoder("latin1").decode(pdf);
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s).toContain("/Count 2");
    expect(s).toContain("/MediaBox [0 0 842 595]");
    expect(s).toContain("/MediaBox [0 0 595 842]");
    const xref = Number(s.match(/startxref\n(\d+)/)![1]);
    expect(s.slice(xref, xref + 4)).toBe("xref");
    // 目次に書いた位置に、その番号のオブジェクトがある
    const offs = [...s.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
    offs.forEach((o, i) => expect(s.slice(o).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
});
