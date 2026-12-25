"use client";
/**
 * 案件進捗（ANDON方式）の操作
 * - syncAndon：案件ごとの工程表を用意し、システム内で起きたことから工程を自動で進める
 * - actOnProcess：完了・不要・保留・問題あり・未完了に戻す（ANDONと同じ）
 */
import { getState, update, type AppState } from "./state";
import { applyAuto, deriveStatus, newTrack, stampText, SYSTEM_ACTOR, type AndonConfig, type AndonContext, type AndonStatus, type AndonTrack } from "../domain/andon";
import { CASE_STATUSES, type CaseStatus } from "../domain/types";
import { nowIso, todayIso, uid } from "../util/id";
import { createCustomerWithCase } from "./actions";
import type { InquirySource } from "../domain/types";

function ctxOf(s: AppState): AndonContext {
  return {
    cases: s.cases,
    properties: s.properties,
    surveys: s.surveys,
    reports: s.reports,
    estimates: s.estimates,
    contracts: s.contracts,
    subOrders: s.subOrders,
    orders: s.orders,
    siteSheets: s.siteSheets,
    users: s.users,
    customers: s.customers,
  };
}

/** 全案件の工程表を用意し、自動で進める（変化があるときだけ保存） */
export function syncAndon() {
  const s = getState();
  if (!s.andonConfig) return;
  const today = todayIso();
  const ctx = ctxOf(s);
  const byCase = new Map(s.andonTracks.map((t) => [t.caseId, t]));
  const changed: AndonTrack[] = [];
  for (const c of s.cases) {
    const cur = byCase.get(c.id);
    const base = cur ?? newTrack(c.id, s.andonConfig, c.createdAt);
    const next = applyAuto(base, ctx, today);
    if (!cur || next !== cur) changed.push(next);
  }
  if (!changed.length) return;
  update((d) => {
    for (const t of changed) {
      const i = d.andonTracks.findIndex((x) => x.id === t.id);
      if (i >= 0) d.andonTracks[i] = t;
      else d.andonTracks.push(t);
    }
  });
}

const idx = (st: CaseStatus) => CASE_STATUSES.indexOf(st);
/** 工程の操作に合わせて、NISHIYAMA OS の案件状況も進める（後戻りはさせない） */
export function advanceCaseTo(d: AppState, caseId: string, to: CaseStatus, lostReason?: string) {
  const c = d.cases.find((x) => x.id === caseId);
  if (!c) return;
  if (to === "失注") {
    if (c.status === "失注") return;
    c.status = "失注";
    if (lostReason) c.lostReason = lostReason;
  } else if (c.status !== "失注" && idx(c.status) < idx(to)) c.status = to;
  else return;
  c.updatedAt = nowIso();
}

export type ProcAction = "complete" | "skip" | "hold" | "problem" | "reopen";

