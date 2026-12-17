"use client";
/**
 * 案件進捗（ANDON方式）一覧
 * 案件ごとの工程が「営業・契約 → 着工準備 → 完工・アフター」とどこまで進んだかを、カンバンで一目で見る。
 * 見積の保存・契約の締結・発注などは自動で工程に反映される。
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { visibleCases } from "@/lib/store/selectors";
import { ANDON_STATUSES, countDone, currentProcess, fmtDate, latestActivityAt, nextNeeded, PHASE_ICONS, PHASES, phaseOf, stagnationDays, type AndonStatus } from "@/lib/domain/andon";
import { Empty, Input, LinkButton, PageHeader, cx } from "@/components/ui";
import { StatusTag } from "@/components/andon/common";

type Filter = "全て" | AndonStatus;
const INACTIVE: AndonStatus[] = ["完了", "失注", "取消"];

export default function AndonListPage() {
  const s = useAppState();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("全て");
  const [stuckOnly, setStuckOnly] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const rows = useMemo(() => {
    if (!s) return [];
    const cases = visibleCases(s);
    const byCase = new Map(s.andonTracks.map((t) => [t.caseId, t]));
    const now = Date.now();
    return cases
      .map((c) => {
        const t = byCase.get(c.id);
        if (!t) return null;
        const cu = s.customers.find((x) => x.id === c.customerId);
        const pr = s.properties.find((x) => x.id === c.propertyId);
        return {
          c,
          t,
          customer: cu?.name ?? "",
          address: pr?.address ?? "",
          cur: currentProcess(t.processes),
          next: nextNeeded(t.processes),
          prog: countDone(t.processes),
          phase: phaseOf(t.processes),
          stuck: INACTIVE.includes(t.status) ? 0 : stagnationDays(t, now),
          latest: latestActivityAt(t),
        };
      })
      .filter((r): r is NonNullable<typeof r> => !!r)
      .sort((a, b) => b.latest.localeCompare(a.latest));
  }, [s]);

  if (!s) return null;
  const alert = s.andonConfig.alertDays;
  const kw = q.trim().toLowerCase();
  const matched = rows.filter((r) => !kw || [r.c.title, r.customer, r.address, r.t.workContent ?? ""].some((x) => x.toLowerCase().includes(kw)));
  const counts = Object.fromEntries(ANDON_STATUSES.map((st) => [st, matched.filter((r) => r.t.status === st).length])) as Record<AndonStatus, number>;
  const stuckCount = matched.filter((r) => r.stuck >= alert).length;
  const done = matched.filter((r) => r.t.status === "完了");
  let shown = matched.filter((r) => r.t.status !== "完了" || filter === "完了");
  if (filter === "全て") shown = shown.filter((r) => r.t.status !== "失注" && r.t.status !== "取消");
  else shown = shown.filter((r) => r.t.status === filter);
  if (stuckOnly) shown = shown.filter((r) => r.stuck >= alert);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="🏮 案件進捗"
        subtitle="案件登録・見積の保存・契約の締結・発注などで、工程が自動で進みます"
        actions={
          <>
            <LinkButton href="/andon/settings" size="sm">
              ⚙ 工程マスター
            </LinkButton>
            <LinkButton href="/andon/new" variant="primary" size="sm">
              ＋ 新規案件
            </LinkButton>
          </>
        }
      />

      <div className="mb-3">
        <Input placeholder="🔍 案件名・お客様名・住所で検索" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
        {(["全て", ...ANDON_STATUSES] as Filter[]).map((f) => {
          const n = f === "全て" ? matched.filter((r) => !["完了", "失注", "取消"].includes(r.t.status)).length : counts[f];
          if (f !== "全て" && !n && filter !== f) return null;
          return (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cx("h-9 shrink-0 rounded-full border px-3.5 text-sm whitespace-nowrap", filter === f ? "border-accent bg-accent font-semibold text-accent-fg" : "border-line bg-surface text-fg")}
            >
              {f} <span className="opacity-70">{n}</span>
            </button>
          );
        })}
      </div>
      <label className={cx("mb-5 flex h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm", stuckOnly ? "border-warn bg-warn/10 text-warn" : "border-line bg-surface")}>
        <input type="checkbox" checked={stuckOnly} onChange={(e) => setStuckOnly(e.target.checked)} className="h-4 w-4" />
        ⚠️ 要確認案件のみ（{alert}日以上停滞）<span className="ml-auto font-semibold">{stuckCount}件</span>
      </label>

      {!rows.length ? (
        <Empty icon="🏮" title="案件がまだありません">
          <LinkButton href="/andon/new" variant="primary">
            ＋ 新規案件を登録
          </LinkButton>
        </Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {PHASES.map((ph) => {
            const col = shown.filter((r) => r.phase === ph);
            return (
              <section key={ph} className="min-w-0 rounded-2xl border border-line bg-surface-2/50 p-3">
                <h2 className="mb-3 flex items-center gap-2 px-1 text-sm font-semibold">
                  <span className="text-lg">{PHASE_ICONS[ph]}</span>
                  {ph}
                  <span className="ml-auto rounded-full bg-surface px-2 py-0.5 text-xs text-muted">{col.length}</span>
                </h2>
                <div className="space-y-2.5">
                  {col.map((r) => (
                    <AndonCard key={r.t.id} r={r} alert={alert} />
                  ))}
                  {!col.length && <div className="py-6 text-center text-xs text-muted">該当なし</div>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {done.length > 0 && filter !== "完了" && (
        <div className="mt-6">
          <button onClick={() => setShowDone((v) => !v)} className="flex h-11 w-full items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold">
            📁 完了フォルダ <span className="text-muted">{done.length}件</span>
            <span className="ml-auto text-muted">{showDone ? "閉じる ▴" : "開く ▾"}</span>
          </button>
          {showDone && (
            <div className="mt-3 grid gap-2.5 md:grid-cols-3">
              {done.map((r) => (
                <AndonCard key={r.t.id} r={r} alert={alert} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type Row = {
  c: { id: string; title: string; inquiryDate?: string };
  t: { status: AndonStatus; contractAmount?: number };
  customer: string;
  cur: { name: string } | null;
  next: { name: string }[];
  prog: { done: number; total: number };
  stuck: number;
};

function AndonCard({ r, alert }: { r: Row; alert: number }) {
  const pct = r.prog.total ? Math.round((r.prog.done / r.prog.total) * 100) : 0;
  const stuck = r.stuck >= alert;
  return (
    <Link href={`/cases/${r.c.id}/andon`} className={cx("block rounded-2xl border bg-surface p-3.5 shadow-sm transition hover:shadow-md active:scale-[.99]", stuck ? "border-warn/60" : "border-line")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-semibold">{r.c.title}</div>
          <div className="truncate text-xs text-muted">{r.customer} 様</div>
        </div>
        <StatusTag status={r.t.status} />
      </div>
      <div className="mt-2.5 space-y-1 text-[13px]">
        <div className="flex gap-2">
          <span className="w-8 shrink-0 text-muted">現在</span>
          <span className="truncate font-medium">{r.cur?.name ?? "全工程完了"}</span>
        </div>
        <div className="flex gap-2">
          <span className="w-8 shrink-0 text-muted">次</span>
          <span className="truncate">{r.next.length ? r.next.map((n) => n.name).join("・") : "―"}</span>
        </div>
      </div>
      <div className="mt-2.5 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-ok" style={{ width: `${pct}%` }} />
        </div>
        <span className="num text-xs text-muted">
          {r.prog.done}/{r.prog.total}
        </span>
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-muted">
        <span>発生日 {fmtDate(r.c.inquiryDate) || "―"}</span>
        {stuck ? <span className="font-semibold text-warn">⚠️ {r.stuck}日停滞</span> : <span className="text-ok">● 正常</span>}
      </div>
    </Link>
  );
}
