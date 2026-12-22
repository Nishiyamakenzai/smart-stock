import { describe, expect, it } from "vitest";
import { buildDrafts, classifyLine, guessRule, initialAssignment, linesForVendor, nextSubOrderNumber, painterTemplate, subOrderTotals, defaultWorkName } from "./suborder";
import { autoFillSiteSheet, blankSiteSheet } from "./site-sheet";
import { parseDocument, parseDocuments, parseJaDate, parseQtyUnit, type PosItem } from "./doc-import";
import { SAMPLE_SUBCONTRACTORS } from "../store/seed-orders";
import type { EstimateLine, EstimatePlan, Subcontractor, WorkCategory } from "./types";

// すべて架空のデータ
let n = 0;
const L = (category: WorkCategory, name: string, qty: number | null, unit: string, unitPrice: number | null, spec: string[] = []): EstimateLine => ({
  id: `l${++n}`,
  category,
  name,
  spec,
  qty,
  unit: unit as EstimateLine["unit"],
  unitPrice,
  costUnitPrice: null,
  origin: "外部取込",
  confirmed: true,
});

const plan: EstimatePlan = {
  id: "pl1",
  name: "テストプラン",
  color: "",
  discount: { mode: "none", amount: 0, unit: 1 },
  warranty: [
    { label: "外壁工事", years: 10 },
    { label: "付帯塗装工事", years: 2 },
  ],
  lines: [
    L("仮設工事", "足場架設", 200, "㎡", 800),
    L("屋根工事", "高圧洗浄", 60, "㎡", 200),
    L("外壁工事", "高圧洗浄", 150, "㎡", 200),
    L("外壁工事", "シーリング打替", 100, "m", 1200),
    L("外壁工事", "シーリング増打", 20, "m", 800),
    L("外壁工事", "下地処理", 150, "㎡", 300),
    L("外壁工事", "外壁塗装 施工費", 150, "㎡", 2500),
    L("外壁工事", "テスト塗料 上塗り", 8, "缶", 30000),
    L("付帯塗装工事", "破風・軒天・雨樋", 1, "式", 120000),
    L("諸経費", "諸経費", 1, "式", 50000),
  ],
};

describe("見積行の振り分け", () => {
  it("塗料（缶）は材料、諸経費は自社分", () => {
    expect(classifyLine(plan.lines[7]).material).toBe(true);
    expect(classifyLine(plan.lines[9]).trade).toBeNull();
    expect(classifyLine(plan.lines[0]).trade).toBe("足場");
    expect(classifyLine(plan.lines[3]).trade).toBe("シーリング");
  });
  it("発注書の品名から拾い方を推定する", () => {
    expect(guessRule("シーリング打替（目地部撤去打替）")).toBe("sealing-replace");
    expect(guessRule("高圧洗浄（屋根/外壁）")).toBe("wash");
    expect(guessRule("諸経費（現場管理費）")).toBe("always");
  });
});

