"use client";
/**
 * 営業・契約・入金・発注の業務操作
 * 承認が必要な操作（契約の締結、発注の確定）は承認権限のある人だけが実行できる。
 */
import { getState, update } from "./state";
import { advanceCase, createCustomerWithCase, currentUser } from "./actions";
import { can } from "../domain/permissions";
import { contractFigures, materialsFromPlan, splitPayments } from "../domain/sales";
import type { AssistantAction } from "../domain/assistant";
import type { Case, ContactLog, Contract, Goals, PaymentTerm } from "../domain/types";
import { addDays, nowIso, todayIso, uid } from "../util/id";

// ───── 追客 ─────
export function logContact(caseId: string, input: Omit<ContactLog, "id" | "caseId" | "at" | "userId"> & { nextActionDate?: string; nextAction?: string }) {
  const id = uid("lg");
  update(
    (d) => {
      const { nextActionDate, nextAction, ...log } = input;
      d.contacts.unshift({ ...log, id, caseId, at: nowIso(), userId: d.currentUserId });
      const c = d.cases.find((x) => x.id === caseId);
      if (c) {
        // 連絡したら次回予定を更新（指定がなければ予定はクリア＝対応済み）
        c.nextActionDate = nextActionDate;
        c.nextAction = nextActionDate ? nextAction || "再連絡" : undefined;
        if (input.reaction === "断り" && c.status !== "失注") c.heat = "C";
        c.updatedAt = nowIso();
      }
    },
    { action: "連絡を記録", entity: "case", entityId: caseId, detail: `${input.channel}：${input.note.slice(0, 40)}` },
  );
  return id;
}

export function deleteContact(id: string) {
  update((d) => void (d.contacts = d.contacts.filter((x) => x.id !== id)), { action: "連絡記録を削除", entity: "contact", entityId: id });
}

export function setNextAction(caseId: string, date: string | undefined, text?: string) {
  update(
    (d) => {
      const c = d.cases.find((x) => x.id === caseId);
      if (!c) return;
      c.nextActionDate = date;
      c.nextAction = date ? text || "再連絡" : undefined;
      c.updatedAt = nowIso();
    },
    { action: "次回アクションを設定", entity: "case", entityId: caseId, detail: `${date ?? "なし"} ${text ?? ""}` },
  );
}

export function setCaseStatus(caseId: string, status: Case["status"], lostReason?: string) {
  update(
    (d) => {
      const c = d.cases.find((x) => x.id === caseId);
      if (!c) return;
      c.status = status;
      if (status === "失注") {
        c.lostReason = lostReason ?? c.lostReason;
        c.nextActionDate = undefined;
        c.nextAction = undefined;
      }
      c.updatedAt = nowIso();
    },
    { action: "案件ステータスを変更", entity: "case", entityId: caseId, detail: status + (lostReason ? `（${lostReason}）` : "") },
  );
}

export function patchGoals(patch: Partial<Goals>) {
  if (!can(currentUser().role, "settings.edit")) throw new Error("目標の変更は管理者のみ可能です");
  update((d) => void Object.assign(d.goals, patch), { action: "目標を変更", entity: "goals", detail: JSON.stringify(patch) });
}

// ───── 契約 ─────
/** 支払期日の初期値：着手金=契約7日後／中間金=着工7日後／完工金=完工14日後（あとで変更可） */
function withDueDates(list: Omit<PaymentTerm, "id">[], contractDate: string, start: string, end: string): PaymentTerm[] {
  return list.map((p, i) => {
    const last = i === list.length - 1;
    const due = last ? addDays(end, 14) : i === 0 ? addDays(contractDate, 7) : addDays(start, 7);
    return { ...p, id: uid("pay"), dueDate: due };
  });
}
export function nextContractNumber(): string {
  const s = getState();
  const ym = todayIso().replace(/-/g, "").slice(2, 6);
  const n = s.contracts.filter((c) => c.number.includes(`-${ym}-`)).length + 1;
  return `KY-${ym}-${String(n).padStart(3, "0")}`;
}

export function createContract(caseId: string, estimateId: string, planId: string, pattern: { label: string; rate: number }[]) {
  const s = getState();
  const est = s.estimates.find((e) => e.id === estimateId);
  const plan = est?.plans.find((p) => p.id === planId);
  if (!est || !plan) throw new Error("見積またはプランが見つかりません");
  const f = contractFigures(plan, s.settings);
  if (f.unresolved > 0) throw new Error(`数量・単価が未確定の行が${f.unresolved}行あります。見積で確定してください。`);
  const id = uid("ctr");
  const t = nowIso();
  const today = todayIso();
  const c: Contract = {
    id,
    caseId,
    estimateId,
    planId,
    number: nextContractNumber(),
    status: "下書き",
    planName: plan.name,
    contractDate: today,
    startDate: addDays(today, 21),
    endDate: addDays(today, 35),
    subtotal: f.subtotal,
    tax: f.tax,
    total: f.total,
    cost: f.cost,
    payments: withDueDates(splitPayments(f.total, pattern), today, addDays(today, 21), addDays(today, 35)),
    colors: [
      { part: "外壁", color: "" },
      { part: "屋根", color: "" },
      { part: "付帯部", color: "" },
    ],
    specialNote: "",
    createdBy: s.currentUserId,
    createdAt: t,
    updatedAt: t,
  };
  update(
    (d) => {
      d.contracts.unshift(c);
    },
    { action: "契約書を作成", entity: "contract", entityId: id, detail: `${est.number} ${plan.name} ¥${f.total.toLocaleString()}` },
  );
  return id;
}

