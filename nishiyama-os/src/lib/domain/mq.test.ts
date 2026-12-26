import { describe, expect, it } from "vitest";
import {
  applyPromoToF3,
  areaFromAddress,
  computeData,
  defaultFixedCosts,
  defaultPromoItem,
  DEFAULT_RULES,
  editProject,
  fyOf,
  hintsOverall,
  monthIndexOf,
  newBook,
  newV,
  royaltyOf,
  shareStats,
  syncProjects,
  parseMqBulk,
  toPrev,
  totalF,
  vKeyOfOrder,
  AUTO_REV,
  workTypeOf,
  ymOf,
  type LinkContext,
  type MqProject,
} from "./mq";
import { DEFAULT_SETTINGS } from "./masters-seed";
import type { Case, Contract, Estimate, EstimateLine, Property, SubOrder } from "./types";

// すべて架空のデータ
const T = "2026-12-01T00:00:00.000Z";
const P = (o: Partial<MqProject>): MqProject => ({ id: "p", fy: 2027, name: "x", month: 0, p: 100, v: newV(), status: "契約済", createdAt: T, updatedAt: T, ...o });

describe("期と月", () => {
  it("12月始まり・11月決算", () => {
    expect(fyOf("2026-12-17")).toBe(2027);
    expect(fyOf("2027-11-30")).toBe(2027);
    expect(fyOf("2027-01-05")).toBe(2027);
    expect(monthIndexOf("2026-12-01")).toBe(0);
    expect(monthIndexOf("2027-01-01")).toBe(1);
    expect(monthIndexOf("2027-11-01")).toBe(11);
    expect(ymOf(2027, 0)).toBe("2026-12");
    expect(ymOf(2027, 5)).toBe("2027-05");
  });
});

describe("MQ集計と損益分岐点", () => {
  const mf: Record<number, ReturnType<typeof defaultFixedCosts>> = {};
  for (let i = 0; i < 12; i++) {
    mf[i] = defaultFixedCosts();
    mf[i].f1.salary = 100;
  }
  const projects = [
    P({ id: "a", month: 0, p: 200, v: { ...newV(), paint: 60, scaffold: 20, material: 20 } }),
    P({ id: "b", month: 0, p: 100, v: { ...newV(), paint: 40, other: 10 } }),
    P({ id: "c", month: 1, p: 300, v: { ...newV(), paint: 120, scaffold: 30 } }),
  ];
  const c = computeData(projects, mf);
  it("月ごとのPQ・VQ・MQ・G", () => {
    expect(c.md[0]).toMatchObject({ pq: 300, vq: 150, mq: 150, q: 2, f: 100, g: 50 });
    expect(c.md[0].mRate).toBe(50);
    expect(c.md[1]).toMatchObject({ pq: 300, vq: 150, mq: 150, g: 50 });
    expect(c.md[2]).toMatchObject({ pq: 0, mq: 0, f: 100, g: -100 });
  });
  it("年間合計・f/m比率・損益分岐点", () => {
    expect(c.totalPQ).toBe(600);
    expect(c.totalMQ).toBe(300);
    expect(c.totalF).toBe(1200);
    expect(c.totalG).toBe(-900);
    expect(c.totalFMRatio).toBe(400);
    // 粗利率50% → 損益分岐点売上高 = 1200 ÷ 0.5
    expect(c.bepSales).toBe(2400);
    // 累計MQ 300 は 累計F 1200 に届かない
    expect(c.bepMonth).toBeNull();
    // 固定費が12月・1月だけ（年間200）なら、累計MQ300 になる1月に回収
    const c2 = computeData(projects, { 0: mf[0], 1: mf[1] });
    expect(c2.bepMonth).toBe(1);
    expect(c.pipe["契約済"]).toBe(3);
  });
  it("前期実績の作成", () => {
    expect(toPrev(c)).toMatchObject({ pq: 600, mq: 300, f: 1200, q: 3, avgP: 200 });
  });
  it("AIのひとこと（目標の残り）", () => {
    const h = hintsOverall(c, { pq: 1200, mq: 600, g: 100, q: 6, avgP: 200, mRate: 50 }, { pq: 500, vq: 0, mq: 0, f: 0, g: 0, q: 0, avgP: 0 }, 1);
    expect(h[0].s).toContain("あと600万");
    expect(h.some((x) => x.s.includes("前期比+20.0%"))).toBe(true);
  });
});

