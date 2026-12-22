"use client";
/**
 * 追加見積（契約後の追加依頼）
 * - 承認済みにしたときだけ、契約の追加工事（Contract.additions）に入れる → 請求・経営管理・ANDONの契約金額に反映
 * - 登録・状態を変えたときは、ANDONに「誰が・いつ・○○様の追加見積（金額）」を記録する
 */
import { getState, update, type AppState } from "./state";
import { advanceCase, currentUser, nextEstimateNumber } from "./actions";
import { pullAddition, pushAddition } from "./actions-sales";
import { can } from "../domain/permissions";
import { additionFigures, additionId, additionWork, nextAdditionNo } from "../domain/additions";
import { stampText } from "../domain/andon";
import { computePlanTotals } from "../domain/estimate-calc";
import type { AdditionState, Estimate } from "../domain/types";
import { addDays, nowIso, todayIso, uid } from "../util/id";

/** 追加見積を足せる契約（締結済のうち一番新しいもの） */
export function contractForAddition(s: Pick<AppState, "contracts">, caseId: string) {
  return s.contracts.filter((c) => c.caseId === caseId && c.status === "締結済").sort((a, b) => b.contractDate.localeCompare(a.contractDate))[0];
}

const yenStr = (n: number) => `${n.toLocaleString("ja-JP")}円`;

/** ANDONの記録（ログ＋「契約」工程の補足に1行足す。補足はANDON本体にも送られる） */
function andonRecord(d: AppState, caseId: string, text: string, by: string | undefined, at: string) {
  const t = d.andonTracks.find((x) => x.caseId === caseId);
  if (!t) return;
  t.logs.unshift({ id: uid("al"), at, detail: text, by });
  const p = t.processes.find((x) => x.name === "契約") ?? t.processes.find((x) => x.name === "見積書");
  if (p) {
    p.note = (p.note ? `${p.note}\n${text}` : text).slice(-1000);
    p.updatedAt = at;
  }
  t.updatedAt = at;
}

function customerName(d: AppState, caseId: string) {
  const c = d.cases.find((x) => x.id === caseId);
  return d.customers.find((x) => x.id === c?.customerId)?.name;
}

/** 承認済みなら契約の追加工事を最新の金額にそろえる。それ以外なら外す */
function syncContract(d: AppState, e: Estimate) {
  if (!e.addition) return;
  const ct = d.contracts.find((c) => c.id === e.addition!.contractId);
  if (!ct) return;
  const id = additionId(e.id);
  const cur = ct.additions?.find((a) => a.id === id);
  if (e.addition.state === "承認済み") {
    const next = additionWork(e, d.settings);
    if (cur && JSON.stringify(cur) === JSON.stringify(next)) return;
    if (cur) pullAddition(ct, id);
    pushAddition(ct, next);
    ct.updatedAt = nowIso();
  } else if (cur) {
    pullAddition(ct, id);
    ct.updatedAt = nowIso();
  }
}

/** 見積を直したとき（明細・値引など）に呼ぶ：承認済みの追加見積なら契約の金額も直す */
export function syncAdditionAfterEdit(d: AppState, estimateId: string) {
  const e = d.estimates.find((x) => x.id === estimateId);
  if (e?.addition) syncContract(d, e);
}

/** NOSで追加見積を作る（空の明細から）。見積のIDを返す */
export function createAdditionEstimate(caseId: string, title = ""): string {
  const s = getState();
  const ct = contractForAddition(s, caseId);
  if (!ct) throw new Error("この案件には締結済みの契約がありません（追加見積は契約後に作れます）");
  const no = nextAdditionNo(ct.id, s.estimates);
  const id = uid("es");
  const t = nowIso();
  const today = todayIso();
  const est: Estimate = {
    id,
    caseId,
    number: nextEstimateNumber(),
    revision: 1,
    title: title || `追加工事${no}`,
    status: "下書き",
    workType: "追加工事",
    issueDate: today,
    validUntil: addDays(today, s.settings.validDays),
    plans: [{ id: uid("pl"), name: "追加工事", color: "#0f766e", lines: [], discount: { mode: "none", amount: 0, unit: 10000 }, warranty: [] }],
    parseNotes: [],
    addition: { contractId: ct.id, no, state: "作成中", date: today },
    createdBy: s.currentUserId,
    createdAt: t,
    updatedAt: t,
  };
  const who = currentUser()?.name;
  update(
    (d) => {
      d.estimates.push(est);
      andonRecord(d, caseId, stampText(t, who, `${customerName(d, caseId) ?? ""}様の追加見積${no}を作成（COATEXで作成中）`), s.currentUserId, t);
    },
    { action: "追加見積を作成", entity: "estimate", entityId: id, detail: `追加${no}` },
  );
  return id;
}

