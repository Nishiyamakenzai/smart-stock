import { describe, expect, it } from "vitest";
import { computePlanTotals, lineAmount, loanMonthly, materialRequirement, paintCans, roundBy } from "./estimate-calc";
import { buildPlan, DEFAULT_SCOPE } from "./estimate-builder";
import { DEFAULT_SETTINGS, SEED_PAINTS, SEED_PLANS, SEED_WORK_ITEMS } from "./masters-seed";
import { parseInstruction, validateAgainstSource } from "./nl-parser";
import type { EstimateLine, EstimatePlan, Quantities } from "./types";

const L = (qty: number | null, unitPrice: number | null, cost: number | null = null, confirmed = true): EstimateLine => ({
  id: Math.random().toString(),
  category: "外壁工事",
  name: "x",
  spec: [],
  qty,
  unit: "㎡",
  unitPrice,
  costUnitPrice: cost,
  origin: "手入力",
  confirmed,
});

describe("金額計算", () => {
  it("実際の見積書と同じ行金額になる", () => {
    expect(lineAmount(L(283.45, 700), "floor")).toBe(198415);
    expect(lineAmount(L(139.28, 1000), "floor")).toBe(139280);
    expect(lineAmount(L(161.71, 700), "floor")).toBe(113197);
    expect(lineAmount(L(1.47, 21400), "floor")).toBe(31458);
    expect(lineAmount(L(2.82, 15980), "floor")).toBe(45063); // 45063.6 → 切捨
    expect(lineAmount(L(169.06, 2100), "floor")).toBe(355026);
    expect(lineAmount(L(270.37, 200), "floor")).toBe(54074);
  });

  it("端数処理モード", () => {
    expect(roundBy(45063.6, "floor")).toBe(45063);
    expect(roundBy(45063.6, "round")).toBe(45064);
    expect(roundBy(45063.2, "ceil")).toBe(45064);
  });

  it("値引き（1万円未満切捨）・消費税・合計", () => {
    const plan: EstimatePlan = {
      id: "p",
      name: "t",
      color: "#000",
      warranty: [],
      discount: { mode: "roundDown", amount: 0, unit: 10000 },
      lines: [L(1, 1769290, 1000000)],
    };
    const t = computePlanTotals(plan, DEFAULT_SETTINGS);
    expect(t.gross).toBe(1769290);
    expect(t.discount).toBe(9290);
    expect(t.net).toBe(1760000);
    expect(t.tax).toBe(176000);
    expect(t.total).toBe(1936000);
    expect(t.profit).toBe(760000);
    expect(t.margin).toBeCloseTo(0.4318, 3);
  });

  it("未確定行は合計に含めず一覧化する", () => {
    const plan: EstimatePlan = {
      id: "p",
      name: "t",
      color: "#000",
      warranty: [],
      discount: { mode: "none", amount: 0, unit: 1 },
      lines: [L(10, 1000, 500), L(null, 1000), L(5, null)],
    };
    const t = computePlanTotals(plan, DEFAULT_SETTINGS);
    expect(t.gross).toBe(10000);
    expect(t.unresolved).toHaveLength(2);
    expect(t.warnings.join()).toContain("未確定");
  });

  it("金額値引きは工事金額を超えない", () => {
    const plan: EstimatePlan = { id: "p", name: "t", color: "#000", warranty: [], discount: { mode: "amount", amount: 999999, unit: 1 }, lines: [L(1, 5000, 1000)] };
    expect(computePlanTotals(plan, DEFAULT_SETTINGS).net).toBe(0);
  });

  it("粗利率の警告", () => {
    const plan: EstimatePlan = { id: "p", name: "t", color: "#000", warranty: [], discount: { mode: "none", amount: 0, unit: 1 }, lines: [L(1, 100000, 90000)] };
    const t = computePlanTotals(plan, DEFAULT_SETTINGS);
    expect(t.warnings.some((w) => w.includes("承認者の確認が必須"))).toBe(true);
  });
});

describe("塗料缶数・材料", () => {
  it("実際の見積書と同じ缶数", () => {
    expect(paintCans(169.06, 0.25, 15)).toBe(2.82);
    expect(paintCans(169.06, 0.13, 15)).toBe(1.47);
    expect(paintCans(103.78, 0.24, 16)).toBe(1.56);
    expect(paintCans(103.78, 0.14, 16)).toBe(0.91);
    expect(paintCans(169.06, 0.3, 15)).toBe(3.38);
  });
  it("発注缶数はロス率込みで切上げ", () => {
    const p = SEED_PAINTS.find((x) => x.id === "pt-radical-z")!;
    const r = materialRequirement(p, 169.06);
    expect(r.theoreticalCans).toBe(2.82);
    expect(r.orderCans).toBe(3);
  });
});

