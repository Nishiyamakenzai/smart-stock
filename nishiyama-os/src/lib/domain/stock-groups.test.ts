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
  it("塗料名の欄がある在庫（新しいスマートストック）は、メモを塗料名にしない", () => {
    const a = { id: "a", colorCode: "RF-1", colorName: "架空ホワイト", category: "外壁用", stock: 2, unit: "缶", note: "ショールーム2", paintName: "架空プラチナ塗料2000", gloss: "3分艶" };
    expect(productOf(a)).toEqual({ name: "架空プラチナ塗料2000", gloss: "3分艶" });
    expect(stockGroupOf(a)).toBe("外壁用上塗材");
    const b = { ...a, id: "b", colorCode: "RF-2", stock: 1.5, note: "倉庫" };
    const c = { ...a, id: "c", paintName: "架空ルーフ塗料", colorCode: "R-1", stock: 4, note: "" };
    const g = groupStock([a, b, c], {}, { products: [{ name: "架空プラチナ塗料2000", category: "外壁用上塗材", image: "https://example.com/a.png" }, { name: "架空ルーフ塗料", category: "屋根用上塗材" }], categories: ["屋根用上塗材", "外壁用上塗材"] });
    expect(g.map((x) => x.group)).toEqual(["屋根用上塗材", "外壁用上塗材"]);
    const wall = g[1].products[0];
    expect(wall.name).toBe("架空プラチナ塗料2000");
    expect(wall.image).toBe("https://example.com/a.png");
    expect(wall.total).toBe(3.5);
    expect(wall.items.map((i) => i.id)).toEqual(["a", "b"]);
  });
});
