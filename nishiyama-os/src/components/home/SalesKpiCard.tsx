"use client";
/**
 * ホーム上部の集計（PAINT BRAINのTOPと同じ見方）
 * 1 営業速報（当月／過去3ヶ月） 2 実績（当月・税抜） 3 発生源別案件数（直近4ヶ月）
 * 数字を押すと内訳の案件一覧。集計に足りない項目はここから入力できる
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { visibleCases } from "@/lib/store/selectors";
import { Button, cx, Input, Modal, NumberInput, Select } from "@/components/ui";
import { computeSalesKpi, KPI_START, kpiMissing, NEED_LABEL, NO_SOURCE, type CaseFacts, type KpiNeed } from "@/lib/domain/sales-kpi";
import { INQUIRY_SOURCES } from "@/lib/domain/types";
import { patchCaseKpi } from "@/lib/store/actions-andon";

/** 発生源の色（多い順に割り当て。9つ目からは「その他の発生源」にまとめる） */
const PALETTE = ["#2563eb", "#f59e0b", "#059669", "#db2777", "#7c3aed", "#0891b2", "#ea580c", "#65a30d"];
const REST = "#94a3b8";
const UNSET = "#cbd5e1";
const yen = (n: number) => `¥${Math.round(n).toLocaleString()}`;
const mLabel = (ym: string) => `${Number(ym.slice(5))}月`;
const range = (ms: string[]) => (ms.length ? (ms.length === 1 ? mLabel(ms[0]) : `${mLabel(ms[ms.length - 1])}〜${mLabel(ms[0])}`) : "");

type ListReq = { title: string; ids: string[]; show: "inquiry" | "estimate" | "contract" | "completion" };

