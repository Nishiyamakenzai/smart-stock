import { describe, expect, it } from "vitest";
import { mergeEvents, newCalId, nextColor, normalizeStore, sameUrl, type TaggedEvent } from "./gcal-cals";

const ev = (p: Partial<TaggedEvent>): TaggedEvent => ({ id: "x@1", title: "予定", date: "2026-12-21", start: "10:00", end: "11:00", allDay: false, calId: "c1", ...p });

describe("normalizeStore", () => {
  it("前の1本だけの保存はそのまま1本目になる", () => {
    const s = normalizeStore({ url: "https://calendar.google.com/calendar/ical/a/private-1/basic.ics", savedAt: "2026-12-20T00:00:00Z" });
    expect(s.cals).toHaveLength(1);
    expect(s.cals[0]).toMatchObject({ id: "c1", name: "マイカレンダー", visible: true, url: "https://calendar.google.com/calendar/ical/a/private-1/basic.ics" });
  });
  it("空・壊れた値は0本", () => {
    expect(normalizeStore(null).cals).toEqual([]);
    expect(normalizeStore({ cals: [{ id: "c1" }] }).cals).toEqual([]);
  });
  it("色が無ければ使っていない色を選び、表示は既定でオン", () => {
    const s = normalizeStore({ cals: [{ id: "c1", url: "u1", name: "A", color: "peacock" }, { id: "c2", url: "u2", name: "B" }] });
    expect(s.cals[1]!.color).toBe("tomato");
    expect(s.cals[1]!.visible).toBe(true);
  });
});

describe("ちょっとした道具", () => {
  it("新しいIDは重ならない", () => expect(newCalId([{ id: "c1" }, { id: "c2" }])).toBe("c3"));
  it("色は順番に", () => expect(nextColor(["peacock", "tomato"])).toBe("basil"));
  it("同じURLの判定", () => expect(sameUrl(" https://a/b.ics ", "https://a/b.ics?x=1")).toBe(true));
});

describe("mergeEvents", () => {
  it("同じID（招待された予定）は1つにまとめ、カレンダーを両方残す", () => {
    const m = mergeEvents([ev({ calId: "c2" }), ev({ calId: "c1" })], ["c1", "c2"]);
    expect(m).toHaveLength(1);
    expect(m[0]!.calIds).toEqual(["c1", "c2"]);
  });
  it("IDが違っても日付・時刻・件名が同じならまとめる（全角半角・空白の違いは無視）", () => {
    const m = mergeEvents([ev({ id: "a@1", title: "現地調査 山田様", calId: "c1" }), ev({ id: "b@1", title: "現地調査　山田様", calId: "c3", location: "富士吉田市" })]);
    expect(m).toHaveLength(1);
    expect(m[0]!.calIds).toEqual(["c1", "c3"]);
    expect(m[0]!.location).toBe("富士吉田市");
  });
  it("時刻が違えば別の予定", () => {
    expect(mergeEvents([ev({ id: "a@1" }), ev({ id: "b@1", start: "13:00", end: "14:00", calId: "c2" })])).toHaveLength(2);
  });
  it("終日と時間ありは別、並びは終日→時刻順", () => {
    const m = mergeEvents([ev({ id: "a@1", start: "09:00" }), ev({ id: "b@1", allDay: true, start: undefined, end: undefined })]);
    expect(m.map((x) => x.allDay)).toEqual([true, false]);
  });
});
