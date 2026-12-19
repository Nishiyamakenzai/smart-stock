/** 案件の「ステップ」（現地調査 → 報告書 → 見積 → 契約 → 工程表 → 請求）と、だれがいつ終えたか */
import type { AppState } from "./state";
import { currentProcess } from "../domain/andon";

export type StepKey = "survey" | "report" | "estimate" | "contract" | "schedule" | "billing";
export interface CaseStep {
  key: StepKey;
  label: string;
  short: string;
  href: string;
  done: boolean;
  note?: string;
  /** ANDON の工程から：やった人・日時 */
  by?: string;
  at?: string;
  /** ここで作る／取り込む */
  make?: { href: string; label: string };
  import?: { href: string; label: string };
}

const ANDON_NAME: Record<StepKey, string> = { survey: "現地調査", report: "診断報告書", estimate: "見積書", contract: "契約", schedule: "近隣挨拶", billing: "入金確認・完工金" };

export function caseSteps(s: AppState, caseId: string): CaseStep[] {
  const c = s.cases.find((x) => x.id === caseId);
  if (!c) return [];
  const base = `/cases/${caseId}`;
  const sv = s.surveys.find((x) => x.caseId === caseId);
  const svDone = !!sv && (Object.keys(sv.parts ?? {}).length > 0 || !!sv.overallNote?.trim());
  const media = s.media.filter((m) => m.caseId === caseId && m.kind !== "audio").length;
  const reps = s.reports.filter((r) => r.caseId === caseId);
  const rep = reps[0];
  const repDone = reps.some((r) => r.status !== "下書き" || !!r.importedFile);
  const ests = s.estimates.filter((e) => e.caseId === caseId && e.status !== "失効");
  const ct = s.contracts.find((x) => x.caseId === caseId && x.status !== "取消");
  const sheet = s.siteSheets.find((x) => x.caseId === caseId);
  const track = s.andonTracks.find((t) => t.caseId === caseId);
  const who = (key: StepKey) => {
    const p = track?.processes.find((x) => x.name === ANDON_NAME[key] && x.status === "完了");
    if (!p) return {};
    const u = s.users.find((x) => x.id === p.actualAssigneeId)?.name;
    return { by: u, at: p.completedAt };
  };
  const paidAll = !!ct && ct.status === "締結済" && ct.payments.length > 0 && ct.payments.every((p) => p.paidAt);
  const steps: CaseStep[] = [
    { key: "survey", label: "現地調査", short: "調査", href: `${base}/survey`, done: svDone, note: svDone ? `写真${media}枚` : c.surveyDate ? `予定 ${Number(c.surveyDate.slice(5, 7))}/${Number(c.surveyDate.slice(8))}` : undefined, make: { href: `${base}/survey`, label: "調査を記録" } },
    {
      key: "report",
      label: "現地調査報告書",
      short: "報告書",
      href: `${base}/report`,
      done: repDone,
      note: rep ? (rep.importedFile ? "取り込み済み" : rep.status) : undefined,
      make: { href: `${base}/report`, label: "ここで作る" },
      import: { href: `${base}/report`, label: "取り込む" },
    },
    {
      key: "estimate",
      label: "見積書",
      short: "見積",
      href: ests[0] ? `${base}/estimates/${ests[0].id}` : `${base}/estimates`,
      done: ests.length > 0,
      note: ests[0] ? `${ests[0].status}${ests.length > 1 ? ` ほか${ests.length - 1}件` : ""}` : undefined,
      make: { href: `${base}/estimates`, label: "ここで作る" },
      import: { href: `/import?caseId=${caseId}`, label: "取り込む" },
    },
    { key: "contract", label: "契約・入金", short: "契約", href: `${base}/contract`, done: ct?.status === "締結済", note: ct?.status },
    { key: "schedule", label: "工程表・現場", short: "工程表", href: `${base}/schedule`, done: !!sheet?.steps.some((x) => x.planned), note: sheet ? undefined : undefined },
    { key: "billing", label: "請求・領収", short: "請求", href: `${base}/billing`, done: paidAll, note: ct?.invoices?.length ? `${ct.invoices.length}件` : undefined },
  ];
  return steps.map((x) => ({ ...x, ...(x.done ? who(x.key) : {}) }));
}

/** 次にやるステップ（まだ終わっていない最初のもの） */
export function nextStep(steps: CaseStep[]): CaseStep | undefined {
  return steps.find((x) => !x.done);
}

export function andonNow(s: AppState, caseId: string): string | undefined {
  const t = s.andonTracks.find((x) => x.caseId === caseId);
  return t ? (currentProcess(t.processes)?.name ?? "全工程完了") : undefined;
}
