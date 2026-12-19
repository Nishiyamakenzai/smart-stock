import { describe, expect, it } from "vitest";
import { additionWork, contractBreakdown, nextAdditionNo } from "./additions";
import { DEFAULT_SETTINGS } from "./masters-seed";
import type { Contract, Estimate, EstimateLine } from "./types";

const line = (name: string, qty: number, unitPrice: number, cost: number): EstimateLine => ({ id: name, category: "付帯塗装工事", name, spec: [], qty, unit: "式", unitPrice, costUnitPrice: cost, origin: "manual", confirmed: true }) as unknown as EstimateLine;
const est = (id: string, no: number, state: NonNullable<Estimate["addition"]>["state"], lines: EstimateLine[]): Estimate =>
  ({ id, caseId: "k", number: id, revision: 1, title: `追加工事${no}`, status: "下書き", workType: "追加工事", issueDate: "2026-12-01", validUntil: "2026-12-31", plans: [{ id: "p", name: "追加工事", color: "#000", lines, discount: { mode: "none", amount: 0, unit: 10000 }, warranty: [] }], parseNotes: [], addition: { contractId: "c", no, state, date: `2026-12-0${no}` }, createdBy: "u", createdAt: "", updatedAt: "" }) as Estimate;
const ct = { id: "c", caseId: "k", estimateId: "e0", planId: "p", contractDate: "2026-11-20", subtotal: 1_000_000, tax: 100_000, total: 1_100_000, cost: 600_000, additions: [] } as unknown as Contract;

describe("追加見積", () => {
  const a1 = est("a1", 1, "承認済み", [line("雨樋交換", 1, 50_000, 30_000)]);
  const a2 = est("a2", 2, "提出済み", [line("ベランダ防水", 1, 20_000, 12_000)]);
  const a3 = est("a3", 3, "見送り", [line("門扉塗装", 1, 30_000, 15_000)]);
  it("承認済みだけを契約金額に足し、内訳に当初／追加1／追加2…を出す", () => {
    const withA1 = { ...ct, additions: [additionWork(a1, DEFAULT_SETTINGS)] };
    const bd = contractBreakdown(withA1, [a3, a1, a2], DEFAULT_SETTINGS);
    expect(bd.rows.map((r) => [r.label.split("　")[0], r.state, r.counted])).toEqual([
      ["当初の契約", "契約", true],
      ["追加1", "承認済み", true],
      ["追加2", "提出済み", false],
      ["追加3", "見送り", false],
    ]);
    expect(bd.subtotal).toBe(1_050_000);
    expect(bd.total).toBe(1_100_000 + 55_000);
    expect(bd.pending).toBe(22_000);
  });
  it("追加工事の行は見積IDと原価を持つ", () => {
    expect(additionWork(a1, DEFAULT_SETTINGS)).toMatchObject({ id: "add-a1", name: "追加1", subtotal: 50_000, tax: 5_000, total: 55_000, cost: 30_000, estimateId: "a1", no: 1 });
  });
  it("番号は続きから", () => expect(nextAdditionNo("c", [a1, a3])).toBe(4));
});
