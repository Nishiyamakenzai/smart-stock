import { describe, expect, it } from "vitest";
import { guessCoatexFy, planCoatexImport, readCoatex, sameCustomer } from "./mq-coatex";
import { computeData, DEFAULT_TARGETS, totalF } from "./mq";

// 架空のデータ（COATEX の /api/data と同じ形）
const fc = (salary: number) => ({ f1: { exec: 50, salary, bonus: 0, social: 10, welfare: 1 }, f2: { rent: 8, repair: 0, fuel: 3 }, f3: { adWeb: 5, adFlyer: 2, adPortal: 0, adSign: 0, adYoutube: 0, system: 1, telecom: 1, travel: 0, training: 0, supplies: 1, other: 0 }, f4: { interest: 1 }, f5: { insurance: 1, advisor: 2, membership: 0, misc: 0 } });
const api = {
  "mq-projects": [
    { id: 1, name: "架空A邸 外壁塗装", month: 1, p: 200, v: { scaffold: 20, paint: 50, sub: 5, material: 15, fee: 3, fixRoy: 4, varRoy: 3, other: 0 }, status: "完了", area: "tsuru", contractDate: "2026-11" },
    { id: 2, name: "架空B邸 屋根カバー", month: 2, p: 300, v: { scaffold: 30, paint: 0, sub: 90, material: 40, fee: 0, fixRoy: 0, varRoy: 3.6, other: 2 }, status: "契約済" },
    { id: 3, name: "架空C様 大規模改修", month: 5, p: 500, v: { scaffold: 0, paint: 0, sub: 0, material: 0, fee: 0, fixRoy: 0, varRoy: 0, other: 0 }, status: "見積中", nextYear: true },
  ],
  "mq-mf": Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i), fc(40 + i)])),
  "mq-ab": { f1: 100, f2: 20, f3: 3, f4: 7, f5: 5 },
  "mq-targets": { pq: 9000, mq: 4300, g: 1200, q: 50, avgP: 180, mRate: 48 },
  "mq-bs": { cash: 1000, receivable: 50, inventory: 0, fixedAsset: 300, otherAsset: 0, payable: 40, shortLoan: 0, longLoan: 500, otherDebt: 0 },
  "mq-share": { favorites: ["tsuru", "otsuki"] },
  "mq-prev": { pq: 8000, vq: 4200, mq: 3800, f: 3000, g: 800, q: 45, avgP: 177 },
  "mq-prev2": { pq: 7000, vq: 3700, mq: 3300, f: 2900, g: 400, q: 40, avgP: 175 },
  "mq-promo": { monthly: { "0": { adWeb: 5, adFlyer: 2, adPortal: 0, adSign: 0, adYoutube: 0, event: 0, other: 0 } }, annualTarget: 120 },
};
const T = "2026-12-17T00:00:00.000Z";

describe("COATEXから写す", () => {
  it("/api/data の中身を読み、金額・原価はそのまま写す", () => {
    const d = readCoatex(api);
    const plan = planCoatexImport(d, 2027, DEFAULT_TARGETS, T);
    expect(plan.projects).toHaveLength(3);
    expect(plan.projects[0]).toMatchObject({ id: "coatex-2027-1", fy: 2027, month: 1, p: 200, status: "完了", area: "tsuru", contractDate: "2026-11", workType: "外壁塗装" });
    expect(plan.projects[0].v).toEqual(api["mq-projects"][0].v);
    expect(plan.projects[1].workType).toBe("屋根カバー工法");
    expect(plan.projects[2]).toMatchObject({ fy: 2028, workType: undefined });
    expect(plan.nextYear).toBe(1);
    expect(plan.book.mf[3].f1.salary).toBe(43);
    expect(plan.book.ab.f1.exec).toBe(100); // 古い形の年間予算
    expect(plan.book.ab.f4.interest).toBe(3);
    expect(plan.book.targets.pq).toBe(9000);
    expect(plan.book.bs.longLoan).toBe(500);
    expect(plan.book.prev2.g).toBe(400);
    expect(plan.book.promo.annualTarget).toBe(120);
    expect(plan.book.favorites).toEqual(["tsuru", "otsuki"]);
  });
  it("COATEXと同じ計算結果になる（来期施工は今期に入らない）", () => {
    const plan = planCoatexImport(readCoatex(api), 2027, DEFAULT_TARGETS, T);
    const c = computeData(plan.projects.filter((p) => p.fy === 2027), plan.book.mf);
    expect(c.totalPQ).toBe(500);
    expect(c.totalMQ).toBeCloseTo(500 - 100 - 165.6, 5);
    expect(c.totalF).toBeCloseTo(Object.values(plan.book.mf).reduce((a, f) => a + totalF(f), 0), 5);
  });
  it("バックアップのスナップショット（配列）なら一番新しいもの", () => {
    const snap = (ts: number, name: string) => ({ ts, data: { projects: [{ id: 9, name, month: 0, p: 1, v: {}, status: "完了" }], mf: {} } });
    const d = readCoatex([snap(1, "古い"), snap(5, "新しい")]);
    expect(d.projects[0].name).toBe("新しい");
    expect(() => readCoatex({ foo: 1 })).toThrow();
  });
  it("同じお客様らしい名前の判定・期の見当", () => {
    expect(sameCustomer("架空A邸 外壁塗装", "架空A 様邸 外壁・屋根塗装")).toBe(true);
    expect(sameCustomer("架空A邸 外壁塗装", "架空B邸 外壁塗装")).toBe(false);
    const many = { projects: [3, 4, 5].map((m) => ({ id: m, name: "x", month: m, p: 1, status: "完了" })) };
    expect(guessCoatexFy(many, 2027, 0)).toBe(2026);
    expect(guessCoatexFy(readCoatex(api), 2027, 0)).toBe(2027);
  });
});
