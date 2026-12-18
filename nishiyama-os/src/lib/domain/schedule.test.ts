import { describe, expect, it } from "vitest";
import { badDay, conflicts, parseJma, planSteps } from "./schedule";

const st = (no: string, name: string) => ({ no, name, excluded: false });
const steps = [st("1", "近隣挨拶"), st("2", "足場架設・飛散防止ネット"), st("3", "高圧洗浄"), st("4", "ケレン・目荒らし"), st("5", "下地補修（クラック・欠損）"), st("11", "外壁 下塗り"), st("12", "外壁 中塗り"), st("13", "外壁 上塗り"), st("20", "足場解体")];

describe("工程表", () => {
  it("日曜を休んで順に並べ、半日の工程は同じ日にまとめる", () => {
    // 2027-03-01 は月曜
    const p = planSteps(steps, { wall: 150, roof: 0 }, { start: "2027-03-01", offDays: [0] });
    const d = Object.fromEntries(p.map((x) => [x.name, x.date]));
    expect(d["近隣挨拶"]).toBe("2027-02-27");
    expect(d["足場架設・飛散防止ネット"]).toBe("2027-03-01");
    expect(d["高圧洗浄"]).toBe("2027-03-02");
    expect(d["ケレン・目荒らし"]).toBe("2027-03-03");
    expect(d["下地補修（クラック・欠損）"]).toBe("2027-03-03");
    expect(d["外壁 下塗り"]).toBe("2027-03-04");
    expect(d["外壁 上塗り"]).toBe("2027-03-06");
    expect(d["足場解体"]).toBe("2027-03-08"); // 3/7 は日曜
  });
  it("雨の日は塗装をずらす", () => {
    const weather = new Map([["2027-03-05", { date: "2027-03-05", pop: 70 }]]);
    const p = planSteps(steps, { wall: 150, roof: 0 }, { start: "2027-03-01", offDays: [0], weather });
    const mid = p.find((x) => x.name === "外壁 中塗り")!;
    expect(mid.date).toBe("2027-03-06");
    expect(mid.moved).toMatch(/降水確率70%/);
    expect(conflicts([{ no: "12", name: "外壁 中塗り", excluded: false, planned: "2027-03-05" }], weather)).toHaveLength(1);
  });
  it("低温は塗装不可、足場は80%以上だけ避ける", () => {
    expect(badDay("paint", { date: "x", tempMax: 4 })).toMatch(/5℃/);
    expect(badDay("outdoor", { date: "x", pop: 60 })).toBeUndefined();
  });
  it("気象庁の予報を読む（形だけの架空データ）", () => {
    const json = [
      { timeSeries: [
        { timeDefines: ["2027-03-01T17:00:00+09:00", "2027-03-02T00:00:00+09:00"], areas: [{ area: { name: "東部・富士五湖" }, weathers: ["晴れ", "くもり　後　雨"] }] },
        { timeDefines: ["2027-03-02T00:00:00+09:00", "2027-03-02T06:00:00+09:00", "2027-03-02T12:00:00+09:00"], areas: [{ area: { name: "東部・富士五湖" }, pops: ["10", "30", "60"] }] },
        { timeDefines: ["2027-03-02T00:00:00+09:00", "2027-03-02T09:00:00+09:00"], areas: [{ area: { name: "河口湖" }, temps: ["-1", "9"] }] },
      ] },
      { timeSeries: [
        { timeDefines: ["2027-03-02T00:00:00+09:00", "2027-03-03T00:00:00+09:00"], areas: [{ area: { name: "山梨県" }, pops: ["", "20"] }] },
        { timeDefines: ["2027-03-02T00:00:00+09:00", "2027-03-03T00:00:00+09:00"], areas: [{ area: { name: "甲府" }, tempsMax: ["", "12"], tempsMin: ["", "1"] }] },
      ] },
    ];
    const days = parseJma(json);
    expect(days.find((d) => d.date === "2027-03-02")).toMatchObject({ pop: 60, tempMin: -1, tempMax: 9, weather: "くもり 後 雨" });
    expect(days.find((d) => d.date === "2027-03-03")).toMatchObject({ pop: 20, tempMax: 9 });
  });
});