export function actOnProcess(caseId: string, processIds: string[], action: ProcAction, opts: { actorId: string; reason?: string; lostReason?: string; contract?: { amount: number; period: string } }) {
  const now = nowIso();
  const today = todayIso();
  update((d) => {
    const t = d.andonTracks.find((x) => x.caseId === caseId);
    if (!t) return;
    for (const pid of processIds) {
      const p = t.processes.find((x) => x.id === pid);
      if (!p) continue;
      const from = p.status;
      let detail = "";
      switch (action) {
        case "complete":
          Object.assign(p, { status: "完了", actualAssigneeId: opts.actorId, completedAt: now, problemNote: undefined, note: opts.reason ?? (p.note || stampText(now, nameOf(d, opts.actorId), "完了")), auto: undefined });
          detail = opts.reason ? `完了：${opts.reason}` : "完了";
          break;
        case "skip":
          Object.assign(p, { status: "不要", actualAssigneeId: opts.actorId, completedAt: now, skipReason: opts.reason || undefined, auto: undefined });
          detail = opts.reason ? `不要：${opts.reason}` : "不要";
          break;
        case "hold":
          Object.assign(p, { status: "保留", note: opts.reason ?? p.note });
          detail = opts.reason ? `保留：${opts.reason}` : "保留";
          break;
        case "problem":
          Object.assign(p, { status: "問題あり", problemNote: opts.reason || undefined });
          detail = opts.reason ? `問題あり：${opts.reason}` : "問題あり";
          break;
        case "reopen":
          Object.assign(p, { status: "未完了", actualAssigneeId: undefined, completedAt: undefined, skipReason: undefined, problemNote: undefined, auto: undefined, noAuto: true });
          detail = "未完了に戻す";
          break;
      }
      p.updatedAt = now;
      t.logs.unshift({ id: uid("al"), at: now, processId: p.id, processName: p.name, fromStatus: from, toStatus: p.status, detail, by: opts.actorId });

      if (action === "reopen") continue;
      const ns = deriveStatus(p.name, action);
      if (ns) {
        if (t.status !== ns) t.logs.unshift({ id: uid("al"), at: now, fromStatus: t.status, toStatus: ns, detail: `「${p.name}」が${detail}になったため自動更新`, by: opts.actorId });
        t.status = ns;
        if (ns === "成約") {
          t.wonAt = today;
          if (opts.contract) {
            t.contractAmount = opts.contract.amount;
            t.constructionPeriod = opts.contract.period;
          }
          advanceCaseTo(d, caseId, "契約");
        }
        if (ns === "失注") {
          t.lostAt = today;
          t.lostReason = opts.lostReason;
          t.lostDetail = opts.reason;
          advanceCaseTo(d, caseId, "失注", [opts.lostReason, opts.reason].filter(Boolean).join("：") || undefined);
        }
        if (ns === "施工中") advanceCaseTo(d, caseId, "施工中");
        if (ns === "完了") advanceCaseTo(d, caseId, "完工");
      }
    }
    t.updatedAt = now;
    if (t.logs.length > 300) t.logs.length = 300;
  });
}

export function updateProcess(caseId: string, processId: string, patch: { plannedAssigneeId?: string | null; note?: string; dueDate?: string | null }, actorId: string) {
  const now = nowIso();
  update((d) => {
    const t = d.andonTracks.find((x) => x.caseId === caseId);
    const p = t?.processes.find((x) => x.id === processId);
    if (!t || !p) return;
    if ("plannedAssigneeId" in patch) p.plannedAssigneeId = patch.plannedAssigneeId || undefined;
    if ("note" in patch) p.note = patch.note || undefined;
    if ("dueDate" in patch) p.dueDate = patch.dueDate || undefined;
    p.updatedAt = now;
    t.updatedAt = now;
    t.logs.unshift({ id: uid("al"), at: now, processId, processName: p.name, detail: "予定担当者・期限・補足を更新", by: actorId });
  });
}

/** 案件状態の手動変更（訂正用。成約・失注は日付・金額・理由も） */
export function changeAndonStatus(caseId: string, payload: { status: AndonStatus; wonAt?: string; contractAmount?: number; lostAt?: string; lostReason?: string; lostDetail?: string }, actorId: string) {
  const now = nowIso();
  update((d) => {
    const t = d.andonTracks.find((x) => x.caseId === caseId);
    if (!t) return;
    const from = t.status;
    Object.assign(t, payload);
    t.updatedAt = now;
    t.logs.unshift({ id: uid("al"), at: now, fromStatus: from, toStatus: payload.status, detail: payload.status === "成約" ? "成約" : payload.status === "失注" ? "失注" : `案件状態を「${payload.status}」に変更`, by: actorId });
    if (payload.status === "成約") advanceCaseTo(d, caseId, "契約");
    if (payload.status === "失注") advanceCaseTo(d, caseId, "失注", [payload.lostReason, payload.lostDetail].filter(Boolean).join("：") || undefined);
    if (payload.status === "施工中") advanceCaseTo(d, caseId, "施工中");
    if (payload.status === "完了") advanceCaseTo(d, caseId, "完工");
  });
}

