"use client";
/**
 * アフター（点検・口コミのお願い）
 * 完工した現場について、口コミのお願い（完工3日後）と 1・3・5・10年点検の時期が来たら知らせる。
 * 送るのは人：LINE用の文面をコピーして送り、「送った／済」を押す。
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe, visibleCases } from "@/lib/store/selectors";
import { markAfterCare, undoAfterCare } from "@/lib/store/actions-sales";
import { AFTER_RULES, afterMessage, afterTasks, completedOn, type AfterTask } from "@/lib/domain/after";
import { Badge, Button, Callout, Card, Empty, PageHeader, cx } from "@/components/ui";
import { jpDate, todayIso } from "@/lib/util/id";

export default function AfterPage() {
  const s = useAppState();
  const { me } = useMe();
  const today = todayIso();
  const data = useMemo(() => {
    if (!s) return null;
    const cases = visibleCases(s);
    return { tasks: afterTasks({ cases, siteSheets: s.siteSheets, contracts: s.contracts }, today), cases };
  }, [s, today]);
  if (!s || !data) return null;
  const name = (caseId: string) => {
    const c = s.cases.find((x) => x.id === caseId);
    return s.customers.find((x) => x.id === c?.customerId)?.name ?? c?.title ?? "";
  };
  const done = data.cases
    .filter((c) => c.status === "完工")
    .flatMap((c) => (c.afterCare ?? []).map((a) => ({ c, a, rule: AFTER_RULES.find((r) => r.key === a.key) })))
    .sort((x, y) => y.a.doneAt.localeCompare(x.a.doneAt))
    .slice(0, 20);
  const completedCount = data.cases.filter((c) => c.status === "完工").length;

  return (
    <div className="mb-24">
      <PageHeader title="アフター（点検・口コミ）" subtitle="完工した現場の、口コミのお願い（完工3日後）と1・3・5・10年点検を、時期が来たらお知らせします。お客様へは自動で送りません。文面をコピーしてLINEで送ってください。" />
      {!s.company.reviewUrl && (
        <div className="mb-4">
          <Callout tone="info">設定 → 会社情報 に「Googleの口コミ投稿ページのURL」を入れると、口コミのお願いの文面にリンクが入ります。</Callout>
        </div>
      )}
      {!data.tasks.length ? (
        <Empty icon="♡" title="いまお知らせはありません">
          完工した現場（{completedCount}件）で、口コミや点検の時期が来るとここに出ます。
        </Empty>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.tasks.map((t) => (
            <TaskCard key={`${t.caseId}-${t.rule.key}`} t={t} customer={name(t.caseId)} staff={me?.name} />
          ))}
        </div>
      )}
      {done.length > 0 && (
        <Card title="最近の記録" className="mt-6">
          <ul className="divide-y divide-line text-sm">
            {done.map(({ c, a, rule }) => (
              <li key={c.id + a.key} className="flex flex-wrap items-center gap-2 py-2">
                <span className="text-xs text-muted">{jpDate(a.doneAt)}</span>
                <Link href={`/cases/${c.id}`} className="hover:underline">
                  {name(c.id)} 様
                </Link>
                <Badge tone={a.skipped ? "neutral" : "ok"}>
                  {rule?.label ?? a.key}
                  {a.skipped ? "（見送り）" : "済"}
                </Badge>
                <button className="ml-auto text-xs text-muted underline" onClick={() => undoAfterCare(c.id, a.key)}>
                  元に戻す
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function TaskCard({ t, customer, staff }: { t: AfterTask; customer: string; staff?: string }) {
  const s = useAppState()!;
  const [copied, setCopied] = useState(false);
  const msg = afterMessage(t, { customer, brand: s.company.brandName, staff, reviewUrl: s.company.reviewUrl, tel: s.company.tel });
  const late = t.daysLeft < 0;
  const cs = s.cases.find((c) => c.id === t.caseId)!;
  const completed = completedOn(cs, s.siteSheets.find((x) => x.caseId === cs.id), s.contracts.find((x) => x.caseId === cs.id && x.status === "締結済"));
  return (
    <Card className={cx(late && "border-warn/50")}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={t.rule.kind === "review" ? "accent" : "info"}>{t.rule.label}</Badge>
        <Link href={`/cases/${t.caseId}`} className="font-semibold hover:underline">
          {customer} 様
        </Link>
        <span className={cx("ml-auto text-sm", late ? "font-semibold text-warn" : "text-muted")}>{t.daysLeft === 0 ? "今日" : late ? `${-t.daysLeft}日過ぎています` : `あと${t.daysLeft}日`}</span>
      </div>
      <div className="mt-1 text-xs text-muted">
        完工 {jpDate(completed)} ・ 目安 {jpDate(t.due)}
      </div>
      <pre className="mt-2 max-h-40 overflow-auto rounded-xl bg-surface-2 p-2 text-xs whitespace-pre-wrap">{msg}</pre>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={() =>
            navigator.clipboard?.writeText(msg).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
          }
        >
          {copied ? "コピーしました" : "LINE用の文面をコピー"}
        </Button>
        <Button size="sm" variant="primary" onClick={() => markAfterCare(t.caseId, t.rule.key, t.rule.label)}>
          {t.rule.kind === "review" ? "送った" : "点検の連絡をした"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => markAfterCare(t.caseId, t.rule.key, t.rule.label, { skipped: true })}>
          今回は見送る
        </Button>
      </div>
    </Card>
  );
}