describe("ローン", () => {
  it("3.375% 60回の月々支払（見積書と一致）", () => {
    expect(loanMonthly(1936000, 0.03375, 60)).toBe(35110);
    expect(loanMonthly(2079000, 0.03375, 60)).toBe(37700);
  });
});

describe("自然言語指示の解析", () => {
  const text = "外壁150㎡、屋根80㎡。外壁はシリコンプランとフッ素プランの2種類。シーリングは打ち替え120m、増し打ち40m。付帯部は標準仕様。";
  it("数量とプランを抽出する", () => {
    const p = parseInstruction(text);
    expect(p.quantities.wallArea).toBe(150);
    expect(p.quantities.roofArea).toBe(80);
    expect(p.quantities.sealingReplace).toBe(120);
    expect(p.quantities.sealingOverlay).toBe(40);
    expect(p.planIds).toEqual(["pl-bronze", "pl-silver"]);
    expect(p.scope.accessories).toBe(true);
    expect(p.workType).toBe("外壁・屋根塗装工事");
  });
  it("明記されていない数量は推測せず不足として返す", () => {
    const p = parseInstruction(text);
    expect(p.quantities.scaffoldArea).toBeUndefined();
    expect(p.missing).toContain("scaffoldArea");
    expect(p.missing).toContain("gutterLength");
  });
  it("全角・カンマ・平米表記", () => {
    const p = parseInstruction("外壁１，２００平米 屋根カバー工法 95.5m2 ラジカルシリコン");
    expect(p.quantities.wallArea).toBe(1200);
    expect(p.quantities.roofArea).toBe(95.5);
    expect(p.scope.roofCover).toBe(true);
    expect(p.planIds).toEqual(["pl-white"]);
  });
  it("AI抽出値の原文照合（根拠のない数値を破棄）", () => {
    const r = validateAgainstSource(text, { wallArea: 150, scaffoldArea: 240 });
    expect(r.accepted.wallArea).toBe(150);
    expect(r.rejected).toEqual([{ key: "scaffoldArea", value: 240 }]);
  });
});

describe("見積明細の自動生成", () => {
  const q: Quantities = {
    wallArea: { value: 169.06, source: "CAD" },
    roofArea: { value: 103.78, source: "CAD" },
    scaffoldArea: { value: 283.45, source: "CAD" },
    sealingReplace: { value: 139.28, source: "CAD" },
    sealingOverlay: { value: 161.71, source: "CAD" },
    soffitArea: { value: 27.54, source: "CAD" },
    gutterLength: { value: 74.38, source: "CAD" },
    fasciaLength: { value: 50.99, source: "CAD" },
    dripLength: { value: 52.5, source: "CAD" },
  };
  const m = { workItems: SEED_WORK_ITEMS, paints: SEED_PAINTS, plans: SEED_PLANS, settings: DEFAULT_SETTINGS };
  it("ホワイトプランの缶数が見積書と一致し、全行が未確認状態で生成される", () => {
    const plan = buildPlan(SEED_PLANS[0], q, m, DEFAULT_SCOPE);
    const top = plan.lines.find((l) => l.paintId === "pt-radical-z")!;
    expect(top.qty).toBe(2.82);
    expect(plan.lines.find((l) => l.paintId === "pt-shanetsu-one")!.qty).toBe(1.56);
    expect(plan.lines.every((l) => !l.confirmed)).toBe(true);
    const t = computePlanTotals(plan, DEFAULT_SETTINGS);
    expect(t.unresolved).toHaveLength(0);
    expect(t.net % 10000).toBe(0);
  });
  it("面積が未確定なら缶数も未確定", () => {
    const plan = buildPlan(SEED_PLANS[1], { roofArea: { value: 80, source: "実測" } }, m, DEFAULT_SCOPE);
    const wallPaint = plan.lines.find((l) => l.paintId === "pt-pt-silicon")!;
    expect(wallPaint.qty).toBeNull();
    expect(plan.lines.find((l) => l.name === "足場")!.qty).toBeNull();
  });
});
