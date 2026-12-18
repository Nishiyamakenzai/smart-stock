"use client";
import Link from "next/link";
import { useEffect } from "react";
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
import { currentProcess, PHASE_ICONS, PHASES, phaseOf, stagnationDays } from "@/lib/domain/andon";

const MENUS = [
  { n: 1, label: "現地調査", desc: "写真・音声・チェックで調査", href: "/surveys", icon: "✎", ready: true },
  { n: 2, label: "診断報告書", desc: "AI下書き → 確認 → PDF", href: "/reports", icon: "▤", ready: true },
  { n: 3, label: "見積・積算", desc: "自然言語から複数プラン", href: "/estimates", icon: "¥", ready: true },
  { n: 4, label: "追客・契約", desc: "連絡記録・LINE文面・契約・入金", href: "/follow", icon: "✍", ready: true },
  { n: 5, label: "案件進捗", desc: "工程が自動で進むANDON方式", href: "/andon", icon: "🏮", ready: true },
  { n: 6, label: "施工写真", desc: "工程ごとの写真台帳", href: "/future/photos", icon: "◫", ready: false },
  { n: 7, label: "承認まとめ", desc: "見積・報告書・契約・発注をまとめて承認", href: "/approvals", icon: "✓", ready: true },
  { n: 8, label: "アフター・在庫", desc: "点検・口コミのお知らせ／在庫", href: "/after", icon: "♡", ready: true },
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

      <MorningBrief />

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
            {(() => {
              const n = pendingEst.length + pendingRep.length + pendingCt.length + s.subOrders.filter((o) => caseIds.has(o.caseId) && o.status === "承認待ち").length;
              return n > 0 && (can("estimate.approve") || can("order.approve") || can("report.approve")) ? (
                <li>
                  <Link href="/approvals" className="flex items-center justify-between rounded-xl bg-brand px-3 py-3 font-semibold text-white">
                    <span>✓ 承認まとめを開く</span>
                    <b>{n}件</b>
                  </Link>
                </li>
              ) : null;
            })()}
            {recv.map((r) => {
              const cu = s.customers.find((x) => x.id === s.cases.find((c) => c.id === r.caseId)?.customerId);
              const late = (r.overdueDays ?? 0) > 0;
              return (
                <li key={r.paymentId}>
                  <Link href={`/cases/${r.caseId}/billing`} className={cx("flex items-center justify-between gap-2 rounded-xl px-3 py-2.5", late ? "bg-danger/10 text-danger" : "bg-warn/10 text-warn")}>
                    <span className="truncate">
                      {late ? "入金遅れ" : "請求書をつくる"}：{cu?.name ?? ""}様 {r.label} ¥{yen(r.amount)}
                    </span>
                    <b className="shrink-0 text-xs">{late ? `${r.overdueDays}日超過` : r.overdueDays === 0 ? "今日が期日" : `期日まで${-(r.overdueDays ?? 0)}日`}</b>
                  </Link>
                </li>
              );
            })}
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
            {pendingFindings.length + pendingEst.length + pendingRep.length + pendingCt.length + follows.length + recv.length === 0 && <li className="text-muted">現在ありません</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
