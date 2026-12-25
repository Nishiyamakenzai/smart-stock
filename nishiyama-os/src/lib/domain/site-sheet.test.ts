import { describe, expect, it } from "vitest";

import { applySpecialNote as asn, specialNoteBlock as snb } from "./site-sheet";
describe("契約の特記事項 → 現場シートの注意事項", () => {
  const base = { notes: "・駐車は道路側", specialBlock: undefined } as unknown as Parameters<typeof asn>[0];
  it("見出し付き・行頭に・を付けて先頭に入れ、手で書いた所は残す", () => {
    const a = asn(base, "足場に営業中シートを取り付ける\n\n基礎の補修をする");
    expect(snb("足場に営業中シートを取り付ける")).toBe("【契約の特記事項】\n・足場に営業中シートを取り付ける");
    expect(a.notes).toBe("【契約の特記事項】\n・足場に営業中シートを取り付ける\n・基礎の補修をする\n・駐車は道路側");
    // 契約で直したら入れ替わる（二重にならない）
    const b = asn(a, "基礎の補修をする");
    expect(b.notes).toBe("【契約の特記事項】\n・基礎の補修をする\n・駐車は道路側");
    // 同じなら何もしない
    expect(asn(b, "基礎の補修をする")).toBe(b);
    // 消したら消える
    expect(asn(b, "").notes).toBe("・駐車は道路側");
  });
});
