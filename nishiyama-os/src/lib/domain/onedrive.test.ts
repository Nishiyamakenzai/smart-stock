import { describe, expect, it } from "vitest";
import { chunkRanges, cleanFileName, crumbs, kindOf, mapItem, pathOfParent } from "./onedrive";

describe("onedrive", () => {
  it("cleans file names", () => {
    expect(cleanFileName(' 見積書: 山田様/2026 ')).toBe("見積書_ 山田様_2026");
    expect(cleanFileName("..abc.")).toBe("abc");
    expect(cleanFileName("con.txt")).toBe("_con.txt");
    expect(cleanFileName("a".repeat(300) + ".pdf")).toHaveLength(200);
    expect(cleanFileName("a".repeat(300) + ".pdf").endsWith(".pdf")).toBe(true);
    expect(cleanFileName("   ")).toBe("");
  });
  it("parses parent paths", () => {
    expect(pathOfParent({ path: "/drives/x/root:" })).toBe("");
    expect(pathOfParent({ path: "/drives/x/root:/7_%E5%96%B6%E6%A5%AD/a" })).toBe("7_営業/a");
    expect(pathOfParent(undefined)).toBeNull();
  });
  it("maps items with path", () => {
    const f = mapItem({ id: "1", name: "営業資料", folder: { childCount: 3 }, parentReference: { id: "p", path: "/drives/x/root:/7_営業" } });
    expect(f).toMatchObject({ isFolder: true, kind: "folder", path: "7_営業/営業資料", childCount: 3 });
    const r = mapItem({ id: "r", name: "root", folder: {}, parentReference: { driveId: "x" } });
    expect(r.path).toBe("");
    const top = mapItem({ id: "2", name: "a.pdf", file: { mimeType: "application/pdf" }, parentReference: { id: "r", path: "/drives/x/root:" } });
    expect(top).toMatchObject({ kind: "pdf", path: "a.pdf" });
  });
  it("kinds", () => {
    expect(kindOf("x.JPG")).toBe("image");
    expect(kindOf("x.xlsx")).toBe("excel");
    expect(kindOf("x", "video/mp4")).toBe("video");
  });
  it("crumbs and chunks", () => {
    expect(crumbs("a/b")).toEqual([{ name: "a", path: "a" }, { name: "b", path: "a/b" }]);
    expect(chunkRanges(10, 4)).toEqual([[0, 3], [4, 7], [8, 9]]);
    expect(chunkRanges(0, 4)).toEqual([[0, -1]]);
  });
});
