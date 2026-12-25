import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "./masters-seed";
import { contractFigures, discountForTotal, rescalePayments } from "./sales";
import type { EstimateLine, EstimatePlan, PaymentTerm } from "./types";

const L = (p: Partial<EstimateLine>): EstimateLine => ({ id: Math.random().toString(36), category: "外壁工事", name: "x", spec: [], qty: 1, unit: "式", unitPrice: 1000, costUnitPrice: 0, origin: "外部取込", confirmed: true, ...p });
const plan = (cd?: number): EstimatePlan => ({ id: "p", name: "架空プラン", color: "#000", lines: [L({ unitPrice: 2_000_000, costUnitPrice: 1_100_000 }), L({ unitPrice: 50_000, costUnitPrice: 0 })], discount: { mode: "none", amount: 0, unit: 10000 }, warranty: [], contractDiscount: cd });

describe("契約時の値引き", () => {
  it("見積の金額から引いて、税・粗利を計算し直す", () => {
    const f = contractFigures(plan(50_000), DEFAULT_SETTINGS);
    expect(f.estimateNet).toBe(2_050_000);
    expect(f.subtotal).toBe(2_000_000);
    expect(f.tax).toBe(200_000);
    expect(f.total).toBe(2_200_000);
    expect(f.profit).toBe(900_000);
    expect(f.margin).toBeCloseTo(0.45);
  });
  it("契約金額（税込）を手で決める：1円ずれを150万円に直す（上げることもできる）", () => {
    const pl: EstimatePlan = { ...plan(), lines: [L({ unitPrice: 1_363_636, costUnitPrice: 400_000 })], contractTotal: 1_500_000 };
    const f = contractFigures(pl, DEFAULT_SETTINGS);
    expect(f.estimateTotal).toBe(1_499_999);
    expect(f.total).toBe(1_500_000);
    expect(f.subtotal).toBe(1_363_636);
    expect(f.tax).toBe(136_364);
    expect(f.profit).toBe(963_636);
    const up = contractFigures({ ...pl, contractTotal: 1_500_001 }, DEFAULT_SETTINGS);
    expect(up.total).toBe(1_500_001);
    expect(up.subtotal - up.estimateNet).toBe(1);
  });
  it("値引きなしなら見積の金額のまま", () => {
    const f = contractFigures(plan(), DEFAULT_SETTINGS);
    expect(f.total).toBe(2_255_000);
    expect(f.contractDiscount).toBe(0);
  });
  it("契約金額（税込）を指定 → 値引き額（目標を超えない）", () => {
    const d = discountForTotal(plan(), DEFAULT_SETTINGS, 2_200_000);
    expect(d).toBe(50_000);
    const f = contractFigures(plan(d), DEFAULT_SETTINGS);
    expect(f.total).toBeLessThanOrEqual(2_200_000);
    const odd = discountForTotal(plan(), DEFAULT_SETTINGS, 2_222_222);
    expect(contractFigures(plan(odd), DEFAULT_SETTINGS).total).toBeLessThanOrEqual(2_222_222);
    expect(contractFigures(plan(odd), DEFAULT_SETTINGS).total).toBeGreaterThan(2_222_210);
  });
  it("支払予定は入金前の回だけ配り直し、合計を合わせる", () => {
    const pays = [
      { id: "a", label: "着手金", amount: 300_000, paidAt: "2026-12-01" },
      { id: "b", label: "中間金", amount: 1_000_000 },
      { id: "c", label: "完工金", amount: 955_000 },
    ] as PaymentTerm[];
    const r = rescalePayments(pays, 2_255_000, 2_200_000);
    expect(r[0]!.amount).toBe(300_000);
    expect(r.reduce((s, p) => s + p.amount, 0)).toBe(2_200_000);
  });
});
