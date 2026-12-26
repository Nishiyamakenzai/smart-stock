/**
 * 「見積からもう一度計算し直す」：
 * ① AP ONLINE の価格表を読み直す → ② 見積の原価（空欄・自動で入れた行）を入れ直す → ③ 粗利（経営管理）を今のきまりで計算し直す。
 * 手で直した原価・粗利の項目はそのまま（「手で直した分も戻す」を選んだときだけ戻す）。
 */
import { getState, update } from "./state";
import { patchEstimate } from "./actions";
import { bookOf, ctxOf, estimateToMq, mqOfCase, resetMqProject, syncMqFromContracts } from "./actions-mq";
import { warmApRows, apRowsNow } from "@/components/orders/VendorSeed";
import { suggestLineCost, withDefaults } from "../domain/cost-auto";
import { defaultVendor, normalizeJa } from "../domain/suborder";
import { AUTO_REV, deriveFromEstimate, totalV, VK, VL, type VBreak } from "../domain/mq";
import type { Estimate, EstimatePlan } from "../domain/types";
import { nowIso } from "../util/id";

export interface RecalcResult {
  estimateLabel: string;
  filled: number;
  changes: { label: string; before: number; after: number }[];
  before: { p: number; v: number } | null;
  after: { p: number; v: number } | null;
  /** 原価がどうしても分からない行（見積で入れてほしい行） */
  missing: string[];
}

/** 粗利のもとにする見積・プラン：契約したプラン → 粗利で選んでいるプラン → 新しい見積の選んだプラン */
export function sourceOf(caseId: string): { est?: Estimate; plan?: EstimatePlan } {
  const s = getState();
  const ct = s.contracts.find((c) => c.caseId === caseId && c.status !== "取消");
  const mq = mqOfCase(s, caseId);
  const ests = s.estimates.filter((e) => e.caseId === caseId && e.status !== "失効").sort((a, z) => z.createdAt.localeCompare(a.createdAt));
  const est = ests.find((e) => e.id === ct?.estimateId) ?? ests.find((e) => e.id === mq?.estimateId) ?? ests[0];
  const pid = est?.id === ct?.estimateId ? ct?.planId : est?.id === mq?.estimateId ? mq?.planId : undefined;
  const plan = est?.plans.find((p) => p.id === pid) ?? est?.plans.find((p) => p.id === est.chosenPlanId) ?? est?.plans[0];
  return { est, plan };
}

/** 見積の原価を入れ直す（見積の原価カードの「空欄・自動の行を入れ直す」と同じ。all のときは手で直した行も） */
function refillPlanCosts(est: Estimate, plan: EstimatePlan, all: boolean): number {
  const s = getState();
  const painters = s.subcontractors.filter((v) => v.active && v.trades.includes("塗装")).sort((a, z) => a.sortOrder - z.sortOrder);
  const ordered = s.subOrders.find((o) => o.planId === plan.id && o.status !== "取消" && o.trades.includes("塗装"))?.subcontractorId;
  const vendor = painters.find((v) => v.id === plan.costVendorId) ?? painters.find((v) => v.id === ordered) ?? defaultVendor("塗装", s.subcontractors);
  const ctx = { paints: s.paints, vendor, defaults: withDefaults(s.settings.costDefaults), lines: plan.lines, sealSupplied: plan.sealSupplied !== false, apRows: apRowsNow() };
  const firstTime = !plan.costAutoAt;
  let n = 0;
  const next = new Map<string, { unitCost: number; source: string }>();
  for (const l of plan.lines) {
    const x = suggestLineCost(l, ctx);
    if (x.unitCost === null) continue;
    if (!all && !firstTime && l.costUnitPrice !== null && !l.costAuto) continue;
    if (l.costUnitPrice === x.unitCost && l.costAuto === x.source) continue;
    next.set(l.id, { unitCost: x.unitCost, source: x.source });
  }
  if (next.size || firstTime) {
    patchEstimate(
      est.id,
      (e) => {
        const p = e.plans.find((y) => y.id === plan.id);
        if (!p) return;
        p.costAutoAt ??= nowIso();
        for (const l of p.lines) {
          const x = next.get(l.id);
          if (!x) continue;
          l.costUnitPrice = x.unitCost;
          l.costAuto = x.source;
          n++;
        }
      },
      { action: "粗利のために見積の原価を計算し直した", detail: `${next.size}行` },
    );
  }
  return n || next.size;
}

export async function recalcProfit(caseId: string, opts: { resetManual?: boolean } = {}): Promise<RecalcResult> {
  await warmApRows().catch(() => false);
  const { est, plan } = sourceOf(caseId);
  if (!est || !plan) throw new Error("この案件には見積がありません。見積をつくるか取り込んでください。");
  const s0 = getState();
  const mq0 = mqOfCase(s0, caseId);
  const beforeV: VBreak | undefined = mq0 ? { ...mq0.v } : undefined;
  const before = mq0 ? { p: mq0.p, v: totalV(mq0.v) } : null;

  const filled = refillPlanCosts(est, plan, !!opts.resetManual);

  // 粗利：前のきまりで入った案件も、押したときは今のきまりで計算し直す
  const ct = getState().contracts.find((c) => c.caseId === caseId && c.status !== "取消");
  if (mq0) {
    update((d) => {
      const m = d.mqProjects.find((x) => x.id === mq0.id);
      if (!m) return;
      m.autoRev = AUTO_REV;
      if (opts.resetManual) m.manual = {};
    });
  }
  const mqNow = mqOfCase(getState(), caseId);
  if (mqNow?.contractId && ct) {
    if (opts.resetManual) resetMqProject(mqNow.id);
    syncMqFromContracts();
  } else if (mqNow) {
    estimateToMq(caseId, est.id, plan.id, { reset: opts.resetManual });
  } else if (ct) {
    syncMqFromContracts();
  } else {
    estimateToMq(caseId, est.id, plan.id);
  }

  const s1 = getState();
  const mq1 = mqOfCase(s1, caseId);
  const est1 = s1.estimates.find((e) => e.id === est.id)!;
  const plan1 = est1.plans.find((p) => p.id === plan.id)!;
  const preview = deriveFromEstimate(est1, plan1.id, ctxOf(s1), bookOf(s1, mq1?.fy ?? new Date().getFullYear()).rules);
  const noCost = plan1.lines.filter((l) => (l.unitPrice ?? 0) > 0 && (l.qty ?? 0) > 0 && l.costUnitPrice === null).map((l) => normalizeJa(l.name));
  const missing = [...new Set([...preview.materialMissing, ...noCost])];
  const changes = mq1 && beforeV ? VK.filter((k) => (beforeV[k] || 0) !== (mq1.v[k] || 0)).map((k) => ({ label: VL[k], before: beforeV[k] || 0, after: mq1.v[k] || 0 })) : [];
  return {
    estimateLabel: `${est.title || est.number || "見積"}${est.plans.length > 1 ? `（${plan.name}）` : ""}`,
    filled,
    changes,
    before,
    after: mq1 ? { p: mq1.p, v: totalV(mq1.v) } : null,
    missing,
  };
}
