import { describe, expect, it } from "vitest";
import { marginTargetOf } from "./margin";
import type { EstimatePlan } from "./types";

const plan = (name: string, lines: [string, string][] = []): EstimatePlan =>
  ({ id: "p", name, color: "", lines: lines.map(([category, n]) => ({ category, name: n })), discount: { type: "none" }, warranty: [] }) as unknown as EstimatePlan;

describe("目標粗利率", () => {
  it("工事種別ごと", () => {
    expect(marginTargetOf(plan("外壁・屋根塗装"), "", {}, undefined).target).toBeCloseTo(0.48);
    expect(marginTargetOf(plan("屋根カバー工法"), "", {}, undefined).target).toBeCloseTo(0.38);
    expect(marginTargetOf(plan("ベランダ防水"), "", {}, undefined).target).toBeCloseTo(0.38);
    expect(marginTargetOf(plan("エコキュート交換"), "", {}, undefined).target).toBeCloseTo(0.25);
    expect(marginTargetOf(plan("蓄電池設置"), "", {}, undefined).target).toBeCloseTo(0.3);
    expect(marginTargetOf(plan("ユニットバス交換"), "", {}, undefined).target).toBeCloseTo(0.3);
  });
  it("下請けとポータル", () => {
    expect(marginTargetOf(plan("外壁塗装"), "", { subcontract: true }, undefined).group).toBe("下請け");
    const t = marginTargetOf(plan("外壁塗装"), "", { source: "ポータルサイト" }, undefined);
    expect(t.target).toBeCloseTo(0.4);
    expect(t.portal).toBe(true);
    expect(marginTargetOf(plan("エコキュート交換"), "", { source: "ポータルサイト" }, undefined).target).toBeCloseTo(0.17);
  });
  it("設定で上書き", () => {
    expect(marginTargetOf(plan("外壁塗装"), "", {}, { marginRules: { targets: { 塗装: 45 } } }).target).toBeCloseTo(0.45);
  });
});