describe("発注書の自動作成", () => {
  const subs = SAMPLE_SUBCONTRACTORS;
  const a = initialAssignment(plan, subs);
  const r = buildDrafts(plan, a, subs);
  const paint = r.drafts.find((d) => d.vendor.id === "sub-sample-paint")!;

  it("塗装業者の行を単価表で組み立てる", () => {
    const byName = (s: string) => paint.lines.find((l) => l.name.startsWith(s));
    expect(byName("シーリング打替")?.qty).toBe(100);
    expect(byName("高圧洗浄")?.qty).toBe(210);
    expect(byName("高圧洗浄")?.name).toContain("※内屋根面積60㎡");
    expect(byName("外壁塗装")?.qty).toBe(150);
    expect(paint.lines.at(-1)?.name).toMatch(/^諸経費/);
    // 屋根塗装がないので、屋根は洗浄のみの注意書きが付く
    expect(paint.notes.some((x) => x.includes("屋根は高圧洗浄のみ（屋根面積60㎡）"))).toBe(true);
  });

  it("合計は切り捨てで計算する", () => {
    const t = subOrderTotals(paint.lines, 0.1);
    // 100*300 + 20*150 + 210*50 + 150*50 + 150*1050 + 50000 + 10000
    expect(t.subtotal).toBe(30000 + 3000 + 10500 + 7500 + 157500 + 50000 + 10000);
    expect(t.tax).toBe(Math.floor(t.subtotal * 0.1));
  });

  it("ふだんは塗装の発注書だけ（足場は作らない）。足場も作るときは noOrder から外す", () => {
    expect(a.noOrder).toContain("足場");
    expect(r.drafts.every((d) => !d.trades.includes("足場"))).toBe(true);
    expect(r.excluded.some((x) => x.reason === "足場は発注書を作らない")).toBe(true);
    const r2 = buildDrafts(plan, { ...a, noOrder: [] }, subs);
    expect(r2.drafts.some((d) => d.trades.includes("足場"))).toBe(true);
  });

  it("材料と自社分は発注しない", () => {
    expect(r.excluded.map((x) => x.line.name)).toEqual(expect.arrayContaining(["テスト塗料 上塗り", "諸経費"]));
  });

  it("工事名と発注番号", () => {
    expect(defaultWorkName("山田 太郎", ["塗装", "シーリング"], plan)).toBe("山田太郎様邸 外壁塗装工事");
    expect(nextSubOrderNumber("2027-01-05", ["20270105-01"])).toBe("20270105-02");
  });
});

describe("現場シートの自動入力", () => {
  const blank = blankSiteSheet("ss1", "c1", "2027-01-05", "2027-01-05T00:00:00Z");
  const filled = autoFillSiteSheet(blank, { customerName: "山田 太郎", siteAddress: "山梨県テスト市1-2-3", startDate: "2027-02-01", endDate: "2027-02-20", plan });

  it("名前・住所・工期・保証を入れる", () => {
    expect(filled.customer).toContain("山田 太郎様");
    expect(filled.siteAddress).toBe("山梨県テスト市1-2-3");
    expect(filled.startDate).toBe("2027-02-01");
    expect(filled.warranty).toContain("外壁工事10年");
    expect(filled.noRoof).toBe(true);
  });

  it("現場で書き換えた所は消さない", () => {
    const edited = { ...filled, siteAddress: "現場で修正した住所", auto: filled.auto.filter((k) => k !== "siteAddress") };
    const again = autoFillSiteSheet(edited, { siteAddress: "山梨県テスト市1-2-3", startDate: "2027-03-01" });
    expect(again.siteAddress).toBe("現場で修正した住所");
    expect(again.startDate).toBe("2027-03-01");
  });
});

describe("書類の読み取り", () => {
  it("数量・日付", () => {
    expect(parseQtyUnit("64.43 m2")).toEqual({ qty: 64.43, unit: "㎡" });
    expect(parseJaDate("2027年4月7日")).toBe("2027-04-07");
  });

  it("位置つき文字から明細と合計を読む", () => {
    const row = (y: number, cells: [number, string][]): PosItem[] => cells.map(([x, str]) => ({ page: 1, x, y, w: str.length * 8, str }));
    const items: PosItem[] = [
      ...row(40, [[250, "御見積書"]]),
      ...row(80, [[40, "工事名"], [100, "山田様邸 外壁塗装工事"]]),
      ...row(120, [[40, "No."], [80, "名称"], [300, "数量"], [360, "単位"], [400, "単価"], [470, "金額"]]),
      ...row(140, [[40, "1"], [80, "高圧洗浄"], [300, "100"], [360, "m2"], [400, "200"], [470, "20,000"]]),
      ...row(160, [[40, "2"], [80, "外壁塗装 施工費"], [300, "100"], [360, "m2"], [400, "2,500"], [470, "250,000"]]),
      ...row(200, [[300, "小計"], [470, "270,000"]]),
      ...row(220, [[300, "消費税"], [470, "27,000"]]),
      ...row(240, [[300, "合計"], [470, "297,000"]]),
    ];
    const d = parseDocument(items);
    expect(d.lines.map((l) => [l.name, l.qty, l.unit, l.amount, l.ok])).toEqual([
      ["高圧洗浄", 100, "㎡", 20000, true],
      ["外壁塗装 施工費", 100, "㎡", 250000, true],
    ]);
    expect(d.subtotal).toBe(270000);
    expect(d.total).toBe(297000);
  });
});