/** 取り込んだ見積書（PDFなど）を、この案件の追加見積にする */
export function markAsAddition(estimateId: string): number {
  const s = getState();
  const e = s.estimates.find((x) => x.id === estimateId);
  if (!e) throw new Error("見積が見つかりません");
  const ct = contractForAddition(s, e.caseId);
  if (!ct) throw new Error("この案件には締結済みの契約がありません");
  const no = e.addition?.no ?? nextAdditionNo(ct.id, s.estimates);
  const t = nowIso();
  const who = currentUser()?.name;
  const amount = additionFigures(e, s.settings).total;
  update(
    (d) => {
      const x = d.estimates.find((y) => y.id === estimateId)!;
      x.addition = { contractId: ct.id, no, state: "提出済み", date: x.issueDate || todayIso(), stateAt: t, stateBy: s.currentUserId };
      if (!x.title || x.title === "外装リフォーム工事") x.title = `追加工事${no}`;
      x.workType = "追加工事";
      x.updatedAt = t;
      // 取り込みで案件の状態が戻らないように（契約後のまま）
      advanceCase(d, x.caseId, "契約");
      andonRecord(d, x.caseId, stampText(t, who, `${customerName(d, x.caseId) ?? ""}様の追加見積${no}（${yenStr(amount)}）を登録（見積書の取り込み）`), s.currentUserId, t);
    },
    { action: "追加見積を登録（取り込み）", entity: "estimate", entityId: estimateId, detail: `追加${no} ${yenStr(amount)}` },
  );
  return no;
}

/** 追加見積の状態を変える。承認済みは「見積の承認」ができる人だけ */
export function setAdditionState(estimateId: string, state: AdditionState) {
  const s = getState();
  const me = currentUser();
  if (state === "承認済み" && !can(me?.role, "estimate.approve")) throw new Error("承認済みにできるのは、見積の承認ができる人（社長・管理者・責任者）だけです");
  const e = s.estimates.find((x) => x.id === estimateId);
  if (!e?.addition) return;
  if (e.addition.state === state) return;
  if (state === "承認済み") {
    const plan = e.plans.find((x) => x.id === e.chosenPlanId) ?? e.plans[0];
    const t = plan ? computePlanTotals(plan, s.settings) : null;
    if (!t || t.total <= 0) throw new Error("金額が0円です。明細の数量・単価を入れてから承認してください");
    if (t.unresolved.length) throw new Error(`数量・単価が空の行が${t.unresolved.length}行あります。入れてから承認してください`);
  }
  const t = nowIso();
  const amount = additionFigures(e, s.settings).total;
  const verb = state === "承認済み" ? "承認（契約）" : state === "見送り" ? "見送り" : state === "提出済み" ? "提出" : "作成中に戻す";
  update(
    (d) => {
      const x = d.estimates.find((y) => y.id === estimateId)!;
      x.addition = { ...x.addition!, state, stateAt: t, stateBy: s.currentUserId };
      if (state === "提出済み" && !x.submittedAt) x.submittedAt = t;
      x.status = state === "承認済み" ? "承認済" : state === "提出済み" ? "提出済" : state === "見送り" ? "失効" : "下書き";
      if (state === "承認済み") {
        x.approvedBy = s.currentUserId;
        x.approvedAt = t;
      }
      x.updatedAt = t;
      syncContract(d, x);
      andonRecord(d, x.caseId, stampText(t, me?.name, `${customerName(d, x.caseId) ?? ""}様の追加見積${x.addition!.no}（${yenStr(amount)}）を${verb}`), s.currentUserId, t);
    },
    { action: `追加見積を${verb}`, entity: "estimate", entityId: estimateId, detail: `追加${e.addition.no} ${yenStr(amount)}` },
  );
}
