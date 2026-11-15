"use client";
import Link from "next/link";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { caseBundle, STATUS_TONE, visibleCases } from "@/lib/store/selectors";
import { Badge, Button, Empty, PageHeader, Tabs } from "./ui";
import { NewCustomerModal } from "./NewCustomerModal";
import { computePlanTotals, yen } from "@/lib/domain/estimate-calc";
import { jpDate } from "@/lib/util/id";

type View = "survey" | "report" | "estimate";
const META: Record<View, { title: string; sub: string; path: string }> = {
  survey: { title: "現地調査", sub: "調査する案件を選んでください", path: "survey" },
  report: { title: "診断報告書", sub: "AIが下書きを作成し、担当者が確認・承認して確定します", path: "report" },
  estimate: { title: "見積・積算", sub: "現地調査データ・自然言語指示から見積を作成します", path: "estimates" },
};

export function CaseList({ view }: { view: View }) {
  const s = useAppState()!;
  const [filter, setFilter] = useState<"active" | "all">("active");
  const [open, setOpen] = useState(false);
  const cases = visibleCases(s)
    .filter((c) => filter === "all" || !["完工", "失注"].includes(c.status))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const m = META[view];
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={m.title} subtitle={m.sub} actions={<Button variant="primary" onClick={() => setOpen(true)}>＋ 新規顧客・案件</Button>} />
      <Tabs value={filter} onChange={setFilter} items={[{ value: "active", label: "進行中" }, { value: "all", label: "すべて" }]} className="mb-4" />
      {cases.length === 0 && <Empty title="案件がありません" />}
      <div className="space-y-2">
        {cases.map((c) => {
          const b = caseBundle(s, c.id)!;
          const partsDone = Object.values(b.survey?.parts ?? {}).filter((p) => p?.status === "調査済").length;
          const rep = b.reports[0];
          const est = b.estimates[0];
          const estMax = est ? Math.max(...est.plans.map((p) => computePlanTotals(p, s.settings).total)) : 0;
          return (
            <Link key={c.id} href={`/cases/${c.id}/${m.path}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 transition hover:shadow-md active:scale-[.995]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge tone={STATUS_TONE[c.status]}>{c.status}</Badge>
                  <span className="truncate font-semibold">{c.title}</span>
                </div>
                <div className="mt-0.5 text-xs text-muted">
                  {b.property.address} ・ 担当 {b.sales?.name} ・ 調査日 {jpDate(c.surveyDate)}
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs">
                {view === "survey" && <Badge tone={partsDone ? "info" : "neutral"}>調査済 {partsDone}部位・写真 {b.media.filter((x) => x.kind === "photo").length}枚</Badge>}
                {view === "report" && (rep ? <Badge tone={rep.status === "確定" ? "ok" : rep.status === "承認待ち" ? "warn" : "neutral"}>第{rep.version}版 {rep.status}</Badge> : <Badge>未作成</Badge>)}
                {view === "estimate" && (est ? <Badge tone={est.status === "承認済" ? "ok" : est.status === "承認待ち" ? "warn" : "neutral"}>{est.status}・最大 ¥{yen(estMax)}</Badge> : <Badge>未作成</Badge>)}
                <span className="text-muted">›</span>
              </div>
            </Link>
          );
        })}
      </div>
      <NewCustomerModal open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
