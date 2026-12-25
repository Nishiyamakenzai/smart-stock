import { describe, expect, it } from "vitest";
import { andonDates, parsePeriod } from "./andon-dates";
import type { AndonTrack } from "./andon";

const track = (o: Partial<AndonTrack>): AndonTrack => ({ id: "t", caseId: "c", status: "成約", processes: [], logs: [], createdAt: "", updatedAt: "", ...o });

describe("ANDONから契約日・工期を読む", () => {
  it("年月日のある工期", () => {
    expect(andonDates(track({ wonAt: "2026-12-10", constructionPeriod: "2027/1/15〜2027/2/5" }))).toMatchObject({ contractDate: "2026-12-10", startDate: "2027-01-15", endDate: "2027-02-05" });
  });
  it("年が無い工期は契約日より後の年にする", () => {
    expect(andonDates(track({ wonAt: "2026-12-10", constructionPeriod: "1/15～2/5" }))).toMatchObject({ startDate: "2027-01-15", endDate: "2027-02-05" });
    expect(andonDates(track({ wonAt: "2026-10-01", constructionPeriod: "11月10日〜12月3日" }))).toMatchObject({ startDate: "2026-11-10", endDate: "2026-12-03" });
  });
  it("ANDONの形（年なし・片方だけ）", () => {
    expect(andonDates(track({ wonAt: "2026-12-20T05:00:00Z", constructionPeriod: "2/3〜2/21" }))).toMatchObject({ contractDate: "2026-12-20", startDate: "2027-02-03", endDate: "2027-02-21" });
    expect(andonDates(track({ wonAt: "2026-12-20", constructionPeriod: "〜3/20" }))).toMatchObject({ endDate: "2027-03-20" });
    expect(andonDates(track({ wonAt: "2026-12-20", constructionPeriod: "1/10〜" })).startDate).toBe("2027-01-10");
  });
  it("月だけなら完工月だけ", () => {
    expect(andonDates(track({ wonAt: "2026-12-10", constructionPeriod: "2027年3月中旬〜3月下旬" }))).toMatchObject({ endMonth: "2027-03" });
    expect(parsePeriod("未定〜未定").start).toBeUndefined();
  });
  it("成約日が無ければ「契約」の完了日、工期が無ければ完工の工程の完了日", () => {
    const procs = [
      { id: "1", name: "契約", category: "", sortOrder: 1, status: "完了" as const, completedAt: "2026-11-20T03:00:00Z", updatedAt: "" },
      { id: "2", name: "完工処理", category: "", sortOrder: 2, status: "完了" as const, completedAt: "2027-01-31T03:00:00Z", updatedAt: "" },
    ];
    expect(andonDates(track({ processes: procs }))).toMatchObject({ contractDate: "2026-11-20", endDate: "2027-01-31" });
  });
});
