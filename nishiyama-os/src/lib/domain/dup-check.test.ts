import { describe, expect, it } from "vitest";
import { findDuplicates } from "./dup-check";
import { syncProjects } from "./mq";

const ctx = {
  cases: [
    { id: "cs-1", customerId: "cu-1", title: "テスト 一郎 様邸 外壁塗装", status: "商談中" },
    { id: "cs-ax-7", customerId: "cu-ax-7", title: "見本 花子 様邸", status: "問合せ" },
  ],
  customers: [
    { id: "cu-1", name: "テスト 一郎", phone: "090-1111-2222" },
    { id: "cu-ax-7", name: "見本 花子" },
  ],
  andon: [
    { id: 7, name: "見本 花子 様邸" },
    { id: 9, name: "架空 次郎 様邸", status: "見積" },
  ],
  andonLinked: new Set<string>(),
  mqProjects: [{ id: "coatex-2026-3", name: "架空 次郎", fy: 2026, month: 4, p: 300 }],
};

describe("登録前のダブりチェック", () => {
  it("名前・電話でこのシステムの案件を見つける", () => {
    expect(findDuplicates({ name: "テスト一郎" }, ctx).map((h) => h.kind)).toEqual(["nos"]);
    expect(findDuplicates({ name: "別人", phone: "09011112222" }, ctx)[0]).toMatchObject({ kind: "nos", caseId: "cs-1" });
  });
  it("取り込み済みのANDON案件は二重に出さない／未取込のANDON・COATEXを見つける", () => {
    expect(findDuplicates({ name: "見本 花子" }, ctx).map((h) => h.kind)).toEqual(["nos"]);
    expect(findDuplicates({ name: "架空 次郎" }, ctx).map((h) => h.kind)).toEqual(["andon", "coatex"]);
  });
  it("見つからなければ空", () => {
    expect(findDuplicates({ name: "まったく別" }, ctx)).toEqual([]);
  });
});

describe("COATEXの案件を使う", () => {
  it("契約したら新しく作らず、選んだ案件につなぐ", () => {
    const base = { id: "coatex-2026-3", fy: 2026, name: "架空 次郎", month: 4, p: 300, status: "受注", v: {}, ext: { id: 3, base: "" }, createdAt: "", updatedAt: "" } as never;
    const r = syncProjects(
      [base],
      { cases: [{ id: "c9", customerId: "u9", mqProjectId: "coatex-2026-3" }], contracts: [{ id: "ct9", caseId: "c9", status: "締結済", contractDate: "2026-03-01", endDate: "2026-04-30", subtotal: 3000000, cost: 1500000, estimateId: "e", planId: "p" }], estimates: [], subOrders: [], properties: [], customers: [{ id: "u9", name: "架空 次郎" }], paints: [], settings: { taxRate: 0.1 } } as never,
      () => ({}) as never,
      "2026-12-21T00:00:00Z",
      (cid) => `mq-${cid}`,
    );
    expect(r.added).toBe(0);
    expect(r.projects).toHaveLength(1);
    expect(r.projects[0]).toMatchObject({ id: "coatex-2026-3", contractId: "ct9", ext: { id: 3 } });
  });
});
