import { describe, expect, it } from "vitest";
import { apCostFor, sealMaterial, suggestLineCost, type ApRow } from "./cost-auto";
import { lineCost } from "./estimate-calc";
import { linesForVendor, classifyLine, refreshOrderLines, washName } from "./suborder";
import type { EstimateLine, Paint, Subcontractor } from "./types";

const L = (p: Partial<EstimateLine>): EstimateLine => ({ id: Math.random().toString(36), category: "外壁工事", name: "", spec: [], qty: 1, unit: "式", unitPrice: 1000, costUnitPrice: null, origin: "手入力", confirmed: true, ...p });
const paint = { id: "p1", maker: "テスト塗料", name: "テスト塗料 シリコンA(艶有)", canKg: 15, costPerCan: 10000 } as Paint;
// 架空の業者（実在の業者名・単価は使わない）
const vendor = {
  id: "v1", name: "架空塗装", trades: ["塗装"], active: true, sortOrder: 1, rate: 0, standardNotes: [],
  priceList: [
    { id: "a", name: "外壁塗装（3回塗り）", rule: "wall-paint", keywords: [], unit: "㎡", unitPrice: 900, mode: "sum", coats: 3 },
    { id: "b", name: "基礎塗装一式", rule: "foundation", keywords: [], unit: "式", unitPrice: 20000, mode: "lump" },
    { id: "c", name: "ベランダ防水一式", rule: "waterproof", keywords: [], unit: "式", unitPrice: 20000, mode: "lump" },
    { id: "d", name: "諸経費", rule: "always", keywords: [], unit: "式", unitPrice: 10000, mode: "lump" },
  ],
} as unknown as Subcontractor;

describe("原価の自動計算", () => {
  it("塗料の原価は缶数を切り上げる（1.6缶 → 2缶分）", () => {
    expect(lineCost(L({ qty: 1.6, unit: "缶", costUnitPrice: 10000 }), "floor")).toBe(20000);
    expect(lineCost(L({ qty: 2, unit: "缶", costUnitPrice: 10000 }), "floor")).toBe(20000);
    expect(lineCost(L({ qty: 1.5, unit: "㎡", costUnitPrice: 100 }), "floor")).toBe(150);
  });
  it("いえかるて・足場・塗料・外注費から決め、分からない行は漏れとして返す", () => {
    const ctx = { paints: [paint], vendor };
    expect(suggestLineCost(L({ name: "いえかるて", category: "諸経費" }), ctx).unitCost).toBe(6500);
    expect(suggestLineCost(L({ name: "足場架設", category: "仮設工事", unit: "㎡", qty: 200 }), ctx).unitCost).toBe(550);
    expect(suggestLineCost(L({ name: "飛散防止ネット", category: "仮設工事", unit: "㎡", qty: 200 }), ctx).unitCost).toBe(0);
    expect(suggestLineCost(L({ name: "シリコンA", unit: "缶", qty: 3.2, paintId: "p1" }), ctx).unitCost).toBe(10000);
    expect(suggestLineCost(L({ name: "外壁塗装 施工費 3回塗り", unit: "㎡", qty: 150 }), ctx).unitCost).toBe(900);
    expect(suggestLineCost(L({ name: "諸経費", category: "諸経費" }), ctx).unitCost).toBe(10000);
    expect(suggestLineCost(L({ name: "ウッドデッキ塗装", category: "付帯塗装工事", unit: "㎡", qty: 10 }), ctx).unitCost).toBeNull();
  });
  it("AP ONLINE の価格表と塗料マスターを名前・荷姿・艶で突き合わせる（架空の価格）", () => {
    const rows: ApRow[] = [
      ["シリコンA", "外壁用上塗り・中塗り", "15kg", "艶有", 18000],
      ["シリコンA", "外壁用上塗り・中塗り", "15kg", "3分艶", 20000],
      ["シーラーB", "下塗り", "16kgセット", "", 12000],
    ];
    expect(apCostFor({ name: "テスト塗料 シリコンA(艶有)", canKg: 15 }, rows)?.price).toBe(18000);
    expect(apCostFor({ name: "シーラーB", canKg: 15 }, rows)?.price).toBe(12000); // 荷姿が少し違っても近いもの
    expect(apCostFor({ name: "知らない塗料", canKg: 15 }, rows)).toBeUndefined();
  });
});