export function SalesKpiCard() {
  const s = useAppState()!;
  // 月が変わったら自動で切り替える（1分ごとに確認）
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const inp = { cases: visibleCases(s), contracts: s.contracts, estimates: s.estimates, andonTracks: s.andonTracks, customers: s.customers };
  const k = computeSalesKpi(inp, now);
  const missing = kpiMissing(inp, now);
  const [list, setList] = useState<ListReq | null>(null);
  const [fix, setFix] = useState(false);

  const cur = mLabel(k.month);
  const pastLabel = k.past.length ? `過去3ヶ月（${range(k.past)}）` : "過去3ヶ月";
  const num = (cell: { none: boolean; ids: string[] }, title: string, show: ListReq["show"]) =>
    cell.none ? (
      <span className="text-muted">－</span>
    ) : (
      <button type="button" className="num rounded-md px-1.5 py-0.5 font-bold underline decoration-dotted underline-offset-4 hover:bg-accent/10" onClick={() => setList({ title, ids: cell.ids, show })}>
        {cell.ids.length}
      </button>
    );
  const pct = (v: number | null, none: boolean) => (none || v === null ? <span className="text-muted">－</span> : <span className="num font-bold">{(v * 100).toFixed(1)}%</span>);

  // 発生源の色（直近4ヶ月の合計が多い順）
  const colorOf = (() => {
    const tot = new Map<string, number>();
    for (const m of k.sources) for (const b of m.bySource) if (b.source !== NO_SOURCE) tot.set(b.source, (tot.get(b.source) ?? 0) + b.ids.length);
    const order = [...tot.entries()].sort((a, b) => b[1] - a[1] || INQUIRY_SOURCES.indexOf(a[0]) - INQUIRY_SOURCES.indexOf(b[0])).map(([x]) => x);
    const map = new Map<string, { color: string; group: string }>();
    order.forEach((x, i) => map.set(x, i < PALETTE.length ? { color: PALETTE[i], group: x } : { color: REST, group: "その他の発生源" }));
    map.set(NO_SOURCE, { color: UNSET, group: NO_SOURCE });
    return map;
  })();
  const legend = (() => {
    const seen = new Map<string, string>();
    for (const [, v] of colorOf) if (!seen.has(v.group)) seen.set(v.group, v.color);
    const used = new Set(k.sources.flatMap((m) => m.bySource.map((b) => colorOf.get(b.source)?.group)));
    return [...seen.entries()].filter(([g]) => used.has(g));
  })();
  const maxTotal = Math.max(1, ...k.sources.map((m) => m.total));

  return (
    <section className="mb-6 rounded-3xl border border-line bg-surface p-4 shadow-sm md:p-5" aria-label="営業速報と実績">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">営業の数字（{k.month.slice(0, 4)}年{cur}）</h2>
        {missing.length > 0 && (
          <button type="button" onClick={() => setFix(true)} className="rounded-full bg-warn/15 px-3 py-1 text-xs font-semibold text-warn">
            集計に足りない項目 {missing.length}件 ›
          </button>
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {/* 1 営業速報 */}
        <div className="rounded-2xl border border-line p-3">
          <div className="mb-2 text-sm font-semibold">営業速報</div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted">
                <th className="py-1 text-left font-normal"></th>
                <th className="py-1 text-right font-normal">当月（{cur}）</th>
                <th className="py-1 text-right font-normal">{pastLabel}</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["案件数", "cases", "inquiry"],
                  ["見積提出数", "estimates", "estimate"],
                  ["契約数", "contracts", "contract"],
                ] as const
              ).map(([label, key, show]) => (
                <tr key={key} className="border-t border-line">
                  <td className="py-2">{label}</td>
                  <td className="py-2 text-right">{num(k.flash[key].cur, `${label}（${cur}）`, show)}</td>
                  <td className="py-2 text-right">{num(k.flash[key].past, `${label}（${range(k.past)}）`, show)}</td>
                </tr>
              ))}
              <tr className="border-t border-line">
                <td className="py-2">
                  契約率<span className="ml-1 text-[10px] text-muted">契約÷見積</span>
                </td>
                <td className="py-2 text-right">{pct(k.rate.cur, k.flash.contracts.cur.none)}</td>
                <td className="py-2 text-right">{pct(k.rate.past, k.flash.contracts.past.none)}</td>
              </tr>
            </tbody>
          </table>
          {!k.past.length && <p className="mt-1 text-[11px] text-muted">{KPI_START.slice(0, 4)}年{mLabel(KPI_START)}から集計しています。前期（{mLabel(KPI_START)}より前）は数えません</p>}
        </div>

        {/* 2 実績 */}
        <div className="rounded-2xl border border-line p-3">
          <div className="mb-2 flex items-center justify-between text-sm font-semibold">
            <span>実績（{cur}）</span>
            <span className="rounded bg-line/60 px-1.5 py-0.5 text-[11px] font-normal">金額は税抜</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["契約件数", k.results.contracts, "contract", false],
                ["契約金額", k.results.contracts, "contract", true],
                ["完工件数", k.results.completions, "completion", false],
                ["完工金額", k.results.completions, "completion", true],
              ] as const
            ).map(([label, cell, show, money]) => (
              <button key={label} type="button" onClick={() => setList({ title: `${label}（${cur}）`, ids: cell.ids, show })} className="rounded-xl bg-bg px-3 py-2.5 text-left hover:shadow-sm">
                <div className="text-xs text-muted">{label}</div>
                <div className={cx("num font-bold", money ? "text-base sm:text-lg" : "text-xl")}>{money ? yen(cell.amount) : `${cell.ids.length}件`}</div>
                {money && cell.noAmount > 0 && <div className="text-[10px] text-warn">金額未入力 {cell.noAmount}件</div>}
              </button>
            ))}
          </div>
        </div>

        {/* 3 発生源別案件数 */}
        <div className="rounded-2xl border border-line p-3">
          <div className="mb-2 text-sm font-semibold">発生源別案件数</div>
          <div className="space-y-2">
            {k.sources.map((m) => (
              <div key={m.month} className="flex items-center gap-2 text-sm">
                <span className="w-9 shrink-0 text-right text-xs text-muted">{mLabel(m.month)}</span>
                <div className="flex h-6 min-w-0 flex-1 items-center">
                  {m.none ? (
                    <span className="text-xs text-muted">－（前期）</span>
                  ) : (
                    <div className="flex h-5 gap-[2px]" style={{ width: `${(m.total / maxTotal) * 100}%` }}>
                      {m.bySource
                        .map((b) => ({ ...b, ...colorOf.get(b.source)! }))
                        .sort((a, b) => b.ids.length - a.ids.length)
                        .map((b, i, arr) => (
                          <button
                            key={b.source}
                            type="button"
                            title={`${b.source}：${b.ids.length}件`}
                            aria-label={`${mLabel(m.month)} ${b.source} ${b.ids.length}件`}
                            onClick={() => setList({ title: `${mLabel(m.month)}の案件（${b.source}）`, ids: b.ids, show: "inquiry" })}
                            className={cx("h-full", i === 0 && "rounded-l", i === arr.length - 1 && "rounded-r")}
                            style={{ flex: b.ids.length, background: b.color }}
                          />
                        ))}
                    </div>
                  )}
                </div>
                {!m.none && (
                  <button type="button" className="num w-10 shrink-0 text-right font-bold underline decoration-dotted underline-offset-4" onClick={() => setList({ title: `${mLabel(m.month)}の案件`, ids: m.bySource.flatMap((b) => b.ids), show: "inquiry" })}>
                    {m.total}件
                  </button>
                )}
              </div>
            ))}
          </div>
          {legend.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
              {legend.map(([g, c]) => (
                <li key={g} className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c }} />
                  {g}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {list && <CaseListModal req={list} facts={k.facts} onClose={() => setList(null)} />}
      {fix && <MissingModal items={missing} onClose={() => setFix(false)} />}
    </section>
  );
}

function useNames() {
  const s = useAppState()!;
  return (caseId: string) => {
    const c = s.cases.find((x) => x.id === caseId);
    const cu = s.customers.find((x) => x.id === c?.customerId);
    return { title: c?.title ?? caseId, customer: cu ? `${cu.name}様` : "" };
  };
}

