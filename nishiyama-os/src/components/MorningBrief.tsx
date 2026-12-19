"use client";
/**
 * 朝のひとこと：今日の天気と、今日やること（現場の工程・承認・入金・追客・アフター・材料）を数行にまとめる。
 * AIは使わず、システムの中の予定と数字から組み立てる。
 */
import Link from "next/link";
import { useMemo } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe, visibleCases } from "@/lib/store/selectors";
import { useWeather, weatherIcon } from "@/lib/store/weather";
import { useSmartStock } from "@/lib/store/smartstock";
import { badDay, conflicts, ruleOf } from "@/lib/domain/schedule";
import { receivables } from "@/lib/domain/invoice";
import { afterTasks } from "@/lib/domain/after";
import { followState } from "@/lib/domain/sales";
import { allocate, orderList } from "@/lib/domain/stock";
import { todayIso } from "@/lib/util/id";
import { cx } from "@/components/ui";

interface Line {
  icon: string;
  text: string;
  href?: string;
  tone?: "danger" | "warn" | "ok" | "info";
}

const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");

export function MorningBrief({ skipOwn }: { skipOwn?: boolean } = {}) {
  const s = useAppState()!;
  const { can } = useMe();
  const wx = useWeather();
  const ss = useSmartStock();
  const today = todayIso();

  const lines = useMemo(() => {
    const out: Line[] = [];
    const cases = visibleCases(s);
    const ids = new Set(cases.map((c) => c.id));
    const nameOf = (caseId: string) => {
      const c = s.cases.find((x) => x.id === caseId);
      return `${s.customers.find((x) => x.id === c?.customerId)?.name ?? c?.title ?? ""}様邸`;
    };
    const wmap = new Map((wx?.days ?? []).map((d) => [d.date, d]));
    const tomorrow = new Date(Date.now() + 86400000 + 9 * 3600000).toISOString().slice(0, 10);

    // 今日の現場
    for (const sh of s.siteSheets.filter((x) => ids.has(x.caseId))) {
      const todays = sh.steps.filter((x) => !x.excluded && !x.done && x.planned === today);
      if (todays.length) {
        const bad = todays.map((x) => badDay(ruleOf(x.name).kind, wmap.get(today))).find(Boolean);
        out.push({ icon: bad ? "☂" : "🏗", text: `${nameOf(sh.caseId)}：${todays.map((x) => x.name).join("・")}${bad ? `（${bad}。工程表で組み直し案を確認）` : ""}`, href: `/cases/${sh.caseId}/schedule`, tone: bad ? "warn" : undefined });
      }
      const c = conflicts(sh.steps, wmap).filter((x) => x.date === tomorrow);
      if (c.length) out.push({ icon: "☂", text: `明日 ${nameOf(sh.caseId)} の${c.map((x) => x.name).join("・")}は${c[0].reason}。組み直しを検討`, href: `/cases/${sh.caseId}/schedule`, tone: "warn" });
    }

    // 承認
    if (!skipOwn && (can("estimate.approve") || can("order.approve") || can("report.approve"))) {
      const n = [s.estimates, s.reports, s.contracts, s.subOrders].reduce((k, xs) => k + (xs as { caseId: string; status: string }[]).filter((x) => ids.has(x.caseId) && x.status === "承認待ち").length, 0);
      if (n) out.push({ icon: "✓", text: `承認待ちが${n}件あります`, href: "/approvals", tone: "info" });
    }

    // 入金
    const recv = receivables(s.contracts.filter((c) => ids.has(c.caseId)), today);
    const late = recv.filter((r) => (r.overdueDays ?? 0) > 0);
    if (!skipOwn && late.length) out.push({ icon: "¥", text: `入金遅れ ${late.length}件（合計¥${yen(late.reduce((n, r) => n + r.amount, 0))}）：${late.slice(0, 2).map((r) => `${nameOf(r.caseId)} ${r.label}`).join("、")}${late.length > 2 ? " ほか" : ""}`, href: `/cases/${late[0].caseId}/billing`, tone: "danger" });
    const noInv = recv.filter((r) => !r.invoiced && r.overdueDays !== null && r.overdueDays >= -7 && r.overdueDays <= 0);
    if (!skipOwn && noInv.length) out.push({ icon: "✉", text: `請求書をつくる時期：${noInv.map((r) => `${nameOf(r.caseId)} ${r.label}`).join("、")}`, href: `/cases/${noInv[0].caseId}/billing`, tone: "warn" });

    // 追客
    const follows = cases.filter((c) => followState(c, s.contacts, today, s.goals).overdue);
    if (follows.length && (!skipOwn || follows.some((c) => c.salesUserId !== s.currentUserId))) out.push({ icon: "☎", text: `${skipOwn ? "チーム全体の" : ""}追客 ${follows.length}件（${follows.slice(0, 3).map((c) => nameOf(c.id)).join("、")}${follows.length > 3 ? " ほか" : ""}）`, href: "/follow" });

    // アフター
    const af = afterTasks({ cases, siteSheets: s.siteSheets, contracts: s.contracts }, today, 7);
    if (af.length) out.push({ icon: "♡", text: `アフター ${af.length}件：${af.slice(0, 2).map((t) => `${nameOf(t.caseId)} ${t.rule.label}`).join("、")}${af.length > 2 ? " ほか" : ""}`, href: "/after" });

    // 材料
    if (ss.snap) {
      const { needs, allocations } = allocate({ items: ss.snap.items, links: s.settings.stockLinks, contracts: s.contracts, estimates: s.estimates, cases: s.cases, paints: s.paints });
      const live = cases.filter((c) => s.contracts.some((x) => x.caseId === c.id && x.status === "締結済") && !["完工", "失注"].includes(c.status)).map((c) => c.id);
      const ol = orderList(live, needs, ss.snap.items, s.settings.stockLinks, allocations);
      if (ol.length) out.push({ icon: "▦", text: `注文が必要な塗料 ${ol.length}品目（${ol.slice(0, 2).map((o) => `${o.paintName.replace(/^アステックペイント\s*/, "")} ${o.cans}缶`).join("、")}${ol.length > 2 ? " ほか" : ""}）`, href: "/stock" });
    }
    return out;
  }, [s, wx, ss.snap, today, can, skipOwn]);

  const w = wx?.days.find((d) => d.date === today);
  const w2 = wx?.days.find((d) => d.date > today);
  return (
    <div className="mb-6 rounded-3xl border border-line bg-surface p-4 shadow-sm md:p-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="text-base font-semibold">☀ 今日のひとこと</div>
        {w && (
          <div className="text-sm text-muted">
            富士五湖 {weatherIcon(w)} {w.weather?.split(" ")[0] ?? ""} 降水{w.pop ?? "—"}%{w.tempMax !== undefined ? ` ・ 最高${w.tempMax}℃` : ""}
            {w2 && ` ／ 明日 ${weatherIcon(w2)} ${w2.pop ?? "—"}%`}
          </div>
        )}
      </div>
      {!lines.length ? (
        <p className="mt-2 text-sm text-muted">今日は急ぎのことはありません。追客や現地調査を進めましょう。</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {lines.map((l, i) => {
            const body = (
              <>
                <span className="w-5 shrink-0 text-center">{l.icon}</span>
                <span className="min-w-0">{l.text}</span>
              </>
            );
            const cls = cx("flex gap-2 rounded-xl px-2 py-1.5 text-sm", l.tone === "danger" && "bg-danger/10 text-danger", l.tone === "warn" && "bg-warn/10 text-warn", l.tone === "info" && "bg-info/10 text-info", !l.tone && "bg-surface-2");
            return <li key={i}>{l.href ? <Link href={l.href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>}</li>;
          })}
        </ul>
      )}
      {wx?.source && <p className="mt-2 text-[10px] text-muted">天気：{wx.source}</p>}
    </div>
  );
}
