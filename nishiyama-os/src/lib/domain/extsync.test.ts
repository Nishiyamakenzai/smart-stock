import { describe, expect, it } from "vitest";
import { enc, linkBases, merge3, nosMqFlat, planBook, planMq, planTrack, extAndonFlat, sameName } from "./extsync";
import { newV, type MqProject } from "./mq";
import type { AndonTrack } from "./andon";
import type { Case } from "./types";

describe("merge3", () => {
  it("あちらだけ変わった→写す／こちらだけ→書く／両方→あちら", () => {
    const r = merge3({ a: 1, b: 3, c: 3 }, { a: 9, b: 2, c: 5 }, { a: 1, b: 2, c: 4 });
    expect(r.pull).toEqual({ a: 9, c: 5 });
    expect(r.push).toEqual({ b: 3 });
    expect(r.conflicts).toEqual(["c"]);
    expect(r.base).toEqual({ a: 9, b: 3, c: 5 });
  });
  it("base が無いときは、こちらの内容をあちらへ", () => {
    expect(merge3({ a: 1 }, { a: 2 }, null).push).toEqual({ a: 1 });
  });
  it("写せない値は動かさず base もそのまま（行ったり来たりしない）", () => {
    const r = merge3({ s: "チラシ" }, { s: "折込" }, { s: "チラシ" }, { canPull: () => false });
    expect(r.pull).toEqual({});
    expect(r.push).toEqual({});
    expect(r.base).toEqual({ s: "チラシ" });
  });
});

const now = "2026-12-18T10:00:00.000Z";
const proj = (id: string, extra: Partial<MqProject> = {}): MqProject => ({ id, fy: 2027, name: "架空A様邸", month: 2, p: 100, v: { ...newV(), paint: 10 }, status: "完了", createdAt: now, updatedAt: now, ...extra });
const ext = (id: number, extra: Record<string, unknown> = {}) => ({ id, name: "架空A様邸", month: 2, p: 100, v: { paint: 10 }, status: "完了", ...extra });
const wt = () => undefined;

describe("planMq", () => {
  it("COATEXで金額が変わった → こちらに写す", () => {
    const p = proj("a");
    p.ext = { id: 1, base: enc(nosMqFlat(p, 2027)) };
    const r = planMq({ fy: 2027, nos: [p], ext: [ext(1, { p: 130 })], ignore: [], now, workType: wt });
    expect(r.put[0].p).toBe(130);
    expect(r.ops).toEqual([]);
  });
  it("こちらで月が変わった → COATEXへ書く。新しい案件はCOATEXに作る", () => {
    const p = proj("a", { month: 5 });
    p.ext = { id: 1, base: enc(nosMqFlat(proj("a"), 2027)) };
    const r = planMq({ fy: 2027, nos: [p, proj("b", { name: "架空B様邸" })], ext: [ext(1)], ignore: [], now, workType: wt });
    expect(r.ops).toHaveLength(2);
    expect(r.ops[0]).toMatchObject({ op: "upsert", id: 1, project: { month: 5 } });
    expect(r.ops[1]).toMatchObject({ op: "upsert", nosId: "b" });
    expect(r.after.b.pushed).toBe(true);
  });
  it("COATEXにだけある案件は取り込み、以前の取り込み分はつなぐ。無視したものは取り込まない", () => {
    const old = proj("coatex-2027-2", { p: 50 });
    const r = planMq({ fy: 2027, nos: [old], ext: [ext(2, { p: 60 }), ext(3, { name: "架空C様邸", nextYear: true }), ext(4)], ignore: [4], now, workType: wt });
    expect(r.put.map((x) => [x.id, x.p, x.fy, x.ext?.id])).toEqual([
      ["coatex-2027-2", 60, 2027, 2],
      ["coatex-2027-3", 100, 2028, 3],
    ]);
  });
  it("COATEXで消えた：書いた直後なら書き直す、そうでなければこちらも消す", () => {
    const a = proj("a");
    a.ext = { id: 1, base: enc(nosMqFlat(a, 2027)), pushedAt: "2026-12-18T09:59:00.000Z" };
    const b = proj("b");
    b.ext = { id: 2, base: enc(nosMqFlat(b, 2027)) };
    const r = planMq({ fy: 2027, nos: [a, b], ext: [], ignore: [], now, workType: wt });
    expect(r.ops[0]).toMatchObject({ op: "upsert", id: 1 });
    expect(r.del).toEqual(["b"]);
  });
});

describe("planBook", () => {
  it("初めては COATEX にそろえ、その後はこちらの変更を書く", () => {
    const first = planBook({ bs: { cash: 1, loan: 2 } }, { bs: { cash: 5, loan: 2 } }, undefined, ["bs"]);
    expect(first.pull.bs).toEqual({ cash: 5, loan: 2 });
    const next = planBook({ bs: { cash: 7, loan: 2 } }, { bs: { cash: 5, loan: 2 } }, first.base, ["bs"]);
    expect(next.push.bs).toEqual({ cash: 7, loan: 2 });
  });
});

