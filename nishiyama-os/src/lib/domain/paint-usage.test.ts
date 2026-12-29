import { describe, expect, it } from "vitest";
import { coatPhrases, lineArea, paintUseFromLines, rustCoats } from "./paint-usage";
import { estimateCostParts } from "./mq";
import type { ApRow } from "./cost-auto";
import type { EstimateLine, EstimatePlan, Paint } from "./types";

// 取り込んだ見積と同じ書き方（金額・仕入値は架空）
const L = (o: Partial<EstimateLine>): EstimateLine => ({ id: o.name ?? "x", category: "付帯塗装工事", name: "", spec: [], qty: 1, unit: "式", unitPrice: 1000, costUnitPrice: null, origin: "外部取込", confirmed: true, ...o }) as EstimateLine;
const P = (o: Partial<Paint>): Paint => ({ id: "p", maker: "アステックペイント", name: "", role: "上塗", target: "付帯", resin: "", description: "", coats: 2, canKg: 15, coverageMin: 0.24, coverageMax: 0.3, pricePerCan: 0, costPerCan: 0, lossRate: 0, active: true, ...o });
const rows: ApRow[] = [
  ["マックスシールドネオF-JY", "上塗り", "4kg", "", 9000],
  ["マックスシールドネオF-JY", "上塗り", "16kg", "", 30000],
  ["マルチエースII", "上塗り", "15kg", "", 8000],
  ["架空サビ止めプライマー", "錆止め", "16kg", "", 12000],
];
const lines = [
  L({ name: "外壁 上塗り", category: "外壁工事", unit: "缶", qty: 3.04, spec: ["上塗り2回"] }),
  L({ name: "施工費", category: "外壁工事", unit: "㎡", qty: 161.74, spec: ["ローラー3回塗り"] }),
  L({ name: "屋根塗装", category: "屋根工事", unit: "㎡", qty: 98.71, spec: ["アステックペイント：超耐候無機EXコートJY-IR 2回塗り", "下塗り：アステックペイント：エポパワーメタルJY 1回塗り"] }),
  L({ name: "軒天塗装", unit: "㎡", qty: 28.47, spec: ["水性形一液内外壁用アクリル系上塗材", "アステックペイント：マルチエースⅡ2回塗り"] }),
  L({ name: "樋塗装", unit: "m", qty: 68.17, spec: ["弱溶剤形一液付帯部用フッ素系上塗材", "アステックペイント：マックスシールドネオF-JY2回塗", "り"] }),
  L({ name: "破風板・鼻隠し塗装", unit: "m", qty: 64.43, spec: ["錆止め塗装一回", "弱溶剤形一液付帯部用フッ素系上塗材", "アステックペイント：マックスシールドネオF-JY2回塗", "り"] }),
  L({ name: "水切り", unit: "m", qty: 36.81, spec: ["錆止め塗装一回", "アステックペイント：マックスシールドネオF-JY二回塗", "り"] }),
  L({ name: "シャッターボックス", unit: "枚", qty: 7, spec: ["錆止め塗装一回", "アステックペイント：マックスシールドネオF-JY二回塗", "り"] }),
  L({ name: "スリムダクト着脱込み・庇", unit: "式", qty: 1, unitPrice: 0, spec: ["サービス"] }),
];
const paints = [
  P({ id: "ex", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ 超耐候無機EXｺｰﾄJY-IR", target: "屋根", canKg: 16, coverageMin: 0.24, costPerCan: 50000 }),
  P({ id: "metal", name: "ｱｽﾃｯｸﾍﾟｲﾝﾄ ｴﾎﾟﾊﾟﾜｰﾒﾀﾙJY", role: "下塗", target: "屋根", coats: 1, canKg: 16, coverageMin: 0.14, costPerCan: 20000 }),
];

describe("工事の行の説明に書いてある塗料（屋根・付帯部・錆止め）", () => {
  it("説明から塗料名と回数を読む（漢数字・改行で切れた「り」も）", () => {
    expect(coatPhrases("弱溶剤形一液付帯部用フッ素系上塗材\nアステックペイント：マックスシールドネオF-JY二回塗\nり")).toEqual([{ name: "マックスシールドネオF-JY", coats: 2, branded: true }]);
    expect(coatPhrases("ローラー3回塗り")).toEqual([{ name: "ローラー", coats: 3, branded: false }]);
    expect(rustCoats("錆止め塗装一回")).toBe(1);
    expect(rustCoats("ケレン")).toBe(0);
  });
  it("m・枚は目安の幅・面積で㎡に直す", () => {
    expect(lineArea({ name: "破風板・鼻隠し塗装", qty: 64.43, unit: "m" })?.area).toBe(19.33);
    expect(lineArea({ name: "シャッターボックス", qty: 7, unit: "枚" })?.area).toBe(5.6);
    expect(lineArea({ name: "庇", qty: 1, unit: "式" })).toBeNull();
  });
  it("屋根の上塗り・下塗り、付帯部の塗料、錆止めを全部数える（外壁の缶の行とは二重にしない）", () => {
    const rust = P({ id: "rust", name: "架空サビ止めプライマー", role: "下塗", description: "錆止め", coats: 1, canKg: 16, coverageMin: 0.12, costPerCan: 12000 });
    const u = paintUseFromLines(lines, [...paints, rust], rows);
    const by = (s: string) => u.items.find((i) => i.label.includes(s));
    // 屋根 98.71㎡ × 0.12kg × 2回 = 23.69kg → 16kg缶 2缶 × 50,000円
    expect(by("EX")).toMatchObject({ cans: 2, cost: 100000 });
    // 下塗り 98.71㎡ × 0.14kg × 1回 = 13.82kg → 1缶
    expect(by("メタル")).toMatchObject({ cans: 1, cost: 20000 });
    // 付帯のフッ素：樋20.45+破風19.33+水切5.52+シャッター5.6 = 50.9㎡ ×0.12×2 = 12.22kg → 16kg 1缶 30,000円（4kgを4缶 36,000円より安い）
    expect(by("マックスシールド")).toMatchObject({ cans: 1, canKg: 16, cost: 30000 });
    // 軒天 28.47㎡ ×0.12×2 = 6.83kg → 15kg 1缶
    expect(by("マルチエース")).toMatchObject({ cans: 1, cost: 8000 });
    // 錆止め：破風・水切・シャッター 30.45㎡ ×0.12 = 3.65kg → 1缶
    expect(by("サビ止め")).toMatchObject({ cans: 1, cost: 12000 });
    expect(u.total).toBe(170000);
    expect(u.missing).toEqual([]);
  });
  it("錆止めの塗料が登録されていなければ、AP ONLINE から探し、無ければ「分からない」と出す", () => {
    expect(paintUseFromLines(lines, paints, rows).items.some((i) => i.label.includes("サビ止め"))).toBe(true);
    const u = paintUseFromLines(lines, paints, rows.slice(0, 3));
    expect(u.missing.some((m) => m.startsWith("錆止め塗料"))).toBe(true);
  });
  it("粗利の塗料代（材料代）にも入る", () => {
    const plan = { id: "pl", name: "架空プラン", lines, discount: 0 } as unknown as EstimatePlan;
    const settings = { taxRate: 0.1, lineRounding: "floor" } as never;
    const withUse = estimateCostParts(plan, { paints, settings, apRows: rows }, undefined, null);
    expect(withUse.materialItems.some((i) => i.label.includes("EX") && i.cost === 100000)).toBe(true);
    expect(withUse.material).toBeGreaterThanOrEqual(100000 + 20000 + 30000 + 8000 + 12000);
  });
});
