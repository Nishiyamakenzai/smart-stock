"use client";
import { cx } from "@/components/ui";
import { savePromo } from "@/lib/store/actions-mq";
import { defaultPromoItem, fmt1, MS, PROMO_CATS, r1, type Computed, type MqBook, type PromoKey } from "@/lib/domain/mq";
import { Bar, Legend, ManInput, Section } from "./common";

/** 販促計画（月×媒体）。広告費は固定費F3に自動で反映される */
export function Promo({ book, c }: { book: MqBook; c: Computed }) {
  const promo = book.promo;
  const item = (i: number) => promo.monthly[i] ?? defaultPromoItem();
  const set = (i: number, k: PromoKey, v: number) => {
    const next = structuredClone(promo);
    next.monthly[i] = { ...item(i), [k]: r1(v) };
    savePromo(book.fy, next);
  };
  const monthTotal = (i: number) => PROMO_CATS.reduce((s, cat) => s + (item(i)[cat.key] || 0), 0);
  const catTotal = (k: PromoKey) => MS.reduce((s, _, i) => s + (item(i)[k] || 0), 0);
  const total = MS.reduce((s, _, i) => s + monthTotal(i), 0);
  const maxMonth = Math.max(1, ...MS.map((_, i) => monthTotal(i)));
  const perContract = c.totalQ > 0 ? total / c.totalQ : 0;
  const ratio = c.totalPQ > 0 ? (total / c.totalPQ) * 100 : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-3">
          <div className="text-xs text-muted">年間の販促費</div>
          <div className="num text-xl font-bold">{fmt1(total)}万</div>
        </div>
        <label className="rounded-2xl border border-line bg-surface p-3">
          <div className="text-xs text-muted">年間の予算目標</div>
          <ManInput value={promo.annualTarget} onChange={(v) => savePromo(book.fy, { ...promo, annualTarget: v })} className="mt-1" ariaLabel="年間の予算目標" />
        </label>
        <div className="rounded-2xl border border-line bg-surface p-3">
          <div className="text-xs text-muted">1件あたりの販促費（CPA）</div>
          <div className="num text-xl font-bold">{c.totalQ ? `${fmt1(perContract)}万` : "—"}</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-3">
          <div className="text-xs text-muted">売上に対する販促費</div>
          <div className="num text-xl font-bold">{c.totalPQ ? `${ratio.toFixed(1)}%` : "—"}</div>
        </div>
      </div>
      {promo.annualTarget > 0 && (
        <div>
          <div className="mb-1 flex justify-between text-xs text-muted">
            <span>予算の消化</span>
            <span className={cx(total > promo.annualTarget && "text-danger")}>
              {fmt1(total)} / {fmt1(promo.annualTarget)}万（{((total / promo.annualTarget) * 100).toFixed(1)}%）
            </span>
          </div>
          <Bar value={total} max={promo.annualTarget} color={total > promo.annualTarget ? "var(--danger)" : "#3b82f6"} h={10} />
        </div>
      )}

      <Section title="月別の販促費">
        <Legend items={PROMO_CATS.map((c) => ({ label: c.label, color: c.color }))} />
        <div className="mt-3 flex h-40 items-end gap-1.5">
          {MS.map((m, i) => {
            const t = monthTotal(i);
            return (
              <div key={m} className="flex h-full flex-1 flex-col items-center justify-end" title={`${m} ${fmt1(t)}万`}>
                <div className="num mb-0.5 text-[10px] text-muted">{t ? fmt1(t) : ""}</div>
                <div className="flex w-full flex-col-reverse gap-[2px] overflow-hidden rounded-t" style={{ height: `${(t / maxMonth) * 80}%` }}>
                  {PROMO_CATS.map((cat) => {
                    const v = item(i)[cat.key] || 0;
                    return v > 0 ? <div key={cat.key} style={{ flexGrow: v, background: cat.color }} /> : null;
                  })}
                </div>
                <div className="mt-1 text-[10px] text-muted">{m.replace("月", "")}</div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="販促計画（万円）">
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <table className="w-full min-w-[1080px] text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-2 pr-2 text-left font-medium">媒体</th>
                {MS.map((m) => (
                  <th key={m} className="px-0.5 py-2 text-right font-medium">
                    {m}
                  </th>
                ))}
                <th className="px-1 py-2 text-right font-medium">年計</th>
                <th className="px-1 py-2 text-right font-medium">構成比</th>
              </tr>
            </thead>
            <tbody>
              {PROMO_CATS.map((cat) => (
                <tr key={cat.key}>
                  <td className="py-0.5 pr-2 text-xs whitespace-nowrap">
                    <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: cat.color }} />
                    {cat.label}
                    {!cat.f3 && <span className="ml-1 text-[10px] text-muted">（固定費に入れない）</span>}
                  </td>
                  {MS.map((_, i) => (
                    <td key={i} className="px-0.5 py-0.5">
                      <ManInput value={item(i)[cat.key]} onChange={(v) => set(i, cat.key, v)} className="h-8 w-[4.4rem] text-xs" ariaLabel={`${MS[i]} ${cat.label}`} />
                    </td>
                  ))}
                  <td className="num px-1 text-right text-xs font-semibold">{fmt1(catTotal(cat.key))}</td>
                  <td className="num px-1 text-right text-xs text-muted">{total ? ((catTotal(cat.key) / total) * 100).toFixed(1) : "0.0"}%</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <td className="border-t-2 border-line py-2">合計</td>
                {MS.map((_, i) => (
                  <td key={i} className="num border-t-2 border-line px-1 py-2 text-right text-xs">
                    {fmt1(monthTotal(i))}
                  </td>
                ))}
                <td className="num border-t-2 border-line px-1 py-2 text-right">{fmt1(total)}</td>
                <td className="border-t-2 border-line" />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">ここで入れた広告費は、固定費（F3 戦略費）の広告費に自動で反映されます。イベント・展示は固定費に入れません。</p>
      </Section>
    </div>
  );
}
