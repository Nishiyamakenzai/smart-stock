import { describe, expect, it } from "vitest";
import { areasOf, joinAreas, monthGrid, monthSummary, pendingOrders, promoAlert, shiftMonth, type PromoEvent } from "./promo";

const ev = (p: Partial<PromoEvent>): PromoEvent => ({ id: "p", date: "2027-01-20", area: "架空市", flyer: "架空チラシ", method: "折込", cost: 30000, createdAt: "", updatedAt: "", ...p });

describe("販促計画カレンダー", () => {
  it("月のカレンダーは日曜はじまりの週単位", () => {
    const g = monthGrid("2027-01");
    expect(g.length % 7).toBe(0);
    expect(g[0].iso).toBe("2026-12-27");
    expect(g.filter((d) => d.inMonth).length).toBe(31);
  });
  it("月の移動", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  });
  it("依頼がまだのものは期限で知らせる", () => {
    expect(promoAlert(ev({}), "2027-01-01")).toBe(null); // 期限 1/10 まで8日以上
    expect(promoAlert(ev({}), "2027-01-05")).toBe("soon");
    expect(promoAlert(ev({}), "2027-01-12")).toBe("overdue");
    expect(promoAlert(ev({ ordered: true }), "2027-01-12")).toBe(null);
    expect(promoAlert(ev({ orderBy: "2027-01-15" }), "2027-01-12")).toBe("soon");
  });
  it("月の集計と依頼まだの並び", () => {
    const xs = [ev({ id: "a", cost: 30000 }), ev({ id: "b", method: "ポスティング", cost: 20000, ordered: true, date: "2027-01-10" }), ev({ id: "c", date: "2027-02-01" })];
    const m = monthSummary(xs, "2027-01");
    expect(m).toMatchObject({ count: 2, cost: 50000, insert: 30000, posting: 20000, notOrdered: 1 });
    expect(pendingOrders(xs, "2027-01-01").map((e) => e.id)).toEqual(["a", "c"]);
  });
  it("配布エリアは複数（前の1エリアだけの形式も読める）", () => {
    expect(areasOf(ev({ area: "架空市" }))).toEqual(["架空市"]);
    expect(areasOf(ev({ area: "A・B", areas: ["A", "B"] }))).toEqual(["A", "B"]);
    expect(joinAreas(["A", "B"])).toBe("A・B");
  });
});