describe("発注書", () => {
  it("光触媒は外注しない・シート防水や単価表にない工事は単価を空けて載せる・注意事項を必ず載せる", () => {
    expect(classifyLine(L({ name: "光触媒コーティング" })).trade).toBeNull();
    const r = linesForVendor(vendor, [L({ name: "基礎塗装", unit: "㎡", qty: 20 }), L({ name: "塩ビシート防水", category: "防水工事", unit: "㎡", qty: 8 }), L({ name: "ウッドデッキ塗装", category: "付帯塗装工事", unit: "㎡", qty: 10 })]);
    expect(r.lines.find((l) => l.name === "基礎塗装一式")?.unitPrice).toBe(20000);
    const sheet = r.lines.find((l) => l.name.includes("シート防水"))!;
    expect(sheet.unitPrice).toBeNull();
    expect(r.lines.find((l) => l.name.includes("ウッドデッキ"))?.unitPrice).toBeNull();
    expect(r.notes.some((n) => n.includes("3年以内"))).toBe(true);
    expect(r.notes.some((n) => n.includes("ヘルメット"))).toBe(true);
  });
});

describe("光触媒・シール材・諸経費", () => {
  it("光触媒は材料1現場15,000円", () => {
    expect(suggestLineCost(L({ name: "光触媒コーティング", unit: "㎡", qty: 150 }), { paints: [], vendor }).unitCost).toBe(100);
  });
  it("シール材は打替・増打の合計mを80mで1箱、切り上げ（300m → 4箱）", () => {
    const sealVendor = { ...vendor, priceList: [...vendor.priceList, { id: "s1", name: "シーリング打替", rule: "sealing-replace", keywords: [], unit: "m", unitPrice: 300, mode: "sum" }, { id: "s2", name: "シーリング打増", rule: "sealing-overlay", keywords: [], unit: "m", unitPrice: 150, mode: "sum" }] } as unknown as Subcontractor;
    const lines = [L({ name: "シーリング打替", unit: "m", qty: 200 }), L({ name: "シーリング増打", unit: "m", qty: 100 })];
    const m = sealMaterial(lines);
    expect(m).toEqual({ m: 300, boxes: 4, total: 64000 });
    const x = suggestLineCost(lines[0], { paints: [], vendor: sealVendor, lines });
    expect(x.unitCost).toBeCloseTo(300 + 64000 / 300, 2);
    // 業者持ちの現場（例外）は外注費だけ
    expect(suggestLineCost(lines[0], { paints: [], vendor: sealVendor, lines, sealSupplied: false }).unitCost).toBe(300);
  });
  it("屋根塗装だけの現場は外注諸経費を一式5,000円に（発注書・原価とも）", () => {
    const roof = [L({ name: "屋根塗装 施工費", category: "屋根工事", unit: "㎡", qty: 80 })];
    const r = linesForVendor(vendor, roof);
    expect(r.lines.find((l) => l.name === "諸経費")?.unitPrice).toBe(5000);
    const both = linesForVendor(vendor, [...roof, L({ name: "外壁塗装 施工費", unit: "㎡", qty: 150 })]);
    expect(both.lines.find((l) => l.name === "諸経費")?.unitPrice).toBe(10000);
    expect(suggestLineCost(L({ name: "諸経費", category: "諸経費" }), { paints: [], vendor, lines: [...roof, L({ name: "諸経費", category: "諸経費" })] }).unitCost).toBe(5000);
  });
});