describe("エリア判定とシェア率", () => {
  it("住所から市町村", () => {
    expect(areaFromAddress("山梨県富士吉田市サンプル町1-2-3")).toBe("fujiyoshida");
    expect(areaFromAddress("〒401-0301 山梨県南都留郡富士河口湖町サンプル456")).toBe("fujikawaguchiko");
    expect(areaFromAddress("山梨県南都留郡山中湖村サンプル")).toBe("yamanakako");
    expect(areaFromAddress("山梨県山梨市サンプル")).toBe("yamanashi");
    expect(areaFromAddress("山梨県甲府市サンプル")).toBe("kofu");
    expect(areaFromAddress("静岡県サンプル市")).toBeUndefined();
  });
  it("完工済み・見込み・契約", () => {
    const st = shareStats(
      [
        P({ id: "1", area: "tsuru", status: "完了", contractDate: "2026-12" }),
        P({ id: "2", area: "tsuru", status: "契約済", contractDate: "2026-10" }),
        P({ id: "3", area: "tsuru", fy: 2026, status: "完了", contractDate: "2026-05" }),
      ],
      2027,
    );
    expect(st.get("tsuru")).toEqual({ done: 1, forecast: 2, contract: 1 });
  });
});

describe("販促計画 → 固定費F3", () => {
  it("広告費だけ反映し、イベントは入れない", () => {
    const mf: Record<number, ReturnType<typeof defaultFixedCosts>> = { 0: defaultFixedCosts() };
    mf[0].f3.system = 3;
    const monthly: Record<number, ReturnType<typeof defaultPromoItem>> = {};
    monthly[0] = { ...defaultPromoItem(), adWeb: 10, adFlyer: 5, event: 50, other: 1 };
    const next = applyPromoToF3(mf, { monthly, annualTarget: 0 });
    expect(next[0].f3).toMatchObject({ adWeb: 10, adFlyer: 5, other: 1, system: 3 });
    expect(totalF(next[0])).toBe(19);
    expect(totalF(next[5])).toBe(0);
  });
  it("新しい期は前の期の固定費・目標を引き継ぐ", () => {
    const a = newBook(2026);
    a.mf[3].f2.rent = 20;
    a.targets.pq = 5000;
    a.prev.pq = 4000;
    const b = newBook(2027, a);
    expect(b.mf[3].f2.rent).toBe(20);
    expect(b.targets.pq).toBe(5000);
    expect(b.prev2.pq).toBe(4000);
    expect(b.id).toBe("fy-2027");
  });
});

describe("工事種別", () => {
  const line = (category: EstimateLine["category"], name: string) => ({ category, name, spec: [] as string[] });
  it("見積の内容から判定", () => {
    expect(workTypeOf({ name: "", lines: [line("外壁工事", "外壁塗装"), line("屋根工事", "屋根塗装")] })).toBe("外壁・屋根塗装");
    expect(workTypeOf({ name: "", lines: [line("外壁工事", "外壁 上塗り")] })).toBe("外壁塗装");
    expect(workTypeOf({ name: "", lines: [line("カバー工事", "屋根カバー工法")] })).toBe("屋根カバー工法");
    expect(workTypeOf({ name: "", lines: [line("防水工事", "ベランダ防水")] })).toBe("防水工事");
    expect(workTypeOf(undefined, "外壁・屋根塗装工事")).toBe("外壁・屋根塗装");
  });
  it("外装以外の工事", () => {
    expect(workTypeOf(undefined, "架空様邸 エコキュート交換工事")).toBe("エコキュート・給湯器");
    expect(workTypeOf(undefined, "架空様邸 ユニットバス交換")).toBe("水回り・内装");
    expect(workTypeOf(undefined, "架空様邸 カーポート設置")).toBe("外構工事");
    expect(workTypeOf({ name: "", lines: [line("諸経費", "分電盤 交換")] })).toBe("給湯器・電気設備");
    expect(workTypeOf({ name: "", lines: [line("付帯塗装工事", "雨樋塗装")] })).toBe("付帯・部分工事");
    expect(workTypeOf({ name: "", lines: [line("カバー工事", "外壁カバー工法")] })).toBe("外壁カバー工法");
  });
  it("変動ロイヤリティは外装の工事だけ税抜売上の1.2%", () => {
    expect(royaltyOf(150, "外壁・屋根塗装", 1.2)).toBe(1.8);
    expect(royaltyOf(200, "屋根カバー工法", 1.2)).toBe(2.4);
    expect(royaltyOf(40, "防水工事", 1.2)).toBe(0.5);
    expect(royaltyOf(60, "給湯器・電気設備", 1.2)).toBe(0);
    expect(royaltyOf(120, "水回り・内装", 1.2)).toBe(0);
    expect(royaltyOf(80, "外構工事", 1.2)).toBe(0);
    expect(royaltyOf(80, undefined, 1.2)).toBe(0);
  });
  it("発注書の工種 → V の区分", () => {
    expect(vKeyOfOrder({ trades: ["足場"] })).toBe("scaffold");
    expect(vKeyOfOrder({ trades: ["塗装", "シーリング"] })).toBe("paint");
    expect(vKeyOfOrder({ trades: ["板金・屋根"] })).toBe("paint");
    expect(vKeyOfOrder({ trades: ["板金・屋根"] }, true)).toBe("sub");
  });
});

