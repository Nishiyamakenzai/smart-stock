/**
 * 既存システム（COATEX・ANDON）との双方向連携の「突き合わせ」の計算（画面・通信なしの純粋な計算）。
 *
 * 考え方（項目ごとの3者比較）
 * - それぞれのつながりに「最後に両方で一致していた内容（base）」を覚えておく。
 * - 項目ごとに、こちら(nos)・あちら(ext)・base を比べる。
 *     あちらだけ変わった → こちらに写す（pull）
 *     こちらだけ変わった → あちらに書く（push）
 *     両方変わった       → あちらの内容にそろえる（お知らせを出す）
 * - 写せない値（こちらに無い選択肢など）は無理に写さず、base もそのままにする（行ったり来たりしない）。
 */
import type { AndonProcess, AndonStatus, AndonTrack, ProcStatus } from "./andon";
import type { CoatexProjectIn, MqOp } from "./ext-apply";
import { MQ_STATUSES, VK, YAMANASHI, newV, type MqProject, type MqStatus } from "./mq";
import { INQUIRY_SOURCES, type Case, type Customer, type InquirySource, type Property } from "./types";

type Prim = string | number | boolean | null;
export type Flat = Record<string, Prim>;
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);

const normNum = (x: unknown) => {
  const v = typeof x === "string" ? Number(x.replace(/,/g, "")) : Number(x);
  return Number.isFinite(v) ? Math.round(v * 10000) / 10000 : 0;
};
const str = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : typeof x === "number" ? String(x) : null);

/** 入れ子の値を "a.b.c" の平らな形に */
export function flatten(x: unknown, prefix = "", out: Flat = {}): Flat {
  if (isObj(x)) {
    for (const k of Object.keys(x).sort()) flatten(x[k], prefix ? `${prefix}.${k}` : k, out);
  } else out[prefix] = typeof x === "number" ? normNum(x) : x === undefined ? null : (x as Prim);
  return out;
}
export function unflatten(f: Flat): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(f)) {
    const ks = k.split(".");
    let o = out;
    ks.slice(0, -1).forEach((p) => (o = (o[p] = isObj(o[p]) ? o[p] : {}) as Obj));
    o[ks[ks.length - 1]] = v;
  }
  return out;
}
export const enc = (f: Flat) => JSON.stringify(Object.fromEntries(Object.keys(f).sort().map((k) => [k, f[k]])));
export function dec(s: string | undefined): Flat | null {
  if (!s) return null;
  try {
    const v = JSON.parse(s);
    return isObj(v) ? (v as Flat) : null;
  } catch {
    return null;
  }
}

export interface Merge {
  /** こちらに写す項目 */
  pull: Flat;
  /** あちらに書く項目 */
  push: Flat;
  /** 新しい base */
  base: Flat;
  /** 両方で違う値に変わっていた項目（あちらにそろえた） */
  conflicts: string[];
}

/**
 * 項目ごとの3者比較。base が無い項目は「あちらの値」を base とみなす（＝こちらの内容をあちらへ）。
 * canPull / canPush が false の値は動かさず、base もそのまま。
 */
export function merge3(nos: Flat, ext: Flat, base: Flat | null, opt: { canPull?: (k: string, v: Prim) => boolean; canPush?: (k: string, v: Prim) => boolean } = {}): Merge {
  const r: Merge = { pull: {}, push: {}, base: {}, conflicts: [] };
  const keys = new Set([...Object.keys(nos), ...Object.keys(ext)]);
  for (const k of keys) {
    const n = nos[k] ?? null;
    const e = ext[k] ?? null;
    const b = base && k in base ? base[k] : e;
    if (n === e) r.base[k] = n;
    else if (e !== b) {
      if (opt.canPull?.(k, e) === false) r.base[k] = b;
      else {
        r.pull[k] = e;
        r.base[k] = e;
        if (n !== b) r.conflicts.push(k);
      }
    } else if (opt.canPush?.(k, n) === false) r.base[k] = b;
    else {
      r.push[k] = n;
      r.base[k] = n;
    }
  }
  return r;
}

const DAY = 86_400_000;

// ───────── COATEX：案件 ─────────

