"use client";
import { areaName, demandOf, fmt1, hintsOverall, MS, shareStats, totalV, WORK_TYPES, YAMANASHI, type Computed, type MqBook, type MqProject } from "@/lib/domain/mq";
import { BreakEvenChart, FmGauge, MonthlyChart } from "./charts";
import { Bar, Hints, Man, Section, SERIES } from "./common";
import { useState } from "react";
import { autoClassifyMq, resetMqWorkType, setMqWorkType } from "@/lib/store/actions-mq";
import type { WorkType } from "@/lib/domain/mq";

export function workTypeStats(projects: MqProject[]) {
  const m = new Map<string, { q: number; pq: number; mq: number }>();
  for (const p of projects) {
    const k = p.workType ?? "未分類";
    const s = m.get(k) ?? { q: 0, pq: 0, mq: 0 };
    s.q++;
    s.pq += p.p;
    s.mq += p.p - totalV(p.v);
    m.set(k, s);
  }
  const order = [...WORK_TYPES, "未分類"] as string[];
  return [...m.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
}

export function Overview({ c, book, projects, allProjects, elapsed, onPickMonth, onGo }: { c: Computed; book: MqBook; projects: MqProject[]; allProjects: MqProject[]; elapsed: number; onPickMonth: (i: number) => void; onGo: (tab: "proj" | "share" | "fixed") => void }) {
  const hints = hintsOverall(c, book.targets, book.prev, elapsed);
  const linked = projects.filter((p) => p.contractId);
  const provisional = projects.filter((p) => p.provisional);
  const wt = workTypeStats(projects);
  const share = shareStats(allProjects, book.fy);
  const favs = YAMANASHI.filter((m) => book.favorites.includes(m.id) || share.get(m.id)?.forecast).slice(0, 8);
  const bepRatio = c.bepSales && c.totalPQ > 0 ? (c.bepSales / c.totalPQ) * 100 : null;
  const rows: { l: string; k: keyof typeof book.prev; cur: number; unit: string }[] = [
    { l: "PQ 売上", k: "pq", cur: c.totalPQ, unit: "万" },
    { l: "VQ 原価", k: "vq", cur: c.totalVQ, unit: "万" },
    { l: "MQ 粗利", k: "mq", cur: c.totalMQ, unit: "万" },
    { l: "F 固定費", k: "f", cur: c.totalF, unit: "万" },
    { l: "G 利益", k: "g", cur: c.totalG, unit: "万" },
    { l: "Q 件数", k: "q", cur: c.totalQ, unit: "件" },
    { l: "平均単価", k: "avgP", cur: c.avgP, unit: "万" },
  ];
  const growth = (cur: number, pv: number) => {
    if (!pv) return "—";
    if (pv < 0 && cur >= 0) return "黒字転換";
    if (pv >= 0 && cur < 0) return "赤字転落";
    const g = ((cur - pv) / Math.abs(pv)) * 100;
    return `${g >= 0 ? "+" : ""}${g.toFixed(1)}%`;
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="AIからのひとこと" className="lg:col-span-2">
        <Hints items={hints} />
        {(linked.length > 0 || provisional.length > 0) && (
          <p className="mt-3 text-xs text-muted">
            契約から自動計上 {linked.length}件
            {provisional.length > 0 && (
              <>
                {" "}・うち発注書が未作成で見積原価の仮計上 {provisional.length}件{" "}
                <button className="text-accent underline" onClick={() => onGo("proj")}>確認する</button>
              </>
            )}
          </p>
        )}
      </Section>

      <Section title="月別の売上・粗利・固定費" className="lg:col-span-2">
        <MonthlyChart c={c} onPick={onPickMonth} />
      </Section>

      <Section title="損益分岐点">
        <BreakEvenChart c={c} />
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-surface-2 p-2">
            <dt className="text-[11px] text-muted">損益分岐点売上高</dt>
            <dd className="text-lg font-bold">{c.bepSales ? <Man v={c.bepSales} /> : "—"}</dd>
          </div>
          <div className="rounded-xl bg-surface-2 p-2">
            <dt className="text-[11px] text-muted">損益分岐点比率</dt>
            <dd className="num text-lg font-bold">{bepRatio ? `${bepRatio.toFixed(1)}%` : "—"}</dd>
          </div>
          <div className="rounded-xl bg-surface-2 p-2">
            <dt className="text-[11px] text-muted">安全余裕率</dt>
            <dd className="num text-lg font-bold">{bepRatio ? `${(100 - bepRatio).toFixed(1)}%` : "—"}</dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-muted">損益分岐点売上高 ＝ 年間固定費 {fmt1(c.totalF)}万 ÷ 粗利率 {c.totalMRate.toFixed(1)}%。比率が低いほど赤字になりにくい会社です。</p>
      </Section>

      <Section title="f/m比率" action={<button className="text-sm text-accent" onClick={() => onGo("fixed")}>固定費を入力</button>}>
        <FmGauge ratio={c.totalFMRatio} />
        <div className="mt-4 grid grid-cols-4 gap-2 text-center text-xs">
          {[
            { l: "粗利率", v: `${c.totalMRate.toFixed(1)}%`, t: `目標 ${book.targets.mRate}%` },
            { l: "平均単価", v: `${fmt1(c.avgP)}万`, t: `目標 ${fmt1(book.targets.avgP)}万` },
            { l: "1件の粗利", v: `${fmt1(c.avgM)}万`, t: "" },
            { l: "年間固定費", v: `${fmt1(c.totalF)}万`, t: `予算 ${fmt1(Object.values(book.ab).reduce((s, g) => s + Object.values(g).reduce((a: number, b) => a + (Number(b) || 0), 0), 0))}万` },
          ].map((x) => (
            <div key={x.l} className="rounded-xl bg-surface-2 p-2">
              <div className="text-muted">{x.l}</div>
              <div className="num text-sm font-bold">{x.v}</div>
              <div className="text-[10px] text-muted">{x.t}</div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="期の比較">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1.5 text-left font-medium" />
                <th className="py-1.5 text-right font-medium">前々期</th>
                <th className="py-1.5 text-right font-medium">前期</th>
                <th className="py-1.5 text-right font-medium">今期</th>
                <th className="py-1.5 text-right font-medium">前期比</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.l}>
                  <td className="py-1.5 text-muted">{r.l}</td>
                  <td className="num py-1.5 text-right">{fmt1(book.prev2[r.k])}</td>
                  <td className="num py-1.5 text-right">{fmt1(book.prev[r.k])}</td>
                  <td className="num py-1.5 text-right font-semibold">{fmt1(r.cur)}</td>
                  <td className="num py-1.5 text-right text-xs">{growth(r.cur, book.prev[r.k])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <WorkTypeSection projects={projects} totalPQ={c.totalPQ} />

      <Section title="エリア別シェア（今期の見込み）" action={<button className="text-sm text-accent" onClick={() => onGo("share")}>すべての市町村</button>}>
        <ul className="space-y-2">
          {favs.map((m) => {
            const s = share.get(m.id) ?? { done: 0, forecast: 0, contract: 0 };
            const d = demandOf(m.homes);
            const pct = (s.forecast / d) * 100;
            return (
              <li key={m.id} className="grid grid-cols-[6.5rem_1fr_6rem] items-center gap-2 text-sm">
                <span className="truncate">{m.name}</span>
                <Bar value={pct} max={Math.max(15, pct)} color="#3b82f6" />
                <span className="num text-right text-xs text-muted">
                  {pct.toFixed(1)}% <span className="opacity-70">({s.forecast}/{d}棟)</span>
                </span>
              </li>
            );
          })}
        </ul>
        {projects.some((p) => !p.area) && <p className="mt-2 text-xs text-warn">エリア未設定の案件が {projects.filter((p) => !p.area).length}件あります（案件タブで設定できます）</p>}
      </Section>

      <Section title="今期の案件（新しい順）" className="lg:col-span-2" action={<button className="text-sm text-accent" onClick={() => onGo("proj")}>すべて</button>}>
        <ul className="divide-y divide-line">
          {[...projects]
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .slice(0, 6)
            .map((p) => {
              const m = p.p - totalV(p.v);
              return (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{p.name || "（名前なし）"}</div>
                    <div className="text-xs text-muted">
                      {MS[p.month]} ・ {p.status} ・ {areaName(p.area) ?? "エリア未設定"}
                      {p.contractId && " ・ 契約から自動"}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Man v={p.p} className="font-semibold" />
                    <div className="num text-xs text-muted">粗利 {fmt1(m)}万（{p.p > 0 ? ((m / p.p) * 100).toFixed(1) : "0.0"}%）</div>
                  </div>
                </li>
              );
            })}
        </ul>
      </Section>
    </div>
  );
}

/** 工事種別ごとの件数・売上・粗利率。行を押すと案件が開き、その場で種別を選び直せる */
function WorkTypeSection({ projects, totalPQ }: { projects: MqProject[]; totalPQ: number }) {
  const wt = workTypeStats(projects);
  const unc = projects.filter((p) => !p.workType);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  return (
    <Section
      title="工事種別"
      action={
        <button
          className="text-sm text-accent"
          onClick={() => {
            const n = autoClassifyMq();
            setMsg(n ? `${n}件を振り分けました` : "変わったものはありませんでした");
          }}
        >
          自動で振り分け直す
        </button>
      }
    >
      {msg && <p className="mb-2 text-xs text-ok">{msg}</p>}
      {unc.length > 0 && (
        <p className="mb-2 text-xs text-muted">
          未分類 {unc.length}件：案件名・見積・ANDONの工事内容から判別できなかったものです。行を押して種別を選んでください（選んだものは自動で変えません）。
        </p>
      )}
      {wt.length === 0 ? (
        <p className="text-sm text-muted">案件がありません</p>
      ) : (
        <ul className="space-y-1">
          {wt.map(([k, st]) => (
            <li key={k}>
              <button className="block w-full rounded-lg px-1 py-1 text-left hover:bg-surface-2" onClick={() => setOpen(open === k ? null : k)} aria-expanded={open === k}>
                <div className="mb-1 flex justify-between gap-2 text-sm">
                  <span className={k === "未分類" ? "text-warn" : undefined}>
                    {open === k ? "▾" : "▸"} {k}
                  </span>
                  <span className="num text-muted">
                    {st.q}件 ・ {fmt1(st.pq)}万 ・ 粗利率 {st.pq > 0 ? ((st.mq / st.pq) * 100).toFixed(1) : "0.0"}%
                  </span>
                </div>
                <Bar value={st.pq} max={totalPQ} color={SERIES.pq} />
              </button>
              {open === k && (
                <ul className="mt-1 mb-2 divide-y divide-line rounded-lg border border-line">
                  {projects
                    .filter((p) => (p.workType ?? "未分類") === k)
                    .sort((a, b) => b.p - a.p)
                    .map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-2 px-2 py-1.5 text-sm">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{p.name}</span>
                          <span className="block text-xs text-muted">
                            {fmt1(p.p)}万{p.manual?.workType ? "・手で選択" : p.workTypeFrom ? `・${p.workTypeFrom}から` : ""}
                          </span>
                        </span>
                        <select
                          className="h-8 rounded-md border border-line bg-surface px-1 text-sm"
                          value={p.workType ?? ""}
                          aria-label={`${p.name}の工事種別`}
                          onChange={(e) => setMqWorkType(p.id, (e.target.value || undefined) as WorkType | undefined)}
                        >
                          <option value="">未分類</option>
                          {WORK_TYPES.map((w) => (
                            <option key={w}>{w}</option>
                          ))}
                        </select>
                        {p.manual?.workType && !p.contractId && (
                          <button className="text-xs text-accent" onClick={() => resetMqWorkType(p.id)}>
                            自動に戻す
                          </button>
                        )}
                      </li>
                    ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