describe("契約からの自動計上", () => {
  const cs: Case = { id: "cs", storeId: "st", customerId: "cu", propertyId: "pr", title: "架空 様邸", status: "契約", salesUserId: "u", createdAt: T, updatedAt: T };
  const prop: Property = { id: "pr", customerId: "cu", name: "", address: "山梨県都留市サンプル1-1", buildingType: "戸建", structure: "木造", quantities: {}, drawingMediaIds: [], createdAt: T, updatedAt: T };
  const est: Estimate = {
    id: "es",
    caseId: "cs",
    number: "1",
    revision: 1,
    title: "",
    status: "承認済",
    workType: "",
    issueDate: "2026-12-01",
    validUntil: "2027-01-01",
    parseNotes: [],
    createdBy: "u",
    createdAt: T,
    updatedAt: T,
    plans: [{ id: "pl", name: "標準", color: "", discount: { mode: "none", amount: 0, unit: 1 }, warranty: [], lines: [{ id: "l1", category: "外壁工事", name: "外壁塗装", spec: [], qty: 100, unit: "㎡", unitPrice: 3000, costUnitPrice: null, origin: "外部取込", confirmed: true }] }],
  };
  const ct: Contract = {
    id: "ct",
    caseId: "cs",
    estimateId: "es",
    planId: "pl",
    number: "C-1",
    status: "締結済",
    planName: "標準",
    contractDate: "2026-12-10",
    endDate: "2027-02-20",
    subtotal: 1_500_000,
    tax: 150_000,
    total: 1_650_000,
    cost: 700_000,
    payments: [],
    colors: [],
    specialNote: "",
    createdBy: "u",
    createdAt: T,
    updatedAt: T,
  };
  const order = (id: string, trades: SubOrder["trades"], amount: number, status: SubOrder["status"] = "発注済"): SubOrder => ({
    id,
    caseId: "cs",
    contractId: "ct",
    number: id,
    status,
    subcontractorName: "架空業者",
    trades,
    issueDate: "2026-12-12",
    workName: "",
    siteAddress: "",
    paymentTerms: "",
    lines: [{ id: id + "l", name: "一式", qty: 1, unit: "式", unitPrice: amount, basis: "" }],
    notes: [],
    createdBy: "u",
    createdAt: T,
    updatedAt: T,
  });
  const ctx = (o: Partial<LinkContext> = {}): LinkContext => ({
    cases: [cs],
    contracts: [ct],
    estimates: [est],
    subOrders: [],
    properties: [prop],
    customers: [{ id: "cu", name: "架空 太郎" }],
    paints: [],
    settings: DEFAULT_SETTINGS,
    ...o,
  });
  let k = 0;
  const id = () => `mq${++k}`;
  const rules = { ...DEFAULT_RULES };

  it("締結済の契約が自動で入る（見積原価で仮計上）", () => {
    const r = syncProjects([], ctx(), () => rules, T, id);
    expect(r.added).toBe(1);
    const p = r.projects[0];
    expect(p).toMatchObject({ fy: 2027, month: 2, p: 150, status: "契約済", area: "tsuru", contractDate: "2026-12", workType: "外壁塗装", contractId: "ct", provisional: true });
    expect(p.name).toBe("架空 太郎様邸 外壁塗装");
    expect(p.v).toMatchObject({ paint: 70, sub: 0, fixRoy: 0, varRoy: 1.8 });
    expect(p.autoRev).toBe(AUTO_REV);
    // 2回目は何も変わらない
    const r2 = syncProjects(r.projects, ctx(), () => rules, T, id);
    expect(r2.projects).toBe(r.projects);
  });

  it("発注書ができると外注費に置き換わり、取消の発注書は数えない", () => {
    const first = syncProjects([], ctx(), () => rules, T, id).projects;
    const subOrders = [order("o1", ["足場"], 180_000), order("o2", ["塗装", "シーリング"], 420_000), order("o3", ["雨樋"], 50_000), order("o4", ["塗装"], 999_000, "取消")];
    const r = syncProjects(first, ctx({ subOrders }), () => rules, T, id);
    expect(r.updated).toBe(1);
    const p = r.projects[0];
    expect(p.provisional).toBeUndefined();
    expect(p.v).toMatchObject({ scaffold: 18, paint: 47, sub: 0 });
  });

  it("発注書は作った時点ですぐ数える（取消・金額なしの下書きは数えない）", () => {
    const r = syncProjects([], ctx({ subOrders: [order("o1", ["塗装"], 420_000, "案")] }), () => rules, T, id);
    expect(r.projects[0]).toMatchObject({ provisional: false });
    expect(r.projects[0].v.paint).toBe(42);
    const r2 = syncProjects([], ctx({ subOrders: [order("o1", ["塗装"], 420_000, "取消"), order("o2", ["塗装"], 0, "案")] }), () => rules, T, id);
    expect(r2.projects[0]).toMatchObject({ provisional: true });
    expect(r2.projects[0].v.paint).toBe(70);
  });

  it("塗料代：見積に原価が無い塗料の行も、塗料マスター・AP ONLINE から必ず入れる", () => {
    const L = (o: Partial<EstimateLine>): EstimateLine => ({ id: o.name ?? "x", category: "外壁工事", name: "", spec: [], qty: 1, unit: "式", unitPrice: 1000, costUnitPrice: null, origin: "外部取込", confirmed: true, ...o }) as EstimateLine;
    const lines = [
      L({ id: "w", name: "外壁塗装 施工費", qty: 100, unit: "㎡", unitPrice: 3000, costUnitPrice: 1500 }),
      // 塗料マスターにある（仕入値は0）が、見積の行に原価が入っている
      L({ id: "p1", name: "架空塗料A 15kg", qty: 2, unit: "缶", unitPrice: 40000, costUnitPrice: 20000, paintId: "pa" }),
      // 原価が空。AP ONLINE の価格表から
      L({ id: "p2", name: "アステックペイント 架空シリコン 15kg", qty: 3, unit: "缶", unitPrice: 30000, costUnitPrice: null }),
    ];
    const est2 = { ...est, plans: [{ ...est.plans[0], lines }] } as Estimate;
    const paints = [{ id: "pa", maker: "架空", name: "架空塗料A", canKg: 15, coverageMin: 0.1, lossRate: 0, costPerCan: 0 }] as unknown as LinkContext["paints"];
    const apRows: LinkContext["apRows"] = [["架空シリコン", "外壁", "15kg", "", 12000]];
    const r = syncProjects([], ctx({ estimates: [est2], paints, apRows, subOrders: [order("o1", ["塗装"], 200_000)] }), () => rules, T, id);
    const v = r.projects[0].v;
    expect(v.material).toBe(7.6); // 4万 ＋ 3缶×1.2万
    expect(v.paint).toBe(20); // 発注書の金額（塗料代は消えない）
  });

  it("いえかるてがあれば「その他」に0.65、足場は㎡×550円、ポータルは手数料8%", () => {
    const lines = [
      { id: "a", category: "仮設工事", name: "足場", spec: [], qty: 200, unit: "㎡", unitPrice: 800, costUnitPrice: 550, origin: "外部取込", confirmed: true },
      { id: "b", category: "諸経費", name: "諸経費", spec: ["いえかるて発行費"], qty: 1, unit: "式", unitPrice: 50000, costUnitPrice: 0, origin: "外部取込", confirmed: true },
      { id: "c", category: "外壁工事", name: "外壁塗装", spec: [], qty: 100, unit: "㎡", unitPrice: 3000, costUnitPrice: 1500, origin: "外部取込", confirmed: true },
    ];
    const est2 = { ...est, plans: [{ ...est.plans[0], lines }] } as Estimate;
    const r = syncProjects([], ctx({ estimates: [est2], cases: [{ ...cs, source: "ポータルサイト" }] }), () => rules, T, id);
    const v = r.projects[0].v;
    expect(v.other).toBe(0.65);
    expect(v.scaffold).toBe(11);
    expect(v.paint).toBe(15);
    expect(v.fee).toBe(12);
  });

  it("前のきまりで入っていた案件は、前の計算のまま（数字を変えない）", () => {
    const old = { ...syncProjects([], ctx(), () => rules, T, id).projects[0] };
    delete old.autoRev;
    old.v = { ...old.v, paint: 0, sub: 70 };
    const r = syncProjects([old], ctx({ cases: [{ ...cs, source: "ポータルサイト" }] }), () => rules, T, id);
    expect(r.projects[0].v).toMatchObject({ sub: 70, paint: 0, fee: 0 });
  });

  it("手で直した項目は自動更新で上書きしない", () => {
    const first = syncProjects([], ctx(), () => rules, T, id).projects;
    const edited = editProject(first[0], { p: 160, area: "otsuki", v: { other: 4 } }, T);
    expect(edited.manual).toMatchObject({ p: true, area: true, other: true });
    const r = syncProjects([edited], ctx({ cases: [{ ...cs, status: "完工" }] }), () => rules, T, id);
    expect(r.projects[0]).toMatchObject({ p: 160, area: "otsuki", status: "完了" });
    expect(r.projects[0].v.other).toBe(4);
    // 売価を160に直したので、ロイヤリティも 160 × 1.2%
    expect(r.projects[0].v.varRoy).toBe(1.9);
  });

  it("工事種別を外装以外に直すとロイヤリティは0", () => {
    const first = syncProjects([], ctx(), () => rules, T, id).projects;
    const edited = editProject(first[0], { workType: "給湯器・電気設備" }, T);
    const r = syncProjects([edited], ctx(), () => rules, T, id);
    expect(r.projects[0].v.varRoy).toBe(0);
  });

  it("エコキュートの契約はロイヤリティなし", () => {
    const c2 = { ...ct, id: "ct2", caseId: "cs2", estimateId: "none" };
    const r = syncProjects([], ctx({ cases: [cs, { ...cs, id: "cs2", title: "架空 様邸 エコキュート交換" }], contracts: [c2] }), () => rules, T, id);
    expect(r.projects[0]).toMatchObject({ workType: "エコキュート・給湯器" });
    expect(r.projects[0].v.varRoy).toBe(0);
  });

  it("契約が取消になったら外す（手で直していなければ）", () => {
    const first = syncProjects([], ctx(), () => rules, T, id).projects;
    const r = syncProjects(first, ctx({ contracts: [{ ...ct, status: "取消" }] }), () => rules, T, id);
    expect(r.removed).toBe(1);
    expect(r.projects).toHaveLength(0);
  });
});