export function nosMqFlat(p: MqProject, fy: number): Flat {
  const f: Flat = { name: p.name, month: p.month, p: normNum(p.p), status: p.status, area: p.area ?? null, contractDate: p.contractDate ?? null, nextYear: p.fy === fy + 1 };
  for (const k of VK) f[`v.${k}`] = normNum(p.v[k]);
  return f;
}
export function extMqFlat(x: Obj): Flat {
  const v = isObj(x.v) ? x.v : {};
  const f: Flat = { name: str(x.name) ?? "（名前なし）", month: Math.min(11, Math.max(0, Math.round(normNum(x.month)))), p: normNum(x.p), status: String(x.status ?? ""), area: str(x.area), contractDate: str(x.contractDate), nextYear: x.nextYear === true };
  for (const k of VK) f[`v.${k}`] = normNum(v[k]);
  return f;
}
export function flatToCoatex(f: Flat): CoatexProjectIn {
  const v: Record<string, number> = {};
  for (const k of VK) v[k] = Number(f[`v.${k}`] ?? 0);
  return { name: String(f.name ?? ""), month: Number(f.month ?? 0), p: Number(f.p ?? 0), v, status: String(f.status ?? "見積中"), area: f.area == null ? undefined : String(f.area), contractDate: f.contractDate == null ? undefined : String(f.contractDate), nextYear: f.nextYear === true || undefined };
}
const mqCanPull = (k: string, v: Prim) => (k === "status" ? (MQ_STATUSES as readonly string[]).includes(String(v)) : k === "area" ? v === null || YAMANASHI.some((a) => a.id === v) : k === "contractDate" ? v === null || /^\d{4}-\d{2}$/.test(String(v)) : true);

/** こちらの案件に、写す項目を当てる */
export function applyMqPull(p: MqProject, pull: Flat, fy: number, now: string): MqProject {
  const q: MqProject = { ...p, v: { ...p.v }, updatedAt: now };
  for (const [k, v] of Object.entries(pull)) {
    if (k.startsWith("v.")) q.v[k.slice(2) as (typeof VK)[number]] = Number(v);
    else if (k === "nextYear") q.fy = v === true ? fy + 1 : fy;
    else if (k === "name") q.name = String(v);
    else if (k === "month") q.month = Number(v);
    else if (k === "p") q.p = Number(v);
    else if (k === "status") q.status = v as MqStatus;
    else if (k === "area") q.area = v == null ? undefined : String(v);
    else if (k === "contractDate") q.contractDate = v == null ? undefined : String(v);
  }
  // 原価の内訳をCOATEXから写したら、自動計算で上書きしない
  if (Object.keys(pull).some((k) => k.startsWith("v."))) q.manual = { ...q.manual, varRoy: true, fixRoy: true, fee: true };
  return q;
}

export interface MqPlan {
  /** こちらで入れ替える案件（新規・変更） */
  put: MqProject[];
  /** こちらで消す案件（COATEXで消されたもの） */
  del: string[];
  ops: MqOp[];
  /** 書き込みが済んだあとに付けるつながり（nosId → base。新規はIDが返ってきてから） */
  after: Record<string, { id?: number; base: string; pushed: boolean }>;
  notices: string[];
}

