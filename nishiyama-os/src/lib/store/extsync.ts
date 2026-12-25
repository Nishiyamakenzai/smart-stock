"use client";
/**
 * 既存システム（スマートストック・COATEX・ANDON）との双方向連携を動かす係。
 *
 * - 1分ごと・画面に戻ったとき・こちらでデータが変わったとき（数秒後）に、あちらの最新を読んで突き合わせる。
 *   あちらで変わった項目はこちらへ、こちらで変わった項目はあちらへ（計算は lib/domain/extsync.ts）。
 * - 在庫の入庫・出庫はその場でスマートストックへ書き込む。スマートストックの古い画面からの保存で
 *   消えてしまったときは、気づいた時点でもう一度書き込む（同じ取引は二重にならない）。
 * - あちらへ書くのは、管理者が「連携」画面で連携をオンにしたものだけ。
 */
import { useSyncExternalStore } from "react";
import { getState, subscribeState, update as rawUpdate, type AppState } from "./state";
import { isCloud, sessionReady } from "./cloud";
import { advanceCaseTo } from "./actions-andon";
import { deleteCase } from "./actions";
import { bookOf, canMq } from "./actions-mq";
import { localConn, onSnapshot, refreshSmartStock, saveSnapshot } from "./smartstock";
import { BOOK_KEYS, bookValue, coatexWorkType, type BookKey } from "../domain/mq-coatex";
import type { InvOp, MqOp } from "../domain/ext-apply";
import { caseStatusOfAndon, enc, flatten, extAndonFlat, linkBases, extMqFlat, extProcFlat, importFromAndon, nosAndonFlat, nosMqFlat, nosProcFlat, planBook, planMq, planTrack, sameName, type Flat, type ProcPush, type TrackPlan } from "../domain/extsync";
import { newTrack, type AndonStatus, type AndonTrack } from "../domain/andon";
import type { MqBook, MqProject } from "../domain/mq";
import type { SsSnapshot } from "../domain/stock";
import { nowIso, todayIso, uid } from "../util/id";

type Obj = Record<string, unknown>;
const ANDON_LOCAL = "nos-andon-local";
const COATEX_LOCAL = "nos-coatex-local";
const PENDING_KEY = "nos-inv-pending";
const NOTICE_KEY = "nos-link-notices";

export interface Notice {
  at: string;
  text: string;
  tone: "info" | "warn";
}
export interface LinkStatus {
  main: { connected: boolean; url?: string; expiresAt?: string } | null;
  coatex?: { connected: boolean; url?: string; expiresAt?: string; connectedAt?: string; connectedBy?: string } | null;
  andon: { connected: boolean; url?: string; expiresAt?: string; connectedAt?: string; connectedBy?: string } | null;
  running: boolean;
  lastRun?: string;
  error: string;
  notices: Notice[];
  /** 同じお客様の案件が2つ以上ある（こちら・ANDONのどちらか） */
  dups?: AndonDup[];
}
export interface AndonDupExt {
  id: string;
  name: string;
  status: string;
  done: number;
  total: number;
  createdAt?: string;
  /** つながっているこちらの案件 */
  caseId?: string;
}
export interface AndonDup {
  key: string;
  label: string;
  caseIds: string[];
  exts: AndonDupExt[];
}

