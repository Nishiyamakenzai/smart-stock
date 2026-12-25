"use client";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useCaseBundle } from "@/lib/store/selectors";
import { useAppState } from "@/lib/store/state";
import { Badge, cx } from "@/components/ui";
import { STATUS_TONE } from "@/lib/store/selectors";
import { countDone, currentProcess } from "@/lib/domain/andon";
import { StatusTag } from "@/components/andon/common";
import { AndonProgress } from "@/components/andon/AndonProgress";
import { useMe } from "@/lib/store/selectors";
import { mqOfCase } from "@/lib/store/actions-mq";
import { totalV } from "@/lib/domain/mq";

export default function CaseLayout({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const b = useCaseBundle(id);
  const st = useAppState();
  const { can } = useMe();
  if (!b) return <div className="text-muted">案件が見つかりません</div>;
  const ct = st?.contracts.filter((c) => c.caseId === id && c.status !== "取消")[0];
  const subOrders = st?.subOrders.filter((o) => o.caseId === id && o.status !== "取消");
  const sheet = st?.siteSheets.find((x) => x.caseId === id);
  const track = st?.andonTracks.find((x) => x.caseId === id);
  const andonCur = track ? currentProcess(track.processes) : null;
  const andonProg = track ? countDone(track.processes) : null;
  const partsDone = Object.values(b.survey?.parts ?? {}).filter((p) => p?.status === "調査済").length;
  const steps = [
    { href: `/cases/${id}`, label: "案件概要", done: true, exact: true },
    { href: `/cases/${id}/survey`, label: "現地調査", done: partsDone > 0, note: partsDone ? `${partsDone}部位` : undefined },
    { href: `/cases/${id}/diagnosis`, label: "AI診断確認", done: b.findings.some((f) => f.status === "承認" || f.status === "修正済"), note: b.findings.filter((f) => f.status === "候補").length ? `確認待ち${b.findings.filter((f) => f.status === "候補").length}` : undefined },
    { href: `/cases/${id}/report`, label: "診断報告書", done: b.reports[0]?.status === "確定", note: b.reports[0]?.status },
    { href: `/cases/${id}/estimates`, label: "見積", done: b.estimates.some((e) => e.status === "承認済" || e.status === "提出済"), note: b.estimates[0]?.status },
    ...(can("mq.view")
      ? (() => {
          const mq = st ? mqOfCase(st, id) : undefined;
          const rate = mq && mq.p > 0 ? Math.round(((mq.p - totalV(mq.v)) / mq.p) * 1000) / 10 : null;
          return [{ href: `/cases/${id}/profit`, label: "粗利", done: !!mq, note: rate != null ? `${rate}%` : undefined }];
        })()
      : []),
    { href: `/cases/${id}/contract`, label: "契約・入金", done: ct?.status === "締結済", note: ct?.status },
    { href: `/cases/${id}/orders`, label: "外注発注", done: !!subOrders?.some((o) => o.status === "発注済"), note: subOrders?.length ? `${subOrders.length}件` : undefined },
    { href: `/cases/${id}/site`, label: "現場シート", done: !!sheet },
    { href: `/cases/${id}/schedule`, label: "工程表", done: !!sheet?.steps.some((x) => x.planned) },
    { href: `/cases/${id}/billing`, label: "請求・領収", done: !!ct && ct.status === "締結済" && ct.payments.length > 0 && ct.payments.every((p) => p.paidAt), note: ct?.invoices?.length ? `${ct.invoices.length}件` : undefined },
  ];
  const andonHref = `/cases/${id}/andon`;
  const andonActive = pathname.startsWith(andonHref);
  return (
    <div className="mx-auto max-w-7xl min-w-0">
      <div className="no-print mb-4">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-muted">
          <Link href={`/customers/${b.customer.id}`} className="text-accent">
            {b.customer.name} 様
          </Link>
          <span>›</span>
          <span className="truncate">{b.case.title}</span>
          <Badge tone={STATUS_TONE[b.case.status]}>{b.case.status}</Badge>
          <span className="ml-auto flex gap-1.5">
            <Link href={`/line?case=${id}`} className="rounded-lg border border-[#06C755]/40 px-2 py-1 text-xs text-[#06C755] hover:bg-surface-2">
              💬 LINE
            </Link>
            <Link href={`/files?case=${id}`} className="rounded-lg border border-line px-2 py-1 text-xs text-fg hover:bg-surface-2">
              🗂 ファイル
            </Link>
          </span>
        </div>
        <Link
          href={andonHref}
          className={cx(
            "mb-2 flex min-h-12 items-center gap-3 rounded-2xl border px-4 py-2 text-sm transition",
            andonActive ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface hover:bg-surface-2",
          )}
        >
          <span className="text-lg">🏮</span>
          <span className="font-semibold whitespace-nowrap">案件進捗</span>
          {track && !andonActive && <StatusTag status={track.status} />}
          <span className={cx("min-w-0 flex-1 truncate", andonActive ? "opacity-90" : "text-muted")}>
            {andonCur ? `現在：${andonCur.name}` : track ? "全工程完了" : ""}
          </span>
          {andonProg && (
            <span className="num shrink-0 text-xs opacity-80">
              {andonProg.done}/{andonProg.total}
            </span>
          )}
          <span className="shrink-0">›</span>
        </Link>
        {track && !andonActive && <AndonProgress track={track} href={andonHref} />}
        <nav className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5">
          {steps.map((st, i) => {
            const active = st.exact ? pathname === st.href : pathname.startsWith(st.href);
            return (
              <Link
                key={st.href}
                href={st.href}
                className={cx(
                  "flex h-12 min-w-fit flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm whitespace-nowrap transition",
                  active ? "bg-accent font-semibold text-accent-fg" : "text-fg hover:bg-surface-2",
                )}
              >
                <span className={cx("flex h-6 w-6 items-center justify-center rounded-full text-xs", active ? "bg-accent-fg/20" : st.done ? "bg-ok text-white" : "bg-surface-2 text-muted")}>
                  {st.done && !active ? "✓" : i + 1}
                </span>
                {st.label}
                {st.note && <span className={cx("text-[11px]", active ? "opacity-80" : "text-muted")}>{st.note}</span>}
              </Link>
            );
          })}
        </nav>
      </div>
      {children}
    </div>
  );
}