describe("手入力（まとめて貼り付け）", () => {
  const rules = { ...DEFAULT_RULES };
  it("見出し付きのExcel貼り付けを読み、ロイヤリティは外装だけ自動", () => {
    const text = "計上月\t案件名\t売上\t足場代\t材料代\t工事種別\tエリア\n2027-03\t架空 A様邸\t180\t18\t22\t外壁・屋根塗装\t富士吉田市\n4月\t架空 B様邸 給湯器\t550,000\t\t\t給湯器・電気設備\t山梨県都留市サンプル1";
    const { rows, errors } = parseMqBulk(text, 2027, rules);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ fy: 2027, month: 3, name: "架空 A様邸", p: 180, workType: "外壁・屋根塗装", area: "fujiyoshida", status: "完了" });
    expect(rows[0].v).toMatchObject({ scaffold: 18, material: 22, varRoy: 2.2 });
    expect(rows[1]).toMatchObject({ month: 4, p: 55, area: "tsuru" });
    expect(rows[1].v.varRoy).toBe(0);
  });
  it("見出しが無ければ決まった並び、読めない行はエラー", () => {
    const { rows, errors } = parseMqBulk("2026-12\t架空 C様邸\t100\n\t名前なし\t10\nあ\t架空 D\t10", 2027, rules);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fy: 2027, month: 0, p: 100 });
    expect(errors).toHaveLength(2);
  });
});
