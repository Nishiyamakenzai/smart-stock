import { describe, expect, it } from "vitest";
import { caseForMq, classifyWorkText, planWorkTypes, type WorkTypeCtx } from "./worktype";
import { newV, type MqProject } from "./mq";
import type { Case, Customer } from "./types";

describe("classifyWorkText", () => {
  it.each([
    ["外壁塗装", "外壁塗装"],
    ["外壁・屋根塗装工事", "外壁・屋根塗装"],
    ["外屋根塗装", "外壁・屋根塗装"],
    ["屋根外壁 塗替え", "外壁・屋根塗装"],
    ["屋根塗装", "屋根塗装"],
    ["屋根カバー工法（ガルバリウム）", "屋根カバー工法"],
    ["スーパーガルテクトで重ね葺き", "屋根カバー工法"],
    ["外壁カバー工法", "外壁カバー工法"],
    ["サイディング重ね張り", "外壁カバー工法"],
    ["屋根葺き替え", "屋根葺き替え"],
    ["ベランダ防水（FRP）", "防水工事"],
    ["雨漏り修繕", "雨漏り修繕"],
    ["屋根 雨漏り修理", "雨漏り修繕"],
    ["雨樋交換・破風板金", "付帯・部分工事"],
    ["シーリング打ち替え", "付帯・部分工事"],
    ["ユニットバス交換", "水回り・内装"],
    ["エコキュート交換", "エコキュート・給湯器"],
  ])("%s → %s", (t, w) => expect(classifyWorkText(t)).toBe(w));
  it.each(["山田様邸", "架空 太郎様", "塗装工事", "", "リフォーム", "架空 一郎 様邸 外装リフォーム工事"])("判別できない：%s", (t) => expect(classifyWorkText(t)).toBeUndefined());
});

const now = "2026-12-01T00:00:00Z";
const cu = (id: string, name: string) => ({ id, name }) as Customer;
const cs = (id: string, customerId: string, title = "外装リフォーム工事") => ({ id, customerId, title, status: "契約", updatedAt: now }) as unknown as Case;
const mq = (id: string, name: string, extra: Partial<MqProject> = {}): MqProject => ({ id, fy: 2027, name, month: 1, p: 100, v: newV(), status: "完了", createdAt: now, updatedAt: now, ...extra });

describe("さかのぼって振り分け", () => {
  const ctx: WorkTypeCtx = {
    customers: [cu("c1", "架空 太郎"), cu("c2", "見本 花子"), cu("c3", "見本 次郎")],
    cases: [cs("k1", "c1"), cs("k2", "c2"), cs("k3", "c3")],
    estimates: [],
    contracts: [],
    andonTracks: [{ id: "t1", caseId: "k1", workContent: "外壁・屋根塗装" } as never, { id: "t2", caseId: "k2", workContent: "屋根カバー" } as never],
  };
  it("COATEXの名前からお客様の案件を探し、ANDONの工事内容で振り分ける", () => {
    expect(caseForMq({ name: "架空太郎様邸" }, ctx)?.id).toBe("k1");
    expect(caseForMq({ name: "架空様邸" }, ctx)?.id).toBe("k1");
    // 同じ名字が2人いると決めない
    expect(caseForMq({ name: "見本様邸" }, ctx)).toBeUndefined();
    const r = planWorkTypes([mq("a", "架空様邸"), mq("b", "見本 花子様"), mq("c", "見本様邸"), mq("d", "知らない様邸 外壁塗装")], ctx);
    expect(r).toEqual([
      { id: "a", workType: "外壁・屋根塗装", from: "ANDONの工事内容" },
      { id: "b", workType: "屋根カバー工法", from: "ANDONの工事内容" },
      { id: "d", workType: "外壁塗装", from: "案件名" },
    ]);
  });
  it("手で選んだもの・契約から作られたものは変えない", () => {
    const r = planWorkTypes([mq("a", "架空様邸", { workType: "防水工事", manual: { workType: true } }), mq("b", "架空様邸", { contractId: "x" })], ctx);
    expect(r).toEqual([]);
  });
  it("案件画面で選んだ種別が一番強い", () => {
    const c2 = { ...ctx, cases: ctx.cases.map((c) => (c.id === "k1" ? { ...c, workType: "雨漏り修繕" } : c)) };
    expect(planWorkTypes([mq("a", "架空様邸")], c2)[0]).toMatchObject({ workType: "雨漏り修繕", from: "案件画面で選んだ種別" });
  });
});