export function patchContract(id: string, fn: (c: Contract) => void, audit?: string) {
  update(
    (d) => {
      const c = d.contracts.find((x) => x.id === id);
      if (!c) return;
      fn(c);
      c.updatedAt = nowIso();
    },
    audit ? { action: audit, entity: "contract", entityId: id } : undefined,
  );
}

export function repartitionPayments(id: string, pattern: { label: string; rate: number }[]) {
  patchContract(
    id,
    (c) => {
      c.payments = withDueDates(splitPayments(c.total, pattern), c.contractDate, c.startDate ?? addDays(c.contractDate, 21), c.endDate ?? addDays(c.contractDate, 35));
    },
    "支払条件を変更",
  );
}

export function submitContract(id: string) {
  patchContract(id, (c) => void (c.status = "承認待ち"), "契約の承認を依頼");
}

export function approveContract(id: string) {
  const u = currentUser();
  if (!can(u.role, "estimate.approve")) throw new Error("契約の承認は店長・管理者のみ可能です");
  update(
    (d) => {
      const c = d.contracts.find((x) => x.id === id);
      if (!c) return;
      c.status = "締結済";
      c.approvedBy = u.id;
      c.approvedAt = nowIso();
      c.updatedAt = nowIso();
      advanceCase(d, c.caseId, "契約");
      const cs = d.cases.find((x) => x.id === c.caseId);
      if (cs) {
        cs.nextActionDate = undefined;
        cs.nextAction = undefined;
        cs.heat = undefined;
      }
    },
    { action: "契約を承認・締結", entity: "contract", entityId: id },
  );
}

export function cancelContract(id: string, reason: string) {
  patchContract(
    id,
    (c) => {
      c.status = "取消";
      c.specialNote = `${c.specialNote}\n【取消】${reason}`.trim();
    },
    "契約を取消",
  );
}

export function recordPayment(contractId: string, paymentId: string, paidAt: string | undefined, amount?: number) {
  patchContract(
    contractId,
    (c) => {
      const p = c.payments.find((x) => x.id === paymentId);
      if (!p) return;
      p.paidAt = paidAt;
      p.paidAmount = paidAt ? (amount ?? p.amount) : undefined;
    },
    paidAt ? "入金を記録" : "入金記録を取消",
  );
}

// ───── 発注書案（承認されるまで発注しない） ─────
export function createOrderDraft(contractId: string) {
  const s = getState();
  const c = s.contracts.find((x) => x.id === contractId);
  const est = s.estimates.find((e) => e.id === c?.estimateId);
  const plan = est?.plans.find((p) => p.id === c?.planId);
  if (!c || !plan) throw new Error("契約に紐づく見積プランが見つかりません");
  const lines = materialsFromPlan(plan, s.paints, s.stock);
  const id = uid("po");
  update(
    (d) => {
      d.orders.unshift({ id, caseId: c.caseId, estimateId: c.estimateId, planId: c.planId, contractId, status: "案", lines, createdAt: nowIso() });
    },
    { action: "発注書案を作成", entity: "order", entityId: id, detail: `${lines.length}品目` },
  );
  return id;
}

export function patchOrder(id: string, fn: (o: NonNullable<ReturnType<typeof getState>["orders"][number]>) => void, audit?: string) {
  update(
    (d) => {
      const o = d.orders.find((x) => x.id === id);
      if (o) fn(o);
    },
    audit ? { action: audit, entity: "order", entityId: id } : undefined,
  );
}

export function approveOrder(id: string) {
  const u = currentUser();
  if (!can(u.role, "order.approve")) throw new Error("発注の承認は店長・管理者のみ可能です");
  patchOrder(
    id,
    (o) => {
      o.status = "承認済";
      o.approvedBy = u.id;
      o.approvedAt = nowIso();
    },
    "発注を承認",
  );
}

export function setStock(paintId: string, cans: number | null) {
  update((d) => {
    if (cans === null) delete d.stock[paintId];
    else d.stock[paintId] = cans;
  });
}

// ───── ソラの提案を実行 ─────
export function runAssistantAction(a: AssistantAction): { href?: string; message: string } {
  switch (a.kind) {
    case "createInquiry": {
      const r = createCustomerWithCase({
        customer: { name: a.customerName, phone: a.phone, address: a.address, note: a.note },
        property: { buildingType: "戸建", structure: "", address: a.address },
        caseTitle: a.title,
        source: a.source,
      });
      return { href: `/cases/${r.caseId}`, message: `${a.customerName}様を新規問合せとして登録しました` };
    }
    case "setStatus":
      setCaseStatus(a.caseId, a.status, a.lostReason);
      return { message: `ステータスを「${a.status}」にしました`, href: a.status === "契約" ? `/cases/${a.caseId}/contract` : undefined };
    case "logContact":
      logContact(a.caseId, { channel: a.channel, note: a.note, reaction: a.reaction, nextActionDate: a.nextActionDate, nextAction: a.nextAction });
      return { message: "連絡を記録しました" + (a.nextActionDate ? `（次回 ${a.nextActionDate}）` : "") };
    case "setNextAction":
      setNextAction(a.caseId, a.date, a.text);
      return { message: `次回予定を ${a.date} に設定しました` };
    case "setHeat":
      update((d) => {
        const c = d.cases.find((x) => x.id === a.caseId);
        if (c) c.heat = a.heat;
      });
      return { message: `見込み度を ${a.heat} にしました` };
    case "navigate":
      return { href: a.href, message: a.label };
  }
}