/** 基本情報の訂正（案件・お客様・物件の情報も一緒に直す） */
export function editAndonInfo(
  caseId: string,
  v: { title: string; customerName: string; inquiryDate?: string; source?: string; address: string; builtYear?: number; customerAgeRange?: string; workContent?: string; constructionPeriod?: string },
  actorId: string,
) {
  const now = nowIso();
  update((d) => {
    const c = d.cases.find((x) => x.id === caseId);
    const t = d.andonTracks.find((x) => x.caseId === caseId);
    if (!c || !t) return;
    c.title = v.title;
    c.inquiryDate = v.inquiryDate || undefined;
    c.source = (v.source || undefined) as typeof c.source;
    c.updatedAt = now;
    const cu = d.customers.find((x) => x.id === c.customerId);
    if (cu) {
      cu.name = v.customerName;
      cu.updatedAt = now;
    }
    const pr = d.properties.find((x) => x.id === c.propertyId);
    if (pr) {
      pr.address = v.address;
      pr.builtYear = v.builtYear;
      pr.updatedAt = now;
    }
    t.customerAgeRange = v.customerAgeRange || undefined;
    t.workContent = v.workContent || undefined;
    t.constructionPeriod = v.constructionPeriod || undefined;
    t.updatedAt = now;
    t.logs.unshift({ id: uid("al"), at: now, detail: "基本情報を更新", by: actorId });
  });
}

/** 工程表を作り直す（今の工程マスターで。システムで起きたことは自動で反映し直す） */
export function resetTrack(caseId: string, actorId: string) {
  const s = getState();
  const now = nowIso();
  const fresh = newTrack(caseId, s.andonConfig, now);
  fresh.logs.unshift({ id: uid("al"), at: now, detail: "工程表を作り直した", by: actorId });
  update((d) => {
    const i = d.andonTracks.findIndex((x) => x.caseId === caseId);
    if (i >= 0) d.andonTracks[i] = fresh;
    else d.andonTracks.push(fresh);
  });
  syncAndon();
}

export function updateAndonConfig(fn: (c: AndonConfig) => void) {
  update((d) => fn(d.andonConfig), { action: "進捗管理の設定を変更", entity: "andonConfig" });
}

/** 対応者に選べる人：ログインできる社員＋ANDONの社員・手で入れた名前（同じ名前は1人に） */
export function staffList(s: AppState): { id: string; name: string }[] {
  const out = s.users.map((u) => ({ id: u.id, name: u.name }));
  const key = (n: string) => n.replace(/[\s　]/g, "");
  const seen = new Set(out.map((u) => key(u.name)));
  for (const x of s.settings.staff ?? []) {
    if (!x.name.trim() || seen.has(key(x.name))) continue;
    seen.add(key(x.name));
    out.push({ id: x.id, name: x.name });
  }
  return out;
}
const nameOf = (s: AppState, id?: string) => s.users.find((u) => u.id === id)?.name ?? s.settings.staff?.find((x) => x.id === id)?.name;
export const actorName = (s: AppState, id?: string) => (id === SYSTEM_ACTOR ? "自動" : (nameOf(s, id) ?? "―"));

/** ANDONと同じ「新規案件登録」：顧客・物件・案件をまとめて作り、工程表を用意する */
export function createAndonCase(v: {
  title: string;
  customerName: string;
  inquiryDate: string;
  source?: InquirySource;
  address: string;
  builtYear?: number;
  customerAgeRange?: string;
  workContent?: string;
  constructionPeriod?: string;
}) {
  const { caseId } = createCustomerWithCase({
    customer: { name: v.customerName, address: v.address },
    property: { address: v.address, buildingType: "戸建", structure: "", builtYear: v.builtYear },
    caseTitle: v.title,
    source: v.source,
  });
  const s = getState();
  const c = s.cases.find((x) => x.id === caseId)!;
  const track = newTrack(caseId, s.andonConfig, c.createdAt);
  track.customerAgeRange = v.customerAgeRange || undefined;
  track.workContent = v.workContent || undefined;
  track.constructionPeriod = v.constructionPeriod || undefined;
  update((d) => {
    const cc = d.cases.find((x) => x.id === caseId);
    if (cc) cc.inquiryDate = v.inquiryDate || cc.inquiryDate;
    d.andonTracks.push(track);
  });
  syncAndon();
  return caseId;
}

// ───── 完工ボタン（営業速報・実績の「完工」） ─────
const COMPLETION_PROC = "完工処理";

