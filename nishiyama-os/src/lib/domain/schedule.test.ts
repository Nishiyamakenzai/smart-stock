import { describe, expect, it } from "vitest";
import { autoPlan, badDay, conflicts, parseJma, planSteps, upgradeSteps } from "./schedule";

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

  it("うちの段取り：シーリング3日→養生丸1日→屋根下中→付帯下中→外壁（4回塗り）→屋根上→付帯上", () => {
    const full = upgradeSteps(
      ["近隣挨拶", "足場架設・飛散防止ネット", "高圧洗浄", "ケレン・目荒らし", "下地補修（クラック・欠損）", "シーリング工事", "養生", "屋根 下塗り", "屋根 中塗り", "屋根 上塗り", "外壁 下塗り", "外壁 中塗り", "外壁 上塗り", "付帯部塗装（破風・軒天・雨樋等）", "自社完了検査・手直し", "足場解体"].map((n, i) => st(String(i + 1), n)),
      (no, name, excluded) => ({ no, name, excluded }),
    );
    // 2027-03-01（月）着工、日曜休み、外壁4回塗り
    const p = planSteps(full, { wall: 150, roof: 80 }, { start: "2027-03-01", offDays: [0], wallCoats: 4 });
    const d = Object.fromEntries(p.map((x) => [x.name, [x.date, x.endDate]]));
    expect(d["シーリング工事"]).toEqual(["2027-03-04", "2027-03-06"]); // 3日
    expect(d["養生"]).toEqual(["2027-03-08", "2027-03-08"]); // 3/7日曜。丸1日
    expect(d["屋根 下塗り"][0]).toBe("2027-03-09");
    expect(d["屋根 中塗り"][0]).toBe("2027-03-10");
    expect(d["付帯部 下塗り・中塗り（破風・軒天・雨樋等）"][0]).toBe("2027-03-11");
    expect(d["外壁 下塗り"][0]).toBe("2027-03-12");
    expect(d["外壁 中塗り"][0]).toBe("2027-03-13");
    expect(d["外壁 上塗り"]).toEqual(["2027-03-15", "2027-03-16"]); // 4回塗り＝上塗り2日
    expect(d["屋根 上塗り"][0]).toBe("2027-03-17");
    expect(d["付帯部 上塗り"][0]).toBe("2027-03-18");
    // 工期に収まらないときは屋根をシーリングと並行して詰める
    const a = autoPlan(full, { wall: 150, roof: 80 }, { start: "2027-03-01", offDays: [0], wallCoats: 4, endBy: "2027-03-19" });
    expect(a.compressed).toHaveLength(1);
    const r = Object.fromEntries(a.steps.map((x) => [x.name, x.date]));
    expect(r["屋根 下塗り"]).toBe("2027-03-05");
    expect(r["屋根 中塗り"]).toBe("2027-03-06");
    expect(a.overBy).toBe(0);
    const ok = autoPlan(full, { wall: 150, roof: 80 }, { start: "2027-03-01", offDays: [0], endBy: "2027-03-31" });
    expect(ok.compressed).toHaveLength(0);
    expect(ok.spare).toBeGreaterThan(0);
  });
});

import { nextWorkDay, shiftWorkDays, spanEnd } from "./schedule";
describe("日曜は休み（手で直すとき）", () => {
  const o = { offDays: [0] };
  it("2日かかる土曜開始の工程は月曜に終わる", () => {
    expect(spanEnd("2026-12-19", 2, o)).toBe("2026-12-21");
    expect(spanEnd("2026-12-19", 0.5, o)).toBe("2026-12-19");
  });
  it("1日後ろへずらすと日曜を飛ばす", () => {
    expect(shiftWorkDays("2026-12-19", 1, o)).toBe("2026-12-21");
    expect(shiftWorkDays("2026-12-21", -1, o)).toBe("2026-12-19");
    expect(nextWorkDay("2026-12-20", o)).toBe("2026-12-21");
  });
});

