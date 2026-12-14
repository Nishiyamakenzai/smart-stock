"use client";
import { useAppState, type AppState } from "./state";
import { can, type Permission } from "../domain/permissions";
import type { Case } from "../domain/types";
import { computePlanTotals } from "../domain/estimate-calc";

export function caseBundle(s: AppState, caseId: string) {
  const c = s.cases.find((x) => x.id === caseId);
  if (!c) return null;
  return {
    case: c,
    customer: s.customers.find((x) => x.id === c.customerId)!,
    property: s.properties.find((x) => x.id === c.propertyId)!,
    survey: s.surveys.find((x) => x.caseId === caseId),
    media: s.media.filter((m) => m.caseId === caseId),
    findings: s.findings.filter((f) => f.caseId === caseId),
    reports: s.reports.filter((r) => r.caseId === caseId).sort((a, b) => b.version - a.version),
    estimates: s.estimates.filter((e) => e.caseId === caseId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    sales: s.users.find((u) => u.id === c.salesUserId),
  };
}

export type CaseBundle = NonNullable<ReturnType<typeof caseBundle>>;

export function useCaseBundle(caseId: string) {
  const s = useAppState();
  return s ? caseBundle(s, caseId) : null;
}

export function useMe() {
  const s = useAppState();
  const me = s?.users.find((u) => u.id === s.currentUserId);
  return { me, can: (p: Permission) => can(me?.role, p) };
}

/** 顧客・案件単位のアクセス制御：全件閲覧権限がなければ自分の担当案件のみ */
export function visibleCases(s: AppState): Case[] {
  const me = s.users.find((u) => u.id === s.currentUserId);
  if (can(me?.role, "case.viewAll")) return s.cases;
  return s.cases.filter((c) => c.salesUserId === me?.id || c.constructionUserId === me?.id);
}

export const STATUS_TONE: Record<Case["status"], "neutral" | "info" | "warn" | "ok" | "danger" | "brand" | "ai" | "accent"> = {
  問合せ: "neutral",
  現地調査: "info",
  診断書作成: "ai",
  見積作成: "warn",
  提出済: "accent",
  商談中: "brand",
  契約: "ok",
  施工中: "ok",
  完工: "neutral",
  失注: "danger",
};

/** 案件の金額（最新の有効な見積の最大プラン税込。なければ見込み金額） */
export function caseAmount(s: AppState, caseId: string): number {
  const ct = s.contracts.find((c) => c.caseId === caseId && c.status !== "取消");
  if (ct) return ct.total;
  const est = s.estimates.filter((e) => e.caseId === caseId && e.status !== "失効").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (est) {
    const totals = est.plans.map((p) => computePlanTotals(p, s.settings).total);
    if (totals.length) return Math.max(...totals);
  }
  return s.cases.find((c) => c.id === caseId)?.expectedAmount ?? 0;
}
