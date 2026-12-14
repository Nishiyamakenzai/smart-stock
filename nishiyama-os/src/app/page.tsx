"use client";
import Link from "next/link";
import { useAppState } from "@/lib/store/state";
import { STATUS_TONE, useMe, visibleCases } from "@/lib/store/selectors";
import { Badge, Card, cx, Stat } from "@/components/ui";
import { computePlanTotals, yen } from "@/lib/domain/estimate-calc";
import { jpDate, jpDateTime, todayIso } from "@/lib/util/id";
import { followState, liveContracts, monthKey } from "@/lib/domain/sales";

const MENUS = [
  { n: 1, label: "現地調査", desc: "写真・音声・チェックで調査", href: "/surveys", icon: "✎", ready: true },
  { n: 2, label: "診断報告書", desc: "AI下書き → 確認 → PDF", href: "/reports", icon: "▤", ready: true },
  { n: 3, label: "見積・積算", desc: "自然言語から複数プラン", href: "/estimates", icon: "¥", ready: true },
  { n: 4, label: "追客・契約", desc: "連絡記録・LINE文面・契約・入金", href: "/follow", icon: "✍", ready: true },
  { n: 5, label: "施工管理", desc: "職人・工事進捗", href: "/future/construction", icon: "⚒", ready: false },
  { n: 6, label: "施工写真", desc: "工程ごとの写真台帳", href: "/future/photos", icon: "◫", ready: false },
  { n: 7, label: "工程表", desc: "ガントチャート", href: "/future/schedule", icon: "▦", ready: false },
  { n: 8, label: "完了検査", desc: "検査項目・お客様立会い", href: "/future/inspection", icon: "✓", ready: false },
  { n: 9, label: "社長ダッシュボード", desc: "今月の数字・成約率・反響媒体", href: "/dashboard", icon: "▥", ready: true },
];

