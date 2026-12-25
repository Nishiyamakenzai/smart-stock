"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { bookOf, syncMqFromContracts } from "@/lib/store/actions-mq";
import { computeData, fmt1, fyLabel, fyOf, MS } from "@/lib/domain/mq";
import { useAppState } from "@/lib/store/state";
import { STATUS_TONE, useMe, visibleCases } from "@/lib/store/selectors";
import { Badge, Card, cx, Stat } from "@/components/ui";
import { computePlanTotals, yen } from "@/lib/domain/estimate-calc";
import { jpDate, jpDateTime, todayIso } from "@/lib/util/id";
import { followState, liveContracts, monthKey } from "@/lib/domain/sales";
import { receivables } from "@/lib/domain/invoice";
import { MorningBrief } from "@/components/MorningBrief";
import { AndonDupCard } from "@/components/link/AndonDupCard";
import { MqDupCard } from "@/components/mq/MqDupCard";
import { SalesKpiCard } from "@/components/home/SalesKpiCard";
import { HomeAgenda } from "@/components/HomeAgenda";
import { approvalQueue } from "@/lib/domain/approvals";
import { urgentTasks, groupTasks, type Task } from "@/lib/domain/tasks";
import { orderByOf, pendingOrders, promoAlert } from "@/lib/domain/promo";
import { QuickAddTask, TaskEditModal, TaskRow } from "@/components/tasks/TaskWidgets";
import { currentProcess, PHASE_ICONS, PHASES, phaseOf, stagnationDays } from "@/lib/domain/andon";

