import { describe, expect, it } from "vitest";
import { addMonths, depositAmount, draftInvoice, invoiceFigures, makeAddition, receivables, standardPayments } from "./invoice";
import type { Contract } from "./types";

describe("着手金ルール", () => {
  it("50万円以上・着工1か月以上先なら30%を1万円単位で切り上げ", () => {
    expect(depositAmount(3_762_000, "2027-01-10", "2027-02-10")).toBe(1_130_000);
    expect(depositAmount(1_100_000, "2027-01-10", "2027-03-01")).toBe(330_000);
  });
  it("50万円未満・着工が1か月以内なら着手金なし", () => {
    expect(depositAmount(495_000, "2027-01-10", "2027-03-01")).toBe(0);
    expect(depositAmount(3_000_000, "2027-01-10", "2027-02-09")).toBe(0);
  });
  it("期日：着手金は契約日+1か月、完工金は完了+10日", () => {
    const p = standardPayments(2_200_000, "2027-01-31", "2027-03-10", "2027-03-25");
    expect(p.map((x) => [x.label, x.amount, x.dueDate])).toEqual([
      ["着手金", 660_000, "2027-02-28"],
      ["完工金", 1_540_000, "2027-04-04"],
    ]);
  });
  it("月末の1か月後", () => expect(addMonths("2027-12-31", 2)).toBe("2028-02-29"));
});

const base: Contract = {
  id: "ct", caseId: "cs", estimateId: "e", planId: "p", number: "KY-2701-001", status: "締結済", planName: "外壁塗装",
  contractDate: "2027-01-10", startDate: "2027-02-20", endDate: "2027-03-05", subtotal: 2_000_000, tax: 200_000, total: 2_200_000, cost: null,
  payments: [
    { id: "a", label: "着手金", rate: 0.3, amount: 660_000, dueDate: "2027-02-10", paidAt: "2027-02-01", paidAmount: 660_000 },
    { id: "b", label: "完工金", rate: 0.7, amount: 1_540_000 + 110_000, dueDate: "2027-03-15" },
  ],
  colors: [], specialNote: "", createdBy: "u", createdAt: "", updatedAt: "",
  additions: [makeAddition("ベランダ防水", 100_000, 0.1, "2027-02-25", "ad1")],
};

describe("請求書", () => {
  it("追加工事ありの完工金：内訳と残額", () => {
    const d = draftInvoice(base, "完工金", "2027-03-06");
    expect(d.number).toBe("2701001-270306-01");
    expect(d.lines).toEqual([
      { label: "完工金（外壁塗装）", amount: 1_540_000 },
      { label: "完工金（追加工事：ベランダ防水）", amount: 110_000 },
    ]);
    expect(d.dueDate).toBe("2027-03-15");
    expect(d.workContent).toMatch(/内訳をご参照/);
    const f = invoiceFigures(base, d);
    expect(f.contractTotal).toBe(2_310_000);
    expect(f.paidTotal).toBe(660_000);
    expect(f.thisTotal).toBe(1_650_000);
    expect(f.thisTax).toBe(150_000);
    expect(f.remaining).toBe(0);
  });
  it("入金遅れの見張り", () => {
    const r = receivables([base], "2027-03-20");
    expect(r).toHaveLength(1);
    expect(r[0].overdueDays).toBe(5);
    expect(r[0].invoiced).toBe(false);
  });
});
