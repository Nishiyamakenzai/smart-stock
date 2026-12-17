"use client";
import { cx } from "@/components/ui";
import { fmt1, totalV, VK, VL, type Computed, type MqProject, type Targets } from "@/lib/domain/mq";
import { Bar, Section, SERIES, VCOLOR } from "./common";
import { workTypeStats } from "./Overview";

export function Analysis({ c, targets, projects }: { c: Computed; targets: Targets; projects: MqProject[] }) {
  const F = c.totalF;
  const need = F + targets.g;
  const scens = [
    { l: "① P アップ", d: c.totalQ > 0 ? `単価 ${fmt1(c.avgP)}万 → ${fmt1(need / c.totalQ + c.avgV)}万 に上げる` : "案件を入れると計算します", color: SERIES.pq },
    { l: "② Q アップ", d: c.avgM > 0 ? `件数 ${c.totalQ}件 → ${Math.ceil(need / c.avgM)}件 に増やす` : "案件を入れると計算します", color: SERIES.g },
    { l: "③ V ダウン", d: c.totalQ > 0 ? `原価 ${fmt1(c.avgV)}万 → ${fmt1(c.avgP - need / c.totalQ)}万 に下げる` : "案件を入れると計算します", color: SERIES.mq },
    { l: "④ F ダウン", d: `固定費 ${fmt1(F)}万 → ${fmt1(c.totalMQ - targets.g)}万 に削減`, color: SERIES.f },
  ];
  const seasons = [
    { l: "冬 12〜2月", idx: [0, 1, 2] },
    { l: "春 3〜5月", idx: [3, 4, 5] },
    { l: "夏 6〜8月", idx: [6, 7, 8] },
    { l: "秋 9〜11月", idx: [9, 10, 11] },
  ];
  const ranked = projects
    .map((p) => ({ ...p, m: p.p - totalV(p.v), mr: p.p > 0 ? ((p.p - totalV(p.v)) / p.p) * 100 : 0 }))
    .sort((a, b) => b.mr - a.mr)
    .slice(0, 10);
  const wt = workTypeStats(projects);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title={`利益 G = ${fmt1(targets.g)}万 を達成するには`} className="lg:col-span-2">
        <div className="grid gap-2 sm:grid-cols-2">
          {scens.map((s) => (
            <div key={s.l} className="rounded-2xl border border-line bg-surface-2 p-3" style={{ borderLeft: `4px solid ${s.color}` }}>
              <div className="text-sm font-bold">{s.l}</div>
              <div className="mt-1 text-sm text-muted">{s.d}</div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">必要な粗利 ＝ 固定費 {fmt1(F)}万 ＋ 目標利益 {fmt1(targets.g)}万 ＝ {fmt1(need)}万（どれか1つだけで達成する場合）</p>
      </Section>

      <Section title="変動費（原価）の構成">
        {c.totalVQ <= 0 ? (
          <p className="text-sm text-muted">データなし</p>
        ) : (
          <ul className="space-y-2.5">
            {VK.map((k) => {
              const t = projects.reduce((s, p) => s + (p.v[k] || 0), 0);
              if (t <= 0) return null;
              return (
                <li key={k}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{VL[k]}</span>
                    <span className="num">
                      {fmt1(t)}万 <span className="text-xs text-muted">({((t / c.totalVQ) * 100).toFixed(1)}%)</span>
                    </span>
                  </div>
                  <Bar value={t} max={c.totalVQ} color={VCOLOR[k]} />
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="季節別の受注">
        <div className="grid grid-cols-2 gap-2">
          {seasons.map((s) => {
            const q = s.idx.reduce((a, i) => a + c.md[i].q, 0);
            const pq = s.idx.reduce((a, i) => a + c.md[i].pq, 0);
            const mq = s.idx.reduce((a, i) => a + c.md[i].mq, 0);
            return (
              <div key={s.l} className="rounded-2xl bg-surface-2 p-3">
                <div className="text-sm font-semibold">{s.l}</div>
                <div className="num mt-1 grid grid-cols-3 text-center text-xs text-muted">
                  <div>
                    件数<div className="text-base font-bold text-fg">{q}</div>
                  </div>
                  <div>
                    PQ<div className="text-base font-bold text-fg">{fmt1(pq)}</div>
                  </div>
                  <div>
                    MQ<div className="text-base font-bold text-fg">{fmt1(mq)}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="工事種別の分析">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted">
            <tr className="border-b border-line">
              <th className="py-1.5 text-left font-medium">工事種別</th>
              <th className="py-1.5 text-right font-medium">件数</th>
              <th className="py-1.5 text-right font-medium">平均単価</th>
              <th className="py-1.5 text-right font-medium">1件の粗利</th>
              <th className="py-1.5 text-right font-medium">粗利率</th>
            </tr>
          </thead>
          <tbody className="num divide-y divide-line">
            {wt.map(([k, s]) => (
              <tr key={k}>
                <td className="py-1.5">{k}</td>
                <td className="py-1.5 text-right">{s.q}</td>
                <td className="py-1.5 text-right">{fmt1(s.pq / s.q)}万</td>
                <td className="py-1.5 text-right">{fmt1(s.mq / s.q)}万</td>
                <td className="py-1.5 text-right">{s.pq > 0 ? ((s.mq / s.pq) * 100).toFixed(1) : "0.0"}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="粗利率ランキング TOP10">
        <ol className="divide-y divide-line">
          {ranked.map((p, i) => (
            <li key={p.id} className="flex items-center gap-3 py-2">
              <span className={cx("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold", i < 3 ? "bg-brand text-white" : "bg-surface-2 text-muted")}>{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{p.name}</div>
                <div className="num text-xs text-muted">
                  P={fmt1(p.p)}万 / 粗利={fmt1(p.m)}万
                </div>
              </div>
              <span className={cx("num rounded-full px-2.5 py-0.5 text-sm font-bold", p.mr >= targets.mRate ? "bg-ok/10 text-ok" : p.mr >= 40 ? "bg-warn/10 text-warn" : "bg-danger/10 text-danger")}>{p.mr.toFixed(1)}%</span>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