const QUICK = [
  { href: "/cases/new", label: "案件登録", icon: "＋", primary: true },
  { href: "/cases", label: "案件一覧", icon: "▤" },
  { href: "/tasks", label: "タスク", icon: "☑" },
  { href: "/daily", label: "声で日報", icon: "🎙" },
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
  const recv = receivables(s.contracts.filter((c) => caseIds.has(c.caseId)), today).filter((r) => r.overdueDays !== null && (r.overdueDays > 0 || (!r.invoiced && r.overdueDays >= -7)));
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
  const mqOk = can("mq.view");
  useEffect(() => {
    if (mqOk) syncMqFromContracts();
  }, [mqOk, s.contracts, s.subOrders, s.cases]);
  const fy = fyOf(today);
  const mqBook = bookOf(s, fy);
  const mq = computeData(s.mqProjects.filter((p) => p.fy === fy), mqBook.mf);
  const tracks = s.andonTracks.filter((t) => caseIds.has(t.caseId) && !["完了", "失注", "取消"].includes(t.status));
  const nowMs = Date.now();
  const stuck = tracks.filter((t) => stagnationDays(t, nowMs) >= s.andonConfig.alertDays);
  const byPhase = PHASES.map((ph) => ({ ph, n: tracks.filter((t) => phaseOf(t.processes) === ph).length }));
  const recent = [...stuck].sort((a, b) => stagnationDays(b, nowMs) - stagnationDays(a, nowMs)).slice(0, 3);
  const myApprovals = useMemo(() => {
    const inCase = <T extends { caseId: string }>(xs: T[]) => xs.filter((x) => caseIds.has(x.caseId));
    const customerName = (caseId: string) => {
      const c = s.cases.find((x) => x.id === caseId);
      const cu = s.customers.find((x) => x.id === c?.customerId);
      return cu ? `${cu.name}様` : (c?.title ?? "");
    };
    const perm = { estimate: can("estimate.approve"), addition: can("estimate.approve"), contract: can("estimate.approve"), report: can("report.approve"), subOrder: can("order.approve") } as const;
    return approvalQueue({ cases: s.cases, estimates: inCase(s.estimates), reports: inCase(s.reports), contracts: inCase(s.contracts), subOrders: inCase(s.subOrders), settings: s.settings, customerName }).filter((i) => perm[i.kind]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, me?.role]);
  const tasksUrgent = urgentTasks(s.tasks, s.currentUserId, today);
  const tg = groupTasks(s.tasks, s.currentUserId);
  const myFollows = follows.filter(({ c }) => c.salesUserId === me?.id);
  const [edit, setEdit] = useState<Task | null>(null);
  const hour = new Date().getHours();
  const greet = hour < 11 ? "おはようございます" : hour < 18 ? "こんにちは" : "お疲れさまです";

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 empty:hidden">
        <AndonDupCard admin={can("masters.edit") || can("settings.edit")} />
      </div>
      <div className="mb-4 empty:hidden">
        <MqDupCard />
      </div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm text-muted">{new Date().toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric", weekday: "long" })}</div>
          <h1 className="mt-1 text-[26px] font-bold tracking-tight">
            {greet}、{me?.name}さん
          </h1>
        </div>
      </div>
      <div className="mb-5 grid grid-cols-4 gap-2">
        {QUICK.map((q) => (
          <Link key={q.href} href={q.href} className={cx("flex h-16 flex-col items-center justify-center gap-0.5 rounded-2xl border text-sm font-medium transition active:scale-[.98] sm:h-14 sm:flex-row sm:gap-2", q.primary ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface hover:shadow-md")}>
            <span className="text-lg">{q.icon}</span>
            {q.label}
          </Link>
        ))}
      </div>

      <SalesKpiCard />

      {/* 私のやること */}
      <section className="mb-6 rounded-3xl border border-line bg-surface p-4 shadow-sm md:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">私のやること</h2>
          <span className="num text-sm text-muted">{myApprovals.length + tasksUrgent.length + myFollows.length}件</span>
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center justify-between text-sm font-semibold">
              <span>✓ 承認が必要（{myApprovals.length}）</span>
              {myApprovals.length > 0 && (
                <Link href="/approvals" className="text-xs font-normal text-accent">
                  まとめて承認 ›
                </Link>
              )}
            </div>
            {myApprovals.length ? (
              <ul className="mb-4 space-y-1.5">
                {myApprovals.slice(0, 6).map((i) => (
                  <li key={`${i.kind}-${i.id}`}>
                    <Link href="/approvals" className="flex items-center gap-2 rounded-xl bg-warn/10 px-3 py-2.5 text-sm">
                      <span className="shrink-0 rounded-md bg-warn px-1.5 py-0.5 text-[11px] font-semibold text-white">{{ estimate: "見積", addition: "追加見積", report: "報告書", contract: "契約", subOrder: "発注" }[i.kind]}</span>
                      <span className="min-w-0 flex-1 truncate">{i.title}</span>
                      {i.amount !== undefined && <span className="num shrink-0 text-xs text-muted">¥{yen(i.amount)}</span>}
                      {i.flags.length > 0 && <span className="shrink-0">🚩</span>}
                    </Link>
                  </li>
                ))}
                {myApprovals.length > 6 && <li className="text-center text-xs text-muted">ほか {myApprovals.length - 6} 件</li>}
              </ul>
            ) : (
              <p className="mb-4 text-sm text-muted">承認待ちはありません</p>
            )}

            {(myFollows.length > 0 || recv.length > 0 || pendingFindings.length > 0) && (
              <>
                <div className="mb-1 text-sm font-semibold">☎ お客様対応</div>
                <ul className="space-y-1.5">
                  {recv.map((r) => {
                    const cu = s.customers.find((x) => x.id === s.cases.find((c) => c.id === r.caseId)?.customerId);
                    const late = (r.overdueDays ?? 0) > 0;
                    return (
                      <li key={r.paymentId}>
                        <Link href={`/cases/${r.caseId}/billing`} className={cx("flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm", late ? "bg-danger/10 text-danger" : "bg-warn/10 text-warn")}>
                          <span className="truncate">
                            {late ? "入金遅れ" : "請求書をつくる"}：{cu?.name ?? ""}様 {r.label} ¥{yen(r.amount)}
                          </span>
                          <b className="shrink-0 text-xs">{late ? `${r.overdueDays}日超過` : r.overdueDays === 0 ? "今日が期日" : `あと${-(r.overdueDays ?? 0)}日`}</b>
                        </Link>
                      </li>
                    );
                  })}
                  {myFollows.slice(0, 5).map(({ c, f }) => (
                    <li key={c.id}>
                      <Link href={`/cases/${c.id}`} className="block rounded-xl bg-danger/10 px-3 py-2.5 text-sm text-danger">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate">追客：{s.customers.find((x) => x.id === c.customerId)?.name} 様</span>
                          <b className="shrink-0 text-xs">{f.reason}</b>
                        </div>
                        {c.nextAction && <div className="truncate text-xs opacity-80">{c.nextActionDate && jpDate(c.nextActionDate)} {c.nextAction}</div>}
                      </Link>
                    </li>
                  ))}
                  {myFollows.length > 5 && (
                    <li>
                      <Link href="/follow" className="block text-center text-xs text-accent">
                        ほか {myFollows.length - 5} 件を追客ボードで見る
                      </Link>
                    </li>
                  )}
                  {pendingFindings.length > 0 && (
                    <li>
                      <Link href={`/cases/${pendingFindings[0].caseId}/diagnosis`} className="flex items-center justify-between rounded-xl bg-ai/10 px-3 py-2.5 text-sm text-ai">
                        <span>AI劣化候補の確認</span>
                        <b>{pendingFindings.length}件</b>
                      </Link>
                    </li>
                  )}
                </ul>
              </>
            )}
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between text-sm font-semibold">
              <span>☑ タスク（急ぎ・頼まれた {tasksUrgent.length}）</span>
              <Link href="/tasks" className="text-xs font-normal text-accent">
                すべて（期限あり{tg.dated.length}・期限なし{tg.undated.length}・頼まれた{tg.requested.length}）›
              </Link>
            </div>
            {tasksUrgent.length ? (
              <div className="divide-y divide-line">
                {tasksUrgent.slice(0, 8).map((t) => (
                  <TaskRow key={t.id} t={t} onEdit={setEdit} />
                ))}
              </div>
            ) : (
              <p className="py-2 text-sm text-muted">急ぎのタスクはありません</p>
            )}
            <div className="mt-3">
              <QuickAddTask compact />
            </div>
          </div>
        </div>
      </section>
      <TaskEditModal key={edit?.id ?? "none"} task={edit} onClose={() => setEdit(null)} />

      <HomeAgenda />

      <MorningBrief skipOwn />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="進行中の案件" value={cases.filter((c) => !["完工", "失注"].includes(c.status)).length} sub="件" />
        <Stat label="今月の契約（税込）" value={`¥${yen(monthTotal)}`} sub={`${monthContracts.length}件 ・ 目標の${s.goals.monthlyContract ? Math.round((monthTotal / s.goals.monthlyContract) * 100) : 0}%`} />
        <Stat label="今日の追客" value={follows.length} sub={`見積の合計 ¥${yen(pipeline)}`} />
        <Stat label="承認待ち" value={pendingEst.length + pendingRep.length + pendingCt.length} sub={`見積${pendingEst.length}・報告書${pendingRep.length}・契約${pendingCt.length}`} />
      </div>

      <Link href="/andon" className="group mb-4 block rounded-3xl border border-line bg-surface p-5 shadow-sm transition hover:shadow-lg active:scale-[.99] md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-warn/15 text-2xl">🏮</span>
            <div>
              <div className="text-lg font-semibold">案件進捗（ANDON）</div>
              <div className="text-sm text-muted">案件登録・見積保存・契約締結で工程が自動で進みます</div>
            </div>
          </div>
          <span className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-fg">開く ›</span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          {byPhase.map((x) => (
            <div key={x.ph} className="rounded-2xl bg-surface-2 px-3 py-2.5">
              <div className="text-xs text-muted">
                {PHASE_ICONS[x.ph]} {x.ph}
              </div>
              <div className="num text-xl font-bold">{x.n}件</div>
            </div>
          ))}
          <div className={cx("rounded-2xl px-3 py-2.5", stuck.length ? "bg-warn/15 text-warn" : "bg-surface-2")}>
            <div className="text-xs">⚠️ {s.andonConfig.alertDays}日以上停滞</div>
            <div className="num text-xl font-bold">{stuck.length}件</div>
          </div>
        </div>
        {recent.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {recent.map((t) => {
              const c = s.cases.find((x) => x.id === t.caseId);
              return (
                <li key={t.id} className="flex gap-2 text-muted">
                  <span className="truncate text-fg">{c?.title}</span>
                  <span className="shrink-0">現在：{currentProcess(t.processes)?.name ?? "―"}</span>
                  <span className="ml-auto shrink-0 text-warn">{stagnationDays(t, nowMs)}日</span>
                </li>
              );
            })}
          </ul>
        )}
      </Link>

      {(() => {
        const today = todayIso();
        const due = pendingOrders(s.promos ?? [], today).filter((e) => promoAlert(e, today));
        if (!due.length) return null;
        return (
          <Link href="/promo" className="mb-6 block rounded-3xl border border-warn/50 bg-warn/10 p-4 transition hover:shadow-md md:p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold">📣 チラシ業者への依頼がまだ（{due.length}件）</div>
              <span className="text-sm text-accent">販促カレンダー ›</span>
            </div>
            <ul className="mt-2 space-y-1 text-sm">
              {due.slice(0, 4).map((e) => (
                <li key={e.id} className="flex flex-wrap gap-x-2">
                  <span>{jpDate(e.date)} {e.area}「{e.flyer}」{e.method}</span>
                  <span className={cx("ml-auto", promoAlert(e, today) === "overdue" ? "text-danger" : "text-warn")}>依頼期限 {jpDate(orderByOf(e))}</span>
                </li>
              ))}
            </ul>
          </Link>
        );
      })()}

      {mqOk && (
        <Link href="/mq" className="group mb-6 block rounded-3xl bg-accent p-5 text-accent-fg shadow-sm transition hover:shadow-lg active:scale-[.99] md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 text-2xl">∑</span>
              <div>
                <div className="text-lg font-semibold">経営管理（MQ会計）</div>
                <div className="text-sm opacity-80">{fyLabel(fy)} ・ 粗利・固定費・損益分岐点・エリアシェア・販促計画</div>
              </div>
            </div>
            <span className="rounded-full bg-white/15 px-4 py-2 text-sm font-semibold group-hover:bg-white/25">開く ›</span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-5">
            {[
              { l: "PQ 売上", v: `${fmt1(mq.totalPQ)}万`, sub: mqBook.targets.pq ? `目標の${Math.round((mq.totalPQ / mqBook.targets.pq) * 100)}%` : "" },
              { l: "MQ 粗利", v: `${fmt1(mq.totalMQ)}万`, sub: `粗利率 ${mq.totalMRate.toFixed(1)}%` },
              { l: "G 利益", v: `${fmt1(mq.totalG)}万`, sub: mqBook.targets.g ? `目標の${Math.round((mq.totalG / mqBook.targets.g) * 100)}%` : "" },
              { l: "Q 件数", v: `${mq.totalQ}件`, sub: `平均 ${fmt1(mq.avgP)}万` },
              { l: "損益分岐点", v: mq.bepMonth !== null ? `${MS[mq.bepMonth]}に突破` : mq.bepSales ? `${fmt1(mq.bepSales)}万` : "—", sub: mq.bepMonth !== null ? "年間固定費を回収" : "必要な売上高" },
            ].map((k) => (
              <div key={k.l} className="rounded-2xl bg-white/10 px-3 py-2.5">
                <div className="text-xs opacity-75">{k.l}</div>
                <div className="num text-lg font-bold md:text-xl">{k.v}</div>
                <div className="text-[11px] opacity-70">{k.sub}</div>
              </div>
            ))}
          </div>
        </Link>
      )}

      <Card title="最近の案件" action={<Link href="/cases" className="text-sm text-accent">案件一覧 ›</Link>}>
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
    </div>
  );
}
