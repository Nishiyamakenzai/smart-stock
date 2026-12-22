import { describe, expect, it } from "vitest";
import { warrantyLabel } from "./doc-import";
import { planFacts } from "./site-sheet";
import type { EstimatePlan } from "./types";

describe("保証の見出し", () => {
  it("明細がくっついていても、工事の種類だけを取る", () => {
    expect(warrantyLabel("1 仮設 125,728 屋根工事")).toBe("屋根工事");
    expect(warrantyLabel("外壁塗装工事")).toBe("外壁工事");
    expect(warrantyLabel("付帯部塗装")).toBe("付帯部");
    expect(warrantyLabel("1 仮設 125,728")).toBeNull();
  });
  it("現場管理シートは「外壁工事〇年／屋根工事〇年／付帯部〇年」だけ", () => {
    const plan = { lines: [], warranty: [
      { label: "1 仮設 125,728 屋根工事", years: 2 },
      { label: "2 外壁 297,000 外壁工事", years: 10 },
      { label: "付帯部工事", years: 5 },
      { label: "仮設", years: 1 },
    ] } as unknown as EstimatePlan;
    expect(planFacts(plan).warranty).toBe("外壁工事10年／屋根工事2年／付帯部5年");
  });
});
