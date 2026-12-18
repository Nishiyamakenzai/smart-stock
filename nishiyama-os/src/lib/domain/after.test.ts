import { describe, expect, it } from "vitest";
import { afterMessage, afterTasks } from "./after";
import type { Case, SiteSheet } from "./types";

const cs = (p: Partial<Case>): Case => ({ id: "c1", status: "完工", updatedAt: "2027-01-01T00:00:00Z", ...p }) as Case;
const sheet = { caseId: "c1", customerInspectionDate: "2027-03-10" } as SiteSheet;

describe("アフターのお知らせ", () => {
  it("完工3日後に口コミ、1年前の30日前から点検", () => {
    const t = afterTasks({ cases: [cs({})], siteSheets: [sheet], contracts: [] }, "2027-03-13");
    expect(t.map((x) => [x.rule.key, x.due])).toEqual([["review", "2027-03-13"]]);
    const y1 = afterTasks({ cases: [cs({})], siteSheets: [sheet], contracts: [] }, "2028-02-20");
    expect(y1.map((x) => x.rule.key)).toEqual(["y1"]);
  });
  it("済にしたものは出さない・完工前は出さない", () => {
    expect(afterTasks({ cases: [cs({ afterCare: [{ key: "review", doneAt: "2027-03-13" }] })], siteSheets: [sheet], contracts: [] }, "2027-03-13")).toEqual([]);
    expect(afterTasks({ cases: [cs({ status: "施工中" })], siteSheets: [sheet], contracts: [] }, "2027-03-13")).toEqual([]);
  });
  it("文面", () => {
    const [t] = afterTasks({ cases: [cs({})], siteSheets: [sheet], contracts: [] }, "2027-03-13");
    expect(afterMessage(t, { customer: "架空", brand: "架空店", reviewUrl: "https://example.com/r" })).toMatch(/口コミはこちら[\s\S]*example\.com/);
  });
});
