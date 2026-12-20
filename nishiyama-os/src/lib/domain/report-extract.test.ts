import { describe, expect, it } from "vitest";
import { extractReportFacts, factCount, parseAnyDate, parseYear } from "./report-extract";
import type { PosItem } from "./doc-import";

/** 架空の報告書を、PDFから取り出した「位置つき文字」の形で作る */
const doc = (rows: [number, [number, string][]][], page = 1): PosItem[] => rows.flatMap(([y, cells]) => cells.map(([x, str]) => ({ page, x, y, w: str.length * 10, str })));

describe("和暦・日付", () => {
  it("年", () => {
    expect(parseYear("平成17年3月")).toBe(2005);
    expect(parseYear("昭和60年")).toBe(1985);
    expect(parseYear("令和元年")).toBe(2019);
    expect(parseYear("H17")).toBe(2005);
    expect(parseYear("2005年（築21年）")).toBe(2005);
  });
  it("日付", () => {
    expect(parseAnyDate("2026年12月1日")).toBe("2026-12-01");
    expect(parseAnyDate("令和8年 12月 1日")).toBe("2026-12-01");
    expect(parseAnyDate("2026/1/5")).toBe("2026-01-05");
  });
});

describe("extractReportFacts（架空の外装劣化診断報告書）", () => {
  const items = [
    ...doc([
      [40, [[40, "テスト太郎 様邸"]]],
      [60, [[40, "外装劣化診断報告書"]]],
      [100, [[40, "所在地："], [120, "山梨県富士吉田市テスト町1-2-3"]]],
      [120, [[40, "建物種別"], [120, "戸建住宅"]]],
      [140, [[40, "構造：木造（在来工法）・地上2階"]]],
      [160, [[40, "建築年：平成17年（築21年）"]]],
      [180, [[40, "延床面積：120.5㎡"], [260, "外壁仕上げ材：窯業系サイディング"]]],
      [200, [[40, "屋根仕上げ材：化粧スレート"]]],
      [220, [[40, "過去の塗装履歴：なし"]]],
      [240, [[40, "調査日：令和8年12月1日（天候：晴れ）"]]],
      [260, [[40, "外壁面積 185.2㎡"], [200, "屋根面積 72.3㎡"], [330, "足場架面積 260㎡"]]],
      [280, [[40, "シーリング打替え 210m"], [220, "増し打ち 45m"]]],
      [320, [[40, "■総合所見"]]],
      [340, [[40, "築21年が経過し、外壁の塗膜劣化とシーリングの破断が見られます。"]]],
      [360, [[40, "早めの塗り替えをおすすめします。"]]],
    ]),
    ...doc(
      [
        [40, [[40, "1. 外壁"]]],
        [60, [[40, "項目"], [300, "有"], [330, "無"], [370, "評価"]]],
        [80, [[40, "外壁基材のひび割れ"], [300, "有"], [370, "4"], [400, "0.3mm"]]],
        [100, [[40, "塗膜の劣化（チョーキング）"], [300, "有"], [370, "要修繕"]]],
        [120, [[40, "苔・藻の繁殖"], [330, "無"], [370, "1"]]],
        [140, [[40, "外壁の含水率"], [330, "無"], [400, "12%"]]],
        [160, [[40, "外壁 総合評価 4"]]],
        [200, [[40, "2. 屋根"]]],
        [220, [[40, "苔・藻の繁殖"], [300, "有"], [370, "3"]]],
        [240, [[40, "塗膜の劣化"], [300, "有"], [370, "5"]]],
        [280, [[40, "3. シーリング"]]],
        [300, [[40, "外壁目地シーリングの破断・欠損"], [300, "有"], [370, "早急修繕"]]],
      ],
      2,
    ),
    // ○印が列の下にある書式
    ...doc(
      [
        [40, [[40, "雨樋"]]],
        [60, [[40, "項目"], [300, "有"], [330, "無"], [400, "1"], [420, "2"], [440, "3"], [460, "4"], [480, "5"]]],
        [80, [[40, "詰まり"], [302, "○"], [462, "○"]]],
        [100, [[40, "勾配不良"], [332, "○"], [402, "○"]]],
      ],
      3,
    ),
  ];
  const f = extractReportFacts(items);

  it("建物の情報", () => {
    expect(f.customerName?.value).toBe("テスト太郎");
    expect(f.address?.value).toBe("山梨県富士吉田市テスト町1-2-3");
    expect(f.buildingType?.value).toBe("戸建");
    expect(f.structure?.value).toBe("木造（在来工法）");
    expect(f.floors?.value).toBe(2);
    expect(f.builtYear?.value).toBe(2005);
    expect(f.totalFloorArea?.value).toBe(120.5);
    expect(f.wallMaterial?.value).toBe("窯業系サイディング");
    expect(f.roofMaterial?.value).toBe("化粧スレート");
    expect(f.paintHistory).toBeUndefined(); // 「なし」は書かない
    expect(f.surveyDate?.value).toBe("2026-12-01");
    expect(f.weather?.value).toBe("晴れ");
    expect(f.overall?.value).toContain("シーリングの破断");
  });
  it("数量", () => {
    expect(f.quantities.wallArea?.value).toBe(185.2);
    expect(f.quantities.roofArea?.value).toBe(72.3);
    expect(f.quantities.scaffoldArea?.value).toBe(260);
    expect(f.quantities.sealingReplace?.value).toBe(210);
    expect(f.quantities.sealingOverlay?.value).toBe(45);
  });
  it("診断：有無・評価・測定値", () => {
    expect(f.checks.wall?.["wall-crack"]).toMatchObject({ presence: "有", rating: 4, value: "0.3mm" });
    expect(f.checks.wall?.["wall-coating"]).toMatchObject({ presence: "有", rating: 4 });
    expect(f.checks.wall?.["wall-moss"]).toMatchObject({ presence: "無", rating: 1 });
    expect(f.checks.wall?.["wall-moisture"]).toMatchObject({ presence: "無", value: "12%" });
    expect(f.partRatings.wall?.value).toBe(4);
  });
  it("同じ項目名は見出しの部位に入る", () => {
    expect(f.checks.roof?.["roof-moss"]).toMatchObject({ presence: "有", rating: 3 });
    expect(f.checks.roof?.["roof-coating"]).toMatchObject({ presence: "有", rating: 5 });
    expect(f.checks.shutter).toBeUndefined();
    expect(f.checks.sealing?.["seal-joint"]).toMatchObject({ presence: "有", rating: 5 });
  });
  it("○印の列から読む", () => {
    expect(f.checks.gutter?.["gutter-clog"]).toMatchObject({ presence: "有", rating: 4 });
    expect(f.checks.gutter?.["gutter-slope"]).toMatchObject({ presence: "無", rating: 1 });
  });
  it("築年数だけのとき、調査日の年から建築年を計算", () => {
    const g = extractReportFacts(doc([[40, [[40, "調査日 2026年5月1日"]]], [60, [[40, "築 30 年"], [200, "木造2階建て"]]]]));
    expect(g.builtYear).toMatchObject({ value: 1996 });
    expect(g.builtYear?.derived).toContain("築30年");
    expect(g.structure?.value).toBe("木造");
    expect(g.floors?.value).toBe(2);
  });
  it("文字のないPDF", () => {
    const e = extractReportFacts([]);
    expect(e.lineCount).toBe(0);
    expect(factCount(e)).toBe(0);
  });
});
