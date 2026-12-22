import { describe, expect, it } from "vitest";
import { parseAssistant, parseJpDate, type AssistantContext } from "./assistant";
import { DEFAULT_GOALS, DEFAULT_PAYMENT_PATTERNS, followState, forecast, funnel, lastMonths, monthlyStats, sourceStats, splitPayments } from "./sales";
import type { Case, Contract } from "./types";

const TODAY = "2026-12-14"; // 月曜日

describe("日付の読み取り", () => {
  it.each([
    ["明日", "2026-12-15"],
    ["3日後", "2026-12-17"],
    ["金曜", "2026-12-18"],
    ["来週月曜", "2026-12-21"],
    ["来週の金曜日", "2026-12-25"],
    ["12/20", "2026-12-20"],
    ["1月5日", "2027-01-05"],
    ["月曜", "2026-12-21"],
  ])("%s → %s", (t, d) => {
    expect(parseJpDate(t, TODAY)?.date).toBe(d);
  });
  it("日付がなければ null", () => expect(parseJpDate("連絡した", TODAY)).toBeNull());
});

const ctx: AssistantContext = {
  today: TODAY,
  customers: [
    { id: "cu-1", name: "山田 一郎" },
    { id: "cu-2", name: "佐藤 花子" },
    { id: "cu-3", name: "富士見ハイツ管理組合" },
  ],
  cases: [
    { id: "cs-1", customerId: "cu-1", title: "山田 一郎 様邸 外装リフォーム工事", status: "提出済" },
    { id: "cs-2", customerId: "cu-2", title: "佐藤 花子 様邸 屋根改修工事", status: "問合せ" },
    { id: "cs-3", customerId: "cu-3", title: "富士見ハイツ A棟 外装改修工事", status: "見積作成" },
  ],
};

describe("ソラ（話しかけ入力）", () => {
  it("連絡記録＋次回予定", () => {
    const r = parseAssistant("山田様に電話した。家族と相談するとのこと。来週金曜にもう一度連絡", ctx);
    const a = r.actions.find((x) => x.kind === "logContact");
    expect(a).toMatchObject({ caseId: "cs-1", channel: "電話", reaction: "検討中", nextActionDate: "2026-12-25" });
  });
  it("契約", () => {
    const r = parseAssistant("山田様邸、契約になった！", ctx);
    expect(r.actions[0]).toMatchObject({ kind: "setStatus", caseId: "cs-1", status: "契約" });
  });
  it("失注と理由", () => {
    const r = parseAssistant("佐藤様は他社に決まったので失注。価格で負けた", ctx);
    expect(r.actions[0]).toMatchObject({ kind: "setStatus", caseId: "cs-2", status: "失注" });
  });
  it("新規問合せ", () => {
    const r = parseAssistant("新規で田中様から問合せ。チラシを見て。富士吉田市松山1-2、電話090-1234-5678、屋根の塗装", ctx);
    expect(r.actions[0]).toMatchObject({ kind: "createInquiry", customerName: "田中", source: "定番チラシ", phone: "090-1234-5678", address: "富士吉田市松山1-2" });
  });
  it("画面を開く", () => {
    const r = parseAssistant("佐藤様の見積を開いて", ctx);
    expect(r.actions[0]).toMatchObject({ kind: "navigate", href: "/cases/cs-2/estimates" });
  });
  it("物件名でも特定できる", () => {
    const r = parseAssistant("富士見ハイツ LINEで見積を送った", ctx);
    expect(r.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "setStatus", caseId: "cs-3", status: "提出済" }),
        expect.objectContaining({ kind: "logContact", caseId: "cs-3", channel: "LINE" }),
      ]),
    );
  });
  it("誰か分からなければ実行しない", () => {
    const r = parseAssistant("電話した", ctx);
    expect(r.actions).toHaveLength(0);
    expect(r.notes.length).toBeGreaterThan(0);
  });
});

describe("契約・入金", () => {
  it("3回払いの合計は契約金額と一致", () => {
    const p = splitPayments(1_936_000, DEFAULT_PAYMENT_PATTERNS["3回（3:3:4）"]);
    expect(p.map((x) => x.amount)).toEqual([580_000, 580_000, 776_000]);
    expect(p.reduce((s, x) => s + x.amount, 0)).toBe(1_936_000);
  });
  it("端数は最終回", () => {
    const p = splitPayments(1_234_567, DEFAULT_PAYMENT_PATTERNS["2回（着手金30%）"]);
    expect(p[0].amount).toBe(370_000);
    expect(p[1].amount).toBe(864_567);
  });
});

const mkCase = (id: string, status: Case["status"], inquiryDate: string, extra: Partial<Case> = {}): Case => ({
  id,
  storeId: "s",
  customerId: "c" + id,
  propertyId: "p" + id,
  title: id,
  status,
  salesUserId: "u",
  inquiryDate,
  createdAt: inquiryDate,
  updatedAt: inquiryDate,
  ...extra,
});
const mkContract = (caseId: string, date: string, total: number, cost: number | null, status: Contract["status"] = "締結済"): Contract => ({
  id: "ct" + caseId,
  caseId,
  estimateId: "e",
  planId: "p",
  number: "n",
  status,
  planName: "p",
  contractDate: date,
  subtotal: Math.round(total / 1.1),
  tax: total - Math.round(total / 1.1),
  total,
  cost,
  payments: [],
  colors: [],
  specialNote: "",
  createdBy: "u",
  createdAt: date,
  updatedAt: date,
});

describe("ダッシュボード集計", () => {
  const cases = [
    mkCase("a", "契約", "2026-11-02", { source: "チラシ" }),
    mkCase("b", "提出済", "2026-12-01", { source: "チラシ" }),
    mkCase("c", "失注", "2026-12-03", { source: "ホームページ" }),
    mkCase("d", "問合せ", "2026-12-10"),
  ];
  const contracts = [mkContract("a", "2026-12-05", 2_200_000, 1_300_000), mkContract("x", "2026-12-06", 1_100_000, null, "取消")];

  it("月別", () => {
    const m = monthlyStats(cases, contracts, lastMonths(TODAY, 2));
    expect(m.map((x) => x.month)).toEqual(["2026-11", "2026-12"]);
    expect(m[1]).toMatchObject({ inquiries: 3, contracts: 1, contractAmount: 2_200_000, profit: 2_000_000 - 1_300_000 });
  });
  it("ファネル", () => {
    expect(funnel(cases).map((f) => f.count)).toEqual([4, 3, 3, 1]);
  });
  it("反響媒体別", () => {
    const s = sourceStats(cases, contracts);
    expect(s[0]).toMatchObject({ source: "チラシ", inquiries: 2, contracts: 1, rate: 0.5 });
  });
  it("着地見込み", () => {
    expect(forecast(1_000_000, [{ amount: 2_000_000, heat: "A" }, { amount: 1_000_000, heat: "C" }])).toBe(1_000_000 + 1_400_000 + 50_000);
  });
  it("追客アラート", () => {
    const c = mkCase("b", "提出済", "2026-12-01");
    expect(followState(c, [], TODAY, DEFAULT_GOALS)).toMatchObject({ overdue: true, daysSinceContact: 13 });
    expect(followState({ ...c, nextActionDate: "2026-12-20" }, [], TODAY, DEFAULT_GOALS).overdue).toBe(false);
    expect(followState({ ...c, nextActionDate: "2026-12-14" }, [], TODAY, DEFAULT_GOALS)).toMatchObject({ overdue: true, reason: "今日が予定日" });
  });
});