/** 完工を確定する：完工日・完工金額（税抜）を記録し、案件を「完工」にする。「完工処理」の工程も完了にする */
export function confirmCompletion(caseId: string, v: { date: string; amount: number }, actorId: string) {
  const now = nowIso();
  update(
    (d) => {
      const c = d.cases.find((x) => x.id === caseId);
      if (!c) return;
      const t = d.andonTracks.find((x) => x.caseId === caseId);
      const p = t?.processes.find((x) => x.name === COMPLETION_PROC);
      const closeProc = !!p && p.status !== "完了" && p.status !== "不要";
      c.kpi = { ...c.kpi, completion: { date: v.date, amount: Math.round(v.amount), at: now, by: actorId, prevStatus: c.status, closedProcess: closeProc || undefined } };
      if (c.status !== "完工") c.status = "完工";
      c.updatedAt = now;
      if (t && p && closeProc) {
        const from = p.status;
        Object.assign(p, { status: "完了", actualAssigneeId: actorId, completedAt: now, updatedAt: now, problemNote: undefined, auto: undefined, note: p.note || stampText(now, nameOf(d, actorId), "完了") });
        t.logs.unshift({ id: uid("al"), at: now, processId: p.id, processName: p.name, fromStatus: from, toStatus: "完了", detail: "完工ボタンで完了", by: actorId });
      }
      if (t) {
        t.logs.unshift({ id: uid("al"), at: now, detail: `完工を確定（完工日 ${v.date}・完工金額 ${Math.round(v.amount).toLocaleString()}円 税抜）`, by: actorId });
        t.updatedAt = now;
      }
    },
    { action: "完工を確定", entity: "case", entityId: caseId, detail: JSON.stringify(v) },
  );
}

/** 完工の取り消し：記録を消し、案件の状態と「完工処理」の工程を元に戻す */
export function undoCompletion(caseId: string, actorId: string) {
  const now = nowIso();
  update(
    (d) => {
      const c = d.cases.find((x) => x.id === caseId);
      const done = c?.kpi?.completion;
      if (!c || !done) return;
      const rest = { ...c.kpi };
      delete rest.completion;
      c.kpi = rest;
      if (done.prevStatus && c.status === "完工") c.status = done.prevStatus;
      c.updatedAt = now;
      const t = d.andonTracks.find((x) => x.caseId === caseId);
      const p = t?.processes.find((x) => x.name === COMPLETION_PROC);
      if (t && p && done.closedProcess && p.status === "完了") {
        Object.assign(p, { status: "未完了", actualAssigneeId: undefined, completedAt: undefined, noAuto: true, updatedAt: now });
        t.logs.unshift({ id: uid("al"), at: now, processId: p.id, processName: p.name, fromStatus: "完了", toStatus: "未完了", detail: "完工の取り消しで未完了に戻す", by: actorId });
      }
      if (t) {
        t.logs.unshift({ id: uid("al"), at: now, detail: "完工を取り消し", by: actorId });
        t.updatedAt = now;
      }
    },
    { action: "完工を取り消し", entity: "case", entityId: caseId },
  );
}

/** 集計用の値（発生日・発生源・見積日・契約日・金額など）を手で直す */
export function patchCaseKpi(caseId: string, v: { inquiryDate?: string | null; source?: string | null; kpi?: Partial<NonNullable<import("../domain/types").Case["kpi"]>> }) {
  update(
    (d) => {
      const c = d.cases.find((x) => x.id === caseId);
      if (!c) return;
      if (v.inquiryDate !== undefined) c.inquiryDate = v.inquiryDate || undefined;
      if (v.source !== undefined) c.source = v.source || undefined;
      if (v.kpi) {
        const k = { ...c.kpi, ...v.kpi };
        for (const key of Object.keys(k) as (keyof typeof k)[]) if (k[key] === undefined || k[key] === null || (k[key] as unknown) === "") delete k[key];
        c.kpi = k;
      }
      c.updatedAt = nowIso();
    },
    { action: "集計の項目を入力", entity: "case", entityId: caseId, detail: JSON.stringify(v) },
  );
}
