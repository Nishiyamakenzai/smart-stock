"use client";
import { Fragment, useState } from "react";
import { Button, cx } from "@/components/ui";
import { updateBook } from "@/lib/store/actions-mq";
import { defaultFixedCosts, FK, FL, FSUB, fmt1, MS, PROMO_CATS, r1, sumGroup, totalF, type FixedCosts, type FKey, type MqBook } from "@/lib/domain/mq";
import { ManInput, Section } from "./common";

type Cell = { g: FKey; k: string };
const PROMO_F3 = new Set<string>(PROMO_CATS.map((c) => c.f3).filter(Boolean) as string[]);

function get(f: FixedCosts, c: Cell) {
  return (f[c.g] as unknown as Record<string, number>)[c.k] ?? 0;
}

/** 固定費（F1〜F5）を月ごと・年間予算で入力する */
export function Fixed({ book }: { book: MqBook }) {
  const [open, setOpen] = useState<Record<FKey, boolean>>({ f1: true, f2: true, f3: true, f4: true, f5: true });
  const mf = (i: number) => book.mf[i] ?? defaultFixedCosts();
  const set = (i: number | "ab", c: Cell, v: number) =>
    updateBook(book.fy, (b) => {
      const target = i === "ab" ? b.ab : (b.mf[i] ??= defaultFixedCosts());
      (target[c.g] as unknown as Record<string, number>)[c.k] = r1(v);
    });
  const annual = (c: Cell) => MS.reduce((s, _, i) => s + get(mf(i), c), 0);
  const abTotal = totalF(book.ab);
  const actualTotal = MS.reduce((s, _, i) => s + totalF(mf(i)), 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-3">
          <div className="text-xs text-muted">年間固定費（月の合計）</div>
          <div className="num text-xl font-bold">{fmt1(actualTotal)}万</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-3">
          <div className="text-xs text-muted">年間予算</div>
          <div className="num text-xl font-bold">{fmt1(abTotal)}万</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-3">
          <div className="text-xs text-muted">予算との差</div>
          <div className={cx("num text-xl font-bold", actualTotal > abTotal && abTotal > 0 && "text-danger")}>{fmt1(actualTotal - abTotal)}万</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-3">
          <div className="text-xs text-muted">月平均</div>
          <div className="num text-xl font-bold">{fmt1(actualTotal / 12)}万</div>
        </div>
      </div>

      <Section
        title="固定費（万円）"
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => {
                if (!confirm("年間予算を12等分して、全ての月に入れますか？（今の月の値は上書きされます。販促計画の広告費は販促計画の値のままです）")) return;
                updateBook(book.fy, (b) => {
                  for (let i = 0; i < 12; i++) {
                    const m = (b.mf[i] ??= defaultFixedCosts());
                    for (const g of FK)
                      for (const k of Object.keys(b.ab[g])) {
                        if (g === "f3" && PROMO_F3.has(k)) continue;
                        (m[g] as unknown as Record<string, number>)[k] = r1(((b.ab[g] as unknown as Record<string, number>)[k] ?? 0) / 12);
                      }
                  }
                }, "年間予算を月に按分");
              }}
            >
              年間予算を12か月に按分
            </Button>
            <Button
              size="sm"
              onClick={() => {
                if (!confirm("12月の値を、1月〜11月にコピーしますか？")) return;
                updateBook(book.fy, (b) => {
                  for (let i = 1; i < 12; i++) b.mf[i] = structuredClone(b.mf[0] ?? defaultFixedCosts());
                });
              }}
            >
              12月の値を全月にコピー
            </Button>
          </div>
        }
      >
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="sticky left-0 z-10 bg-surface py-2 pr-2 text-left font-medium">項目</th>
                {MS.map((m) => (
                  <th key={m} className="px-0.5 py-2 text-right font-medium">
                    {m}
                  </th>
                ))}
                <th className="px-1 py-2 text-right font-medium">年計</th>
                <th className="px-1 py-2 text-right font-medium">年間予算</th>
              </tr>
            </thead>
            <tbody>
              {FK.map((g) => {
                const keys = Object.keys(FSUB[g]) as string[];
                return (
                  <Fragment key={g}>
                    <tr className="bg-surface-2">
                      <td className="sticky left-0 z-10 bg-surface-2 py-1.5 pr-2">
                        <button className="font-semibold" onClick={() => setOpen((o) => ({ ...o, [g]: !o[g] }))}>
                          {open[g] ? "▾" : "▸"} {FL[g]}
                        </button>
                      </td>
                      {MS.map((_, i) => (
                        <td key={i} className="num px-1 py-1.5 text-right font-semibold">
                          {fmt1(sumGroup(mf(i)[g]))}
                        </td>
                      ))}
                      <td className="num px-1 py-1.5 text-right font-semibold">{fmt1(MS.reduce((s, _, i) => s + sumGroup(mf(i)[g]), 0))}</td>
                      <td className="num px-1 py-1.5 text-right font-semibold">{fmt1(sumGroup(book.ab[g]))}</td>
                    </tr>
                    {open[g] &&
                      keys.map((k) => {
                        const c = { g, k };
                        const linked = g === "f3" && PROMO_F3.has(k);
                        return (
                          <tr key={k}>
                            <td className="sticky left-0 z-10 bg-surface py-0.5 pr-2 pl-4 text-xs whitespace-nowrap">
                              {(FSUB[g] as Record<string, string>)[k]}
                              {linked && <span className="ml-1 text-[10px] text-info">販促計画と連動</span>}
                            </td>
                            {MS.map((_, i) => (
                              <td key={i} className="px-0.5 py-0.5">
                                <ManInput value={get(mf(i), c)} onChange={(v) => set(i, c, v)} className="h-8 w-[4.6rem] text-xs" ariaLabel={`${MS[i]} ${(FSUB[g] as Record<string, string>)[k]}`} />
                              </td>
                            ))}
                            <td className="num px-1 py-0.5 text-right text-xs">{fmt1(annual(c))}</td>
                            <td className="px-0.5 py-0.5">
                              <ManInput value={get(book.ab, c)} onChange={(v) => set("ab", c, v)} className="h-8 w-[5.2rem] text-xs" ariaLabel={`年間予算 ${(FSUB[g] as Record<string, string>)[k]}`} />
                            </td>
                          </tr>
                        );
                      })}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <td className="sticky left-0 z-10 border-t-2 border-line bg-surface py-2 pr-2">F 合計</td>
                {MS.map((_, i) => (
                  <td key={i} className="num border-t-2 border-line px-1 py-2 text-right">
                    {fmt1(totalF(mf(i)))}
                  </td>
                ))}
                <td className="num border-t-2 border-line px-1 py-2 text-right">{fmt1(actualTotal)}</td>
                <td className="num border-t-2 border-line px-1 py-2 text-right">{fmt1(abTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">広告費（ウェブ・チラシ・ポータル・看板・YouTube・その他）は「販促計画」に入れた金額が自動で入ります。</p>
      </Section>
    </div>
  );
}