import { applyCoats, liveCoats, moveRow, readCoats, sortRows } from "./schedule";
import { blankSiteSheet } from "./site-sheet";
describe("塗り回数と工期（小さい現場）", () => {
  const line = (category: string, name: string, spec: string[], unit: string) => ({ category, name, spec, unit }) as never;
  const lines = [
    line("外壁工事", "エポパワーシーラー", ["下塗り1回"], "缶"),
    line("外壁工事", "プラチナリファイン", ["上塗り2回", "21〜26年耐久"], "缶"),
    line("外壁工事", "施工費", ["ローラー3回塗り"], "㎡"),
    line("屋根工事", "シャネツトップワンSi-JY", ["上塗り2回"], "缶"),
    line("屋根工事", "施工費", ["ローラー3回塗り"], "㎡"),
  ];
  it("塗料の行を優先して読み、施工費との食い違いを知らせる", () => {
    expect(readCoats(lines, "外壁工事")).toEqual({ total: 3, under: 1, laborSays: undefined });
    expect(readCoats(lines, "屋根工事")).toEqual({ total: 2, under: 0, laborSays: 3 });
    expect(readCoats([line("屋根工事", "施工費", ["ローラー4回塗り"], "㎡")], "屋根工事")).toEqual({ total: 4 });
    expect(readCoats([], "屋根工事")).toEqual({ total: 3 });
  });
  it("2回塗りは行を1つ減らし、3回に戻すと戻る。塗らない現場は触らない", () => {
    const sh = blankSiteSheet("a", "b", "2027-01-01", "x");
    const live = (p: string) => sh.steps.filter((x) => x.name.startsWith(p) && !x.excluded).map((x) => x.name);
    applyCoats(sh.steps, "屋根", 2, 0);
    expect(live("屋根")).toEqual(["屋根 中塗り", "屋根 上塗り"]);
    expect(liveCoats(sh.steps, "屋根")).toBe(2);
    applyCoats(sh.steps, "屋根", 3, 0);
    expect(live("屋根")).toHaveLength(3);
    applyCoats(sh.steps, "屋根", 2, 1);
    expect(live("屋根")).toEqual(["屋根 下塗り", "屋根 上塗り"]);
    for (const x of sh.steps) if (x.name.startsWith("屋根")) x.excluded = true;
    applyCoats(sh.steps, "屋根", 3);
    expect(live("屋根")).toHaveLength(0);
  });
  const site = () => {
    const sh = blankSiteSheet("a", "b", "2027-01-01", "x");
    for (const x of sh.steps) if (["15", "18"].includes(x.no)) x.excluded = true;
    applyCoats(sh.steps, "屋根", 2, 0);
    return sh.steps;
  };
  it("3/15〜3/30 の工期に収まり、同じ場所の塗り重ねは別の日のまま", () => {
    const a = autoPlan(site(), { wall: 51, roof: 79 }, { start: "2027-03-15", offDays: [0], endBy: "2027-03-30" });
    expect(a.overBy).toBe(0);
    expect(a.end! <= "2027-03-30").toBe(true);
    const at = (n: string) => a.steps.find((x) => x.name.startsWith(n))!.date;
    expect(at("屋根 中塗り") < at("屋根 上塗り")).toBe(true);
    expect(at("外壁 下塗り") < at("外壁 中塗り") && at("外壁 中塗り") < at("外壁 上塗り")).toBe(true);
    expect(at("付帯部 下塗り") < at("付帯部 上塗り")).toBe(true);
    expect(at("足場解体") > at("自社完了検査")).toBe(true);
    const n = a.steps.filter((x) => x.date === at("養生") && x.name !== "養生");
    expect(n).toHaveLength(0);
  });
  it("どうしても無理な工期は、はみ出しを正直に出す", () => {
    const a = autoPlan(site(), { wall: 51, roof: 79 }, { start: "2027-03-15", offDays: [0], endBy: "2027-03-20" });
    expect(a.overBy).toBeGreaterThan(0);
  });
  it("行の並び：手で決めた並びを守り、足した工程は日付の所へ入る", () => {
    const rows = [{ no: "1", date: "2027-03-01" }, { no: "2", date: "2027-03-02" }, { no: "3", date: "2027-03-05" }];
    const o = moveRow(["1", "2", "3"], "3", 0);
    expect(o).toEqual(["3", "1", "2"]);
    expect(sortRows([...rows, { no: "A", date: "2027-03-01" }], ["1", "2", "3"]).map((x) => x.no)).toEqual(["1", "A", "2", "3"]);
    expect(sortRows(rows, o).map((x) => x.no)).toEqual(o);
    expect(moveRow(["1", "2", "3"], "1", 1)).toEqual(["2", "1", "3"]);
  });
});