describe("複数プランの見積書", () => {
  const row = (page: number, y: number, cells: [number, string][]): PosItem[] => cells.map(([x, str]) => ({ page, x, y, w: str.length * 8, str }));
  const planPages = (page: number, no: string, plan: string, price: number): PosItem[] => [
    ...row(page, 50, [[600, "見積番号"], [660, no]]),
    ...row(page, 70, [[40, plan]]),
    ...row(page, 120, [[40, "No."], [80, "名称"], [300, "数量"], [360, "単位"], [400, "単価"], [470, "金額"]]),
    ...row(page, 140, [[40, "1"], [80, "外壁塗装 施工費"], [300, "100"], [360, "m2"], [400, String(price)], [470, (price * 100).toLocaleString()]]),
    ...row(page, 200, [[300, "合計"], [470, (price * 110).toLocaleString()]]),
  ];
  const items: PosItem[] = [
    ...row(1, 300, [[300, "お見積書"]]),
    ...row(1, 340, [[300, "山田 太郎"], [380, "様邸 外装リフォーム工事"]]),
    ...planPages(2, "0001-1", "ホワイトプラン", 2000),
    ...planPages(3, "0001-2", "ゴールドプラン", 3000),
    ...row(4, 50, [[40, "塗装用語の解説"]]),
  ];
  it("見積番号ごとにプランを分ける", () => {
    const docs = parseDocuments(items);
    expect(docs.map((d) => [d.number, d.lines[0].unitPrice, d.total])).toEqual([
      ["0001-1", 2000, 220000],
      ["0001-2", 3000, 330000],
    ]);
  });
  it("1プランだけの書類はそのまま", () => {
    expect(parseDocuments(planPages(1, "0002", "テストプラン", 2500))).toHaveLength(1);
  });
});

describe("現場シートのプラン変更", () => {
  const roofPlan: EstimatePlan = { ...plan, id: "pl2", lines: [...plan.lines, L("屋根工事", "屋根塗装 施工費", 60, "㎡", 2000), L("屋根工事", "テスト屋根塗料", 2, "缶", 30000)] };
  const first = autoFillSiteSheet(blankSiteSheet("ss2", "c1", "2027-01-05", "2027-01-05T00:00:00Z"), { plan: roofPlan });
  it("プランを変えると対象外の工程と塗料を入れ直す", () => {
    expect(first.noRoof).toBe(false);
    expect(first.paints.find((p) => p.part === "屋根 中・上塗り")?.product).toContain("テスト屋根塗料");
    const changed = autoFillSiteSheet(first, { plan }, false, true);
    expect(changed.noRoof).toBe(true);
    expect(changed.steps.find((x) => x.no === "8")?.excluded).toBe(true);
    expect(changed.paints.find((p) => p.part === "屋根 中・上塗り")?.product).toBe("");
  });
});

