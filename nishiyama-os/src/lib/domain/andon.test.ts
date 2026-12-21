import { describe, expect, it } from "vitest";
import { applyAuto, countDone, currentProcess, DEFAULT_ANDON_CONFIG, deriveStatus, nextNeeded, newTrack, phaseOf, type AndonContext } from "./andon";
import type { Case, Contract, Estimate, Property, Report } from "./types";

const T = "2026-12-01T00:00:00.000Z";
const cs: Case = { id: "cs", storeId: "st", customerId: "cu", propertyId: "pr", title: "架空 様邸", status: "問合せ", salesUserId: "u", inquiryDate: "2026-11-30", createdAt: T, updatedAt: T };
const prop: Property = { id: "pr", customerId: "cu", name: "", address: "山梨県都留市サンプル1-1", buildingType: "戸建", structure: "木造", quantities: {}, drawingMediaIds: [], createdAt: T, updatedAt: T };
const est: Estimate = {
  id: "es",
  caseId: "cs",
  number: "1",
  revision: 1,
  title: "",
  status: "下書き" as Estimate["status"],
  workType: "",
  issueDate: "2026-12-03",
  validUntil: "2027-01-01",
  parseNotes: [],
  createdBy: "u",
  createdAt: "2026-12-03T05:00:00.000Z",
  updatedAt: "2026-12-03T05:00:00.000Z",
  plans: [],
};
const ct: Contract = {
  id: "ct",
  caseId: "cs",
  estimateId: "es",
  planId: "pl",
  number: "C-1",
  status: "締結済",
  planName: "標準",
  contractDate: "2026-12-10",
  startDate: "2027-01-10",
  endDate: "2027-02-20",
  subtotal: 1_500_000,
  tax: 150_000,
  total: 1_650_000,
  cost: 700_000,
  payments: [],
  colors: [],
  specialNote: "",
  createdBy: "u",
  createdAt: T,
  updatedAt: T,
};
const ctx = (o: Partial<AndonContext> = {}): AndonContext => ({ cases: [cs], properties: [prop], surveys: [], reports: [], estimates: [], contracts: [], subOrders: [], orders: [], siteSheets: [], ...o });
const st = (t: ReturnType<typeof newTrack>, name: string) => t.processes.find((p) => p.name === name)!;
const TODAY = "2026-12-17";

describe("案件進捗（ANDON方式）", () => {
  const base = newTrack("cs", DEFAULT_ANDON_CONFIG, T);

  it("工程表は35工程・3パート、IDは案件ごとに決まる", () => {
    expect(base.processes).toHaveLength(35);
    expect(base.id).toBe("an-cs");
    expect(base.processes[0].id).toBe("cs-tp-1");
    expect(phaseOf(base.processes)).toBe("営業・契約");
    expect(currentProcess(base.processes)?.name).toBe("初回対応");
  });

  it("案件登録しただけで「初回対応」「案件登録」が自動で完了", () => {
    const t = applyAuto(base, ctx(), TODAY);
    expect(st(t, "初回対応").status).toBe("完了");
    expect(st(t, "案件登録")).toMatchObject({ status: "完了", auto: true, actualAssigneeId: "u" });
    expect(currentProcess(t.processes)?.name).toBe("現地調査");
    expect(t.status).toBe("進行中");
  });

  it("見積を保存すると「見積書」まで完了", () => {
    const t = applyAuto(base, ctx({ estimates: [est] }), TODAY);
    expect(st(t, "見積書")).toMatchObject({ status: "完了", completedAt: est.createdAt });
    expect(st(t, "現地調査").status).toBe("未完了");
    expect(currentProcess(t.processes)?.name).toBe("現地調査");
    expect(nextNeeded(t.processes).map((p) => p.name)).toEqual(["CAD"]);
  });

  it("契約を締結すると「契約」完了 → 成約、成約日・金額・工期も入る", () => {
    const t = applyAuto(base, ctx({ cases: [{ ...cs, status: "契約" }], estimates: [est], contracts: [ct] }), TODAY);
    expect(st(t, "契約")).toMatchObject({ status: "完了", completedAt: "2026-12-10T09:00:00.000Z" });
    for (const n of ["現地調査", "CAD", "診断報告書", "見積・診断書確認", "保存・印刷", "商談", "返待ち連絡"]) expect(st(t, n).status).toBe("完了");
    expect(t.status).toBe("成約");
    expect(t.wonAt).toBe("2026-12-10");
    expect(t.contractAmount).toBe(1_650_000);
    expect(t.constructionPeriod).toBe("2027/1/10〜2027/2/20");
  });

  it("変化が無ければ同じオブジェクトを返す（何度動かしても増えない）", () => {
    const c = ctx({ estimates: [est], contracts: [ct] });
    const t1 = applyAuto(base, c, TODAY);
    const t2 = applyAuto(t1, c, TODAY);
    expect(t2).toBe(t1);
    expect(countDone(t2.processes).done).toBe(countDone(t1.processes).done);
  });

  it("人が「未完了に戻す」をした工程は自動で完了にしない", () => {
    const t0 = structuredClone(base);
    st(t0, "見積書").noAuto = true;
    const t = applyAuto(t0, ctx({ estimates: [est] }), TODAY);
    expect(st(t, "見積書").status).toBe("未完了");
  });

  it("状態は後戻りしない・失注は自動で動かさない", () => {
    const t0 = { ...structuredClone(base), status: "施工中" as const };
    const t = applyAuto(t0, ctx({ contracts: [ct] }), TODAY);
    expect(t.status).toBe("施工中");
    const lost = applyAuto(base, ctx({ cases: [{ ...cs, status: "失注", lostReason: "他社に決定" }] }), TODAY);
    expect(lost.status).toBe("失注");
    expect(st(lost, "契約")).toMatchObject({ status: "問題あり", problemNote: "他社に決定" });
  });

  it("工程と状態の連動はANDONと同じ", () => {
    expect(deriveStatus("契約", "complete")).toBe("成約");
    expect(deriveStatus("契約", "problem")).toBe("失注");
    expect(deriveStatus("契約", "hold")).toBe("保留");
    expect(deriveStatus("近隣挨拶", "skip")).toBe("施工中");
    expect(deriveStatus("完工・近隣挨拶", "complete")).toBe("工事完了・最終確認");
    expect(deriveStatus("完了", "complete")).toBe("完了");
    expect(deriveStatus("見積書", "complete")).toBeNull();
  });
});

