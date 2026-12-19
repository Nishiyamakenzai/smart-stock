/**
 * 追加見積：契約した案件に、同じお客様から追加の依頼があったときの見積。
 * - 何枚でも足せる（追加1・追加2…）。状態が「承認済み」のものだけ契約金額（売上）に入る。
 * - 承認済みの追加見積は、契約の「追加工事」（Contract.additions）として入り、請求・経営管理・ANDONに反映される。
 */
import { computePlanTotals } from "./estimate-calc";
import type { AdditionalWork, AdditionState, Contract, Estimate, EstimateSettings } from "./types";

export const additionId = (estimateId: string) => `add-${estimateId}`;

/** 追加見積の金額（進めるプラン。無ければ最初のプラン） */
export function additionFigures(est: Estimate, settings: EstimateSettings): { subtotal: number; tax: number; total: number; cost?: number } {
  const plan = est.plans.find((p) => p.id === est.chosenPlanId) ?? est.plans[0];
  if (!plan) return { subtotal: 0, tax: 0, total: 0 };
  const t = computePlanTotals(plan, settings);
  return { subtotal: t.net, tax: t.tax, total: t.total, cost: t.costKnown && t.cost > 0 ? t.cost : undefined };
}

/** 承認済みの追加見積から、契約の追加工事の1行を作る */
export function additionWork(est: Estimate, settings: EstimateSettings): AdditionalWork {
  const f = additionFigures(est, settings);
  const no = est.addition?.no ?? 0;
  return {
    id: additionId(est.id),
    name: `追加${no}${est.title && !/^追加(工事|見積)?\d*$/.test(est.title) ? `　${est.title}` : ""}`,
    date: (est.addition?.stateAt ?? est.addition?.date ?? est.issueDate).slice(0, 10),
    subtotal: f.subtotal,
    tax: f.tax,
    total: f.total,
    estimateId: est.id,
    no,
    ...(f.cost !== undefined ? { cost: f.cost } : {}),
  };
}

export interface BreakdownRow {
  key: string;
  label: string;
  date: string;
  subtotal: number;
  total: number;
  cost?: number;
  state: "契約" | AdditionState | "手入力";
  counted: boolean;
  estimateId?: string;
}

/** 当初＋追加1・2…の内訳（承認済みだけ合計に入る） */
export function contractBreakdown(ct: Contract, estimates: Estimate[], settings: EstimateSettings) {
  const rows: BreakdownRow[] = [{ key: "base", label: "当初の契約", date: ct.contractDate, subtotal: ct.subtotal, total: ct.total, cost: ct.cost ?? undefined, state: "契約", counted: true, estimateId: ct.estimateId }];
  const adds = estimates.filter((e) => e.addition?.contractId === ct.id).sort((a, b) => a.addition!.no - b.addition!.no);
  const fromEst = new Set(adds.map((e) => additionId(e.id)));
  for (const e of adds) {
    const f = additionFigures(e, settings);
    rows.push({ key: e.id, label: `追加${e.addition!.no}${e.title ? `　${e.title}` : ""}`, date: (e.addition!.stateAt ?? e.addition!.date).slice(0, 10), subtotal: f.subtotal, total: f.total, cost: f.cost, state: e.addition!.state, counted: e.addition!.state === "承認済み", estimateId: e.id });
  }
  // 請求画面で手入力した追加工事（見積なし）
  for (const a of ct.additions ?? []) {
    if (fromEst.has(a.id)) continue;
    rows.push({ key: a.id, label: a.name, date: a.date, subtotal: a.subtotal, total: a.total, cost: a.cost, state: "手入力", counted: true });
  }
  const counted = rows.filter((r) => r.counted);
  return {
    rows,
    subtotal: counted.reduce((n, r) => n + r.subtotal, 0),
    total: counted.reduce((n, r) => n + r.total, 0),
    pending: rows.filter((r) => r.state === "提出済み" || r.state === "作成中").reduce((n, r) => n + r.total, 0),
  };
}

/** 次の追加見積の番号 */
export function nextAdditionNo(contractId: string, estimates: Estimate[]): number {
  return Math.max(0, ...estimates.filter((e) => e.addition?.contractId === contractId).map((e) => e.addition!.no)) + 1;
}
