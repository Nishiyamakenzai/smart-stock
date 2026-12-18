"use client";
/**
 * 日報（声で日報・ソラの両方から使う）
 * 終わった工程を現場シートの完了日に入れ、話した内容を備考に残す。工程表・案件進捗はここから自動で進む。
 */
import type { AppState } from "./state";
import { getState } from "./state";
import { visibleCases } from "./selectors";
import { ensureSiteSheet, patchSiteSheet } from "./actions-orders";
import { patchCase } from "./actions";
import { readDaily } from "../domain/daily";
import { blankSiteSheet } from "../domain/site-sheet";

export const DEFAULT_STEPS = blankSiteSheet("x", "x", "2000-01-01", "2000-01-01T00:00:00Z").steps;

/** 日報を付けられる現場（契約済み）。今日の予定が多い順 */
export function dailySites(s: AppState, today: string) {
  return visibleCases(s)
    .filter((c) => s.contracts.some((x) => x.caseId === c.id && x.status === "締結済") && c.status !== "失注")
    .map((c) => {
      const cu = s.customers.find((x) => x.id === c.customerId);
      const full = (cu?.name ?? "").replace(/\s+/g, "");
      const sur = (cu?.name ?? "").split(/\s+/)[0];
      const sheet = s.siteSheets.find((x) => x.caseId === c.id);
      return { c, label: `${cu?.name ?? c.title}様邸`, names: [full, ...(sur ? [`${sur}様`, `${sur}さん`, `${sur}邸`] : [])].filter(Boolean), sheet, todays: sheet?.steps.filter((x) => x.planned === today && !x.done).length ?? 0 };
    })
    .sort((a, b) => b.todays - a.todays || (a.c.status === "完工" ? 1 : 0) - (b.c.status === "完工" ? 1 : 0));
}

/** 話した内容から、どの現場のどの工程が終わったかを読む（現場が分からなければ null） */
export function readDailyFor(s: AppState, text: string, today: string, caseId?: string) {
  const sites = dailySites(s, today);
  const opts = sites.map((x) => ({ id: x.c.id, names: x.names }));
  const target = sites.find((x) => x.c.id === (caseId || readDaily(text, opts, []).caseId));
  if (!target) return null;
  return { site: target, read: readDaily(text, opts, target.sheet?.steps ?? DEFAULT_STEPS) };
}

/** 日報を保存する。完了にした工程名を返す */
export function saveDaily(caseId: string, stepNos: string[], date: string, text: string, userName: string): string[] {
  const s = getState();
  const c = s.cases.find((x) => x.id === caseId);
  if (!c) return [];
  const sheetId = s.siteSheets.find((x) => x.caseId === caseId)?.id ?? ensureSiteSheet(caseId);
  const names: string[] = [];
  const pick = new Set(stepNos);
  patchSiteSheet(sheetId, (sh) => {
    for (const st of sh.steps) if (pick.has(st.no) && !st.done) (st.done = date), names.push(st.name);
    const head = `【日報 ${date.slice(5).replace("-", "/")} ${userName}】`;
    sh.notes = `${head}${text.trim()}${sh.notes ? `\n${sh.notes}` : ""}`.slice(0, 4000);
    const insp = sh.steps.find((x) => /自社完了検査/.test(x.name))?.done;
    if (insp && !sh.inspectionDate) sh.inspectionDate = insp;
  });
  if (names.length && (c.status === "契約" || c.status === "商談中")) patchCase(caseId, { status: "施工中" }, "日報で工事が始まったため施工中に");
  return names;
}