describe("planTrack", () => {
  const c = { id: "c1", title: "架空D様邸", customerId: "cu", propertyId: "pr", status: "契約", inquiryDate: "2026-11-01", createdAt: now } as Case;
  const proc = (name: string, status: "未完了" | "完了") => ({ id: `p-${name}`, name, category: "x", sortOrder: 1, status, updatedAt: now });
  it("こちらで工程を完了 → ANDONへ complete、ANDONで状態が変わった → こちらへ", () => {
    const x = { id: "u1", name: "架空D様邸", customer_name: "架空 D", occurred_at: "2026-11-01", status: "施工中", processes: [{ id: "e1", name: "近隣挨拶", status: "未完了" }, { id: "e2", name: "足場手配", status: "完了", completed_at: now }] };
    const t = { id: "t", caseId: "c1", status: "成約", processes: [proc("近隣挨拶", "完了"), proc("足場手配", "未完了")], logs: [], createdAt: now, updatedAt: now } as unknown as AndonTrack;
    const nf = { ...extAndonFlat(x), status: "成約" };
    const tt = { ...t, ext: { id: "u1", base: enc(nf), procs: { 近隣挨拶: enc({ status: "未完了", due_date: null, note: null }), 足場手配: enc({ status: "未完了", due_date: null, note: null }) } } };
    const r = planTrack(tt, c, { id: "cu", name: "架空 D" } as never, undefined, x, { sources: new Set(), lostReasons: new Set() });
    expect(r.pull).toEqual({ status: "施工中" });
    expect(r.pushProcs).toEqual([{ processId: "e1", name: "近隣挨拶", action: "complete", reason: undefined }]);
    expect(r.pullProcs["足場手配"].status).toBe("完了");
  });
  it("ANDONで追加された工程はこちらにも足す・不要の理由だけ直してもこちらに写す（古い記録でも大丈夫）", () => {
    const x = { id: "u1", name: "架空D様邸", customer_name: "架空 D", occurred_at: "2026-11-01", status: "成約", processes: [
      { id: "e1", name: "近隣挨拶", status: "不要", skip_reason: "架空の理由（直した）", sort_order: 1 },
      { id: "e3", name: "架空の追加工程", status: "未完了", sort_order: 2, category: "施工" },
      { id: "e2", name: "足場手配", status: "未完了", sort_order: 3 },
    ] };
    const t = { id: "t", caseId: "c1", status: "成約", processes: [{ ...proc("近隣挨拶", "完了"), status: "不要", skipReason: "架空の理由" }, proc("足場手配", "未完了")], logs: [], createdAt: now, updatedAt: now } as unknown as AndonTrack;
    // 古い形の記録（理由の欄が無い）
    const tt = { ...t, ext: { id: "u1", base: enc(extAndonFlat(x)), procs: { 近隣挨拶: enc({ status: "不要", due_date: null, note: null }), 足場手配: enc({ status: "未完了", due_date: null, note: null }) } } };
    const r1 = planTrack(tt, c, { id: "cu", name: "架空 D" } as never, undefined, x, { sources: new Set(), lostReasons: new Set() });
    expect(r1.pushProcs).toEqual([]);
    expect(r1.pullProcs["近隣挨拶"]).toMatchObject({ status: "不要", skipReason: "架空の理由（直した）" });
    expect(r1.addProcs.map((a) => [a.name, a.after, a.category])).toEqual([["架空の追加工程", "近隣挨拶", "施工"]]);
    // 次からは理由の欄も覚えているので、ANDONで理由を直すとこちらに写る
    const t2 = { ...tt, ext: r1.ext };
    const x2 = { ...x, processes: x.processes.map((p) => (p.id === "e1" ? { ...p, skip_reason: "架空の理由（再度）" } : p)) };
    const r2 = planTrack(t2, c, { id: "cu", name: "架空 D" } as never, undefined, x2, { sources: new Set(), lostReasons: new Set() });
    expect(r2.pullProcs["近隣挨拶"]).toMatchObject({ status: "不要", skipReason: "架空の理由（再度）" });
    expect(r2.pushProcs).toEqual([]);
  });
  it("sameName", () => {
    expect(sameName("架空D様邸", "架空D 様")).toBe(true);
    expect(sameName("架空D様邸", "架空E様邸")).toBe(false);
    // 地名がついている・空白の違い
    expect(sameName("架空市　山下架空様邸", "山下 架空")).toBe(true);
    expect(sameName("架空市山下架空様邸", "山下架空様邸 外壁塗装")).toBe(true);
    expect(sameName("山梨県架空市 山下架空様", "山下架空")).toBe(true);
    expect(sameName("架空市　山下架空様邸", "山下架太様邸")).toBe(false);
    // 苗字が「町」で始まる人を地名と間違えない
    expect(sameName("町田架空様邸", "町田架空")).toBe(true);
    expect(sameName("町田架空様邸", "田架空")).toBe(false);
  });
  it("あとからつなぐときは、工程を進んでいる方にそろえる", () => {
    const n = { status: "進行中", name: "架空D様邸", address: "架空市1" };
    const e = { status: "進行中", name: "架空市 架空D様邸", address: null };
    const r = linkBases(n, e, { 商談: { status: "未完了", due_date: null, note: null }, 現地調査: { status: "完了", due_date: null, note: null } }, { 商談: { status: "完了", due_date: null, note: null }, 現地調査: { status: "未完了", due_date: null, note: null } });
    const m1 = merge3({ status: "未完了", due_date: null, note: null }, { status: "完了", due_date: null, note: null }, r.procs["商談"]);
    expect(m1.pull).toEqual({ status: "完了" }); // ANDONで済 → こちらへ
    const m2 = merge3({ status: "完了", due_date: null, note: null }, { status: "未完了", due_date: null, note: null }, r.procs["現地調査"]);
    expect(m2.push).toEqual({ status: "完了" }); // こちらで済 → ANDONへ
    const m3 = merge3(n, e, r.base);
    expect(m3.pull).toEqual({ name: "架空市 架空D様邸" }); // 名前はANDONにそろえる
    expect(m3.push).toEqual({ address: "架空市1" }); // ANDONが空の項目はこちらから入れる
  });
});
