"use client";
/**
 * 経営管理（MQ会計）：売上・粗利・固定費・利益・損益分岐点・エリアシェア・販促計画
 * 契約（締結済）になった案件は自動で計上される。
 */
import { useEffect, useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { bookOf, ensureBook, syncMqFromContracts } from "@/lib/store/actions-mq";
import { computeData, fmt1, fyOf, fyRangeLabel, monthIndexOf, MQ_STATUSES } from "@/lib/domain/mq";
import { downloadMqExcel } from "@/lib/client/mq-excel";
import { Button, Empty, PageHeader, Tabs, cx } from "@/components/ui";
import { Overview } from "@/components/mq/Overview";
import { Projects } from "@/components/mq/Projects";
import { Monthly } from "@/components/mq/Monthly";
import { Analysis } from "@/components/mq/Analysis";
import { Fixed } from "@/components/mq/Fixed";
import { BalanceSheet } from "@/components/mq/BalanceSheet";
import { Share } from "@/components/mq/Share";
import { Promo } from "@/components/mq/Promo";
import { MqSettings } from "@/components/mq/Settings";
import { STATUS_COLOR } from "@/components/mq/common";
import { todayIso } from "@/lib/util/id";

type Tab = "dash" | "proj" | "month" | "analysis" | "fixed" | "bs" | "share" | "promo" | "settings";
const TABS: { value: Tab; label: string }[] = [
  { value: "dash", label: "総合" },
  { value: "proj", label: "案件" },
  { value: "month", label: "月次" },
  { value: "analysis", label: "分析" },
  { value: "fixed", label: "固定費" },
  { value: "bs", label: "B/S" },
  { value: "share", label: "シェア率" },
  { value: "promo", label: "販促計画" },
  { value: "settings", label: "目標・設定" },
];

export default function MqPage() {
  const s = useAppState()!;
  const { can } = useMe();
  const allowed = can("mq.view");
  const today = todayIso();
  const curFy = fyOf(today);
  const [fy, setFy] = useState(curFy);
  const [tab, setTab] = useState<Tab>("dash");
  const [month, setMonth] = useState<number | null>(null);
  const [addSignal, setAddSignal] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("tab") as Tab | null;
    if (t && TABS.some((x) => x.value === t)) setTab(t);
    const f = Number(q.get("fy"));
    if (f > 2000) setFy(f);
    if (q.get("edit")) setOpenId(q.get("edit"));
  }, []);
  useEffect(() => {
    if (!allowed) return;
    syncMqFromContracts();
  }, [allowed, s.contracts, s.subOrders, s.cases]);
  useEffect(() => {
    if (allowed) ensureBook(fy);
  }, [allowed, fy]);

  const book = bookOf(s, fy);
  const projects = useMemo(() => s.mqProjects.filter((p) => p.fy === fy), [s.mqProjects, fy]);
  const c = useMemo(() => computeData(projects, book.mf), [projects, book.mf]);
  const fys = useMemo(() => [...new Set([curFy - 1, curFy, curFy + 1, ...s.mqBooks.map((b) => b.fy), ...s.mqProjects.map((p) => p.fy)])].sort(), [curFy, s.mqBooks, s.mqProjects]);
  const elapsed = fy < curFy ? 12 : fy > curFy ? 0 : monthIndexOf(today) + 1;

  if (!allowed) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="経営管理" />
        <Empty icon="🔒" title="この画面は社長・管理者のみ見られます">売上・粗利・固定費などの経営数値は、権限のある人だけに表示しています。</Empty>
      </div>
    );
  }

  const kpis = [
    { l: "PQ 売上", v: c.totalPQ, t: book.targets.pq, u: "万" },
    { l: "MQ 粗利", v: c.totalMQ, t: book.targets.mq, u: "万" },
    { l: "G 利益", v: c.totalG, t: book.targets.g, u: "万" },
    { l: "Q 件数", v: c.totalQ, t: book.targets.q, u: "件" },
  ];
  const pipeTotal = MQ_STATUSES.reduce((a, st) => a + c.pipe[st], 0);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="経営管理"
        subtitle={`MQ会計 ・ ${fyRangeLabel(fy)} ・ 単位：万円（税抜）`}
        actions={
          <div className="no-print flex flex-wrap items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => setFy(fy - 1)} aria-label="前の期">
              ‹
            </Button>
            <select value={fy} onChange={(e) => setFy(Number(e.target.value))} className="h-9 rounded-xl border border-line bg-surface px-2 text-sm" aria-label="期">
              {fys.map((y) => (
                <option key={y} value={y}>
                  {y}年11月期{y === curFy ? "（今期）" : ""}
                </option>
              ))}
            </select>
            <Button size="sm" variant="ghost" onClick={() => setFy(fy + 1)} aria-label="次の期">
              ›
            </Button>
            <Button
              size="sm"
              variant="primary"
              className="whitespace-nowrap"
              onClick={() => {
                setTab("proj");
                setAddSignal((n) => n + 1);
              }}
            >
              ＋ 手入力
            </Button>
            <Button size="sm" className="whitespace-nowrap" onClick={() => downloadMqExcel(book, s.mqProjects)}>
              Excel
            </Button>
            <Button size="sm" className="whitespace-nowrap" onClick={() => window.print()}>
              印刷
            </Button>
          </div>
        }
      />

      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        {kpis.map((k) => {
          const r = k.t > 0 ? k.v / k.t : 0;
          return (
            <div key={k.l} className="rounded-3xl border border-line bg-surface p-4">
              <div className="text-xs text-muted">{k.l}</div>
              <div className={cx("num mt-0.5 text-2xl font-bold tracking-tight md:text-[28px]", k.v < 0 && "text-danger")}>
                {k.u === "件" ? k.v : fmt1(k.v)}
                <span className="ml-0.5 text-sm font-normal text-muted">{k.u}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                <div className={cx("h-full rounded-full", r >= 1 ? "bg-ok" : "bg-accent")} style={{ width: `${Math.max(0, Math.min(100, r * 100))}%` }} />
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-muted">
                <span>{Math.round(r * 100)}%</span>
                <span>
                  目標 {k.u === "件" ? k.t : fmt1(k.t)}
                  {k.u}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mb-4 rounded-2xl border border-line bg-surface px-4 py-3">
        <div className="mb-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {MQ_STATUSES.map((st) => (
            <span key={st} className="inline-flex items-center gap-1.5 text-muted">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: STATUS_COLOR[st] }} />
              {st} <b className="num text-fg">{c.pipe[st]}件</b> <span className="num">{fmt1(c.pipeA[st])}万</span>
            </span>
          ))}
        </div>
        <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-surface-2">
          {pipeTotal > 0 && MQ_STATUSES.map((st) => (c.pipe[st] ? <div key={st} style={{ flexGrow: c.pipe[st], background: STATUS_COLOR[st] }} /> : null))}
        </div>
      </div>

      <Tabs value={tab} onChange={(t) => setTab(t)} items={TABS} className="no-print mb-4 w-full" />

      {tab === "dash" && (
        <Overview
          c={c}
          book={book}
          projects={projects}
          allProjects={s.mqProjects}
          elapsed={elapsed}
          onPickMonth={(i) => {
            setMonth(i);
            setTab("month");
          }}
          onGo={(t) => setTab(t)}
        />
      )}
      {tab === "proj" && <Projects fy={fy} projects={projects} targets={book.targets} rules={book.rules} focusMonth={month} addSignal={addSignal} onAddHandled={() => setAddSignal(0)} openId={openId} />}
      {tab === "month" && <Monthly c={c} book={book} projects={projects} month={month} setMonth={setMonth} />}
      {tab === "analysis" && <Analysis c={c} targets={book.targets} projects={projects} />}
      {tab === "fixed" && <Fixed book={book} />}
      {tab === "bs" && <BalanceSheet book={book} />}
      {tab === "share" && <Share book={book} projects={s.mqProjects} />}
      {tab === "promo" && <Promo book={book} c={c} />}
      {tab === "settings" && <MqSettings book={book} onExcel={() => downloadMqExcel(book, s.mqProjects)} onFy={setFy} />}
    </div>
  );
}