export function planMq(input: { fy: number; nos: MqProject[]; ext: unknown[]; ignore: number[]; now: string; workType: (name: string) => MqProject["workType"] }): MqPlan {
  const { fy, now } = input;
  const plan: MqPlan = { put: [], del: [], ops: [], after: {}, notices: [] };
  const ext = input.ext.filter(isObj).filter((x) => typeof x.id === "number");
  const extById = new Map(ext.map((x) => [x.id as number, x]));
  const nosById = new Map(input.nos.map((p) => [p.id, p]));
  const linked = new Set<number>();
  for (const p of input.nos) if (p.ext?.id) linked.add(p.ext.id);

  for (const p of input.nos) {
    if (p.ext?.id === 0) continue; // つながないと決めたもの
    const inScope = p.fy === fy || p.fy === fy + 1;
    if (p.ext) {
      const x = extById.get(p.ext.id);
      if (!x) {
        if (p.ext.pushedAt && Date.parse(now) - Date.parse(p.ext.pushedAt) < DAY) {
          // 書いた直前に、あちらの古い画面からの保存で消えた可能性 → もう一度書く
          const f = nosMqFlat(p, fy);
          plan.ops.push({ op: "upsert", id: p.ext.id, nosId: p.id, project: flatToCoatex(f) });
          plan.after[p.id] = { id: p.ext.id, base: enc(f), pushed: true };
          plan.notices.push(`「${p.name}」が旧COATEXで見つからなかったため、もう一度書き込みました（旧COATEXの古い画面からの保存で消えた可能性があります）`);
        } else {
          plan.del.push(p.id);
          plan.notices.push(`「${p.name}」は旧COATEXで削除されたため、こちらでも削除しました`);
        }
        continue;
      }
      const m = merge3(nosMqFlat(p, fy), extMqFlat(x), dec(p.ext.base), { canPull: mqCanPull });
      if (Object.keys(m.pull).length) plan.put.push({ ...applyMqPull(p, m.pull, fy, now), ext: { ...p.ext, base: enc(m.base) } });
      if (Object.keys(m.push).length) {
        plan.ops.push({ op: "upsert", id: p.ext.id, nosId: p.id, project: flatToCoatex({ ...extMqFlat(x), ...m.push }) });
        plan.after[p.id] = { id: p.ext.id, base: enc(m.base), pushed: true };
      } else if (!Object.keys(m.pull).length && enc(m.base) !== p.ext.base) plan.after[p.id] = { id: p.ext.id, base: enc(m.base), pushed: false };
      if (m.conflicts.length) plan.notices.push(`「${p.name}」は旧COATEXとこちらの両方で変わっていたため、旧COATEXの内容にそろえました`);
      continue;
    }
    if (!inScope) continue;
    // 別の端末が先に書いていたら、それにつなぐ
    const mine = ext.find((x) => x.nosId === p.id && !linked.has(x.id as number));
    if (mine) {
      linked.add(mine.id as number);
      plan.after[p.id] = { id: mine.id as number, base: enc(extMqFlat(mine)), pushed: false };
      continue;
    }
    const f = nosMqFlat(p, fy);
    plan.ops.push({ op: "upsert", nosId: p.id, project: flatToCoatex(f) });
    plan.after[p.id] = { base: enc(f), pushed: true };
  }

  // COATEXにだけある案件 → こちらに取り込む
  for (const x of ext) {
    const id = x.id as number;
    if (linked.has(id) || input.ignore.includes(id)) continue;
    if (typeof x.nosId === "string" && nosById.get(x.nosId)?.ext?.id === 0) continue;
    const f = extMqFlat(x);
    const old = nosById.get(`coatex-${fy}-${id}`) ?? nosById.get(`coatex-${fy - 1}-${id}`);
    if (old && !old.ext) {
      // 以前「COATEXから写す」で取り込んだもの → つないで、COATEXの内容にそろえる
      const m = merge3(nosMqFlat(old, fy), f, nosMqFlat(old, fy), { canPull: mqCanPull });
      plan.put.push({ ...applyMqPull(old, m.pull, fy, now), ext: { id, base: enc(m.base) } });
      continue;
    }
    const nid = typeof x.nosId === "string" && !nosById.has(x.nosId) ? x.nosId : `coatex-${fy}-${id}`;
    const status = (MQ_STATUSES as readonly string[]).includes(String(f.status)) ? (f.status as MqStatus) : "見積中";
    const area = f.area && YAMANASHI.some((a) => a.id === f.area) ? String(f.area) : undefined;
    const p: MqProject = {
      id: nid,
      fy: f.nextYear ? fy + 1 : fy,
      name: String(f.name),
      month: Number(f.month),
      p: Number(f.p),
      v: newV(),
      status,
      area,
      contractDate: f.contractDate && /^\d{4}-\d{2}$/.test(String(f.contractDate)) ? String(f.contractDate) : undefined,
      workType: input.workType(String(f.name)),
      memo: "COATEXで登録",
      manual: { varRoy: true, fixRoy: true, fee: true },
      createdAt: now,
      updatedAt: now,
    };
    for (const k of VK) p.v[k] = Number(f[`v.${k}`]);
    plan.put.push({ ...p, ext: { id, base: enc(nosMqFlat(p, fy)) } });
  }
  return plan;
}

// ───────── COATEX：固定費・目標など ─────────

