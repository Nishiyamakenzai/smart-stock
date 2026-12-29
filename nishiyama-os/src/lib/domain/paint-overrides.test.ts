import { describe, expect, it } from "vitest";
import { withOverrides } from "./paint-overrides";

describe("塗料の仕入値の上書き", () => {
  const pc = { fetchedAt: "2026-12-01", rows: [["架空無機コートJY", "上塗り", "16kg", "艶有", 70000], ["架空無機コートJY", "上塗り", "4kg", "艶有", 20000], ["別の塗料", "", "15kg", "", 9000]] };
  it("同じ商品・同じ荷姿（kgの数字で比べる）の値段を置き換え、版が変わったことが分かるようにする", () => {
    const r = withOverrides(pc, JSON.stringify({ version: 2, items: [{ name: "アステックペイント 架空無機コートJY", price: 60000, size: "16kgセット" }] }))!;
    expect(r.rows).toEqual([["架空無機コートJY", "上塗り", "16kg", "艶有", 60000], ["架空無機コートJY", "上塗り", "4kg", "艶有", 20000], ["別の塗料", "", "15kg", "", 9000]]);
    expect(r.fetchedAt).toBe("2026-12-01+上書き2");
    expect(pc.rows[0][4]).toBe(70000); // もとの表は変えない
  });
  it("表に無い商品は行を足す（「侯」の打ち間違いも「候」に直す）", () => {
    const r = withOverrides(pc, JSON.stringify({ items: [{ name: "超耐侯架空コート", price: 50000, size: "16kgセット" }] }))!;
    expect(r.rows?.at(-1)).toEqual(["超耐候架空コート", "", "16kgセット", "", 50000]);
  });
  it("設定が無い・壊れているときは、そのまま", () => {
    expect(withOverrides(pc, undefined)).toBe(pc);
    expect(withOverrides(pc, "{")).toBe(pc);
  });
});