describe("取り込んだ見積（塗料マスターとつながっていない行）の原価", () => {
  const ctx = { paints: [paint], vendor };
  it("塗料の行は名前で塗料マスターを探す（半角カナ・艶・荷姿）", () => {
    expect(suggestLineCost(L({ name: "ﾃｽﾄ塗料 ｼﾘｺﾝA(艶有)", unit: "缶", qty: 3.2, origin: "外部取込" }), ctx).unitCost).toBe(10000);
    // 見積が 16kg、マスターが 15kg なら kg 割り
    expect(suggestLineCost(L({ name: "テスト塗料 シリコンA(艶有)", spec: ["16kg"], unit: "缶", qty: 2, origin: "外部取込" }), ctx).unitCost).toBe(10667);
  });
  it("マスターにない塗料は AP ONLINE の価格表から", () => {
    const rows: ApRow[] = [["フッ素Z", "外壁用上塗り", "15kg", "艶有", 30000]];
    expect(suggestLineCost(L({ name: "フッ素Z(艶有)", unit: "缶", qty: 2, origin: "外部取込" }), { ...ctx, apRows: rows }).unitCost).toBe(30000);
    expect(suggestLineCost(L({ name: "知らない塗料X", unit: "缶", qty: 2, origin: "外部取込" }), { ...ctx, apRows: rows }).unitCost).toBeNull();
  });
});

describe("HOME SHIELD", () => {
  it("設定した一式の原価を入れる（0円のサービス行でも）", async () => {
    const { suggestLineCost } = await import("./cost-auto");
    const line = { id: "h", category: "その他", name: "HOME SHIELD", qty: 1, unit: "式", unitPrice: 0 } as never;
    expect(suggestLineCost(line, { paints: [], vendors: [], defaults: { iekarte: 6500, scaffoldPerM2: 550, homeShield: 50000 } } as never).unitCost).toBe(50000);
    expect(suggestLineCost(line, { paints: [], vendors: [], defaults: { iekarte: 6500, scaffoldPerM2: 550 } } as never).unitCost).toBe(0);
  });
});