export interface BookPlan {
  pull: Record<string, unknown>;
  push: Record<string, unknown>;
  base: Record<string, string>;
  conflicts: string[];
}
/** nos / ext は bookValue でそろえた値。base は MqBook.ext */
export function planBook(nos: Record<string, unknown>, ext: Record<string, unknown>, base: Record<string, string> | undefined, keys: string[]): BookPlan {
  const r: BookPlan = { pull: {}, push: {}, base: {}, conflicts: [] };
  for (const k of keys) {
    const nf = flatten(nos[k]);
    const ef = flatten(ext[k]);
    const b = dec(base?.[k]);
    const m = merge3(nf, ef, b);
    // base が無い（初めて）ときは、あちら（COATEX）の内容にそろえる
    const mm = b ? m : merge3(nf, ef, nf);
    if (Object.keys(mm.pull).length) r.pull[k] = unflatten({ ...nf, ...mm.pull });
    if (Object.keys(mm.push).length) r.push[k] = unflatten({ ...ef, ...mm.push });
    r.base[k] = enc(mm.base);
    if (mm.conflicts.length) r.conflicts.push(k);
  }
  return r;
}

// ───────── ANDON ─────────

export const ANDON_FIELDS = ["name", "customer_name", "occurred_at", "address", "source", "building_age", "customer_age_range", "work_content", "construction_period", "status", "won_at", "contract_amount", "lost_at", "lost_reason", "lost_reason_detail"] as const;

const date10 = (x: unknown) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);

export function nosAndonFlat(t: AndonTrack, c: Case, cu: Customer | undefined, pr: Property | undefined): Flat {
  return {
    name: c.title,
    customer_name: str(cu?.name),
    // 発生日が無い案件に、登録日・取り込んだ日を入れない
    occurred_at: date10(c.inquiryDate),
    address: str(pr?.address),
    source: c.source ?? null,
    building_age: str(t.buildingAge),
    customer_age_range: str(t.customerAgeRange),
    work_content: str(t.workContent),
    construction_period: str(t.constructionPeriod),
    status: t.status,
    won_at: date10(t.wonAt),
    contract_amount: t.contractAmount == null ? null : normNum(t.contractAmount),
    lost_at: date10(t.lostAt),
    lost_reason: str(t.lostReason),
    lost_reason_detail: str(t.lostDetail),
  };
}
export function extAndonFlat(x: Obj): Flat {
  const nm = (o: unknown) => (isObj(o) ? str(o.name) : null);
  return {
    name: str(x.name) ?? "（名前なし）",
    customer_name: str(x.customer_name),
    occurred_at: date10(x.occurred_at),
    address: str(x.address),
    source: nm(x.source),
    building_age: str(x.building_age),
    customer_age_range: str(x.customer_age_range),
    work_content: str(x.work_content),
    construction_period: str(x.construction_period),
    status: str(x.status) ?? "進行中",
    won_at: date10(x.won_at),
    contract_amount: x.contract_amount == null ? null : normNum(x.contract_amount),
    lost_at: date10(x.lost_at),
    lost_reason: nm(x.lost_reason),
    lost_reason_detail: str(x.lost_reason_detail),
  };
}

const normProc = (s: unknown): ProcStatus => (s === "進行中" || typeof s !== "string" ? "未完了" : (s as ProcStatus));
export function nosProcFlat(p: AndonProcess): Flat {
  return { status: normProc(p.status), due_date: date10(p.dueDate), note: str(p.note), skip_reason: str(p.skipReason), problem_note: str(p.problemNote) };
}
export function extProcFlat(x: Obj): Flat {
  return { status: normProc(x.status), due_date: date10(x.due_date), note: str(x.note), skip_reason: str(x.skip_reason), problem_note: str(x.problem_note) };
}
/** 理由・問題の内容は、状態を書くときに一緒に送る。ここ単独ではあちらへ書かない（ANDONで直したらこちらに写す） */
const procCanPush = (k: string) => k !== "skip_reason" && k !== "problem_note";

export interface ProcPush {
  processId: string;
  name: string;
  action: "complete" | "skip" | "hold" | "problem" | "reopen" | "update";
  reason?: string;
  note?: string | null;
  due_date?: string | null;
}
export interface TrackPlan {
  caseId: string;
  /** こちらに写す（案件の項目） */
  pull: Flat;
  /** こちらに写す（工程名 → 工程の内容。ANDONの値そのもの） */
  pullProcs: Record<string, { status: ProcStatus; completedAt?: string; dueDate?: string; note?: string; skipReason?: string; problemNote?: string }>;
  /** あちらに書く（案件の項目） */
  push: Flat;
  pushProcs: ProcPush[];
  /** ANDONで追加された工程（こちらに無いもの）。after＝ANDONでその前にある工程名 */
  addProcs: { name: string; category: string; after: string | null; status: ProcStatus; completedAt?: string; dueDate?: string; note?: string; skipReason?: string; problemNote?: string }[];
  ext: NonNullable<AndonTrack["ext"]>;
  conflicts: string[];
}

