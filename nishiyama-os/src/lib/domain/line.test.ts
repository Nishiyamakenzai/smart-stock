import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { defaultPurpose, lineShareUrl, lineTemplate, verifyLineSignature } from "./line";

describe("line", () => {
  const v = { customerName: "架空 太郎 様", staffName: "佐藤", brandName: "テスト店" };
  it("templates", () => {
    const t = lineTemplate("請求書のご案内", { ...v, amount: 726000, dueDate: "1月10日", caseTitle: "外壁塗装工事" });
    expect(t.startsWith("架空 太郎様\n\n")).toBe(true);
    expect(t).toContain("726,000円（税込）");
    expect(t).toContain("担当：佐藤");
    expect(lineTemplate("現地調査の日程", { ...v, date: "12/20 10:00" })).toContain("・12/20 10:00");
  });
  it("share url and default", () => {
    expect(lineShareUrl("a b&c")).toBe("https://line.me/R/share?text=a%20b%26c");
    expect(defaultPurpose("問合せ")).toBe("現地調査の日程");
    expect(defaultPurpose("完工")).toBe("工事完了のご報告");
  });
  it("verifies signature", async () => {
    const body = '{"events":[]}';
    const sig = createHmac("sha256", "sec").update(body).digest("base64");
    expect(await verifyLineSignature("sec", body, sig)).toBe(true);
    expect(await verifyLineSignature("sec", body + " ", sig)).toBe(false);
  });
});
