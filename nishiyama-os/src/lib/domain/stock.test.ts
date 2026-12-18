import { describe, expect, it } from "vitest";
import { adviceForCase, adviceText, allocate, guessPaint, type SsItem } from "./stock";
import type { Case, Contract, Estimate, Paint } from "./types";

const paint = { id: "pt-pio", maker: "架空塗料", name: "パイオニア艶あり", role: "上塗", target: "外壁", lossRate: 0, active: true } as unknown as Paint;
const item: SsItem = { id: "ss1", colorCode: "9111", colorName: "カーボングレー", category: "パイオニア艶あり", stock: 1.5, unit: "缶" };
const est = (id: string, cans: number): Estimate => ({ id, plans: [{ id: "p", lines: [{ category: "外壁工事", name: "上塗", qty: cans, unit: "缶", paintId: "pt-pio" }] }] }) as unknown as Estimate;
const ct = (id: string, caseId: string, start: string): Contract =>
  ({ id, caseId, estimateId: "e-" + id, planId: "p", status: "締結済", startDate: start, colors: [{ part: "外壁", color: "9111 カーボングレー" }] }) as unknown as Contract;
const cs = (id: string): Case => ({ id, status: "契約" }) as Case;

describe("在庫の引当", () => {
  it("1.5缶のうち0.7缶は他現場 → 0.8缶使える、必要1.2缶なら1缶注文", () => {
    const links = { ss1: { paintId: "pt-pio" } };
    const { needs, allocations } = allocate({
      items: [item], links, paints: [paint],
      contracts: [ct("a", "cs-a", "2027-01-10"), ct("b", "cs-b", "2027-02-01")],
      estimates: [est("e-a", 0.7), est("e-b", 1.2)],
      cases: [cs("cs-a"), cs("cs-b")],
    });
    const [adv] = adviceForCase("cs-b", needs, [item], links, allocations);
    expect(adv.stock).toBe(1.5);
    expect(adv.reservedOther).toEqual([{ caseId: "cs-a", cans: 0.7 }]);
    expect(adv.usable).toBe(0.8);
    expect(adv.toOrder).toBe(1);
    expect(adviceText(adv, () => "架空A様邸")).toBe("架空塗料 パイオニア艶あり（9111 カーボングレー）：在庫1.5缶のうち0.7缶は架空A様邸で使う予定なので、残り0.8缶使えます。必要1.2缶なので、あと1缶 注文してください");
  });
  it("品目名から塗料を推測", () => {
    expect(guessPaint(item, [paint])?.id).toBe("pt-pio");
  });
});
