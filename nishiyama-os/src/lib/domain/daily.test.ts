import { describe, expect, it } from "vitest";
import { readDaily } from "./daily";

const steps = ["近隣挨拶", "足場架設・飛散防止ネット", "高圧洗浄", "外壁 下塗り", "外壁 中塗り", "外壁 上塗り", "屋根 中塗り", "足場解体"].map((name, i) => ({ no: String(i + 1), name, excluded: false }));
const cases = [{ id: "a", names: ["架空森", "森様"] }, { id: "b", names: ["架空林", "林様"] }];

describe("声の日報", () => {
  it("終わった工程だけを拾い、明日の予定は完了にしない", () => {
    const r = readDaily("森様邸、外壁の中塗りが終わりました。明日は上塗りの予定です。", cases, steps);
    expect(r.caseId).toBe("a");
    expect(r.doneSteps.map((x) => x.name)).toEqual(["外壁 中塗り"]);
    expect(r.plans[0]).toMatch(/上塗り/);
  });
  it("足場の組みと洗浄", () => {
    const r = readDaily("今日は足場を組んで、高圧洗浄まで終わらせました", cases, steps);
    expect(r.doneSteps.map((x) => x.name)).toEqual(["足場架設・飛散防止ネット", "高圧洗浄"]);
  });
  it("屋根と外壁を取り違えない・済みの工程は出さない", () => {
    const r = readDaily("屋根の中塗り完了", cases, steps.map((s) => (s.name === "外壁 中塗り" ? { ...s, done: "2027-01-01" } : s)));
    expect(r.doneSteps.map((x) => x.name)).toEqual(["屋根 中塗り"]);
  });
  it("「足場も完了」は足場架設、「足場解体」は架設にしない", () => {
    const steps = [{ no: "1", name: "足場架設・飛散防止ネット", excluded: false }, { no: "2", name: "足場解体", excluded: false }];
    expect(readDaily("足場も完了しました", [], steps).doneSteps.map((d) => d.no)).toEqual(["1"]);
    expect(readDaily("足場解体が終わりました", [], steps).doneSteps.map((d) => d.no)).toEqual(["2"]);
  });
});
