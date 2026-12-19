/**
 * 承認まとめ：承認待ちの見積・報告書・契約・外注発注を1か所に集め、
 * 「ここは見ておいて」という赤旗（チェック結果）を付ける。
 * 承認するかどうかは必ず人が決める（ここは判断材料を出すだけ）。
 */
import { computePlanTotals } from "./estimate-calc";
import { mainPlanOf, marginTargetOf } from "./margin";
import { subOrderTotals } from "./suborder";
import { grandTotal } from "./invoice";
import type { Case, Contract, Estimate, EstimateSettings, Report, SubOrder } from "./types";

export type ApprovalKind = "estimate" | "addition" | "report" | "contract" | "subOrder";
export interface Flag {
  level: "red" | "warn";
  text: string;
}
export interface ApprovalItem {
  kind: ApprovalKind;
  id: string;
  caseId: string;
  title: string;
  /** 金額（税込） */
  amount?: number;
  /** 粗利率 0〜1 */
  margin?: number | null;
  target?: number;
  targetLabel?: string;
  points: string[];
  flags: Flag[];
  requestedAt?: string;
}

export interface ApprovalInput {
  cases: Case[];
  estimates: Estimate[];
  reports: Report[];
  contracts: Contract[];
  subOrders: SubOrder[];
  settings: EstimateSettings;
  customerName: (caseId: string) => string;
}

const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");
const pc = (n: number) => `${Math.round(n * 1000) / 10}%`;

export function estimateItem(e: Estimate, cs: Case | undefined, settings: EstimateSettings, who: string): ApprovalItem {
  const flags: Flag[] = [];
  const points: string[] = [];
  const plan = mainPlanOf(e);
  let margin: number | null | undefined;
  let amount: number | undefined;
  const tg = marginTargetOf(plan, e.workType, cs, settings);
  e.plans.forEach((p, i) => {
    const t = computePlanTotals(p, settings);
    const pt = marginTargetOf(p, e.workType, cs, settings);
    if (p === plan) {
      margin = t.margin;
      amount = t.total;
    }
    const name = e.plans.length > 1 ? `プラン${i + 1}「${p.name}」` : p.name || "プラン";
    points.push(`${name}：税込¥${yen(t.total)}${t.margin === null ? "" : ` ・粗利${pc(t.margin)}`}`);
    if (t.margin !== null && t.margin < pt.target) flags.push({ level: "red", text: `${name}の粗利${pc(t.margin)}が目標${pc(pt.target)}（${pt.group}${pt.portal ? "・ポータル" : ""}）を下回る。あと¥${yen(pt.target * t.net - t.profit)}` });
    if (t.unresolved.length) flags.push({ level: "red", text: `${name}に金額が決まっていない行が${t.unresolved.length}件` });
    if (t.unconfirmed.length) flags.push({ level: "warn", text: `${name}に担当者未確認の行が${t.unconfirmed.length}件` });
    if (!t.costKnown) flags.push({ level: "warn", text: `${name}に原価が入っていない行がある（粗利は参考値）` });
    if (t.gross > 0 && t.discount / t.gross > 0.1) flags.push({ level: "warn", text: `${name}の値引きが${pc(t.discount / t.gross)}と大きい` });
  });
  if (e.imported) flags.push({ level: "warn", text: "外部の見積書から取り込んだもの。読み取り違いがないか確認" });
  if (e.parseNotes.length) points.push(...e.parseNotes.slice(0, 2).map((n) => `メモ：${n}`));
  return { kind: "estimate", id: e.id, caseId: e.caseId, title: `${who} 見積 ${e.title}`, amount, margin, target: tg.target, targetLabel: tg.label, points, flags, requestedAt: e.submittedAt ?? e.updatedAt };
}

export function reportItem(r: Report, who: string): ApprovalItem {
  const flags: Flag[] = [];
  const secs = r.sections.filter((x) => x.include);
  const empty = secs.filter((x) => !x.body.trim() && !x.photoIds.length);
  const photos = secs.reduce((n, x) => n + x.photoIds.length, 0);
  if (r.generatedBy === "AI") flags.push({ level: "warn", text: "AIが下書きした文章。言い過ぎ・断定がないか確認" });
  if (empty.length) flags.push({ level: "red", text: `中身が空の項目：${empty.map((x) => x.title).join("・")}` });
  if (photos === 0) flags.push({ level: "red", text: "写真が1枚も入っていない" });
  const unrated = Object.values(r.ratings).filter((v) => v === null).length;
  if (unrated) flags.push({ level: "warn", text: `評価が未入力の部位が${unrated}か所` });
  return { kind: "report", id: r.id, caseId: r.caseId, title: `${who} 診断報告書 ${r.title}`, points: [`${secs.length}項目・写真${photos}枚・第${r.version}版`], flags, requestedAt: r.submittedAt ?? r.updatedAt };
}