export interface AndonLookups {
  /** ANDONの発生源の名前 */
  sources: Set<string>;
  /** ANDONの失注理由の名前 */
  lostReasons: Set<string>;
}

const ANDON_STATUSES_SET = new Set(["進行中", "成約", "施工中", "工事完了・最終確認", "完了", "保留", "失注", "取消"]);
function canPullAndon(k: string, v: Prim) {
  // 発生源はANDONの名前をそのまま受け取る（1案件に1つ）
  if (k === "source") return v !== null && String(v).trim() !== "";
  if (k === "name") return !!v;
  if (k === "customer_name" || k === "address") return v !== null;
  if (k === "status") return ANDON_STATUSES_SET.has(String(v));
  return true;
}
function canPushAndon(lk: AndonLookups) {
  return (k: string, v: Prim) => {
    if (k === "source") return v === null || lk.sources.has(String(v));
    if (k === "lost_reason") return v === null || lk.lostReasons.has(String(v));
    if (k === "name") return !!v;
    // 発生日が空のときにANDONの発生日を消さない
    if (k === "occurred_at") return v !== null;
    return true;
  };
}

/** つながっている1件の突き合わせ */
export function planTrack(t: AndonTrack & { ext: NonNullable<AndonTrack["ext"]> }, c: Case, cu: Customer | undefined, pr: Property | undefined, x: Obj, lk: AndonLookups): TrackPlan {
  const m = merge3(nosAndonFlat(t, c, cu, pr), extAndonFlat(x), dec(t.ext.base), { canPull: canPullAndon, canPush: canPushAndon(lk) });
  const plan: TrackPlan = { caseId: c.id, pull: m.pull, push: m.push, pullProcs: {}, pushProcs: [], addProcs: [], ext: { ...t.ext, base: enc(m.base), procs: { ...t.ext.procs } }, conflicts: m.conflicts.length ? ["案件"] : [] };
  const extProcs = new Map((Array.isArray(x.processes) ? x.processes : []).filter(isObj).map((p) => [String(p.name), p]));
  for (const p of t.processes) {
    const e = extProcs.get(p.name);
    if (!e) continue;
    const nf = nosProcFlat(p);
    const pb = dec(t.ext.procs[p.name]);
    // 前の記録に理由の欄が無ければ（古い記録）、こちらの値を前回とみなす → 違えばANDONの内容を写す
    if (pb) for (const k of ["skip_reason", "problem_note"]) if (!(k in pb)) pb[k] = nf[k];
    const pm = merge3(nf, extProcFlat(e), pb, { canPush: procCanPush });
    plan.ext.procs[p.name] = enc(pm.base);
    if (pm.conflicts.length) plan.conflicts.push(p.name);
    if (Object.keys(pm.pull).length) {
      const st = normProc(e.status);
      plan.pullProcs[p.name] = { status: st, completedAt: str(e.completed_at) ?? undefined, dueDate: date10(e.due_date) ?? undefined, note: str(e.note) ?? undefined, skipReason: str(e.skip_reason) ?? undefined, problemNote: str(e.problem_note) ?? undefined };
    }
    if (Object.keys(pm.push).length) {
      const pid = String(e.id);
      if ("status" in pm.push) {
        const s = pm.push.status as ProcStatus;
        const action = s === "完了" ? "complete" : s === "不要" ? "skip" : s === "保留" ? "hold" : s === "問題あり" ? "problem" : "reopen";
        plan.pushProcs.push({ processId: pid, name: p.name, action, reason: s === "不要" ? p.skipReason : s === "問題あり" ? p.problemNote : undefined });
      }
      if ("note" in pm.push || "due_date" in pm.push) plan.pushProcs.push({ processId: pid, name: p.name, action: "update", note: str(p.note), due_date: date10(p.dueDate) });
    }
  }
  // ANDONで追加された工程は、こちらにも同じ並びで足す
  const mine = new Set(t.processes.map((p) => p.name));
  const ordered = [...extProcs.values()].sort((a, b) => normNum(a.sort_order) - normNum(b.sort_order));
  let prev: string | null = null;
  for (const e of ordered) {
    const name = String(e.name);
    if (!mine.has(name)) {
      plan.addProcs.push({ name, category: str(e.category) ?? "ANDON", after: prev, status: normProc(e.status), completedAt: str(e.completed_at) ?? undefined, dueDate: date10(e.due_date) ?? undefined, note: str(e.note) ?? undefined, skipReason: str(e.skip_reason) ?? undefined, problemNote: str(e.problem_note) ?? undefined });
      plan.ext.procs[name] = enc(extProcFlat(e));
    }
    prev = name;
  }
  return plan;
}