describe("だれが・いつ", () => {
  it("自動で完了した工程に担当者と日時をメモする", () => {
    const base = newTrack("cs", DEFAULT_ANDON_CONFIG, T);
    const rep = { id: "r1", caseId: "cs", version: 1, status: "承認待ち", orientation: "portrait", title: "報告書", reportDate: "2026-12-05", sections: [], ratings: {}, generatedBy: "手入力", createdBy: "yu", createdAt: "2026-12-05T05:00:00.000Z", updatedAt: "2026-12-05T05:05:00.000Z", submittedAt: "2026-12-05T05:05:00.000Z" } as unknown as Report;
    const t = applyAuto(base, { ...ctx(), reports: [rep], users: [{ id: "yu", name: "ゆうゆう" }], customers: [{ id: "cu", name: "架空" }] }, TODAY);
    const p = t.processes.find((x) => x.name === "診断報告書")!;
    expect(p).toMatchObject({ status: "完了", actualAssigneeId: "yu" });
    expect(p.note).toBe("12/5 14:05 ゆうゆう：架空様の現地調査報告書を作成");
  });
});

describe("書類の「不要」・単独の領収書", () => {
  const base = newTrack("cs", DEFAULT_ANDON_CONFIG, T);
  it("発注書・請求書を不要にすると、その工程が「不要」になる", () => {
    const c = { ...cs, docSkip: { order: { reason: "自社施工のため", by: "u", at: "2026-12-10T09:00:00.000Z" }, invoice: { reason: "現金でいただいた", by: "u", at: "2026-12-10T09:00:00.000Z" } } };
    const t = applyAuto(base, ctx({ cases: [c] }), TODAY);
    expect(st(t, "発注書作成")).toMatchObject({ status: "不要", skipReason: "自社施工のため" });
    expect(st(t, "着手金請求書").status).toBe("不要");
    expect(st(t, "完工金請求書").status).toBe("不要");
    expect(st(t, "領収書").status).toBe("未完了");
  });
  it("実際に作った発注書があれば「不要」より「完了」", () => {
    const c = { ...cs, docSkip: { order: { reason: "不要", by: "u", at: "2026-12-10T09:00:00.000Z" } } };
    const so = { id: "so1", caseId: "cs", number: "1", status: "発注済" as const, subcontractorName: "架空塗装", trades: [], issueDate: "2026-12-11", workName: "", siteAddress: "", paymentTerms: "", lines: [], notes: [], createdBy: "u", createdAt: "2026-12-11T09:00:00.000Z", updatedAt: "2026-12-11T09:00:00.000Z", imported: { blobKey: "b", fileName: "a.pdf", mimeType: "application/pdf" } };
    const t = applyAuto(base, ctx({ cases: [c], subOrders: [so] }), TODAY);
    expect(st(t, "発注書作成").status).toBe("完了");
    expect(st(t, "協力業者手配").status).toBe("完了");
  });
  it("請求書なしで作った領収書でも、全額入金なら「領収書」が完了", () => {
    const c2: Contract = { ...ct, payments: [{ id: "p1", label: "一括", rate: 1, amount: 1_650_000, paidAt: "2026-12-12" }], receipts: [{ id: "r1", number: "R1", issueDate: "2026-12-12", paidAt: "2026-12-12", amount: 1_650_000, proviso: "工事代金として", method: "現金", createdBy: "u", createdAt: T }] };
    const t = applyAuto(base, ctx({ contracts: [c2] }), TODAY);
    expect(st(t, "領収書").status).toBe("完了");
  });
});
