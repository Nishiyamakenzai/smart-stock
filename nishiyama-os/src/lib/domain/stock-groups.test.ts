import { describe, expect, it } from "vitest";
import { groupStock, productOf, stockGroupOf } from "./stock-groups";
import type { SsItem } from "./stock";

const it0 = (p: Partial<SsItem>): SsItem => ({ id: Math.random().toString(36), colorCode: "", colorName: "", category: "", stock: 1, unit: "缶", ...p });

describe("在庫の区分け", () => {
  it("区分とメモから外壁・屋根・下塗りなどに分ける", () => {
    expect(stockGroupOf(it0({ category: "外壁・屋根用", note: "プラチナシリコンREVO2000-IR(艶有)" }))).toBe("外壁用上塗材");
    expect(stockGroupOf(it0({ category: "屋根専用", note: "スーパーシャネツサーモF" }))).toBe("屋根用上塗材");
    expect(stockGroupOf(it0({ category: "屋根専用", note: "" }))).toBe("屋根用上塗材");
    expect(stockGroupOf(it0({ category: "下塗", note: "エポパワーシーラー" }))).toBe("下塗材");
    expect(stockGroupOf(it0({ category: "カスタム", colorCode: "シーラー", note: "" }))).toBe("下塗材");
    expect(stockGroupOf(it0({ category: "外壁用上塗材" }))).toBe("外壁用上塗材");
    expect(stockGroupOf(it0({ category: "下塗り材" }))).toBe("下塗材");
    expect(stockGroupOf(it0({ category: "屋根用上塗り材" }))).toBe("屋根用上塗材");
    expect(stockGroupOf(it0({ category: "カスタム", note: "変成シリコン シーリング" }))).toBe("シーリング材");
    expect(stockGroupOf(it0({ category: "カスタム" }))).toBe("その他");
    expect(stockGroupOf(it0({ category: "養生材" }))).toBe("養生材");
    expect(stockGroupOf(it0({ category: "外壁・屋根用" }), "屋根用上塗材")).toBe("屋根用上塗材");
  });
  it("塗料の種類と艶を分ける", () => {
    expect(productOf({ category: "", note: "プラチナシリコンREVO2000-IR(艶有)" })).toEqual({ name: "プラチナシリコンREVO2000-IR", gloss: "艶有" });
    expect(productOf({ category: "", note: "超低汚染リファイン500MF-IR 3分艶" })).toEqual({ name: "超低汚染リファイン500MF-IR", gloss: "3分艶" });
    expect(productOf({ category: "", note: "" }).name).toBe("（塗料名なし）");
  });
  it("区分 → 種類 → 色の順にまとめ、合計と残りわずかを数える", () => {
    const g = groupStock([
      it0({ id: "a", category: "外壁・屋根用", colorCode: "9111", note: "REVO(艶有)", stock: 1.5, minStock: 2 }),
      it0({ id: "b", category: "外壁・屋根用", colorCode: "8070", note: "REVO(3分艶)", stock: 2 }),
      it0({ id: "c", category: "下塗", colorCode: "白", note: "エポパワーシーラー", stock: 3 }),
      it0({ id: "d", category: "屋根専用", colorCode: "R1", note: "サーモ", stock: 1 }),
    ]);
    expect(g.map((x) => x.group)).toEqual(["外壁用上塗材", "屋根用上塗材", "下塗材"]);
    expect(g[0].products).toHaveLength(1);
    expect(g[0].products[0].items.map((i) => i.colorCode)).toEqual(["8070", "9111"]);
    expect(g[0].total).toBe(3.5);
    expect(g[0].low).toBe(1);
  });
});