/** ANDONの状態 → こちらの案件状況（先に進める方向だけ） */
export function caseStatusOfAndon(s: AndonStatus): "契約" | "施工中" | "完工" | "失注" | null {
  return s === "成約" ? "契約" : s === "施工中" || s === "工事完了・最終確認" ? "施工中" : s === "完了" ? "完工" : s === "失注" || s === "取消" ? "失注" : null;
}

/** ANDONの案件から、こちらに作る案件の材料 */
export function importFromAndon(x: Obj): { title: string; customerName: string; address: string; inquiryDate: string | null; source?: InquirySource; flat: Flat } {
  const f = extAndonFlat(x);
  const name = String(f.name);
  const customerName = String(f.customer_name ?? name.replace(/\s*(様邸|邸|様).*$/, ""));
  return { title: name, customerName, address: String(f.address ?? ""), inquiryDate: f.occurred_at as string | null, source: canPullAndon("source", f.source) ? String(f.source) : undefined, flat: f };
}

/** 名前の比べ方：地名（「都留市　」など）・空白・敬称・工事名を除いた「お名前の部分」 */
export function nameKey(s: string): string {
  let t = s.normalize("NFKC").trim();
  // 先頭の地名＋区切り（例：都留市　山下米平様邸 / 山梨県都留市 山下様）
  t = t.replace(/^(\S{1,4}[都道府県])?\S{1,6}?[市町村区郡]\s+/, "");
  return t
    .replace(/\s/g, "")
    .replace(/(様邸|邸|様|さん|殿).*$/, "");
}

/** 名前で同じ案件らしいものを探す（地名の有無・空白・「様邸」の違いは同じとみなす） */
export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ka = nameKey(a);
  const kb = nameKey(b);
  if (ka.length < 2 || kb.length < 2) return false;
  if (ka === kb) return true;
  if (ka.length < 3 || kb.length < 3) return false;
  // 片方に地名や工事名がくっついているとき（区切りなし）
  // 後ろが同じときは、前についているのが地名（2文字以上で「市・町・村・区・郡・県」で終わる）のときだけ
  const place = (long: string, short: string) => long.endsWith(short) && /^\S{2,}[都道府県市町村区郡]$/.test(long.slice(0, long.length - short.length));
  return ka.startsWith(kb) || kb.startsWith(ka) || place(ka, kb) || place(kb, ka);
}

const RESOLVED = new Set(["完了", "不要"]);
/**
 * あとから同じ案件だとわかってつなぐときの「前回の値」。
 * - 工程：どちらか片方だけ完了/不要なら、進んでいる方にそろえる。それ以外はANDONにそろえる
 * - 案件の項目：ANDONにそろえる。ただしANDONが空で、こちらに入っているものはANDONへ書く
 */
export function linkBases(nos: Flat, ext: Flat, nosProcs: Record<string, Flat>, extProcs: Record<string, Flat>): { base: Flat; procs: Record<string, Flat> } {
  const pick = (n: Flat, e: Flat) => {
    const b: Flat = {};
    for (const k of new Set([...Object.keys(n), ...Object.keys(e)])) {
      const nv = n[k] ?? null;
      const ev = e[k] ?? null;
      b[k] = (ev === null || ev === "") && nv !== null && nv !== "" ? ev : nv;
    }
    return b;
  };
  const procs: Record<string, Flat> = {};
  for (const [name, e] of Object.entries(extProcs)) {
    const n = nosProcs[name];
    if (!n) continue;
    const b = pick(n, e);
    const nr = RESOLVED.has(String(n.status));
    const er = RESOLVED.has(String(e.status));
    // こちらだけ進んでいる → base をANDONの値に（＝こちらが変わった扱いでANDONへ書く）
    if (nr && !er) b.status = e.status;
    // それ以外（ANDONだけ進んでいる・どちらも同じくらい）→ base をこちらの値に（＝ANDONの内容を写す）
    else b.status = n.status;
    procs[name] = b;
  }
  return { base: pick(nos, ext), procs };
}