export function contractItem(c: Contract, cs: Case | undefined, est: Estimate | undefined, settings: EstimateSettings, who: string): ApprovalItem {
  const flags: Flag[] = [];
  const plan = est?.plans.find((p) => p.id === c.planId);
  const tg = marginTargetOf(plan, est?.workType || c.planName, cs, settings);
  const margin = c.cost !== null && c.subtotal > 0 ? (c.subtotal - c.cost) / c.subtotal : null;
  if (margin !== null && margin < tg.target) flags.push({ level: "red", text: `粗利${pc(margin)}が目標${pc(tg.target)}（${tg.group}${tg.portal ? "・ポータル" : ""}）を下回る` });
  if (est && est.status !== "承認済" && est.status !== "提出済") flags.push({ level: "warn", text: `元の見積がまだ承認されていない（${est.status}）` });
  const paySum = c.payments.reduce((n, p) => n + (p.amount || 0), 0);
  const gt = grandTotal(c);
  if (c.payments.length && paySum !== gt) flags.push({ level: "red", text: `支払条件の合計¥${yen(paySum)}が契約金額¥${yen(gt)}と合わない` });
  if (!c.startDate) flags.push({ level: "warn", text: "着工予定日が入っていない" });
  if (!c.colors.length) flags.push({ level: "warn", text: "色（契約仕様）が入っていない" });
  const points = [`税込¥${yen(c.total)}（税抜¥${yen(c.subtotal)}）`, `契約日 ${c.contractDate}${c.startDate ? ` ・着工 ${c.startDate}` : ""}`, ...c.payments.map((p) => `${p.label} ¥${yen(p.amount)}${p.dueDate ? `（${p.dueDate}まで）` : ""}`)];
  return { kind: "contract", id: c.id, caseId: c.caseId, title: `${who} 契約 ${c.planName}`, amount: c.total, margin, target: tg.target, targetLabel: tg.label, points, flags, requestedAt: c.updatedAt };
}

export function subOrderItem(o: SubOrder, contract: Contract | undefined, otherOrders: SubOrder[], taxRate: number, who: string): ApprovalItem {
  const flags: Flag[] = [];
  const t = subOrderTotals(o.lines, taxRate);
  if (t.unresolved) flags.push({ level: "red", text: `数量・単価が空の行が${t.unresolved}行` });
  const nc = o.lines.filter((l) => l.needsCheck).length;
  if (nc) flags.push({ level: "warn", text: `単価表にない行が${nc}行（単価を確認）` });
  if (contract?.cost != null && contract.cost > 0) {
    const all = [o, ...otherOrders].reduce((n, x) => n + subOrderTotals(x.lines, taxRate).subtotal, 0);
    if (all > contract.cost) flags.push({ level: "red", text: `この案件の外注合計¥${yen(all)}が見積の原価¥${yen(contract.cost)}を超える` });
  }
  if (!o.startDate) flags.push({ level: "warn", text: "工期（開始日）が入っていない" });
  return { kind: "subOrder", id: o.id, caseId: o.caseId, title: `${who} 外注発注 ${o.subcontractorName}`, amount: t.total, points: [o.workName, `税抜¥${yen(t.subtotal)} ・${o.lines.length}行`, o.paymentTerms].filter(Boolean), flags, requestedAt: o.updatedAt };
}

/** 承認待ちの一覧（赤旗の多い順 → 古い順） */
export function approvalQueue(x: ApprovalInput): ApprovalItem[] {
  const cs = (id: string) => x.cases.find((c) => c.id === id);
  const items: ApprovalItem[] = [
    ...x.estimates.filter((e) => e.status === "承認待ち").map((e) => estimateItem(e, cs(e.caseId), x.settings, x.customerName(e.caseId))),
    // 提出済みの追加見積（お客様の了承が取れたら承認＝契約金額に加算）
    ...x.estimates
      .filter((e) => e.addition?.state === "提出済み")
      .map((e) => {
        const it = estimateItem(e, cs(e.caseId), x.settings, x.customerName(e.caseId));
        return { ...it, kind: "addition" as const, title: `${x.customerName(e.caseId)} 追加見積${e.addition!.no}`, requestedAt: e.addition!.stateAt ?? it.requestedAt };
      }),
    ...x.reports.filter((r) => r.status === "承認待ち").map((r) => reportItem(r, x.customerName(r.caseId))),
    ...x.contracts
      .filter((c) => c.status === "承認待ち")
      .map((c) => contractItem(c, cs(c.caseId), x.estimates.find((e) => e.id === c.estimateId), x.settings, x.customerName(c.caseId))),
    ...x.subOrders
      .filter((o) => o.status === "承認待ち")
      .map((o) => {
        const ct = x.contracts.find((c) => c.caseId === o.caseId && c.status !== "取消");
        const others = x.subOrders.filter((y) => y.caseId === o.caseId && y.id !== o.id && y.status !== "取消");
        return subOrderItem(o, ct, others, x.settings.taxRate, x.customerName(o.caseId));
      }),
  ];
  const red = (i: ApprovalItem) => i.flags.filter((f) => f.level === "red").length;
  return items.sort((a, b) => red(b) - red(a) || (a.requestedAt ?? "").localeCompare(b.requestedAt ?? ""));
}