function read<T>(k: string): T | null {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function write(k: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {}
}

/** 連携係自身の書き込み（これでは「こちらで変わった」として連携を走らせない） */
let selfWriting = false;
const update: typeof rawUpdate = (fn, audit) => {
  selfWriting = true;
  try {
    rawUpdate(fn, audit);
  } finally {
    selfWriting = false;
  }
};

let status: LinkStatus = { main: null, andon: null, running: false, error: "", notices: [] };
const listeners = new Set<() => void>();
const set = (p: Partial<LinkStatus>) => {
  status = { ...status, ...p };
  for (const l of listeners) l();
};
let booted = false;
function boot() {
  if (booted || typeof window === "undefined") return;
  booted = true;
  status = { ...status, notices: read<Notice[]>(NOTICE_KEY) ?? [] };
}
export function notify(text: string, tone: Notice["tone"] = "info") {
  boot();
  // 同じお知らせが続くときは、1時間に1回だけ
  const same = status.notices.find((n) => n.text === text);
  if (same && Date.now() - Date.parse(same.at) < 3_600_000) return;
  const notices = [{ at: nowIso(), text, tone }, ...status.notices].slice(0, 40);
  write(NOTICE_KEY, notices);
  set({ notices });
}
export function clearNotices() {
  write(NOTICE_KEY, []);
  set({ notices: [] });
}

/** サーバーの連携の入口へ送る（端末だけのモードでは接続情報を一緒に送る） */
export async function linkPost<T = Obj>(body: Obj): Promise<T> {
  await sessionReady();
  const main = localConn();
  const andon = isCloud() ? null : read<{ token: string; url?: string }>(ANDON_LOCAL);
  const coatex = isCloud() ? null : read<{ token: string; url: string }>(COATEX_LOCAL);
  const conn = main || andon || coatex ? { url: main?.url ?? "", token: main?.token ?? "", andonToken: andon?.token, andonUrl: andon?.url, coatexUrl: coatex?.url, coatexToken: coatex?.token } : undefined;
  const r = await fetch("/api/link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, ...(conn ? { conn } : {}) }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? `連携に失敗しました（${r.status}）`), { status: r.status });
  return j as T;
}

export async function loadLinkStatus() {
  boot();
  try {
    const j = await linkPost<{ main: LinkStatus["main"]; coatex: LinkStatus["coatex"]; andon: LinkStatus["andon"] }>({ action: "status" });
    set({ main: j.main, coatex: j.coatex, andon: j.andon, error: "" });
  } catch (e) {
    if ((e as { status?: number }).status === 409) set({ main: { connected: false }, andon: { connected: false } });
    else set({ error: e instanceof Error ? e.message : String(e) });
  }
}

export async function connectAndon(url: string, id: string, pw: string) {
  const j = await linkPost<{ andon: LinkStatus["andon"]; token?: string; count: number }>({ action: "andonConnect", url, id, pw });
  if (j.token) write(ANDON_LOCAL, { token: j.token, url: j.andon?.url ?? url });
  set({ andon: j.andon });
  return j.count;
}
export async function connectCoatex(url: string, id: string, pw: string) {
  const j = await linkPost<{ coatex: LinkStatus["coatex"]; token?: string; count: number }>({ action: "coatexConnect", url, id, pw });
  if (j.token) write(COATEX_LOCAL, { token: j.token, url: j.coatex?.url ?? url });
  set({ coatex: j.coatex });
  return j.count;
}
export async function disconnectCoatex() {
  await linkPost({ action: "coatexDisconnect" }).catch(() => {});
  write(COATEX_LOCAL, null);
  set({ coatex: { connected: false } });
}
export async function disconnectAndon() {
  await linkPost({ action: "andonDisconnect" }).catch(() => {});
  write(ANDON_LOCAL, null);
  set({ andon: { connected: false } });
}

// ───────── 在庫 ─────────

interface Pending {
  op: Extract<InvOp, { op: "move" }>;
  at: string;
  retried?: boolean;
}

/** 入庫・出庫をスマートストックへ書き込む */
export async function stockMove(itemId: string, type: "in" | "out", amount: number, reason: string, date = todayIso()) {
  const op: Pending["op"] = { op: "move", txId: `nos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, itemId, type, amount, reason, date };
  const j = await linkPost<{ results: { status: string; why?: string }[]; data: SsSnapshot; fetchedAt: string }>({ action: "inv.apply", ops: [op] });
  if (j.results[0]?.status !== "applied") throw new Error(j.results[0]?.why ?? "書き込めませんでした");
  const pend = (read<Pending[]>(PENDING_KEY) ?? []).filter((p) => Date.now() - Date.parse(p.at) < 86_400_000);
  write(PENDING_KEY, [...pend, { op, at: nowIso() }]);
  saveSnapshot(j.data, j.fetchedAt);
}
/** 品目の追加・変更・削除をスマートストックへ書き込む */
export async function stockItemOps(ops: Exclude<InvOp, { op: "move" }>[]) {
  const j = await linkPost<{ results: { status: string; why?: string }[]; data: SsSnapshot; fetchedAt: string }>({ action: "inv.apply", ops });
  saveSnapshot(j.data, j.fetchedAt);
  const bad = j.results.find((r) => r.status !== "applied");
  if (bad) throw new Error(bad.why ?? "書き込めませんでした");
}

/** 読み直した在庫に、こちらから書いた入出庫が残っているか確かめる */
async function verifyInventory(snap: SsSnapshot) {
  const pend = (read<Pending[]>(PENDING_KEY) ?? []).filter((p) => Date.now() - Date.parse(p.at) < 86_400_000);
  const lost = pend.filter((p) => !p.retried && !snap.transactions.some((t) => t.id === p.op.txId) && snap.items.some((i) => i.id === p.op.itemId) && Date.parse(snap.fetchedAt) - Date.parse(p.at) > 5_000);
  if (!lost.length) return write(PENDING_KEY, pend);
  for (const p of lost) p.retried = true;
  write(PENDING_KEY, pend);
  try {
    const j = await linkPost<{ data: SsSnapshot; fetchedAt: string }>({ action: "inv.apply", ops: lost.map((p) => p.op) });
    saveSnapshot(j.data, j.fetchedAt);
    notify(`スマートストックの古い画面からの保存で、こちらの入出庫${lost.length}件が消えていたため、もう一度書き込みました`, "warn");
  } catch {}
}

// ───────── COATEX（MQ） ─────────

const BOOK_LIST = Object.keys(BOOK_KEYS) as BookKey[];
function bookVals(src: (k: BookKey) => unknown, book: MqBook) {
  return Object.fromEntries(BOOK_LIST.map((k) => [k, bookValue(k, src(k), book.targets)]));
}

async function syncMq(s: AppState) {
  const link = s.settings.extLink?.mq;
  if (!link?.on || !canMq()) return;
  const { data } = await linkPost<{ data: Obj }>({ action: "mq.get" });
  const now = nowIso();
  const plan = planMq({ fy: link.fy, nos: s.mqProjects, ext: (data["mq-projects"] as unknown[]) ?? [], ignore: link.ignore ?? [], now, workType: coatexWorkType });
  const book = bookOf(s, link.fy);
  const bp = planBook(bookVals((k) => book[k], book), bookVals((k) => data[BOOK_KEYS[k]], book), book.ext, BOOK_LIST);
  const hasBookPush = Object.keys(bp.push).length > 0;
  const prevExt = new Map(s.mqProjects.map((p) => [p.id, p.ext]));
  const changes = plan.put.length || plan.del.length || Object.keys(bp.pull).length || (!hasBookPush && JSON.stringify(bp.base) !== JSON.stringify(book.ext ?? {})) || Object.values(plan.after).some((a) => !a.pushed);
  if (changes) {
    update((d) => {
      for (const p of plan.put) {
        // あちらへの書き込みが済むまでは、つながりの base を古いままにしておく
        const q = plan.after[p.id]?.pushed ? { ...p, ext: prevExt.get(p.id) ?? p.ext } : p;
        const i = d.mqProjects.findIndex((x) => x.id === p.id);
        if (i >= 0) d.mqProjects[i] = q;
        else d.mqProjects.push(q);
      }
      d.mqProjects = d.mqProjects.filter((p) => !plan.del.includes(p.id));
      for (const [id, a] of Object.entries(plan.after)) {
        if (a.pushed || a.id == null) continue;
        const p = d.mqProjects.find((x) => x.id === id);
        if (p) p.ext = { id: a.id, base: a.base, pushedAt: p.ext?.pushedAt };
      }
      if (Object.keys(bp.pull).length || !hasBookPush) {
        let b = d.mqBooks.find((x) => x.fy === link.fy);
        if (!b) d.mqBooks.push((b = structuredClone(book)));
        for (const [k, v] of Object.entries(bp.pull)) (b as unknown as Obj)[k] = v;
        if (!hasBookPush) b.ext = bp.base;
        b.updatedAt = now;
      }
    });
  }
  if (!plan.ops.length && !hasBookPush) return;
  const keys = Object.fromEntries(Object.entries(bp.push).map(([k, v]) => [BOOK_KEYS[k as BookKey], v]));
  wrote = true;
  const res = await linkPost<{ ids: Record<string, number> }>({ action: "mq.apply", ops: plan.ops satisfies MqOp[], keys });
  update((d) => {
    for (const [id, a] of Object.entries(plan.after)) {
      if (!a.pushed) continue;
      const p = d.mqProjects.find((x) => x.id === id);
      const extId = a.id ?? res.ids[id];
      if (p && extId != null) p.ext = { id: extId, base: a.base, pushedAt: now };
    }
    if (hasBookPush) {
      let b = d.mqBooks.find((x) => x.fy === link.fy);
      if (!b) d.mqBooks.push((b = structuredClone(book)));
      b.ext = bp.base;
    }
  });
  const n = plan.ops.length + Object.keys(keys).length;
  if (n) notify(`旧COATEXへ${plan.ops.length ? `案件${plan.ops.length}件` : ""}${plan.ops.length && Object.keys(keys).length ? "と" : ""}${Object.keys(keys).length ? `固定費・目標など${Object.keys(keys).length}項目` : ""}を書き込みました`);
  for (const t of plan.notices) notify(t, "warn");
}

/** こちらで消した案件を、COATEXからも消す（消す操作のときに呼ぶ） */
export async function deleteMqExt(p: MqProject) {
  const s = getState();
  if (!s.settings.extLink?.mq?.on || !p.ext?.id) return;
  try {
    await linkPost({ action: "mq.apply", ops: [{ op: "delete", id: p.ext.id }] });
    notify(`「${p.name}」を旧COATEXからも削除しました`);
  } catch (e) {
    notify(`「${p.name}」を旧COATEXから削除できませんでした（${e instanceof Error ? e.message : e}）。旧COATEXで消してください`, "warn");
  }
}

// ───────── ANDON ─────────

interface AndonData {
  projects: Obj[];
  sources: Obj[];
  lostReasons: Obj[];
  members?: { id: string; name: string }[];
}
const names = (rows: Obj[]) => new Set(rows.map((r) => String(r.name)));

function createFields(f: Flat, lk: { sources: Set<string>; lostReasons: Set<string> }) {
  const out: Obj = {};
  for (const [k, v] of Object.entries(f)) {
    if (v === null || v === "") continue;
    if (k === "source" && !lk.sources.has(String(v))) continue;
    if (k === "lost_reason" && !lk.lostReasons.has(String(v))) continue;
    out[k] = v;
  }
  return out;
}

/** ANDONの案件から、こちらに案件を作る（IDはANDONのIDから決まるので、別の端末と二重にならない） */
function importAndon(d: AppState, x: Obj, now: string) {
  const id = String(x.id);
  const caseId = `cs-ax-${id}`;
  if (d.cases.some((c) => c.id === caseId)) return null;
  const v = importFromAndon(x);
  const me = d.users.find((u) => u.id === d.currentUserId) ?? d.users[0];
  const customerId = `cu-ax-${id}`;
  const propertyId = `pr-ax-${id}`;
  d.customers.unshift({ id: customerId, storeId: me.storeId, name: v.customerName, address: v.address, createdAt: now, updatedAt: now });
  d.properties.unshift({ id: propertyId, customerId, name: `${v.customerName} 様邸`, address: v.address, buildingType: "戸建", structure: "", quantities: {}, drawingMediaIds: [], createdAt: now, updatedAt: now });
  const st = caseStatusOfAndon(v.flat.status as AndonStatus);
  // 発生日はANDONの発生日。無ければ空（取り込んだ日を発生日にしない）
  d.cases.unshift({ id: caseId, storeId: me.storeId, customerId, propertyId, title: v.title, status: st ?? "問合せ", salesUserId: me.id, inquiryDate: v.inquiryDate ?? undefined, source: v.source, createdAt: now, updatedAt: now });
  const t = newTrack(caseId, d.andonConfig, now);
  const tr: AndonTrack = { ...t, status: v.flat.status as AndonStatus };
  applyTrackPull(d, tr, d.cases[0], v.flat, now);
  const procs: Record<string, string> = {};
  const extProcs = new Map<string, Obj>((Array.isArray(x.processes) ? x.processes : []).map((p: Obj) => [String(p.name), p]));
  for (const p of tr.processes) {
    const e = extProcs.get(p.name);
    if (!e) continue;
    const f = extProcFlat(e);
    Object.assign(p, { status: f.status, completedAt: (e.completed_at as string) ?? undefined, dueDate: f.due_date ?? undefined, note: f.note ?? undefined, skipReason: (e.skip_reason as string) ?? undefined, problemNote: (e.problem_note as string) ?? undefined, updatedAt: now });
    procs[p.name] = enc(nosProcFlat(p));
  }
  // こちらのひな形に無い工程（ANDONで足したもの）も取り込む
  const mine = new Set(tr.processes.map((p) => p.name));
  let prev: string | null = null;
  const adds: Parameters<typeof addProcsFromAndon>[1] = [];
  for (const e of [...extProcs.values()].sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))) {
    const name = String(e.name);
    if (!mine.has(name)) {
      const f = extProcFlat(e);
      const sv = (v: unknown) => (v == null || v === "" ? undefined : String(v));
      adds.push({ name, category: sv(e.category) ?? "ANDON", after: prev, status: f.status as AndonTrack["processes"][number]["status"], completedAt: sv(e.completed_at), dueDate: sv(f.due_date), note: sv(f.note), skipReason: sv(e.skip_reason), problemNote: sv(e.problem_note) });
      procs[name] = enc(f);
    }
    prev = name;
  }
  addProcsFromAndon(tr, adds, now);
  tr.logs.unshift({ id: uid("lg"), at: now, detail: "ANDONで登録された案件を取り込み", by: "system" });
  tr.ext = { id, base: enc(nosAndonFlat(tr, d.cases[0], d.customers[0], d.properties[0])), procs };
  if (typeof x.created_at === "string") tr.extCreatedAt = x.created_at;
  d.andonTracks.push(tr);
  return v.title;
}

/** 案件の項目をこちらに写す */
function applyTrackPull(d: AppState, t: AndonTrack, c: AppState["cases"][number], pull: Flat, now: string) {
  const s = (v: unknown) => (v == null ? undefined : String(v));
  for (const [k, v] of Object.entries(pull)) {
    if (k === "name" && v) c.title = String(v);
    else if (k === "occurred_at") c.inquiryDate = s(v);
    else if (k === "source") c.source = v as never;
    else if (k === "customer_name" && v) {
      const cu = d.customers.find((x) => x.id === c.customerId);
      if (cu) Object.assign(cu, { name: String(v), updatedAt: now });
    } else if (k === "address" && v) {
      const pr = d.properties.find((x) => x.id === c.propertyId);
      if (pr) Object.assign(pr, { address: String(v), updatedAt: now });
    } else if (k === "status") {
      const from = t.status;
      t.status = v as AndonStatus;
      t.logs.unshift({ id: uid("lg"), at: now, fromStatus: from, toStatus: String(v), detail: `ANDONで案件状態が「${v}」に変わったため反映`, by: "system" });
      const cs = caseStatusOfAndon(v as AndonStatus);
      if (cs) advanceCaseTo(d, c.id, cs, s(pull.lost_reason) ?? t.lostReason);
    } else if (k === "won_at") t.wonAt = s(v);
    else if (k === "contract_amount") t.contractAmount = v == null ? undefined : Number(v);
    else if (k === "lost_at") t.lostAt = s(v);
    else if (k === "lost_reason") t.lostReason = s(v);
    else if (k === "lost_reason_detail") t.lostDetail = s(v);
    else if (k === "construction_period") t.constructionPeriod = s(v);
    else if (k === "building_age") t.buildingAge = s(v);
    else if (k === "customer_age_range") t.customerAgeRange = s(v);
    else if (k === "work_content") t.workContent = s(v);
  }
  c.updatedAt = now;
  t.updatedAt = now;
}

/** ANDONで追加された工程を、ANDONと同じ並びの位置に足す */
function addProcsFromAndon(t: AndonTrack, adds: TrackPlan["addProcs"], now: string) {
  for (const a of adds) {
    if (t.processes.some((x) => x.name === a.name)) continue;
    const sorted = [...t.processes].sort((x, y) => x.sortOrder - y.sortOrder);
    const at = a.after ? sorted.findIndex((x) => x.name === a.after) : -1;
    const before = at >= 0 ? sorted[at] : null;
    const next = sorted[at + 1];
    const lo = before?.sortOrder ?? (next ? next.sortOrder - 1 : 0);
    const hi = next?.sortOrder ?? lo + 2;
    // こちらに同じ分類があればそれ、無ければ前の工程と同じ分類に入れる（見出しが増えないように）
    const cats = new Set(t.processes.map((x) => x.category));
    const category = cats.has(a.category) ? a.category : (before?.category ?? next?.category ?? a.category);
    t.processes.push({ id: uid(`${t.caseId}-ax`), name: a.name, category, sortOrder: (lo + hi) / 2, status: a.status, completedAt: a.completedAt, dueDate: a.dueDate, note: a.note, skipReason: a.skipReason, problemNote: a.problemNote, updatedAt: now });
    t.logs.unshift({ id: uid("lg"), at: now, processName: a.name, detail: `ANDONで工程「${a.name}」が追加されたため反映`, by: "system" });
  }
}

function applyProcPull(t: AndonTrack, pp: TrackPlan["pullProcs"], now: string) {
  for (const [name, e] of Object.entries(pp)) {
    const p = t.processes.find((x) => x.name === name);
    if (!p) continue;
    const from = p.status;
    const resolved = from === "完了" || from === "不要";
    Object.assign(p, { status: e.status, completedAt: e.status === "完了" || e.status === "不要" ? (e.completedAt ?? now) : undefined, dueDate: e.dueDate, note: e.note, skipReason: e.skipReason, problemNote: e.problemNote, auto: false, updatedAt: now });
    // ANDONで「未完了に戻す」をした工程は、こちらでも自動で完了にしない
    if (e.status === "未完了" && resolved) p.noAuto = true;
    if (from !== e.status) t.logs.unshift({ id: uid("lg"), at: now, processId: p.id, processName: name, fromStatus: from, toStatus: e.status, detail: `ANDONで「${e.status}」になったため反映`, by: "system" });
  }
}

/** こちらの案件とANDONの案件が同じお客様か */
export function sameAndonCase(s: AppState, caseId: string, x: Obj): boolean {
  const c = s.cases.find((y) => y.id === caseId);
  if (!c) return false;
  const cu = s.customers.find((y) => y.id === c.customerId);
  const xn = String(x.name ?? "");
  const xc = String(x.customer_name ?? "");
  return sameName(xc, cu?.name) || sameName(xn, c.title) || sameName(xn, cu?.name) || sameName(xc, c.title);
}
const normAddr = (a: string | undefined | null) => (a ?? "").normalize("NFKC").replace(/[\s　,，、-]/g, "").replace(/^山梨県/, "");
const ENDED_ANDON = new Set(["完了", "失注", "取消"]);

/**
 * まだANDONとつながっていない案件（こちらで作った・つながりを外した）に、同じお客様の案件がANDONにあれば、
 * 新しく作らずにそれとつなぐ（ダブりを作らない）。工程は進んでいる方にそろえる。
 */
function autoLinkAndon(s: AppState, data: AndonData): number {
  const linkedIds = new Set(s.andonTracks.map((t) => t.ext?.id).filter(Boolean) as string[]);
  const merged = new Set(s.settings.extLink?.andon?.notDup ?? []);
  const free = data.projects.filter((x) => !linkedIds.has(String(x.id)) && !merged.has(`x:${x.id}`) && !s.cases.some((c) => c.id === `cs-ax-${x.id}`));
  if (!free.length) return 0;
  const want = s.andonTracks.filter((t) => !t.ext || !t.ext.id);
  const byExt = new Map<string, string[]>();
  const pick = new Map<string, Obj>();
  for (const t of want) {
    const c = s.cases.find((x) => x.id === t.caseId);
    if (!c) continue;
    const ended = c.status === "完工" || c.status === "失注";
    let hits = free.filter((x) => sameAndonCase(s, c.id, x) && (ended || !ENDED_ANDON.has(String(x.status))));
    if (hits.length > 1) {
      const a = normAddr(s.properties.find((p) => p.id === c.propertyId)?.address);
      if (a.length >= 6) hits = hits.filter((x) => {
        const b = normAddr(String(x.address ?? ""));
        return b.length >= 6 && (a.includes(b.slice(0, 8)) || b.includes(a.slice(0, 8)));
      });
    }
    if (hits.length !== 1) continue;
    const id = String(hits[0].id);
    byExt.set(id, [...(byExt.get(id) ?? []), t.caseId]);
    pick.set(t.caseId, hits[0]);
  }
  const pairs = [...pick.entries()].filter(([, x]) => byExt.get(String(x.id))?.length === 1);
  if (!pairs.length) return 0;
  const now = nowIso();
  update((d) => {
    for (const [caseId, x] of pairs) {
      const t = d.andonTracks.find((y) => y.caseId === caseId);
      const c = d.cases.find((y) => y.id === caseId);
      if (!t || !c) continue;
      linkTrack(d, t, c, x, now);
      t.logs.unshift({ id: uid("lg"), at: now, detail: `ANDONにあった同じお客様の案件「${String(x.name)}」とつなぎました（ダブりを作らないため）`, by: "system" });
    }
    const ids = new Set(pairs.map(([, x]) => String(x.id)));
    const a = d.settings.extLink?.andon;
    if (a?.ignore?.some((i) => ids.has(i))) d.settings.extLink = { ...d.settings.extLink, andon: { ...a, ignore: a.ignore.filter((i) => !ids.has(i)) } };
  });
  notify(`ANDONにあった同じお客様の案件${pairs.length}件と、こちらの案件をつなぎました（${pairs.slice(0, 3).map(([, x]) => String(x.name)).join("、")}）。工程は進んでいる方にそろえます`);
  return pairs.length;
}

/** 同じお客様の案件が、こちら・ANDONで2つ以上になっているものを探す */
export function findAndonDups(s: AppState, data: AndonData): AndonDup[] {
  const notDup = new Set(s.settings.extLink?.andon?.notDup ?? []);
  const extInfo = (x: Obj): AndonDupExt => {
    const ps = Array.isArray(x.processes) ? (x.processes as Obj[]) : [];
    const id = String(x.id);
    return { id, name: String(x.name ?? ""), status: String(x.status ?? ""), done: ps.filter((p) => p.status === "完了" || p.status === "不要").length, total: ps.length, createdAt: typeof x.created_at === "string" ? x.created_at : undefined, caseId: s.andonTracks.find((t) => t.ext?.id === id)?.caseId };
  };
  const byId = new Map(data.projects.map((x) => [String(x.id), x]));
  const out = new Map<string, AndonDup>();
  for (const t of s.andonTracks) {
    const c = s.cases.find((x) => x.id === t.caseId);
    if (!c) continue;
    const own = t.ext?.id ? byId.get(t.ext.id) : undefined;
    // 同じお客様のANDONの案件（終わった昔の案件は、つながっているもの以外は数えない）
    const xs = data.projects.filter((x) => String(x.id) === t.ext?.id || (!notDup.has(`x:${x.id}`) && sameAndonCase(s, c.id, x) && !(ENDED_ANDON.has(String(x.status)) && own && !ENDED_ANDON.has(String(own.status)))));
    const caseIds = new Set<string>([c.id]);
    for (const x of xs) {
      const other = s.andonTracks.find((y) => y.ext?.id === String(x.id));
      if (other && s.cases.some((y) => y.id === other.caseId)) caseIds.add(other.caseId);
    }
    if (xs.length < 2 && caseIds.size < 2) continue;
    const exts = xs.map(extInfo).sort((a, b) => a.id.localeCompare(b.id));
    const key = [...[...caseIds].sort(), ...exts.map((e) => e.id)].join("|");
    if (notDup.has(key) || [...out.values()].some((g) => g.key === key)) continue;
    const cu = s.customers.find((x) => x.id === c.customerId);
    out.set(key, { key, label: cu?.name || c.title, caseIds: [...caseIds], exts });
  }
  return [...out.values()];
}
function setDups(dups: AndonDup[]) {
  const before = (status.dups ?? []).map((d) => d.key).join(",");
  set({ dups });
  const now = dups.map((d) => d.key).join(",");
  if (now && now !== before && !dupWarned.has(now)) {
    dupWarned.add(now);
    notify(`同じお客様の案件が2つあるため、片方の更新がもう片方に出ていない可能性があります（${dups.slice(0, 3).map((d) => d.label).join("、")}）。「連携」画面の「ダブりをまとめる」から1つにしてください`, "warn");
  }
}
const dupWarned = new Set<string>();

/** ダブりを1つにまとめる */
export async function mergeAndonDup(g: AndonDup, keepCaseId: string, keepExtId: string, opt: { deleteNos: boolean; deleteAndon: boolean }) {
  const data = await linkPost<AndonData>({ action: "andon.get" });
  const x = data.projects.find((p) => String(p.id) === keepExtId);
  if (!x) throw new Error("ANDONにその案件が見つかりませんでした。読み込み直してください");
  const extIds = new Set(g.exts.map((e) => e.id));
  const otherCases = [...new Set([...g.caseIds, ...getState().andonTracks.filter((t) => t.ext?.id && extIds.has(t.ext.id)).map((t) => t.caseId)])].filter((id) => id !== keepCaseId);
  const otherExts = g.exts.map((e) => e.id).filter((id) => id !== keepExtId);
  const now = nowIso();
  update(
    (d) => {
      for (const id of otherCases) {
        const t = d.andonTracks.find((y) => y.caseId === id);
        if (t) t.ext = { id: "", base: "", procs: {} };
      }
      const t = d.andonTracks.find((y) => y.caseId === keepCaseId);
      const c = d.cases.find((y) => y.id === keepCaseId);
      if (t && c) {
        linkTrack(d, t, c, x, now);
        t.logs.unshift({ id: uid("lg"), at: now, detail: `ダブっていた案件をまとめ、ANDONの「${String(x.name)}」とつなぎ直しました`, by: "system" });
      }
      const a = d.settings.extLink?.andon;
      if (a) {
        const ig = new Set(a.ignore ?? []);
        ig.delete(keepExtId);
        if (!opt.deleteAndon) for (const id of otherExts) ig.add(id);
        // まとめた（使わない）ANDONの案件は、もうダブりとして出さない・自動でつながない
        const nd = new Set((a.notDup ?? []).filter((k) => k !== `x:${keepExtId}`));
        if (!opt.deleteAndon) for (const id of otherExts) nd.add(`x:${id}`);
        d.settings.extLink = { ...d.settings.extLink, andon: { ...a, ignore: [...ig], notDup: [...nd] } };
      }
    },
    { action: "ANDON連携のダブりをまとめる", entity: "case", entityId: keepCaseId, detail: g.label },
  );
  if (opt.deleteAndon && otherExts.length) {
    wrote = true;
    await linkPost({ action: "andon.apply", ops: otherExts.map((id) => ({ op: "delete", id })) });
  }
  if (opt.deleteNos) for (const id of otherCases) deleteCase(id, { withCustomer: id.startsWith("cs-ax-") });
  notify(`「${g.label}」のダブりを1つにまとめました`);
  set({ dups: (status.dups ?? []).filter((d) => d.key !== g.key) });
  await runExtSync();
}

/** 「別の案件です」 */
export function dismissAndonDup(key: string) {
  update((d) => {
    const a = d.settings.extLink?.andon;
    if (a) d.settings.extLink = { ...d.settings.extLink, andon: { ...a, notDup: [...new Set([...(a.notDup ?? []), key])] } };
  });
  set({ dups: (status.dups ?? []).filter((d) => d.key !== key) });
}

/** こちらの案件を、ANDONの案件 x とつなぐ（工程は進んでいる方にそろえる） */
function linkTrack(d: AppState, t: AndonTrack, c: AppState["cases"][number], x: Obj, now: string) {
  const cu = d.customers.find((y) => y.id === c.customerId);
  const pr = d.properties.find((y) => y.id === c.propertyId);
  const ext = new Map((Array.isArray(x.processes) ? (x.processes as Obj[]) : []).map((e) => [String(e.name), extProcFlat(e)]));
  const lb = linkBases(nosAndonFlat(t, c, cu, pr), extAndonFlat(x), Object.fromEntries(t.processes.map((q) => [q.name, nosProcFlat(q)])), Object.fromEntries(ext));
  t.ext = { id: String(x.id), base: enc(lb.base), procs: Object.fromEntries(Object.entries(lb.procs).map(([k, v]) => [k, enc(v)])) };
  t.updatedAt = now;
  if (typeof x.created_at === "string") t.extCreatedAt = x.created_at;
}

/** ANDONの社員の名前を、こちらの社員一覧（対応者の選択肢）に入れる。手で入れた名前・ログインできる社員はそのまま */
function mergeAndonStaff(members: { id: string; name: string }[]) {
  const s = getState();
  const cur = s.settings.staff ?? [];
  const next = [...cur.filter((x) => x.from !== "andon"), ...members.map((m) => ({ id: `am-${m.id}`, name: m.name, from: "andon" as const }))];
  if (JSON.stringify(next) === JSON.stringify(cur)) return;
  update((d) => void (d.settings.staff = next));
}

async function syncAndonExt(s0: AppState) {
  let s = s0;
  const link = s.settings.extLink?.andon;
  if (!link?.on) return;
  const data = await linkPost<AndonData>({ action: "andon.get" });
  if (data.members?.length) mergeAndonStaff(data.members);
  if (autoLinkAndon(s, data)) s = getState();
  const now = nowIso();
  const lk = { sources: names(data.sources), lostReasons: names(data.lostReasons) };
  const byId = new Map(data.projects.map((x) => [String(x.id), x]));
  const plans: TrackPlan[] = [];
  const unlink: string[] = [];
  const creates: { caseId: string; flat: Flat; procs: Record<string, Flat> }[] = [];
  const linked = new Set<string>();
  for (const t of s.andonTracks) {
    const c = s.cases.find((x) => x.id === t.caseId);
    if (!c) continue;
    const cu = s.customers.find((x) => x.id === c.customerId);
    const pr = s.properties.find((x) => x.id === c.propertyId);
    if (!t.ext) {
      creates.push({ caseId: c.id, flat: nosAndonFlat(t, c, cu, pr), procs: Object.fromEntries(t.processes.map((p) => [p.name, nosProcFlat(p)])) });
      continue;
    }
    if (!t.ext.id) continue;
    linked.add(t.ext.id);
    const x = byId.get(t.ext.id);
    if (!x) {
      unlink.push(t.caseId);
      continue;
    }
    plans.push(planTrack(t as AndonTrack & { ext: NonNullable<AndonTrack["ext"]> }, c, cu, pr, x, lk));
  }
  const ignore = s.settings.extLink?.andon?.ignore ?? [];
  // 進行中のこちらの案件と同じお客様のものは取り込まない（ダブりになる）→「ダブりをまとめる」に出す
  const activeSame = (x: Obj) => s.andonTracks.some((t) => {
    const c = s.cases.find((y) => y.id === t.caseId);
    return !!c && c.status !== "完工" && c.status !== "失注" && sameAndonCase(s, c.id, x);
  });
  const imports = data.projects.filter((x) => !linked.has(String(x.id)) && !ignore.includes(String(x.id)) && !s.cases.some((c) => c.id === `cs-ax-${x.id}`) && !activeSame(x));
  const pulls = plans.filter((p) => Object.keys(p.pull).length || Object.keys(p.pullProcs).length || p.addProcs.length || (!Object.keys(p.push).length && !p.pushProcs.length));
  // ANDONの登録日時を覚えておく（発生日の確認用）
  const createdAtOf = (caseId: string) => {
    const t = s.andonTracks.find((x) => x.caseId === caseId);
    const v = t?.ext?.id ? byId.get(t.ext.id)?.created_at : undefined;
    return typeof v === "string" && v !== t?.extCreatedAt ? v : undefined;
  };
  const needCreated = plans.filter((p) => createdAtOf(p.caseId)).map((p) => [p.caseId, createdAtOf(p.caseId)!] as const);
  const changed = (p: TrackPlan) => {
    const t = s.andonTracks.find((x) => x.caseId === p.caseId)!;
    return needCreated.some(([id]) => id === p.caseId) || Object.keys(p.pull).length || Object.keys(p.pullProcs).length || p.addProcs.length || JSON.stringify(p.ext) !== JSON.stringify(t.ext);
  };
  const imported: string[] = [];
  if (pulls.some(changed) || unlink.length || imports.length) {
    update((d) => {
      for (const p of pulls) {
        const t = d.andonTracks.find((x) => x.caseId === p.caseId);
        const c = d.cases.find((x) => x.id === p.caseId);
        if (!t || !c) continue;
        const ca = needCreated.find(([id]) => id === p.caseId)?.[1];
        if (ca) t.extCreatedAt = ca;
        if (Object.keys(p.pull).length) applyTrackPull(d, t, c, p.pull, now);
        applyProcPull(t, p.pullProcs, now);
        addProcsFromAndon(t, p.addProcs, now);
        // あちらへ書く項目が無いものは、ここで base を新しくする（書く項目があるものは書けてから）
        if (!Object.keys(p.push).length && !p.pushProcs.length) t.ext = p.ext;
      }
      for (const id of unlink) {
        const t = d.andonTracks.find((x) => x.caseId === id);
        if (t) t.ext = { id: "", base: "", procs: {} };
      }
      for (const x of imports) {
        const name = importAndon(d, x, now);
        if (name) imported.push(name);
      }
    });
  }
  setDups(findAndonDups(getState(), data));
  for (const id of unlink) notify(`「${s.cases.find((c) => c.id === id)?.title}」はANDONで削除されたため、つながりを外しました（こちらの案件は残しています）`, "warn");
  if (imported.length) notify(`ANDONで登録された案件${imported.length}件をこちらに取り込みました（${imported.slice(0, 3).join("、")}${imported.length > 3 ? " ほか" : ""}）`);
  for (const p of plans) if (p.conflicts.length) notify(`「${s.cases.find((c) => c.id === p.caseId)?.title}」はANDONとこちらの両方で変わっていたため、ANDONの内容にそろえました（${p.conflicts.join("・")}）`, "warn");

  // ── あちらへ書く ──
  const pushPlans = plans.filter((p) => Object.keys(p.push).length || p.pushProcs.length);
  if (!pushPlans.length && !creates.length) return;
  type Op = Obj & { op: string };
  const ops: Op[] = [];
  const owner: string[] = [];
  for (const c of creates) {
    ops.push({ op: "create", nosId: c.caseId, fields: createFields(c.flat, lk) });
    owner.push(c.caseId);
  }
  for (const p of pushPlans) {
    const t = s.andonTracks.find((x) => x.caseId === p.caseId)!;
    if (Object.keys(p.push).length) {
      ops.push({ op: "patch", id: t.ext!.id, fields: p.push });
      owner.push(p.caseId);
    }
    for (const q of p.pushProcs as ProcPush[]) {
      const { name: _n, ...rest } = q;
      ops.push({ op: "proc", id: t.ext!.id, ...rest });
      owner.push(p.caseId);
    }
  }
  wrote = true;
  const res = await linkPost<{ results: { ok: boolean; id?: string; error?: string }[]; projects: Obj[] }>({ action: "andon.apply", ops: ops.slice(0, 300) });
  const ok = new Map<string, boolean>();
  res.results.forEach((r, i) => ok.set(owner[i], (ok.get(owner[i]) ?? true) && r.ok));
  const fresh = new Map(res.projects.map((x) => [String(x.id), x]));
  update((d) => {
    for (const c of creates) {
      const i = owner.indexOf(c.caseId);
      const r = res.results[i];
      const t = d.andonTracks.find((x) => x.caseId === c.caseId);
      if (!t || !r?.ok || !r.id) continue;
      // ANDONに作った直後の工程は全部「未完了」。こちらで進んでいる工程は次の突き合わせで書き込む
      const x = fresh.get(r.id);
      const procs: Record<string, string> = {};
      for (const e of Array.isArray(x?.processes) ? (x.processes as Obj[]) : []) procs[String(e.name)] = enc(extProcFlat(e));
      t.ext = { id: r.id, base: enc(c.flat), procs, pushedAt: now };
    }
    for (const p of pushPlans) {
      const t = d.andonTracks.find((x) => x.caseId === p.caseId);
      if (t && ok.get(p.caseId)) t.ext = { ...p.ext, pushedAt: now };
    }
  });
  const okCreates = creates.filter((c) => ok.get(c.caseId)).length;
  const okPush = pushPlans.filter((p) => ok.get(p.caseId)).length;
  if (okCreates) notify(`ANDONに案件${okCreates}件を登録しました`);
  if (okPush) notify(`ANDONの案件${okPush}件を更新しました（${pushPlans.filter((p) => ok.get(p.caseId)).slice(0, 3).map((p) => s.cases.find((c) => c.id === p.caseId)?.title).join("、")}）`);
  const bad = res.results.filter((r) => !r.ok);
  if (bad.length) notify(`ANDONへの書き込みで${bad.length}件うまくいきませんでした（${bad[0].error}）。次の突き合わせでもう一度試します`, "warn");
}

/** こちらで消した案件を、ANDONからも消す（消す操作のときに呼ぶ） */
export async function deleteAndonExt(caseId: string) {
  const s = getState();
  const t = s.andonTracks.find((x) => x.caseId === caseId);
  if (!s.settings.extLink?.andon?.on || !t?.ext?.id) return;
  try {
    await linkPost({ action: "andon.apply", ops: [{ op: "delete", id: t.ext.id }] });
    notify(`「${s.cases.find((c) => c.id === caseId)?.title}」をANDONからも削除しました`);
  } catch (e) {
    notify(`ANDONから削除できませんでした（${e instanceof Error ? e.message : e}）。ANDONで消してください`, "warn");
  }
}

// ───────── 最初の突き合わせ ─────────

export interface AndonMatch {
  data: AndonData;
  pairs: { caseId: string; extId: string }[];
  nosOnly: string[];
  extOnly: string[];
}
export async function prepareAndonMatch(): Promise<AndonMatch> {
  const s = getState();
  const data = await linkPost<AndonData>({ action: "andon.get" });
  const pairs: AndonMatch["pairs"] = [];
  const used = new Set<string>();
  for (const t of s.andonTracks) {
    const c = s.cases.find((x) => x.id === t.caseId);
    if (!c) continue;
    const cu = s.customers.find((x) => x.id === c.customerId);
    const hit = (t.ext?.id && data.projects.find((x) => String(x.id) === t.ext!.id)) || data.projects.find((x) => !used.has(String(x.id)) && (sameName(String(x.name), cu?.name) || sameName(String(x.customer_name ?? ""), cu?.name) || sameName(String(x.name), c.title)));
    if (hit) {
      used.add(String(hit.id));
      pairs.push({ caseId: c.id, extId: String(hit.id) });
    }
  }
  const paired = new Set(pairs.map((p) => p.caseId));
  return { data, pairs, nosOnly: s.andonTracks.filter((t) => !paired.has(t.caseId) && s.cases.some((c) => c.id === t.caseId)).map((t) => t.caseId), extOnly: data.projects.map((x) => String(x.id)).filter((id) => !used.has(id)) };
}

/** 突き合わせの結果を保存して連携を始める */
export function applyAndonMatch(m: AndonMatch, choice: { pairs: { caseId: string; extId: string; prefer: "andon" | "nos" }[]; pushNos: string[]; importExt: string[] }) {
  const now = nowIso();
  const byId = new Map(m.data.projects.map((x) => [String(x.id), x]));
  update((d) => {
    const pairOf = new Map(choice.pairs.map((p) => [p.caseId, p]));
    for (const t of d.andonTracks) {
      const p = pairOf.get(t.caseId);
      const c = d.cases.find((x) => x.id === t.caseId);
      if (!c) continue;
      if (p) {
        const x = byId.get(p.extId)!;
        const cu = d.customers.find((y) => y.id === c.customerId);
        const pr = d.properties.find((y) => y.id === c.propertyId);
        const extProcs = new Map((Array.isArray(x.processes) ? (x.processes as Obj[]) : []).map((e) => [String(e.name), e]));
        // ANDON優先 → base を「こちらの今」にする（＝あちらが変わった扱いでこちらへ写る）
        // こちら優先 → base を「ANDONの今」にする（＝こちらが変わった扱いでANDONへ書く）
        const base = p.prefer === "andon" ? nosAndonFlat(t, c, cu, pr) : extAndonFlat(x);
        const procs: Record<string, string> = {};
        for (const q of t.processes) {
          const e = extProcs.get(q.name);
          if (e) procs[q.name] = enc(p.prefer === "andon" ? nosProcFlat(q) : extProcFlat(e));
        }
        t.ext = { id: p.extId, base: enc(base), procs };
      } else if (!choice.pushNos.includes(t.caseId)) t.ext = { id: "", base: "", procs: {} };
      else delete t.ext;
    }
    const keep = new Set([...choice.pairs.map((p) => p.extId), ...choice.importExt]);
    d.settings.extLink = { ...d.settings.extLink, andon: { on: true, ignore: m.extOnly.filter((id) => !keep.has(id)), since: now } };
  });
}

export interface MqMatch {
  fy: number;
  data: Obj;
  pairs: { nosId: string; extId: number }[];
  nosOnly: string[];
  extOnly: number[];
}
export async function prepareMqMatch(fy: number): Promise<MqMatch> {
  const s = getState();
  const { data } = await linkPost<{ data: Obj }>({ action: "mq.get" });
  const ext = ((data["mq-projects"] as Obj[]) ?? []).filter((x) => typeof x.id === "number");
  const used = new Set<number>();
  const pairs: MqMatch["pairs"] = [];
  const scope = s.mqProjects.filter((p) => p.fy === fy || p.fy === fy + 1 || p.ext?.id);
  for (const p of scope) {
    const hit = ext.find((x) => !used.has(x.id as number) && (p.ext?.id === x.id || p.id === `coatex-${fy}-${x.id}` || p.id === `coatex-${fy - 1}-${x.id}`)) ?? ext.find((x) => !used.has(x.id as number) && sameName(String(x.name), p.name) && Number(x.month) === p.month);
    if (hit) {
      used.add(hit.id as number);
      pairs.push({ nosId: p.id, extId: hit.id as number });
    }
  }
  const paired = new Set(pairs.map((p) => p.nosId));
  return { fy, data, pairs, nosOnly: scope.filter((p) => !paired.has(p.id)).map((p) => p.id), extOnly: ext.map((x) => x.id as number).filter((id) => !used.has(id)) };
}
export function applyMqMatch(m: MqMatch, choice: { prefer: "coatex" | "nos"; pushNos: string[]; importExt: number[]; bookPrefer: "coatex" | "nos" }) {
  const now = nowIso();
  const ext = new Map(((m.data["mq-projects"] as Obj[]) ?? []).map((x) => [x.id as number, x]));
  update((d) => {
    const pairOf = new Map(m.pairs.map((p) => [p.nosId, p.extId]));
    for (const p of d.mqProjects) {
      const eid = pairOf.get(p.id);
      if (eid != null) {
        const base = choice.prefer === "coatex" ? nosMqFlat(p, m.fy) : extMqFlat(ext.get(eid)!);
        p.ext = { id: eid, base: enc(base) };
      } else if (m.nosOnly.includes(p.id)) {
        if (choice.pushNos.includes(p.id)) delete p.ext;
        else p.ext = { id: 0, base: "" };
      }
    }
    let b = d.mqBooks.find((x) => x.fy === m.fy);
    if (!b) d.mqBooks.push((b = structuredClone(bookOf(d, m.fy))));
    if (choice.bookPrefer === "coatex") delete b.ext;
    else {
      const ev = bookVals((k) => m.data[BOOK_KEYS[k]], b);
      // こちら優先：base を「COATEXの今」にする（＝こちらが変わった扱いでCOATEXへ書く）
      b.ext = Object.fromEntries(BOOK_LIST.map((k) => [k, enc(flatten(ev[k]))]));
    }
    const keep = new Set([...m.pairs.map((p) => p.extId), ...choice.importExt]);
    d.settings.extLink = { ...d.settings.extLink, mq: { on: true, fy: m.fy, ignore: m.extOnly.filter((id) => !keep.has(id)), since: now } };
  });
}

export function stopLink(part: "mq" | "andon") {
  update((d) => {
    const cur = d.settings.extLink?.[part];
    if (cur) d.settings.extLink = { ...d.settings.extLink, [part]: { ...cur, on: false } };
  });
}

// ───────── 動かす ─────────

let inflight: Promise<void> | null = null;
/** 突き合わせ中に、こちらでデータが変わった */
let dirty = false;
export function runExtSync(): Promise<void> {
  boot();
  inflight ??= (async () => {
    const s = getState();
    const link = s.settings.extLink;
    if (!link?.mq?.on && !link?.andon?.on) return;
    set({ running: true });
    const errs: string[] = [];
    dirty = false;
    try {
      await syncMq(getState()).catch((e) => errs.push(`旧COATEX：${e instanceof Error ? e.message : e}`));
      await syncAndonExt(getState()).catch((e) => errs.push(`ANDON：${e instanceof Error ? e.message : e}`));
    } finally {
      set({ running: false, lastRun: nowIso(), error: errs.join(" ／ ") });
      inflight = null;
      // 突き合わせ中にこちらで変わったものは、すぐにもう一度
      if (dirty) setTimeout(() => void runExtSync(), 1000);
    }
  })();
  return inflight;
}

// ───────── すぐ反映（あちらの変化を見張る） ─────────
/** さわっている間は5秒ごと、見ているだけなら15秒ごとに「変わったか」だけを確かめる。閉じている間は見ない */
const FAST_MS = 5_000;
const IDLE_MS = 15_000;
const ACTIVE_MS = 120_000;
/** 念のため、変化が無くても2分に1回はしっかり突き合わせる */
const FULL_MS = 120_000;
type Fp = string | { error: string } | null;
const fps: { inv?: string; andon?: string; mq?: string } = {};
let lastFull = 0;
let watching = false;
/** 突き合わせの中で、こちらからあちらへ書いたか */
let wrote = false;
let peekFails = 0;

/** あちらの指紋が変わったかどうか（初回・読めなかったときは false） */
function changed(k: keyof typeof fps, v: Fp) {
  if (typeof v !== "string") return false;
  const was = fps[k];
  fps[k] = v;
  return was !== v;
}

async function watchOnce(force = false) {
  if (watching || typeof document === "undefined" || document.visibilityState !== "visible") return;
  watching = true;
  try {
    const r = await linkPost<{ inv: Fp; andon: Fp; mq: Fp }>({ action: "peek" });
    peekFails = 0;
    const l = getState().settings.extLink;
    const first = !lastFull;
    const invCh = changed("inv", r.inv);
    const andonCh = changed("andon", r.andon);
    const mqCh = changed("mq", r.mq);
    if (invCh && !first) void refreshSmartStock();
    const due = Date.now() - lastFull > FULL_MS;
    if ((l?.andon?.on && andonCh) || (l?.mq?.on && mqCh) || due || force || first) {
      lastFull = Date.now();
      wrote = false;
      await runExtSync();
      // こちらから書いた分で指紋が変わるので、書いた直後の指紋を覚え直す（同じ変化で二度動かない）
      if (wrote) {
        const again = await linkPost<{ inv: Fp; andon: Fp; mq: Fp }>({ action: "peek" }).catch(() => null);
        if (again) {
          changed("andon", again.andon);
          changed("mq", again.mq);
        }
      }
    }
  } catch {
    peekFails++;
  } finally {
    watching = false;
  }
}

let started = false;
/** アプリ全体で1回だけ呼ぶ（AppShell） */
export function startExtSync() {
  if (started || typeof window === "undefined") return () => {};
  started = true;
  boot();
  let lastInput = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const loop = () => {
    clearTimeout(timer);
    // つながらないときは少しずつ間をあける（最大1分）
    const base = Date.now() - lastInput < ACTIVE_MS ? FAST_MS : IDLE_MS;
    const wait = Math.min(60_000, base * 2 ** Math.min(peekFails, 3));
    timer = setTimeout(() => void watchOnce().finally(loop), wait);
  };
  const wake = () => {
    if (document.visibilityState !== "visible") return;
    lastInput = Date.now();
    void watchOnce().finally(loop);
  };
  const input = () => {
    const was = lastInput;
    lastInput = Date.now();
    // しばらく離れていた後に操作を始めたら、すぐに確かめる
    if (Date.now() - was > IDLE_MS) wake();
  };
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("focus", wake);
  window.addEventListener("online", wake);
  window.addEventListener("pageshow", wake);
  for (const ev of ["pointerdown", "keydown"] as const) window.addEventListener(ev, input, { passive: true });
  let debounce: ReturnType<typeof setTimeout> | undefined;
  const unsub = subscribeState(() => {
    if (selfWriting) return;
    const l = getState().settings.extLink;
    if (!l?.mq?.on && !l?.andon?.on) return;
    if (inflight) {
      dirty = true;
      return;
    }
    // こちらで変えたものは、すぐにあちらへ
    clearTimeout(debounce);
    debounce = setTimeout(() => void runExtSync(), 1500);
  });
  const unsnap = onSnapshot((snap) => void verifyInventory(snap));
  setTimeout(() => void watchOnce(true).finally(loop), 1500);
  void loadLinkStatus();
  return () => {
    started = false;
    clearTimeout(timer);
    clearTimeout(debounce);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("focus", wake);
    window.removeEventListener("online", wake);
    window.removeEventListener("pageshow", wake);
    for (const ev of ["pointerdown", "keydown"] as const) window.removeEventListener(ev, input);
    unsub();
    unsnap();
  };
}

function subscribe(l: () => void) {
  boot();
  listeners.add(l);
  return () => listeners.delete(l);
}
const server: LinkStatus = { main: null, andon: null, running: false, error: "", notices: [] };
export function useLinkStatus(): LinkStatus {
  return useSyncExternalStore(subscribe, () => status, () => server);
}

export { refreshSmartStock };

// ───────── 登録前のダブりチェック ─────────

/** ANDONの案件一覧（つながっていなければ null） */
export async function andonProjectsForDup(): Promise<{ projects: AndonData["projects"]; linked: Set<string> } | null> {
  const s = getState();
  if (!s.settings.extLink?.andon?.on) return null;
  try {
    const data = await Promise.race([linkPost<AndonData>({ action: "andon.get" }), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000))]);
    return { projects: data.projects, linked: new Set(s.andonTracks.map((t) => t.ext?.id).filter((x): x is string => !!x)) };
  } catch {
    return null;
  }
}

/** ANDONにすでにある案件を、新しく作らずにこちらへ取り込んで使う */
export async function importAndonCase(extId: string): Promise<string> {
  const data = await linkPost<AndonData>({ action: "andon.get" });
  const x = data.projects.find((p) => String(p.id) === extId);
  if (!x) throw new Error("ANDONにその案件が見つかりませんでした");
  const now = nowIso();
  update(
    (d) => {
      importAndon(d, x, now);
      const a = d.settings.extLink?.andon;
      if (a?.ignore?.includes(extId)) d.settings.extLink = { ...d.settings.extLink, andon: { ...a, ignore: a.ignore.filter((i) => i !== extId) } };
    },
    { action: "ANDONにある案件を取り込んで使う（ダブり防止）", entity: "case", entityId: `cs-ax-${extId}` },
  );
  return `cs-ax-${extId}`;
}
