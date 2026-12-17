"use client";
import { useState } from "react";
import { fmRank, fmt1, MS, type Computed } from "@/lib/domain/mq";
import { Legend, SERIES } from "./common";

function niceMax(v: number) {
  if (v <= 0) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/** 月別 PQ・MQ の棒と F（固定費）の線 */
export function MonthlyChart({ c, onPick }: { c: Computed; onPick?: (i: number) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 680, H = 230, L = 46, R = 8, T = 14, B = 26;
  const max = niceMax(Math.max(...c.md.map((d) => Math.max(d.pq, d.f)), 1) * 1.05);
  const bw = (W - L - R) / 12;
  const y = (v: number) => T + (H - T - B) * (1 - Math.max(0, v) / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => max * r);
  const fPath = c.md.map((d, i) => `${i ? "L" : "M"}${L + i * bw + bw / 2},${y(d.f)}`).join(" ");
  const bar = (x: number, w: number, v: number, color: string, key: string) => {
    const top = y(v);
    const h = H - B - top;
    if (h <= 0) return null;
    const r = Math.min(3, h, w / 2);
    return <path key={key} d={`M${x},${H - B} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${H - B} Z`} fill={color} />;
  };
  const d = hover !== null ? c.md[hover] : null;
  return (
    <div>
      <Legend items={[{ label: "PQ 売上", color: SERIES.pq }, { label: "MQ 粗利", color: SERIES.mq }, { label: "F 固定費", color: SERIES.f, dash: true }]} />
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="月別の売上・粗利・固定費">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--line)" />
              <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize={10.5} fill="var(--muted)">{fmt1(t)}</text>
            </g>
          ))}
          {c.md.map((m, i) => {
            const x0 = L + i * bw;
            const w = bw * 0.32;
            return (
              <g key={i} opacity={hover === null || hover === i ? 1 : 0.5} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => onPick?.(i)} style={{ cursor: onPick ? "pointer" : undefined }}>
                <rect x={x0} y={T} width={bw} height={H - T - B} fill="transparent" />
                {bar(x0 + bw * 0.16, w, m.pq, SERIES.pq, "pq")}
                {bar(x0 + bw * 0.16 + w + 2, w, m.mq, SERIES.mq, "mq")}
                <text x={x0 + bw / 2} y={H - 8} textAnchor="middle" fontSize={10.5} fill="var(--muted)">{MS[i]}</text>
              </g>
            );
          })}
          <path d={fPath} fill="none" stroke={SERIES.f} strokeWidth={2} strokeDasharray="5 3" pointerEvents="none" />
        </svg>
        {d && hover !== null && (
          <div className="pointer-events-none absolute top-0 rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-lg" style={{ left: `${Math.min(70, ((L + hover * bw) / W) * 100)}%` }}>
            <div className="mb-1 font-semibold">{MS[hover]}（{d.q}件）</div>
            <div>PQ 売上 <b className="num">{fmt1(d.pq)}万</b></div>
            <div>MQ 粗利 <b className="num">{fmt1(d.mq)}万</b>（{d.mRate.toFixed(1)}%）</div>
            <div>F 固定費 <b className="num">{fmt1(d.f)}万</b></div>
            <div>G 利益 <b className="num" style={{ color: d.g < 0 ? "var(--danger)" : undefined }}>{fmt1(d.g)}万</b></div>
          </div>
        )}
      </div>
    </div>
  );
}

