"use client";
import { cx } from "@/components/ui";
import { defaultFixedCosts, FK, FL, fmt1, hintsMonth, MS, sumGroup, totalV, VK, VL, type Computed, type MqBook, type MqProject } from "@/lib/domain/mq";
import { Bar, Hints, Man, Section, VCOLOR } from "./common";

export function Monthly({ c, book, projects, month, setMonth }: { c: Computed; book: MqBook; projects: MqProject[]; month: number | null; setMonth: (i: number | null) => void }) {
  const d = month !== null ? c.md[month] : null;
  const fx = month !== null ? (book.mf[month] ?? defaultFixedCosts()) : null;
  return (
    <div className="space-y-4">
      <Section title="月次一覧（万円）">
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-xs text-muted">
              <tr className="border-b border-line">
                {["月", "Q 件数", "PQ 売上", "VQ 原価", "MQ 粗利", "粗利率", "F 固定費", "G 利益", "累計G", "f/m"].map((h, i) => (
                  <th key={h} className={cx("py-2 font-medium", i ? "text-right" : "text-left")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {c.md.map((m, i) => (
                <tr key={i} onClick={() => setMonth(month === i ? null : i)} className={cx("num cursor-pointer hover:bg-surface-2", month === i && "bg-accent/5")}>
                  <td className="py-2 font-medium">{MS[i]}</td>
                  <td className="py-2 text-right">{m.q}</td>
                  <td className="py-2 text-right">{fmt1(m.pq)}</td>
                  <td className="py-2 text-right">{fmt1(m.vq)}</td>
                  <td className="py-2 text-right">{fmt1(m.mq)}</td>
                  <td className="py-2 text-right">{m.pq ? `${m.mRate.toFixed(1)}%` : "—"}</td>
                  <td className="py-2 text-right">{fmt1(m.f)}</td>
                  <td className={cx("py-2 text-right font-semibold", m.g < 0 && "text-danger")}>{fmt1(m.g)}</td>
                  <td className={cx("py-2 text-right", c.cum[i].cumMQ - c.cum[i].cumF < 0 && "text-danger")}>{fmt1(c.cum[i].cumMQ - c.cum[i].cumF)}</td>
                  <td className="py-2 text-right">{m.mq > 0 ? `${m.fmRatio.toFixed(0)}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="num border-t-2 border-line font-bold">
                <td className="py-2">合計</td>
                <td className="py-2 text-right">{c.totalQ}</td>
                <td className="py-2 text-right">{fmt1(c.totalPQ)}</td>
                <td className="py-2 text-right">{fmt1(c.totalVQ)}</td>
                <td className="py-2 text-right">{fmt1(c.totalMQ)}</td>
                <td className="py-2 text-right">{c.totalMRate.toFixed(1)}%</td>
                <td className="py-2 text-right">{fmt1(c.totalF)}</td>
                <td className={cx("py-2 text-right", c.totalG < 0 && "text-danger")}>{fmt1(c.totalG)}</td>
                <td />
                <td className="py-2 text-right">{c.totalMQ > 0 ? `${c.totalFMRatio.toFixed(0)}%` : "—"}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">行をタップすると、その月の内訳が見られます。</p>
      </Section>

      {d && month !== null && fx && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title={`${MS[month]}の内訳`} action={<button className="text-sm text-muted" onClick={() => setMonth(null)}>閉じる</button>} className="lg:col-span-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { l: "PQ 売上", v: d.pq },
                { l: "MQ 粗利", v: d.mq },
                { l: "F 固定費", v: d.f },
                { l: "G 利益", v: d.g },
              ].map((x) => (
                <div key={x.l} className="rounded-2xl bg-surface-2 p-3">
                  <div className="text-xs text-muted">{x.l}</div>
                  <Man v={x.v} className={cx("text-xl font-bold", x.v < 0 && "text-danger")} />
                </div>
              ))}
            </div>
            <Hints items={hintsMonth(d)} className="mt-3" />
          </Section>
          <Section title="変動費の内訳">
            {d.vq === 0 ? (
              <p className="text-sm text-muted">データなし</p>
            ) : (
              <ul className="space-y-2">
                {VK.filter((k) => d.vBreak[k] > 0).map((k) => (
                  <li key={k}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span>{VL[k]}</span>
                      <span className="num">
                        {fmt1(d.vBreak[k])}万 <span className="text-xs text-muted">({((d.vBreak[k] / d.vq) * 100).toFixed(1)}%)</span>
                      </span>
                    </div>
                    <Bar value={d.vBreak[k]} max={d.vq} color={VCOLOR[k]} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="固定費の内訳">
            <ul className="space-y-2">
              {FK.map((k) => (
                <li key={k} className="flex justify-between text-sm">
                  <span>{FL[k]}</span>
                  <span className="num">{fmt1(sumGroup(fx[k]))}万</span>
                </li>
              ))}
            </ul>
          </Section>
          <Section title="この月の案件" className="lg:col-span-2">
            <ul className="divide-y divide-line">
              {projects
                .filter((p) => p.month === month)
                .map((p) => {
                  const m = p.p - totalV(p.v);
                  return (
                    <li key={p.id} className="flex justify-between gap-2 py-2 text-sm">
                      <span className="truncate">
                        {p.name} <span className="text-xs text-muted">{p.status}</span>
                      </span>
                      <span className="num shrink-0">
                        {fmt1(p.p)}万 / 粗利 {fmt1(m)}万（{p.p ? ((m / p.p) * 100).toFixed(1) : "0.0"}%）
                      </span>
                    </li>
                  );
                })}
              {d.q === 0 && <li className="py-2 text-sm text-muted">案件はありません</li>}
            </ul>
          </Section>
        </div>
      )}
    </div>
  );
}