function CaseListModal({ req, facts, onClose }: { req: ListReq; facts: Map<string, CaseFacts>; onClose: () => void }) {
  const names = useNames();
  const rows = req.ids.map((id) => ({ id, f: facts.get(id)!, n: names(id) }));
  const dateOf = (f: CaseFacts) => (req.show === "inquiry" ? f.inquiry : req.show === "estimate" ? f.estimate?.date : req.show === "contract" ? f.contract?.date : f.completion?.date);
  rows.sort((a, b) => (dateOf(a.f) ?? "").localeCompare(dateOf(b.f) ?? ""));
  const money = req.show === "contract" || req.show === "completion";
  const amt = (f: CaseFacts) => (req.show === "contract" ? f.contract?.amount : f.completion?.amount);
  const srcOf = (f: CaseFacts) => (req.show === "estimate" ? f.estimate?.src : req.show === "contract" ? f.contract?.src : req.show === "completion" ? f.completion?.src : undefined);
  const total = rows.reduce((n, r) => n + (amt(r.f) ?? 0), 0);
  return (
    <Modal open onClose={onClose} title={`${req.title}　${rows.length}件`}>
      {rows.length ? (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/cases/${r.id}/andon`} className="flex items-center gap-2 py-2.5 text-sm hover:bg-bg">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{r.n.customer || r.n.title}</div>
                  <div className="truncate text-xs text-muted">
                    {dateOf(r.f) ?? "日付なし"}　{r.f.source}
                    {srcOf(r.f) && `　（${srcOf(r.f)}）`}
                  </div>
                </div>
                {money && <span className="num shrink-0 text-sm">{amt(r.f) != null ? yen(amt(r.f)!) : <span className="text-warn">金額なし</span>}</span>}
                <span className="shrink-0 text-muted">›</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-sm text-muted">該当する案件はありません</p>
      )}
      {money && rows.length > 0 && <div className="mt-2 border-t border-line pt-2 text-right text-sm font-semibold">合計 {yen(total)}（税抜）</div>}
    </Modal>
  );
}

function MissingModal({ items, onClose }: { items: { caseId: string; need: KpiNeed[] }[]; onClose: () => void }) {
  const names = useNames();
  return (
    <Modal open onClose={onClose} title={`集計に足りない項目（${items.length}件）`} wide>
      <p className="mb-3 text-xs text-muted">入れた値は営業速報・実績にすぐ反映されます。金額は税抜です。今期の集計に関係ない案件（前期に終わったものなど）は「集計しない」を押すと一覧から消えます。</p>
      <ul className="space-y-3">
        {items.map((x) => (
          <MissingRow key={x.caseId} caseId={x.caseId} need={x.need} name={names(x.caseId)} />
        ))}
      </ul>
    </Modal>
  );
}

function MissingRow({ caseId, need, name }: { caseId: string; need: KpiNeed[]; name: { title: string; customer: string } }) {
  const [v, setV] = useState<Record<KpiNeed, string | number | null>>({ inquiry: "", source: "", contractDate: "", contractAmount: null, completedDate: "", completedAmount: null });
  const set = (k: KpiNeed, x: string | number | null) => setV((p) => ({ ...p, [k]: x }));
  const ready = need.some((k) => v[k] !== "" && v[k] !== null);
  const save = () => {
    const kpi: Record<string, unknown> = {};
    if (v.contractDate) kpi.contractDate = v.contractDate;
    if (typeof v.contractAmount === "number") kpi.contractAmount = v.contractAmount;
    if (v.completedDate) kpi.completedDate = v.completedDate;
    if (typeof v.completedAmount === "number") kpi.completedAmount = v.completedAmount;
    patchCaseKpi(caseId, { ...(v.inquiry ? { inquiryDate: String(v.inquiry) } : {}), ...(v.source ? { source: String(v.source) } : {}), kpi });
  };
  return (
    <li className="rounded-2xl border border-line p-3">
      <div className="mb-2 flex items-center gap-2">
        <Link href={`/cases/${caseId}/andon`} className="min-w-0 flex-1 truncate text-sm font-semibold text-accent">
          {name.customer || name.title}
        </Link>
        <span className="shrink-0 text-[11px] text-warn">足りない：{need.map((n) => NEED_LABEL[n]).join("・")}</span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {need.map((n) => (
          <label key={n} className="text-xs">
            <span className="mb-0.5 block text-muted">
              {NEED_LABEL[n]}
              {(n === "contractAmount" || n === "completedAmount") && "（税抜）"}
            </span>
            {n === "source" ? (
              <Select value={String(v.source ?? "")} onChange={(e) => set("source", e.target.value)}>
                <option value="">選んでください</option>
                {INQUIRY_SOURCES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            ) : n === "contractAmount" || n === "completedAmount" ? (
              <NumberInput value={v[n] as number | null} onChange={(x) => set(n, x)} placeholder="円" />
            ) : (
              <Input type="date" value={String(v[n] ?? "")} onChange={(e) => set(n, e.target.value)} />
            )}
          </label>
        ))}
      </div>
      <div className="mt-2 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => patchCaseKpi(caseId, { kpi: { outOfScope: true } })}>
          集計しない
        </Button>
        <Button size="sm" variant="primary" disabled={!ready} onClick={save}>
          保存する
        </Button>
      </div>
    </li>
  );
}
