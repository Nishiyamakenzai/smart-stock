import { describe, expect, it } from "vitest";
import { applyInvOps, applyMqOps, mergeDeep } from "./ext-apply";

const inv = () => ({
  items: [{ id: "i1", colorCode: "9111", colorName: "架空グレー", colorHex: "#444", isCustom: false, category: "外壁", stock: 1.5, unit: "缶", minStock: 1, note: "", addedAt: "", updatedAt: "" }],
  transactions: [{ id: "t0", itemId: "i1", colorCode: "9111", colorName: "架空グレー", type: "in", amount: 1, unit: "缶", reason: "", date: "2026-12-01", createdAt: "" }],
});

describe("applyInvOps", () => {
  it("出庫を当て、同じ取引をもう一度当てても1回分だけ", () => {
    const op = { op: "move" as const, txId: "nos-1", itemId: "i1", type: "out" as const, amount: 0.7, reason: "架空邸で使用", date: "2026-12-18" };
    const a = applyInvOps(inv(), [op], "now");
    expect(a.data.items[0].stock).toBe(0.8);
    expect(a.data.transactions[0].id).toBe("nos-1");
    const b = applyInvOps(a.data, [op], "now");
    expect(b.data.items[0].stock).toBe(0.8);
    expect(b.results[0].status).toBe("skipped");
  });
  it("出庫で0未満にしない・品目の追加は色番号の重複を断る", () => {
    const a = applyInvOps(inv(), [{ op: "move", txId: "x", itemId: "i1", type: "out", amount: 5, reason: "", date: "2026-12-18" }, { op: "add", item: { id: "n1", colorCode: "9111", colorName: "重複", category: "カスタム", unit: "缶" } }, { op: "add", item: { id: "n2", colorCode: "C-1", colorName: "架空白", category: "カスタム", unit: "缶", stock: 2 } }], "now");
    expect(a.data.items[0].stock).toBe(0);
    expect(a.data.items.map((i) => i.id)).toEqual(["i1", "n2"]);
  });
  it("あちらで別の品目が増えていても消さない（最新に差分を当てる）", () => {
    const fresh = inv();
    fresh.items.push({ ...fresh.items[0], id: "i9", colorCode: "Z" });
    const a = applyInvOps(fresh, [{ op: "edit", itemId: "i1", patch: { minStock: 3 } }], "now");
    expect(a.data.items.length).toBe(2);
    expect(a.data.items[0].minStock).toBe(3);
  });
});

describe("applyMqOps", () => {
  const base = [{ id: 1, name: "架空A様邸", month: 2, p: 100, v: { paint: 10, extra: 5 }, status: "完了", custom: "keep" }];
  it("既存は上書き（あちらだけの項目は残す）、新規は新しいIDで作り、nosIdで二重に作らない", () => {
    let n = 1000;
    const r = applyMqOps(
      base,
      [
        { op: "upsert", id: 1, nosId: "a", project: { name: "架空A様邸", month: 3, p: 120, v: { paint: 12 }, status: "完了" } },
        { op: "upsert", nosId: "b", project: { name: "架空B様邸", month: 4, p: 50, v: { paint: 5 }, status: "見積中", nextYear: true } },
      ],
      () => n++,
    );
    expect(r.projects[0]).toMatchObject({ id: 1, month: 3, p: 120, v: { paint: 12, extra: 5 }, custom: "keep", nosId: "a" });
    expect(r.ids).toEqual({ a: 1, b: 1000 });
    expect(r.projects[1].nextYear).toBe(true);
    const again = applyMqOps(r.projects, [{ op: "upsert", nosId: "b", project: { name: "架空B様邸", month: 4, p: 60, v: {}, status: "見積中" } }], () => n++);
    expect(again.projects.length).toBe(2);
    expect(again.projects[1]).toMatchObject({ id: 1000, p: 60 });
    expect("nextYear" in again.projects[1]).toBe(false);
  });
  it("削除", () => {
    expect(applyMqOps(base, [{ op: "delete", id: 1 }], () => 1).projects).toEqual([]);
  });
  it("mergeDeep", () => {
    expect(mergeDeep({ a: { x: 1, y: 2 }, b: 1 }, { a: { x: 9 } })).toEqual({ a: { x: 9, y: 2 }, b: 1 });
  });
  it("塗料名のある在庫は、塗料名＋色番号＋艶が同じときだけ同じ品目とみなす", () => {
    const fresh = { items: [{ id: "p1", paintName: "架空塗料A", colorCode: "C-1", colorName: "白", gloss: "艶有", colorHex: "#fff", isCustom: false, category: "外壁用", stock: 1, unit: "缶", minStock: 0, note: "棚1", addedAt: "", updatedAt: "" }], transactions: [] };
    const a = applyInvOps(fresh, [{ op: "add", item: { id: "n1", paintName: "架空塗料B", gloss: "艶有", colorCode: "C-1", colorName: "白", category: "外壁用", unit: "缶", stock: 2 } }, { op: "add", item: { id: "n2", paintName: "架空塗料A", gloss: "艶有", colorCode: "C-1", colorName: "白", category: "外壁用", unit: "缶" } }], "now");
    expect(a.results.map((r) => r.status)).toEqual(["applied", "skipped"]);
    expect(a.data.items.find((i) => i.id === "n1")).toMatchObject({ paintName: "架空塗料B", gloss: "艶有", stock: 2 });
    const b = applyInvOps(a.data, [{ op: "edit", itemId: "p1", patch: { gloss: "3分艶", note: "ショールーム2" } }], "now");
    expect(b.data.items[0]).toMatchObject({ paintName: "架空塗料A", gloss: "3分艶", note: "ショールーム2" });
  });
});
