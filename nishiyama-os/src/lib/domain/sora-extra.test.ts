import { describe, expect, it } from "vitest";
import { findPage, findStockMove } from "./sora-extra";

const items = [
  { id: "i1", colorCode: "9111", colorName: "架空グレー", category: "外壁", stock: 1.5, unit: "缶", note: "架空シリコン(艶有)" },
  { id: "i2", colorCode: "シーラー", colorName: "白", category: "下塗", stock: 2, unit: "缶", note: "架空シーラー" },
];
describe("findStockMove", () => {
  it("出庫・入庫と数量を読む", () => {
    expect(findStockMove("架空グレーを半缶使った", items)).toMatchObject({ itemId: "i1", type: "out", amount: 0.5 });
    expect(findStockMove("9111が2缶入荷しました", items)).toMatchObject({ itemId: "i1", type: "in", amount: 2 });
    expect(findStockMove("シーラーを一缶持っていった", items)).toMatchObject({ itemId: "i2", type: "out", amount: 1 });
  });
  it("品目や数量が分からなければ提案しない", () => {
    expect(findStockMove("塗料を使った", items)).toBeNull();
    expect(findStockMove("架空グレーを使った", items)).toBeNull();
  });
});
describe("findPage", () => {
  it("画面を開く", () => {
    expect(findPage("在庫を見せて")?.href).toBe("/stock");
    expect(findPage("月次レポート開いて")?.href).toBe("/monthly");
    expect(findPage("在庫が減った")).toBeNull();
  });
});