/** 累計MQ と 累計F：線が交わる所が損益分岐点 */
export function BreakEvenChart({ c }: { c: Computed }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 520, H = 250, L = 46, R = 8, T = 14, B = 26;
  const max = niceMax(Math.max(...c.cum.map((d) => Math.max(d.cumMQ, d.cumF)), 1) * 1.05);
  const step = (W - L - R) / 11;
  const x = (i: number) => L + i * step;
  const y = (v: number) => T + (H - T - B) * (1 - Math.max(0, v) / max);
  const line = (key: "cumMQ" | "cumF") => c.cum.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(d[key])}`).join(" ");
  const area = `${line("cumMQ")} L${x(11)},${H - B} L${x(0)},${H - B} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => max * r);
  const be = c.bepMonth;
  return (
    <div>
      <Legend items={[{ label: "累計MQ（粗利）", color: SERIES.mq }, { label: "累計F（固定費）", color: SERIES.f }, { label: "年間固定費", color: SERIES.f, dash: true }]} />
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="累計粗利と累計固定費（損益分岐点）" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--line)" />
              <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize={10.5} fill="var(--muted)">{fmt1(t)}</text>
            </g>
          ))}
          <path d={area} fill={SERIES.mq} opacity={0.08} />
          <path d={line("cumF")} fill="none" stroke={SERIES.f} strokeWidth={2} />
          {c.totalF > 0 && (
            <g>
              <line x1={L} x2={W - R} y1={y(c.totalF)} y2={y(c.totalF)} stroke={SERIES.f} strokeDasharray="5 3" opacity={0.7} />
              <text x={W - R} y={y(c.totalF) - 4} textAnchor="end" fontSize={10.5} fill="var(--muted)">年間固定費 {fmt1(c.totalF)}万</text>
            </g>
          )}
          <path d={line("cumMQ")} fill="none" stroke={SERIES.mq} strokeWidth={2} />
          {be !== null && (
            <g>
              <line x1={x(be)} x2={x(be)} y1={T} y2={H - B} stroke="var(--fg)" strokeDasharray="3 3" opacity={0.5} />
              <circle cx={x(be)} cy={y(c.cum[be].cumMQ)} r={5} fill={SERIES.mq} stroke="var(--surface)" strokeWidth={2} />
              <text x={x(be) + 6} y={T + 10} fontSize={11} fill="var(--fg)" fontWeight={700}>損益分岐点 {MS[be]}</text>
            </g>
          )}
          {c.cum.map((d, i) => (
            <g key={i}>
              <rect x={x(i) - step / 2} y={T} width={step} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
              <text x={x(i)} y={H - 8} textAnchor="middle" fontSize={10.5} fill="var(--muted)">{MS[i]}</text>
            </g>
          ))}
          {hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--muted)" opacity={0.5} />
              <circle cx={x(hover)} cy={y(c.cum[hover].cumMQ)} r={4} fill={SERIES.mq} stroke="var(--surface)" strokeWidth={2} />
              <circle cx={x(hover)} cy={y(c.cum[hover].cumF)} r={4} fill={SERIES.f} stroke="var(--surface)" strokeWidth={2} />
            </g>
          )}
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute top-0 rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-lg" style={{ left: `${Math.min(68, (x(hover) / W) * 100)}%` }}>
            <div className="mb-1 font-semibold">{MS[hover]}までの累計</div>
            <div>累計MQ <b className="num">{fmt1(c.cum[hover].cumMQ)}万</b></div>
            <div>累計F <b className="num">{fmt1(c.cum[hover].cumF)}万</b></div>
            <div>累計G <b className="num">{fmt1(c.cum[hover].cumMQ - c.cum[hover].cumF)}万</b></div>
          </div>
        )}
      </div>
    </div>
  );
}

/** f/m比率（固定費÷粗利）のメーター */
export function FmGauge({ ratio }: { ratio: number }) {
  const pct = Math.min(ratio / 200, 1);
  const rk = fmRank(ratio);
  const a = Math.PI * (1 - pct);
  const nx = 65 + 40 * Math.cos(a);
  const ny = 62 - 40 * Math.sin(a);
  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg viewBox="0 0 130 78" className="w-44 max-w-full" role="img" aria-label={`f/m比率 ${ratio.toFixed(1)}%`}>
        <defs>
          <linearGradient id="fmg" x1="0%" x2="100%">
            <stop offset="0%" stopColor="#3b82f6" />
            <stop offset="30%" stopColor="#10b981" />
            <stop offset="55%" stopColor="#f59e0b" />
            <stop offset="80%" stopColor="#ef4444" />
            <stop offset="100%" stopColor="#7f1d1d" />
          </linearGradient>
        </defs>
        <path d="M 12 62 A 53 53 0 0 1 118 62" fill="none" stroke="var(--line)" strokeWidth="10" strokeLinecap="round" />
        <path d="M 12 62 A 53 53 0 0 1 118 62" fill="none" stroke="url(#fmg)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(pct * 166).toFixed(1)} 999`} />
        <line x1="65" y1="62" x2={nx} y2={ny} stroke={rk.color} strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="65" cy="62" r="4.5" fill={rk.color} />
        <text x="8" y="75" fontSize="7" fill="var(--muted)">0%</text>
        <text x="65" y="7" fontSize="7" fill="var(--muted)" textAnchor="middle">100%</text>
        <text x="122" y="75" fontSize="7" fill="var(--muted)" textAnchor="end">200%</text>
      </svg>
      <div>
        <div className="inline-flex items-center gap-2 rounded-lg px-3 py-1" style={{ background: rk.color + "18", color: rk.color }}>
          <span className="text-xl font-black">{rk.rank}</span>
          <span className="text-sm font-bold">{rk.label}</span>
        </div>
        <div className="num mt-1 text-3xl font-black" style={{ color: rk.color }}>
          {ratio.toFixed(1)}
          <span className="text-base font-semibold">%</span>
        </div>
        <div className="text-xs text-muted">f/m比率（固定費 ÷ 粗利）</div>
      </div>
    </div>
  );
}
