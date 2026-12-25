import { describe, expect, it } from "vitest";
import { can, isCraftsman } from "./permissions";

describe("役職ごとの権限", () => {
  it("管理者（その他）はすべてできる", () => {
    for (const p of ["masters.edit", "settings.edit", "mq.view", "order.approve"] as const) expect(can("subadmin", p)).toBe(true);
  });
  it("その他の社員は全部見られるが、システムに影響する変更はできない", () => {
    for (const r of ["manager", "sales", "construction"] as const) {
      expect(can(r, "mq.view")).toBe(true);
      expect(can(r, "case.viewAll")).toBe(true);
      expect(can(r, "masters.edit")).toBe(false);
      expect(can(r, "settings.edit")).toBe(false);
    }
  });
  it("職人は在庫だけ", () => {
    expect(isCraftsman("craftsman")).toBe(true);
    expect(can("craftsman", "case.viewAll")).toBe(false);
    expect(can("craftsman", "mq.view")).toBe(false);
  });
});