export default function Home() {
  const s = useAppState()!;
  const { me, can } = useMe();
  const cases = visibleCases(s);
  const caseIds = new Set(cases.map((c) => c.id));
  const estimates = s.estimates.filter((e) => caseIds.has(e.caseId));
  const pendingEst = estimates.filter((e) => e.status === "承認待ち");
  const pendingRep = s.reports.filter((r) => caseIds.has(r.caseId) && r.status === "承認待ち");
  const pendingFindings = s.findings.filter((f) => caseIds.has(f.caseId) && f.status === "候補");
  const today = todayIso();
  const pendingCt = s.contracts.filter((c) => caseIds.has(c.caseId) && c.status === "承認待ち");
  const follows = cases
    .map((c) => ({ c, f: followState(c, s.contacts, today, s.goals) }))
    .filter((x) => x.f.overdue)
    .sort((a, b) => (a.c.nextActionDate ?? "").localeCompare(b.c.nextActionDate ?? ""));
  const monthContracts = liveContracts(s.contracts.filter((c) => caseIds.has(c.caseId))).filter((c) => monthKey(c.contractDate) === monthKey(today));
  const monthTotal = monthContracts.reduce((a, c) => a + c.total, 0);
  const pipeline = estimates
    .filter((e) => e.status !== "失効")
    .reduce((sum, e) => {
      const totals = e.plans.map((p) => computePlanTotals(p, s.settings).total);
      return sum + (totals.length ? Math.max(...totals) : 0);
    }, 0);
  const hour = new Date().getHours();
  const greet = hour < 11 ? "おはようございます" : hour < 18 ? "こんにちは" : "お疲れさまです";

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <div className="text-sm text-muted">{new Date().toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric", weekday: "long" })}</div>
        <h1 className="mt-1 text-[28px] font-bold tracking-tight">
          {greet}、{me?.name}さん
        </h1>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="進行中の案件" value={cases.filter((c) => !["完工", "失注"].includes(c.status)).length} sub="件" />
        <Stat label="今月の契約（税込）" value={`¥${yen(monthTotal)}`} sub={`${monthContracts.length}件 ・ 目標の${s.goals.monthlyContract ? Math.round((monthTotal / s.goals.monthlyContract) * 100) : 0}%`} />
        <Stat label="今日の追客" value={follows.length} sub={`見積の合計 ¥${yen(pipeline)}`} />
        <Stat label="承認待ち" value={pendingEst.length + pendingRep.length + pendingCt.length} sub={`見積${pendingEst.length}・報告書${pendingRep.length}・契約${pendingCt.length}`} />
      </div>

      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {MENUS.map((m) => (
          <Link
            key={m.n}
            href={m.href}
            className={cx(
              "group relative flex min-h-32 flex-col justify-between rounded-3xl border border-line p-5 transition active:scale-[.98]",
              m.ready ? "bg-surface hover:shadow-lg" : "bg-surface-2/60",
            )}
          >
            <div className="flex items-start justify-between">
              <span className={cx("flex h-12 w-12 items-center justify-center rounded-2xl text-2xl", m.ready ? "bg-accent text-accent-fg" : "bg-line text-muted")}>{m.icon}</span>
              {!m.ready && <Badge>将来拡張</Badge>}
            </div>
            <div>
              <div className={cx("mt-3 text-lg font-semibold", !m.ready && "text-muted")}>
                <span className="mr-1.5 text-sm text-muted">{m.n}</span>
                {m.label}
              </div>
              <div className="text-sm text-muted">{m.desc}</div>
            </div>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="最近の案件" className="lg:col-span-3" action={<Link href="/customers" className="text-sm text-accent">すべて</Link>}>
          <ul className="divide-y divide-line">
            {cases
              .slice()
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
              .slice(0, 6)
              .map((c) => (
                <li key={c.id}>
                  <Link href={`/cases/${c.id}`} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{c.title}</div>
                      <div className="text-xs text-muted">
                        担当 {s.users.find((u) => u.id === c.salesUserId)?.name} ・ 更新 {jpDateTime(c.updatedAt)}
                      </div>
                    </div>
                    <Badge tone={STATUS_TONE[c.status]}>{c.status}</Badge>
                  </Link>
                </li>
              ))}
          </ul>
        </Card>
        <Card title="今日やること" className="lg:col-span-2">
          <ul className="space-y-2 text-sm">
            {pendingCt.map((c) => (
              <li key={c.id}>
                <Link href={`/cases/${c.caseId}/contract`} className="flex items-center justify-between rounded-xl bg-warn/10 px-3 py-2.5 text-warn">
                  <span className="truncate">契約承認：{s.cases.find((x) => x.id === c.caseId)?.title}</span>
                  {can("estimate.approve") && <b>承認する</b>}
                </Link>
              </li>
            ))}
            {follows.slice(0, 5).map(({ c, f }) => (
              <li key={c.id}>
                <Link href={`/cases/${c.id}`} className="block rounded-xl bg-danger/10 px-3 py-2.5 text-danger">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">追客：{s.customers.find((x) => x.id === c.customerId)?.name} 様</span>
                    <b className="shrink-0 text-xs">{f.reason}</b>
                  </div>
                  {c.nextAction && <div className="truncate text-xs opacity-80">{c.nextActionDate && jpDate(c.nextActionDate)} {c.nextAction}</div>}
                </Link>
              </li>
            ))}
            {follows.length > 5 && (
              <li>
                <Link href="/follow" className="block text-center text-sm text-accent">
                  ほか {follows.length - 5} 件を追客ボードで見る
                </Link>
              </li>
            )}
            {pendingFindings.length > 0 && (
              <li>
                <Link href={`/cases/${pendingFindings[0].caseId}/diagnosis`} className="flex items-center justify-between rounded-xl bg-ai/10 px-3 py-2.5 text-ai">
                  <span>AI劣化候補の確認</span>
                  <b>{pendingFindings.length}件</b>
                </Link>
              </li>
            )}
            {pendingEst.map((e) => (
              <li key={e.id}>
                <Link href={`/cases/${e.caseId}/estimates/${e.id}`} className="flex items-center justify-between rounded-xl bg-warn/10 px-3 py-2.5 text-warn">
                  <span className="truncate">見積承認：{e.title}</span>
                  {can("estimate.approve") && <b>承認する</b>}
                </Link>
              </li>
            ))}
            {pendingRep.map((r) => (
              <li key={r.id}>
                <Link href={`/cases/${r.caseId}/report`} className="flex items-center justify-between rounded-xl bg-info/10 px-3 py-2.5 text-info">
                  <span className="truncate">報告書確定：{r.title}</span>
                </Link>
              </li>
            ))}
            {pendingFindings.length + pendingEst.length + pendingRep.length + pendingCt.length + follows.length === 0 && <li className="text-muted">現在ありません</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
