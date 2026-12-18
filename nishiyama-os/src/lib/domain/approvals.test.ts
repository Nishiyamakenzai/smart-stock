import { describe, expect, it } from "vitest";
import { contractItem } from "./approvals";
import type { Contract, EstimateSettings } from "./types";

const settings = { taxRate: 0.1, marginRules: undefined } as unknown as EstimateSettings;
const ct: Contract = {
  id: "ct", caseId: "cs", estimateId: "e", planId: "p", number: "1", status: "承認待ち", planName: "外壁塗装",
  contractDate: "2027-01-10", subtotal: 1_000_000, tax: 100_000, total: 1_100_000, cost: 600_000,
  payments: [{ id: "a", label: "着手金", rate: 0.3, amount: 330_000 }, { id: "b", label: "完工金", rate: 0.7, amount: 700_000 }],
  colors: [], specialNote: "", createdBy: "u", createdAt: "", updatedAt: "",
};

describe("承認まとめの赤旗", () => {
  it("粗利不足と支払条件の不一致", () => {
    const i = contractItem(ct, { subcontract: false, source: "チラシ" } as never, undefined, settings, "架空様");
    const texts = i.flags.map((f) => f.text).join("\n");
    expect(i.margin).toBeCloseTo(0.4);
    expect(texts).toMatch(/粗利40%が目標48%/);
    expect(texts).toMatch(/合わない/);
  });
  it("ポータルなら目標40%でクリア", () => {
    const i = contractItem({ ...ct, payments: [] }, { source: "ポータルサイト" } as never, undefined, settings, "架空様");
    expect(i.flags.some((f) => f.level === "red")).toBe(false);
  });
});
