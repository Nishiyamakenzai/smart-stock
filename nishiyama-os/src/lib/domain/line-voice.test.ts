import { describe, expect, it } from "vitest";
import { areasFrom, parseLineEdit, type VoiceLine } from "./line-voice";
import { parseAssistant } from "./assistant";

const lines: VoiceLine[] = [
  { key: "v|1", name: "足場", qty: 230, unit: "㎡", unitPrice: 700, group: "テスト塗装" },
  { key: "v|2", name: "高圧洗浄（屋根/外壁）", qty: 161.74, unit: "㎡", unitPrice: 50, group: "テスト塗装" },
  { key: "v|3", name: "外壁塗装 3回塗り", qty: 161.74, unit: "㎡", unitPrice: 1500, group: "テスト塗装" },
  { key: "v|4", name: "シーリング打ち替え", qty: 120, unit: "m", unitPrice: 800, group: "テスト塗装" },
];

describe("声で明細を直す", () => {
  it("屋根の高圧洗浄の分を足す → 物件の屋根面積を足す", () => {
    const r = parseLineEdit("この案件は 屋根の高圧洗浄も入っているのでその分の平米数も足してください", lines, { roofArea: 62.5, wallArea: 161.74 });
    expect(r?.edits).toHaveLength(1);
    expect(r?.edits[0]).toMatchObject({ key: "v|2", field: "qty", from: 161.74, to: 224.24 });
    expect(r?.edits[0].reason).toContain("屋根の面積");
  });
  it("屋根面積が分からないときは数字を聞く", () => {
    const r = parseLineEdit("屋根の高圧洗浄の分も足して", lines, { wallArea: 161.74 });
    expect(r?.edits).toHaveLength(0);
    expect(r?.notes[0]).toContain("屋根の面積");
  });
  it("数字を言えばそれを足す・にする・引く", () => {
    expect(parseLineEdit("屋根の洗浄 60平米を足して", lines, {})?.edits[0]).toMatchObject({ key: "v|2", to: 221.74 });
    expect(parseLineEdit("足場を250平米にして", lines, {})?.edits[0]).toMatchObject({ key: "v|1", to: 250 });
    expect(parseLineEdit("足場を30平米減らして", lines, {})?.edits[0]).toMatchObject({ key: "v|1", to: 200 });
  });
  it("単価を直す（コーキング＝シーリング）", () => {
    expect(parseLineEdit("コーキングの打ち替えの単価を900円にして", lines, {})?.edits[0]).toMatchObject({ key: "v|4", field: "unitPrice", to: 900 });
  });
  it("直す言葉が無ければ何もしない", () => {
    expect(parseLineEdit("山田様に電話した", lines, {})).toBeNull();
  });
  it("見積の行から屋根面積を拾う", () => {
    expect(areasFrom({}, [{ name: "屋根 上塗り", qty: 70, unit: "㎡" }]).roofArea).toBe(70);
  });
});

describe("この案件", () => {
  it("名前が無くても開いている案件を使う", () => {
    const ctx = { today: "2026-12-20", cases: [{ id: "c1", customerId: "u1", title: "テスト様邸 外壁塗装", status: "契約" as const }], customers: [{ id: "u1", name: "テスト 太郎" }], currentCaseId: "c1" };
    const r = parseAssistant("この案件、電話した。来週月曜にもう一度連絡", ctx);
    expect(r.actions.some((a) => a.kind === "logContact" && a.caseId === "c1")).toBe(true);
  });
});
