import { describe, expect, it } from "vitest";
import { addMonth, caseFacts, computeSalesKpi, jstDate, jstMonth, kpiMissing, pastMonths } from "./sales-kpi";
import type { AndonTrack } from "./andon";
import type { Case, Contract, Estimate } from "./types";

const c = (id: string, p: Partial<Case> = {}): Case => ({ id, storeId: "s", customerId: `cu-${id}`, propertyId: `pr-${id}`, title: `架空${id}様邸`, status: "問合せ", salesUserId: "u", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", ...p });
const proc = (name: string, at: string) => ({ id: name, name, category: "x", sortOrder: 1, status: "完了" as const, completedAt: at, updatedAt: at });
const track = (caseId: string, p: Partial<AndonTrack> = {}): AndonTrack => ({ id: `t-${caseId}`, caseId, status: "進行中", processes: [], logs: [], createdAt: "", updatedAt: "", ...p });
const DEC = new Date("2026-12-22T03:00:00Z");

describe("月の区切り（日本時間）", () => {
  it("UTCの15時以降は日本では翌日", () => {
    expect(jstDate("2026-11-30T15:30:00Z")).toBe("2026-12-01");
    expect(jstMonth(new Date("2026-12-31T15:00:00Z"))).toBe("2027-01");
    expect(addMonth("2027-01", -1)).toBe("2026-12");
  });
  it("過去3ヶ月は今期（12月〜）の月だけ", () => {
    expect(pastMonths("2026-12")).toEqual([]);
    expect(pastMonths("2027-01")).toEqual(["2026-12"]);
    expect(pastMonths("2027-04")).toEqual(["2027-03", "2027-02", "2027-01"]);
  });
});

describe("営業速報・実績", () => {
  const cases = [
    c("a", { inquiryDate: "2026-12-03", source: "定番チラシ" }),
    c("b", { inquiryDate: "2026-12-10" }), // 発生源なし
    c("old", { inquiryDate: "2026-11-20", status: "契約" }), // 前期に発生・12月に契約
    c("x", { inquiryDate: "2026-12-05", status: "失注" }),
  ];
  const estimates = [
    { id: "e1", caseId: "a", createdAt: "2026-12-04T01:00:00Z" },
    { id: "e2", caseId: "a", createdAt: "2026-12-06T01:00:00Z" }, // 同じ案件の2回目は数えない
    { id: "e3", caseId: "old", createdAt: "2026-11-25T01:00:00Z" }, // 前期
  ] as Estimate[];
  const contracts = [{ id: "k1", caseId: "old", status: "締結済", contractDate: "2026-12-08", subtotal: 1_500_000 }] as Contract[];
  const andonTracks = [
    track("b", { processes: [proc("見積書", "2026-12-12T02:00:00Z")] }),
    track("x", { status: "取消", wonAt: "2026-12-09", contractAmount: 1_100_000 }), // 契約キャンセル
  ];
  const k = computeSalesKpi({ cases, contracts, estimates, andonTracks }, DEC);
  it("当月の数字", () => {
    expect(k.flash.cases.cur.ids.sort()).toEqual(["a", "b", "x"]);
    expect(k.flash.estimates.cur.ids.sort()).toEqual(["a", "b"]);
    expect(k.flash.contracts.cur.ids).toEqual(["old"]);
    expect(k.rate.cur).toBe(0.5);
    expect(k.flash.cases.past.none).toBe(true);
    expect(k.rate.past).toBeNull();
    expect(k.results.contracts.amount).toBe(1_500_000);
  });
  it("発生源：合計が案件数と一致し、未入力は「未設定」", () => {
    const dec = k.sources[3];
    expect(dec.month).toBe("2026-12");
    expect(dec.total).toBe(3);
    expect(dec.bySource.reduce((n, x) => n + x.ids.length, 0)).toBe(3);
    expect(dec.bySource.find((x) => x.source === "未設定")?.ids.sort()).toEqual(["b", "x"]);
    expect(k.sources[0].none).toBe(true); // 9月は前期
  });
  it("翌月は12月分が過去3ヶ月にたまる", () => {
    const j = computeSalesKpi({ cases, contracts, estimates, andonTracks }, new Date("2027-01-10T00:00:00Z"));
    expect(j.flash.cases.cur.ids).toEqual([]);
    expect(j.flash.cases.past.ids.length).toBe(3);
    expect(j.rate.past).toBe(0.5);
  });
});

describe("値の取り方", () => {
  it("ANDONの契約金額（税込）は税抜にする・完工は工程の完了日・手入力が優先", () => {
    const cs = c("p", { inquiryDate: "2026-12-01", status: "完工" });
    const t = track("p", { wonAt: "2026-12-02", contractAmount: 2_200_000, processes: [proc("完工処理", "2026-12-20T05:00:00Z")], ext: { id: "u1", base: "", procs: {} } });
    const f = caseFacts(cs, { cases: [cs], contracts: [], estimates: [], andonTracks: [t] });
    expect(f.contract).toMatchObject({ date: "2026-12-02", amount: 2_000_000, src: "ANDON" });
    expect(f.completion).toMatchObject({ date: "2026-12-20", amount: 2_000_000, src: "ANDON" });
    const f2 = caseFacts({ ...cs, kpi: { contractAmount: 1_950_000, completion: { date: "2026-12-21", amount: 2_050_000, at: "", by: "u" } } }, { cases: [], contracts: [], estimates: [], andonTracks: [t] });
    expect(f2.contract).toMatchObject({ date: "2026-12-02", amount: 1_950_000, src: "手入力" });
    expect(f2.completion).toMatchObject({ date: "2026-12-21", amount: 2_050_000, src: "完工ボタン" });
  });
  it("ANDONから取り込んだ日を発生日にしない", () => {
    const cs = c("cs-ax-9", { inquiryDate: "2026-12-15", createdAt: "2026-12-15T01:00:00Z" });
    const t = track("cs-ax-9", { extCreatedAt: "2026-08-01T00:00:00Z" });
    const inp = { cases: [cs], contracts: [], estimates: [], andonTracks: [t] };
    expect(caseFacts(cs, inp).inquiry).toBeUndefined();
    expect(computeSalesKpi(inp, DEC).flash.cases.cur.ids).toEqual([]);
    expect(kpiMissing(inp, DEC)).toEqual([{ caseId: "cs-ax-9", need: ["inquiry"] }]);
  });
  it("足りない項目の一覧", () => {
    const cs = [
      c("q", { inquiryDate: "2026-12-01", status: "契約" }),
      c("r", { inquiryDate: "2025-01-01", status: "完工" }),
      c("old", { inquiryDate: "2025-01-01", status: "完工", updatedAt: "2025-06-01T00:00:00Z" }), // 前期に終わった案件は出さない
      c("skip", { status: "契約", kpi: { outOfScope: true } }),
    ];
    const m = kpiMissing({ cases: cs, contracts: [], estimates: [], andonTracks: [] }, DEC);
    expect(m).toEqual([{ caseId: "q", need: ["source", "contractDate", "contractAmount"] }, { caseId: "r", need: ["contractDate", "contractAmount", "completedDate", "completedAmount"] }]);
  });
});