describe("塗り回数ごとの単価", () => {
  const vendor = {
    ...SAMPLE_SUBCONTRACTORS[0],
    priceList: [
      { id: "a", name: "外壁塗装（2回塗り）", rule: "wall-paint" as const, keywords: [], unit: "㎡", unitPrice: 700, mode: "sum" as const, coats: 2 as const },
      { id: "b", name: "外壁塗装（3回塗り）", rule: "wall-paint" as const, keywords: [], unit: "㎡", unitPrice: 1050, mode: "sum" as const, coats: 3 as const },
      { id: "c", name: "外壁塗装（4回塗り）", rule: "wall-paint" as const, keywords: [], unit: "㎡", unitPrice: 1350, mode: "sum" as const, coats: 4 as const },
      { id: "d", name: "屋根下地処理（目荒らし）", rule: "roof-prep" as const, keywords: [], unit: "㎡", unitPrice: 100, mode: "sum" as const },
      { id: "e", name: "屋根塗装（2回塗り）", rule: "roof-paint" as const, keywords: [], unit: "㎡", unitPrice: 700, mode: "sum" as const, coats: 2 as const },
    ],
  };
  const mk = (lines: EstimateLine[]): EstimatePlan => ({ ...plan, lines });
  it("見積の「ローラー4回塗り」で4回の単価を使う", () => {
    const p = mk([L("外壁工事", "施工費", 100, "㎡", 2400, ["ローラー4回塗り"]), L("屋根工事", "ケレン作業", 50, "㎡", 350), L("屋根工事", "施工費", 50, "㎡", 1600, ["ローラー2回塗り"])]);
    const r = buildDrafts(p, { lineTrade: Object.fromEntries(p.lines.map((l) => [l.id, "塗装"])), tradeVendor: { 塗装: vendor.id } }, [vendor]);
    expect(r.drafts[0].lines.map((l) => [l.name, l.qty, l.unitPrice])).toEqual([
      ["外壁塗装（4回塗り）", 100, 1350],
      ["屋根下地処理（目荒らし）", 50, 100],
      ["屋根塗装（2回塗り）", 50, 700],
    ]);
    // 屋根を塗るので「洗浄のみ」の注意は付かない
    expect(r.drafts[0].notes.some((x) => x.includes("洗浄のみ"))).toBe(false);
  });
  it("回数の書いていない見積は3回塗り", () => {
    const p = mk([L("外壁工事", "施工費", 80, "㎡", 2400)]);
    const r = buildDrafts(p, { lineTrade: { [p.lines[0].id]: "塗装" }, tradeVendor: { 塗装: vendor.id } }, [vendor]);
    expect(r.drafts[0].lines[0].unitPrice).toBe(1050);
  });
});

describe("塗り回数の選択と発注書の並び", () => {
  // 架空の業者（単価も架空）
  let k = 0;
  const v = {
    id: "v-test",
    name: "架空塗装",
    trades: ["塗装", "シーリング", "防水"],
    sortOrder: 0,
    active: true,
    rate: 0,
    paymentTerms: "",
    standardNotes: [],
    priceList: painterTemplate(() => `t${++k}`).map((p) => ({ ...p, unitPrice: p.coats ? p.coats * 100 : 10 })),
  } as unknown as Subcontractor;
  const ln = plan.lines.filter((l) => l.category !== "仮設工事" && l.category !== "諸経費" && l.unit !== "缶");
  it("見積どおり（3回）／選んだ回数の単価に入れ替わる", () => {
    const wall = (c?: 2 | 3 | 4) => linesForVendor(v, ln, { wall: c }).lines.find((l) => l.name.startsWith("外壁塗装"))!;
    expect(wall().unitPrice).toBe(300);
    expect(wall(4).unitPrice).toBe(400);
    expect(wall(2).unitPrice).toBe(200);
  });
  it("シーリング → 洗浄 → 外壁 → 付帯 → 諸経費 の順に並ぶ", () => {
    const names = linesForVendor(v, ln).lines.map((l) => l.name.replace(/（.*|※.*/, ""));
    expect(names).toEqual(["シーリング打替", "シーリング打増", "高圧洗浄", "外壁下地処理", "外壁塗装", "付帯部一式", "諸経費"]);
  });
});