describe("付帯部は一式（行ごとに原価をつけない）", () => {
  const v = {
    ...vendor,
    priceList: [
      { id: "r", name: "雨戸・戸袋", rule: "keywords", keywords: ["雨戸", "戸袋"], unit: "枚", unitPrice: 4000, mode: "sum" },
      { id: "acc", name: "付帯部一式", rule: "accessory", keywords: [], unit: "式", unitPrice: 50000, mode: "lump" },
      { id: "f", name: "基礎塗装一式", rule: "foundation", keywords: [], unit: "式", unitPrice: 20000, mode: "lump" },
    ],
  } as unknown as Subcontractor;
  const lines = [
    L({ name: "軒天塗装", category: "付帯塗装工事", unit: "㎡", qty: 20, unitPrice: 1500 }),
    L({ name: "雨樋塗装", category: "付帯塗装工事", unit: "m", qty: 40, unitPrice: 1000 }),
    L({ name: "破風・鼻隠し塗装", category: "付帯塗装工事", unit: "m", qty: 30, unitPrice: 1000 }),
    L({ name: "水切り塗装", category: "付帯塗装工事", unit: "m", qty: 20, unitPrice: 500 }),
    L({ name: "雨戸塗装", category: "付帯塗装工事", unit: "枚", qty: 4, unitPrice: 5000 }),
    L({ name: "基礎塗装", category: "付帯塗装工事", unit: "m", qty: 30, unitPrice: 1000 }),
  ];
  it("標準の付帯部（軒天・雨樋・破風・水切）は合わせて5万円、雨戸は業者の単価表に関係なく枚数×1,000円、基礎は別", () => {
    const ctx = { paints: [] as Paint[], vendor: v, lines };
    const cost = (i: number) => lineCost({ ...lines[i], costUnitPrice: suggestLineCost(lines[i], ctx).unitCost }, "floor") ?? 0;
    const acc = [0, 1, 2, 3].reduce((n: number, i) => n + cost(i), 0);
    expect(Math.abs(acc - 50000)).toBeLessThan(5);
    expect(cost(4)).toBe(4000);
    expect(cost(5)).toBe(20000);
  });
  it("発注書でも付帯部は1行・一式5万円", () => {
    const d = linesForVendor(v, lines);
    const acc = d.lines.filter((l) => l.name.startsWith("付帯部一式"));
    expect(acc).toHaveLength(1);
    expect(acc[0]).toMatchObject({ name: "付帯部一式（軒天/雨樋/破風・鼻隠し/水切り）", qty: 1, unitPrice: 50000 });
  });

  it("発注書でも雨戸・戸袋は付帯部一式と分けて1枚1,000円（業者の単価表の4,000円は使わない・ヶ所で数えた見積も枚数に）", () => {
    const est = [
      L({ name: "軒天塗装", category: "付帯塗装工事", unit: "㎡", qty: 20, unitPrice: 1500 }),
      L({ name: "雨戸", category: "付帯塗装工事", unit: "枚", qty: 4, unitPrice: 4000 }),
      L({ name: "戸袋", category: "付帯塗装工事", unit: "ヶ所", qty: 2, unitPrice: 4000 }),
    ];
    const d = linesForVendor(v, est);
    expect(d.lines.find((l) => l.name === "雨戸・戸袋")).toMatchObject({ qty: 6, unit: "枚", unitPrice: 1000 });
    expect(d.lines.find((l) => l.name.startsWith("付帯部一式"))?.name).toBe("付帯部一式（軒天）");
    // 設定で単価を変えたとき
    expect(linesForVendor(v, est, {}, undefined, 1200).lines.find((l) => l.name === "雨戸・戸袋")?.unitPrice).toBe(1200);
  });

  it("高圧洗浄の名前：屋根の工事が無ければ（外壁）、屋根の塗装だけなら（屋根）、両方なら（屋根/外壁）", () => {
    const wash = L({ name: "高圧洗浄", category: "外壁工事", unit: "㎡", qty: 150, unitPrice: 200 });
    const wall = L({ name: "外壁塗装 3回塗り", category: "外壁工事", unit: "㎡", qty: 150, unitPrice: 3000 });
    const roof = L({ name: "屋根塗装 3回塗り", category: "屋根工事", unit: "㎡", qty: 80, unitPrice: 3000 });
    const n = "高圧洗浄（屋根/外壁）";
    expect(washName(n, [wash, wall])).toBe("高圧洗浄（外壁）");
    expect(washName(n, [wash, roof])).toBe("高圧洗浄（屋根）");
    expect(washName(n, [wash, wall, roof])).toBe(n);
    expect(washName("高圧洗浄", [wash, wall])).toBe("高圧洗浄");
  });

  it("外壁下地処理は業者の単価表に関係なく全社で1㎡50円（設定で変えられる）", () => {
    const est = [L({ name: "外壁下地処理（養生含む）", category: "外壁工事", unit: "㎡", qty: 150, unitPrice: 300 })];
    expect(linesForVendor(v, est).lines.find((l) => l.name.startsWith("外壁下地処理"))).toMatchObject({ qty: 150, unitPrice: 50 });
    expect(linesForVendor(v, est, {}, undefined, { wallPrepPerM2: 60 }).lines.find((l) => l.name.startsWith("外壁下地処理"))?.unitPrice).toBe(60);
    const noPrep = { ...v, priceList: v.priceList.filter((p) => p.rule !== "wall-prep") };
    expect(linesForVendor(noPrep, est).lines.find((l) => l.name.startsWith("外壁下地処理"))).toMatchObject({ qty: 150, unitPrice: 50 });
  });

  it("PDFの部首の文字（⼾袋）でも雨戸・戸袋として付帯部一式と分ける", () => {
    const est = [
      L({ name: "軒天塗装", category: "付帯塗装工事", unit: "㎡", qty: 20, unitPrice: 1500 }),
      L({ name: "\u2f3e袋", category: "付帯塗装工事", unit: "枚", qty: 2, unitPrice: 4000 }),
    ];
    const d = linesForVendor(v, est);
    expect(d.lines.find((l) => l.name === "雨戸・戸袋")).toMatchObject({ qty: 2, unitPrice: 1000 });
    expect(d.lines.find((l) => l.name.startsWith("付帯部一式"))?.name).toBe("付帯部一式（軒天）");
  });

  it("見積から取り込み直す：見積を直したあとの行で作り直し、手で足した行は残す・変わったところが分かる", () => {
    const old = [L({ name: "軒天塗装", category: "付帯塗装工事", unit: "㎡", qty: 20, unitPrice: 1500 })];
    const first = linesForVendor(v, old);
    const order = { trades: ["塗装" as const], notes: first.notes, lines: [...first.lines, { id: "m1", name: "追加の手間", qty: 1, unit: "式" as const, unitPrice: 3000, basis: "手入力" }] };
    const plan = { id: "p", name: "A", lines: [...old, L({ name: "雨戸", category: "付帯塗装工事", unit: "枚", qty: 3, unitPrice: 4000 })] } as never;
    const r = refreshOrderLines(order, plan, v, { keepManual: true });
    expect(r.lines.find((l) => l.name === "雨戸・戸袋")).toMatchObject({ qty: 3, unitPrice: 1000 });
    expect(r.lines.some((l) => l.name === "追加の手間")).toBe(true);
    expect(r.added).toContain("雨戸・戸袋");
    expect(refreshOrderLines(order, plan, v, { keepManual: false }).lines.some((l) => l.name === "追加の手間")).toBe(false);
  });

  it("付帯部一式の名前は見積にある項目だけ。雨戸・戸袋は単価表に無くても別の行で1枚1,000円", () => {
    const v2 = {
      ...vendor,
      priceList: [{ id: "acc", name: "付帯部一式（軒天/樋/破風/水切/シャッターボックス/庇など）", rule: "accessory", keywords: [], unit: "式", unitPrice: 50000, mode: "lump" }],
    } as unknown as Subcontractor;
    const est = [
      L({ name: "軒天塗装", category: "付帯塗装工事", unit: "㎡", qty: 20, unitPrice: 1200 }),
      L({ name: "破風板・鼻隠し塗装", category: "付帯塗装工事", unit: "m", qty: 30, unitPrice: 1100 }),
      L({ name: "水切り", category: "付帯塗装工事", unit: "m", qty: 20, unitPrice: 500 }),
      L({ name: "雨戸・戸袋", category: "付帯塗装工事", unit: "枚", qty: 5, unitPrice: 4000 }),
      L({ name: "スリムダクト・庇", category: "付帯塗装工事", unit: "式", qty: 1, unitPrice: 20000 }),
    ];
    const d = linesForVendor(v2, est);
    expect(d.lines.find((l) => l.name.startsWith("付帯部一式"))?.name).toBe("付帯部一式（軒天/破風板・鼻隠し/水切り/スリムダクト・庇）");
    expect(d.lines.find((l) => l.name === "雨戸・戸袋")).toMatchObject({ qty: 5, unit: "枚", unitPrice: 1000 });
    // 見積の原価でも、雨戸は付帯部の5万円に混ざらない
    const ctx = { paints: [] as Paint[], vendor: v2, lines: est };
    expect(suggestLineCost(est[3], ctx).unitCost).toBe(1000);
    const acc = [0, 1, 2, 4].reduce((n: number, i) => n + (lineCost({ ...est[i], costUnitPrice: suggestLineCost(est[i], ctx).unitCost }, "floor") ?? 0), 0);
    expect(Math.abs(acc - 50000)).toBeLessThan(5);
  });
});
