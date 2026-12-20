import { describe, expect, it } from "vitest";
import { eventsBetween, isGoogleIcalUrl } from "./ical";

// 架空の予定
const ICS = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:a1
DTSTART;TZID=Asia/Tokyo:20261221T090000
DTEND;TZID=Asia/Tokyo:20261221T100000
SUMMARY:現地調査 テスト様
LOCATION:富士吉田市\\, テスト
END:VEVENT
BEGIN:VEVENT
UID:a2
DTSTART:20261222T010000Z
DTEND:20261222T020000Z
SUMMARY:商談
END:VEVENT
BEGIN:VEVENT
UID:a3
DTSTART;VALUE=DATE:20261223
DTEND;VALUE=DATE:20261225
SUMMARY:研修（2日）
END:VEVENT
BEGIN:VEVENT
UID:r1
DTSTART;TZID=Asia/Tokyo:20261207T080000
DTEND;TZID=Asia/Tokyo:20261207T083000
RRULE:FREQ=WEEKLY;BYDAY=MO,WE
EXDATE;TZID=Asia/Tokyo:20261223T080000
SUMMARY:朝礼
END:VEVENT
BEGIN:VEVENT
UID:x
DTSTART;TZID=Asia/Tokyo:20261222T150000
DTEND;TZID=Asia/Tokyo:20261222T160000
STATUS:CANCELLED
SUMMARY:取消
END:VEVENT
END:VCALENDAR`;

describe("Googleカレンダー（iCal）", () => {
  it("日本時間で期間内の予定を出す（終日・繰り返し・除外日・取消）", () => {
    const ev = eventsBetween(ICS, "2026-12-21", "2026-12-27");
    const s = ev.map((e) => `${e.date} ${e.start ?? "終日"} ${e.title}`);
    expect(s).toEqual(["2026-12-21 08:00 朝礼", "2026-12-21 09:00 現地調査 テスト様", "2026-12-22 10:00 商談", "2026-12-23 終日 研修（2日）"]);
    expect(ev.find((e) => e.title.startsWith("研修"))?.endDate).toBe("2026-12-24");
    expect(ev.find((e) => e.title.startsWith("現地"))?.location).toBe("富士吉田市, テスト");
  });
  it("GoogleカレンダーのiCal URLだけ受け付ける", () => {
    expect(isGoogleIcalUrl("https://calendar.google.com/calendar/ical/abc%40gmail.com/private-0123abcd/basic.ics")).toBe(true);
    expect(isGoogleIcalUrl("https://example.com/calendar/ical/x/private-1/basic.ics")).toBe(false);
    expect(isGoogleIcalUrl("http://calendar.google.com/calendar/ical/x/private-1/basic.ics")).toBe(false);
  });
});
