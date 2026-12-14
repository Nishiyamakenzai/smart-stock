"use client";
/**
 * 社長ダッシュボード：朝1回見るだけで「今月の数字」と「今日やるべきこと」が分かる
 */
import Link from "next/link";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { caseAmount, useMe, visibleCases } from "@/lib/store/selectors";
import { patchGoals } from "@/lib/store/actions-sales";
import { followState, forecast, funnel, lastMonths, liveContracts, monthKey, monthlyStats, sourceStats } from "@/lib/domain/sales";
import { pct, yen } from "@/lib/domain/estimate-calc";
import { Badge, Button, Card, Field, Modal, NumberInput, PageHeader, cx } from "@/components/ui";
import { addDays, jpDate, todayIso } from "@/lib/util/id";

function man(n: number) {
  // 万円表記（小数1桁）
  const v = n / 10000;
  return v >= 100 ? Math.round(v).toLocaleString() : (Math.round(v * 10) / 10).toLocaleString();
}

function Progress({ value, target }: { value: number; target: number }) {
  const r = target > 0 ? value / target : 0;
  return (
    <div className="mt-3">
      <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
        <div className={cx("h-full rounded-full transition-all", r >= 1 ? "bg-ok" : "bg-accent")} style={{ width: `${Math.min(100, r * 100)}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted">
        <span>達成率 {Math.round(r * 100)}%</span>
        <span>目標 {target.toLocaleString()}</span>
      </div>
    </div>
  );
}

function Kpi({ label, value, unit, sub, children }: { label: string; value: string; unit?: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="rounded-3xl border border-line bg-surface p-5">
      <div className="text-sm text-muted">{label}</div>
      <div className="num mt-1 flex items-baseline gap-1">
        <span className="text-[34px] leading-none font-bold tracking-tight">{value}</span>
        {unit && <span className="text-sm text-muted">{unit}</span>}
      </div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
      {children}
    </div>
  );
}

function MonthlyChart({ data, target }: { data: { month: string; contractAmount: number; contracts: number }[]; target: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 220;
  const pad = { l: 44, r: 8, t: 16, b: 28 };
  const max = Math.max(target, ...data.map((d) => d.contractAmount)) * 1.1 || 1;
  const bw = (W - pad.l - pad.r) / data.length;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round((max * r) / 1_000_000) * 1_000_000).filter((v, i, a) => a.indexOf(v) === i);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="月別の契約金額">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
              {t / 10000}万
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = pad.l + i * bw + bw * 0.2;
          const w = bw * 0.6;
          const top = y(d.contractAmount);
          const h = Math.max(0, H - pad.b - top);
          const r = Math.min(4, h);
          return (
            <g key={d.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)}>
              <rect x={pad.l + i * bw} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="transparent" />
              {h > 0 && <path d={`M${x},${H - pad.b} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${H - pad.b} Z`} fill="var(--accent)" opacity={hover === null || hover === i ? 1 : 0.45} />}
              <text x={x + w / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
                {Number(d.month.slice(5))}月
              </text>
            </g>
          );
        })}
        <line x1={pad.l} x2={W - pad.r} y1={y(target)} y2={y(target)} stroke="var(--fg)" strokeWidth={1.5} strokeDasharray="5 4" />
        <text x={W - pad.r} y={y(target) - 5} textAnchor="end" fontSize={11} fill="var(--fg)">
          月間目標 {target / 10000}万
        </text>
      </svg>
      {hover !== null && (
        <div className="pointer-events-none absolute top-0 rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-lg" style={{ left: `${((pad.l + hover * bw + bw / 2) / W) * 100}%`, transform: "translateX(-50%)" }}>
          <div className="font-semibold">{data[hover].month.replace("-", "年")}月</div>
          <div className="num">契約 {data[hover].contracts}件 ・ ¥{yen(data[hover].contractAmount)}</div>
        </div>
      )}
    </div>
  );
}

export default function Dashboard() {
  const s = useAppState()!;
  const { can } = useMe();
  const [editGoals, setEditGoals] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const today = todayIso();
  const thisMonth = monthKey(today);
  const cases = visibleCases(s);
  const caseIds = new Set(cases.map((c) => c.id));
  const contracts = s.contracts.filter((c) => caseIds.has(c.caseId));
  const months = lastMonths(today, 6);
  const stats = monthlyStats(cases, contracts, months);
  const cur = stats.at(-1)!;
  const prev = stats.at(-2)!;
  const g = s.goals;

  const pipeline = cases.filter((c) => ["見積作成", "提出済", "商談中"].includes(c.status));
  const hot = pipeline.map((c) => ({ c, amount: caseAmount(s, c.id), heat: c.heat }));
  const landing = forecast(cur.contractAmount, hot.filter((h) => h.heat === "A" || h.heat === "B"));
  const margin = cur.net ? cur.profit / cur.net : null;

  const sixMonthCases = cases.filter((c) => c.inquiryDate && c.inquiryDate >= months[0] + "-01");
  const fn = funnel(sixMonthCases);
  const src = sourceStats(sixMonthCases, contracts);
  const maxSrc = Math.max(1, ...src.map((x) => x.inquiries));

  const follow = cases.map((c) => ({ c, f: followState(c, s.contacts, today, g) })).filter((x) => x.f.overdue);
  const pendingEst = s.estimates.filter((e) => caseIds.has(e.caseId) && e.status === "承認待ち");
  const pendingCt = contracts.filter((c) => c.status === "承認待ち");
  const pendingPo = s.orders.filter((o) => caseIds.has(o.caseId) && o.status === "承認待ち");
  const unpaid = liveContracts(contracts).flatMap((c) => c.payments.filter((p) => !p.paidAt && p.dueDate && p.dueDate <= today).map((p) => ({ c, p })));
  const starts = liveContracts(contracts).filter((c) => c.startDate && c.startDate >= today && c.startDate <= addDays(today, 14));
  const byStaff = s.users
    .map((u) => {
      const mine = liveContracts(contracts).filter((c) => monthKey(c.contractDate) === thisMonth && cases.find((x) => x.id === c.caseId)?.salesUserId === u.id);
      return { u, count: mine.length, amount: mine.reduce((a, b) => a + b.total, 0), active: pipeline.filter((c) => c.salesUserId === u.id).length };
    })
    .filter((x) => x.count || x.active);
  const caseTitle = (id: string) => s.cases.find((c) => c.id === id)?.title ?? "";

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="社長ダッシュボード"
        subtitle={`${today.slice(0, 4)}年${Number(today.slice(5, 7))}月の数字 ・ 架空のサンプルを含みます`}
        actions={can("settings.edit") ? <Button onClick={() => setEditGoals(true)}>目標を設定</Button> : undefined}
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="今月の契約金額（税込）" value={man(cur.contractAmount)} unit="万円" sub={`先月 ${man(prev.contractAmount)}万円`}>
          <Progress value={cur.contractAmount} target={g.monthlyContract} />
        </Kpi>
        <Kpi label="今月の着地見込み" value={man(landing)} unit="万円" sub="契約済＋見込みA×70%・B×30%">
          <Progress value={landing} target={g.monthlyContract} />
        </Kpi>
        <Kpi label="契約件数 / 問合せ件数" value={`${cur.contracts} / ${cur.inquiries}`} unit="件" sub={`目標 契約${g.monthlyContractCount}件・問合せ${g.monthlyInquiry}件`}>
          <Progress value={cur.contracts} target={g.monthlyContractCount} />
        </Kpi>
        {can("estimate.viewProfit") ? (
          <Kpi label="今月の粗利（税抜）" value={man(cur.profit)} unit="万円" sub={margin === null ? "契約なし" : `粗利率 ${pct(margin)}（目標 ${pct(g.marginTarget, 0)}）`}>
            {margin !== null && <div className={cx("mt-3 text-sm font-semibold", margin >= g.marginTarget ? "text-ok" : "text-warn")}>{margin >= g.marginTarget ? "✓ 目標を上回っています" : "▲ 目標を下回っています"}</div>}
          </Kpi>
        ) : (
          <Kpi label="商談中の案件" value={String(pipeline.length)} unit="件" />
        )}
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card
          title="今日やること"
          className="lg:col-span-1"
          action={
            <Link href="/follow" className="text-sm text-accent">
              追客ボード
            </Link>
          }
        >
          <ul className="space-y-2 text-sm">
            {pendingCt.map((c) => (
              <TodoLink key={c.id} href={`/cases/${c.caseId}/contract`} tone="warn" label="契約の承認" detail={`${caseTitle(c.caseId)} ¥${yen(c.total)}`} />
            ))}
            {pendingEst.map((e) => (
              <TodoLink key={e.id} href={`/cases/${e.caseId}/estimates/${e.id}`} tone="warn" label="見積の承認" detail={e.title} />
            ))}
            {pendingPo.map((o) => (
              <TodoLink key={o.id} href={`/cases/${o.caseId}/contract`} tone="warn" label="発注の承認" detail={caseTitle(o.caseId)} />
            ))}
            {unpaid.map(({ c, p }) => (
              <TodoLink key={p.id} href={`/cases/${c.caseId}/contract`} tone="danger" label={`入金確認：${p.label}`} detail={`${caseTitle(c.caseId)} ¥${yen(p.amount)}（${jpDate(p.dueDate)}）`} />
            ))}
            {follow.slice(0, 6).map(({ c, f }) => (
              <TodoLink key={c.id} href={`/cases/${c.id}`} tone="info" label={`追客：${f.reason}`} detail={`${c.title}${c.nextAction ? ` ／ ${c.nextAction}` : ""}`} />
            ))}
            {pendingCt.length + pendingEst.length + pendingPo.length + unpaid.length + follow.length === 0 && <li className="text-muted">今日の対応はありません 🎉</li>}
          </ul>
        </Card>

        <Card
          title="月別の契約金額（直近6か月）"
          className="lg:col-span-2"
          action={
            <button className="text-sm text-accent" onClick={() => setShowTable((v) => !v)}>
              {showTable ? "グラフ" : "表で見る"}
            </button>
          }
        >
          {showTable ? (
            <table className="num w-full text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 text-left font-normal">月</th>
                  <th className="text-right font-normal">問合せ</th>
                  <th className="text-right font-normal">契約</th>
                  <th className="text-right font-normal">契約金額</th>
                  {can("estimate.viewProfit") && <th className="text-right font-normal">粗利</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {stats.map((m) => (
                  <tr key={m.month}>
                    <td className="py-1.5">{m.month.replace("-", "/")}</td>
                    <td className="text-right">{m.inquiries}</td>
                    <td className="text-right">{m.contracts}</td>
                    <td className="text-right">¥{yen(m.contractAmount)}</td>
                    {can("estimate.viewProfit") && <td className="text-right">¥{yen(m.profit)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <MonthlyChart data={stats} target={g.monthlyContract} />
          )}
        </Card>
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title="成約までの流れ（直近6か月の問合せ）">
          <div className="space-y-2.5">
            {fn.map((f, i) => {
              const w = fn[0].count ? f.count / fn[0].count : 0;
              const conv = i > 0 && fn[i - 1].count ? f.count / fn[i - 1].count : null;
              return (
                <div key={f.label}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{f.label}</span>
                    <span className="num">
                      <b>{f.count}</b>件{conv !== null && <span className="ml-2 text-xs text-muted">前の段階から {Math.round(conv * 100)}%</span>}
                    </span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${w * 100}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-muted">問合せ→契約の成約率 {fn[0].count ? Math.round((fn[3].count / fn[0].count) * 100) : 0}%（失注は見積提出まで進んだとして数えています）</p>
        </Card>

        <Card title="反響媒体ごとの成果（直近6か月）">
          <table className="num w-full text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 text-left font-normal">媒体</th>
                <th className="w-1/3 font-normal" />
                <th className="text-right font-normal">問合せ</th>
                <th className="text-right font-normal">契約</th>
                <th className="text-right font-normal">成約率</th>
                <th className="text-right font-normal">契約金額</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {src.map((x) => (
                <tr key={x.source}>
                  <td className="py-1.5 whitespace-nowrap">{x.source}</td>
                  <td className="px-2">
                    <div className="h-2 rounded-full bg-accent/80" style={{ width: `${(x.inquiries / maxSrc) * 100}%` }} title={`問合せ ${x.inquiries}件`} />
                  </td>
                  <td className="text-right">{x.inquiries}</td>
                  <td className="text-right">{x.contracts}</td>
                  <td className="text-right">{x.rate === null ? "—" : `${Math.round(x.rate * 100)}%`}</td>
                  <td className="text-right">{x.amount ? `${man(x.amount)}万` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-muted">チラシ・HPなど、どこにお金をかけると契約につながるかの判断材料になります。</p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="担当者別（今月）">
          <ul className="divide-y divide-line text-sm">
            {byStaff.map((x) => (
              <li key={x.u.id} className="num flex items-center justify-between py-2">
                <span>{x.u.name}</span>
                <span className="text-muted">
                  商談中 {x.active}件 ・ 契約 <b className="text-fg">{x.count}</b>件 ¥{yen(x.amount)}
                </span>
              </li>
            ))}
            {!byStaff.length && <li className="py-2 text-muted">データがありません</li>}
          </ul>
        </Card>
        <Card title="2週間以内の着工予定">
          <ul className="divide-y divide-line text-sm">
            {starts.map((c) => (
              <li key={c.id}>
                <Link href={`/cases/${c.caseId}/contract`} className="flex justify-between gap-2 py-2">
                  <span className="truncate">{caseTitle(c.caseId)}</span>
                  <span className="shrink-0 text-muted">{jpDate(c.startDate)}</span>
                </Link>
              </li>
            ))}
            {!starts.length && <li className="py-2 text-muted">予定はありません</li>}
          </ul>
        </Card>
      </div>

      <Modal
        open={editGoals}
        onClose={() => setEditGoals(false)}
        title="目標の設定"
        footer={<Button variant="primary" onClick={() => setEditGoals(false)}>閉じる</Button>}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="月間契約金額（税込・円）">
            <NumberInput value={g.monthlyContract} onChange={(v) => patchGoals({ monthlyContract: v ?? 0 })} />
          </Field>
          <Field label="月間契約件数">
            <NumberInput value={g.monthlyContractCount} onChange={(v) => patchGoals({ monthlyContractCount: v ?? 0 })} />
          </Field>
          <Field label="月間問合せ件数">
            <NumberInput value={g.monthlyInquiry} onChange={(v) => patchGoals({ monthlyInquiry: v ?? 0 })} />
          </Field>
          <Field label="粗利率の目標（%）">
            <NumberInput value={Math.round(g.marginTarget * 1000) / 10} onChange={(v) => patchGoals({ marginTarget: (v ?? 0) / 100 })} />
          </Field>
          <Field label="追客アラート（連絡なし日数）">
            <NumberInput value={g.followUpDays} onChange={(v) => patchGoals({ followUpDays: Math.max(1, v ?? 7) })} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

function TodoLink({ href, tone, label, detail }: { href: string; tone: "warn" | "danger" | "info"; label: string; detail: string }) {
  return (
    <li>
      <Link href={href} className="block rounded-xl bg-surface-2 px-3 py-2.5 hover:bg-line/50">
        <Badge tone={tone}>{label}</Badge>
        <div className="mt-1 truncate">{detail}</div>
      </Link>
    </li>
  );
}
