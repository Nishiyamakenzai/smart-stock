"use client";
import { useEffect, useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { Badge, Button, Callout, Card, cx, Empty, Field, Input, Modal, NumberInput, PageHeader, Textarea } from "@/components/ui";
import { addDays, jpDate, todayIso } from "@/lib/util/id";
import { areasOf, DEFAULT_AREAS, joinAreas, defaultOrderBy, monthGrid, monthSummary, orderByOf, pendingOrders, PROMO_METHODS, promoAlert, promoCost, rateOf, shiftMonth, type PromoEvent, type PromoMethod, type PromoRates } from "@/lib/domain/promo";
import { addPromo, deletePromo, savePromoEvent, setPromoRates, togglePromoOrdered, type PromoDraft } from "@/lib/store/actions-promo";
import { bookOf, savePromo } from "@/lib/store/actions-mq";
import { defaultPromoItem, fmt1, fyOf, monthIndexOf, r1 } from "@/lib/domain/mq";

const WD = ["日", "月", "火", "水", "木", "金", "土"];
const METHOD_CLS: Record<PromoMethod, string> = {
  折込: "bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-900/40 dark:text-sky-100 dark:border-sky-700",
  ポスティング: "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-900/40 dark:text-amber-100 dark:border-amber-700",
};
const yen = (n: number) => `${Math.round(n || 0).toLocaleString()}円`;
const ymLabel = (ym: string) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5, 7))}月`;

export default function PromoPage() {
  const s = useAppState()!;
  const { can } = useMe();
  const today = todayIso();
  const [ym, setYm] = useState(today.slice(0, 7));
  const [edit, setEdit] = useState<{ id?: string; date: string } | null>(null);
  const list = useMemo(() => s.promos ?? [], [s.promos]);
  const byDay = useMemo(() => {
    const m = new Map<string, PromoEvent[]>();
    for (const e of [...list].sort((a, b) => a.area.localeCompare(b.area))) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return m;
  }, [list]);
  const month = list.filter((e) => e.date.startsWith(ym)).sort((a, b) => a.date.localeCompare(b.date));
  const sum = monthSummary(list, ym);
  const pending = pendingOrders(list, today);
  const alerts = pending.filter((e) => promoAlert(e, today));
  const [ratesOpen, setRatesOpen] = useState(false);
  // 本番に置いたエリアの部数・単価を、まだ入っていない（または新しい版が来た）ときだけ設定へ入れる
  const ratesVer = s.settings.promoRates?.version ?? 0;
  useEffect(() => {
    let off = false;
    fetch("/api/promo-rates", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : {}))
      .then((j: { rates?: PromoRates }) => {
        if (!off && j.rates?.areas?.length && (j.rates.version ?? 1) > ratesVer) setPromoRates(j.rates, "販促のエリア部数・単価を本番の設定から登録");
      })
      .catch(() => {});
    return () => void (off = true);
  }, [ratesVer]);

  return (
    <div>
      <PageHeader
        title="販促計画カレンダー"
        subtitle="いつ・どのエリアに・何のチラシを・折込かポスティングで配るか、費用はいくらかを先に入れておきます。チラシ業者へ依頼したらチェックを付けてください。依頼がまだのものは、期限（配る日の10日前・変更できます）が近づくとホームにも出ます。"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setRatesOpen(true)}>エリアの部数・単価</Button>
            <Button variant="primary" onClick={() => setEdit({ date: ym === today.slice(0, 7) ? today : `${ym}-01` })}>
              ＋ 予定を追加
            </Button>
          </div>
        }
      />

      {alerts.length > 0 && (
        <div className="mb-4">
          <Callout tone="warn" title={`チラシ業者への依頼がまだのものが ${alerts.length}件 あります`}>
            <ul className="mt-1 space-y-1">
              {alerts.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2">
                  <OrderCheck e={e} />
                  <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => setEdit({ id: e.id, date: e.date })}>
                    {jpDate(e.date)} {e.area}「{e.flyer}」{e.method}
                  </button>
                  <Badge tone={promoAlert(e, today) === "overdue" ? "danger" : "warn"}>依頼期限 {jpDate(orderByOf(e))}</Badge>
                </li>
              ))}
            </ul>
          </Callout>
        </div>
      )}

      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setYm(shiftMonth(ym, -1))} aria-label="前の月">
            ‹
          </Button>
          <div className="min-w-28 text-center text-lg font-bold">{ymLabel(ym)}</div>
          <Button size="sm" onClick={() => setYm(shiftMonth(ym, 1))} aria-label="次の月">
            ›
          </Button>
          {ym !== today.slice(0, 7) && (
            <Button size="sm" variant="ghost" onClick={() => setYm(today.slice(0, 7))}>
              今月
            </Button>
          )}
          <div className="ml-auto flex flex-wrap gap-1.5 text-xs">
            {PROMO_METHODS.map((m) => (
              <span key={m} className={cx("rounded-md border px-2 py-0.5", METHOD_CLS[m])}>
                {m}
              </span>
            ))}
          </div>
        </div>
        <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
          <MiniStat label="この月の予定" value={`${sum.count}件`} sub={sum.qty ? `${sum.qty.toLocaleString()}枚` : undefined} />
          <MiniStat label="この月の費用" value={yen(sum.cost)} sub={`折込 ${yen(sum.insert)}・ポスティング ${yen(sum.posting)}`} />
          <MiniStat label="業者へ依頼まだ" value={`${sum.notOrdered}件`} tone={sum.notOrdered ? "warn" : undefined} />
          {can("mq.view") ? <MqBudget ym={ym} cost={sum.cost} /> : <MiniStat label="依頼済み" value={`${sum.count - sum.notOrdered}件`} />}
        </div>

        <div>
          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-line bg-line">
            {WD.map((w, i) => (
              <div key={w} className={cx("bg-surface-2 py-1.5 text-center text-xs font-semibold", i === 0 && "text-danger", i === 6 && "text-info")}>
                {w}
              </div>
            ))}
            {monthGrid(ym).map(({ iso, inMonth }) => {
              const evs = byDay.get(iso) ?? [];
              return (
                <div
                  key={iso}
                  role="button"
                  tabIndex={0}
                  aria-label={`${jpDate(iso)}に予定を追加`}
                  onClick={() => setEdit({ date: iso })}
                  onKeyDown={(k) => k.key === "Enter" && setEdit({ date: iso })}
                  className={cx("min-h-16 cursor-pointer bg-surface p-0.5 align-top sm:min-h-24 sm:p-1 transition hover:bg-surface-2", !inMonth && "opacity-45")}
                >
                  <div className={cx("mb-0.5 text-right text-xs", iso === today && "font-bold text-accent")}>
                    {iso === today ? <span className="rounded-full bg-accent px-1.5 text-accent-fg">{Number(iso.slice(8))}</span> : Number(iso.slice(8))}
                  </div>
                  <div className="space-y-0.5">
                    {evs.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        onClick={(x) => {
                          x.stopPropagation();
                          setEdit({ id: e.id, date: e.date });
                        }}
                        className={cx("block w-full truncate rounded-md border px-0.5 py-0.5 text-center text-[11px] leading-tight sm:px-1 sm:text-left", METHOD_CLS[e.method])}
                        title={`${e.area}「${e.flyer}」${e.method} ${yen(e.cost)}${e.ordered ? "（依頼済み）" : "（依頼まだ）"}`}
                      >
                        <span className={cx("mr-0.5", e.ordered ? "text-ok" : promoAlert(e, today) ? "text-danger" : "opacity-60")}>{e.ordered ? "✓" : "○"}</span>
                        <span className="hidden sm:inline">{areasOf(e).length > 1 ? `${areasOf(e)[0]}ほか${areasOf(e).length - 1}` : e.area} {e.flyer}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">日付を押すとその日に予定を追加、予定を押すと直せます（スマホではしるしだけ出ます。中身は下の一覧で見られます）。✓＝業者へ依頼済み、○＝まだ（赤は依頼期限が近い・過ぎている）。</p>
      </Card>

      <Card title={`${ymLabel(ym)}の予定（${month.length}件）`} className="mt-4">
        {month.length === 0 ? (
          <Empty icon="📣" title="この月の予定はまだありません">「＋ 予定を追加」か、カレンダーの日付を押して入れてください。</Empty>
        ) : (
          <PromoTable list={month} today={today} onEdit={(e) => setEdit({ id: e.id, date: e.date })} />
        )}
      </Card>

      {pending.length > 0 && (
        <Card title={`業者へ依頼がまだの予定（これから配るもの・${pending.length}件）`} className="mt-4">
          <PromoTable list={pending} today={today} onEdit={(e) => setEdit({ id: e.id, date: e.date })} />
        </Card>
      )}

      {edit && <PromoModal id={edit.id} date={edit.date} list={list} onClose={() => setEdit(null)} />}
      {ratesOpen && <RatesModal rates={s.settings.promoRates} canEdit={can("settings.edit")} onClose={() => setRatesOpen(false)} />}
    </div>
  );
}

function MiniStat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "warn" }) {
  return (
    <div className={cx("rounded-2xl border border-line bg-surface p-3", tone === "warn" && "border-warn/50 bg-warn/10")}>
      <div className="text-xs text-muted">{label}</div>
      <div className="num text-lg font-bold">{value}</div>
      {sub && <div className="truncate text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

/** 経営管理（販促計画）のチラシ・DM予算と比べる */
function MqBudget({ ym, cost }: { ym: string; cost: number }) {
  const s = useAppState()!;
  const fy = fyOf(ym);
  const i = monthIndexOf(ym);
  const book = bookOf(s, fy);
  const budget = (book.promo.monthly[i] ?? defaultPromoItem()).adFlyer || 0;
  const man = r1(cost / 10000);
  const apply = () => {
    if (!confirm(`経営管理の販促計画（${ym.slice(5)}月のチラシ・DM）を ${fmt1(budget)}万 → ${fmt1(man)}万 にします。よろしいですか？`)) return;
    const next = structuredClone(book.promo);
    next.monthly[i] = { ...(next.monthly[i] ?? defaultPromoItem()), adFlyer: man };
    savePromo(fy, next);
  };
  return (
    <div className="rounded-2xl border border-line bg-surface p-3">
      <div className="text-xs text-muted">経営管理のチラシ・DM予算</div>
      <div className={cx("num text-lg font-bold", man > budget && budget > 0 && "text-danger")}>{fmt1(budget)}万</div>
      {man !== budget && (
        <button type="button" onClick={apply} className="text-[11px] text-accent underline">
          予定の合計 {fmt1(man)}万 にする
        </button>
      )}
    </div>
  );
}

function OrderCheck({ e }: { e: PromoEvent }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm" onClick={(x) => x.stopPropagation()}>
      <input type="checkbox" className="h-5 w-5 accent-[var(--ok)]" checked={!!e.ordered} onChange={() => togglePromoOrdered(e.id)} aria-label={`${e.flyer}を業者へ依頼済みにする`} />
      <span className={cx("whitespace-nowrap", e.ordered ? "text-ok" : "text-muted")}>{e.ordered ? "依頼済み" : "依頼まだ"}</span>
    </label>
  );
}

function PromoTable({ list, today, onEdit }: { list: PromoEvent[]; today: string; onEdit: (e: PromoEvent) => void }) {
  const s = useAppState()!;
  const who = (id?: string) => s.users.find((u) => u.id === id)?.name;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="py-2 pr-2">業者へ依頼</th>
            <th className="py-2 pr-2">配る日</th>
            <th className="py-2 pr-2">エリア</th>
            <th className="py-2 pr-2">チラシ</th>
            <th className="py-2 pr-2">方法</th>
            <th className="py-2 pr-2 text-right">枚数</th>
            <th className="py-2 pr-2 text-right">費用</th>
            <th className="py-2 pr-2">業者</th>
            <th className="py-2 pr-2">依頼期限</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {list.map((e) => {
            const al = promoAlert(e, today);
            return (
              <tr key={e.id} className={cx(e.date < today && "opacity-60")}>
                <td className="py-2 pr-2">
                  <OrderCheck e={e} />
                  {e.ordered && e.orderedAt && <div className="text-[11px] text-muted">{jpDate(e.orderedAt.slice(0, 10))}{who(e.orderedBy) ? `・${who(e.orderedBy)}` : ""}</div>}
                </td>
                <td className="whitespace-nowrap py-2 pr-2">{jpDate(e.date)}</td>
                <td className="py-2 pr-2">{e.area}</td>
                <td className="py-2 pr-2 font-medium">{e.flyer}</td>
                <td className="py-2 pr-2">
                  <span className={cx("whitespace-nowrap rounded-md border px-1.5 py-0.5 text-xs", METHOD_CLS[e.method])}>{e.method}</span>
                </td>
                <td className="num py-2 pr-2 text-right">{e.qty ? e.qty.toLocaleString() : "—"}</td>
                <td className="num py-2 pr-2 text-right">{yen(e.cost)}</td>
                <td className="py-2 pr-2">{e.vendor || "—"}</td>
                <td className="whitespace-nowrap py-2 pr-2">{e.ordered ? "—" : <Badge tone={al === "overdue" ? "danger" : al === "soon" ? "warn" : "neutral"}>{jpDate(orderByOf(e))}</Badge>}</td>
                <td className="py-2 text-right">
                  <Button size="sm" variant="ghost" className="whitespace-nowrap" onClick={() => onEdit(e)}>
                    直す
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PromoModal({ id, date, list, onClose }: { id?: string; date: string; list: PromoEvent[]; onClose: () => void }) {
  const cur = id ? list.find((x) => x.id === id) : undefined;
  const rates = useAppState()!.settings.promoRates;
  const [v, setV] = useState<PromoDraft>(() =>
    cur
      ? { date: cur.date, area: cur.area, areas: areasOf(cur), flyer: cur.flyer, method: cur.method, qty: cur.qty, cost: cur.cost, autoCost: cur.autoCost, areaQty: cur.areaQty, vendor: cur.vendor, orderBy: cur.orderBy, ordered: cur.ordered, note: cur.note }
      : { date, area: "", areas: [], flyer: "", method: "折込", qty: undefined, cost: 0, autoCost: !!rates?.areas.length, vendor: rates?.vendor ?? "", orderBy: undefined, ordered: false, note: "" },
  );
  const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x && !!x.trim()))];
  const sel = v.areas ?? [];
  const areas = uniq([...DEFAULT_AREAS, ...list.flatMap((e) => areasOf(e)), ...sel]);
  const [newArea, setNewArea] = useState("");
  const toggleArea = (a: string) => setV({ ...v, areas: sel.includes(a) ? sel.filter((x) => x !== a) : [...sel, a] });
  const addArea = () => {
    const a = newArea.trim();
    if (a && !sel.includes(a)) setV({ ...v, areas: [...sel, a] });
    setNewArea("");
  };
  const flyers = uniq(list.map((e) => e.flyer));
  const vendors = uniq(list.map((e) => e.vendor));
  const ok = !!v.date && (sel.length > 0 || !!newArea.trim()) && !!v.flyer.trim();
  const orderBy = v.orderBy || defaultOrderBy(v.date);
  const calc = promoCost(v.method, sel, v.areaQty, rates);
  const auto = !!v.autoCost;
  const shownQty = auto ? calc.qty : v.qty;
  const shownCost = auto ? calc.total : v.cost;
  const unit = shownQty && shownCost ? shownCost / shownQty : 0;
  const setAreaQty = (a: string, q: number | null) => {
    const next = { ...(v.areaQty ?? {}) };
    const r = rateOf(rates, a);
    const std = r ? (v.method === "折込" ? r.insertQty : r.postingQty) : undefined;
    if (q === null || q === std) delete next[a];
    else next[a] = q;
    setV({ ...v, areaQty: Object.keys(next).length ? next : undefined });
  };
  const save = () => {
    const all = uniq([...sel, newArea.trim()]).map((a) => a.trim());
    const c = auto ? promoCost(v.method, all, v.areaQty, rates) : null;
    const d: PromoDraft = {
      ...v,
      areas: all,
      area: joinAreas(all),
      flyer: v.flyer.trim(),
      vendor: v.vendor?.trim() || undefined,
      note: v.note?.trim() || undefined,
      qty: (c ? c.qty : v.qty) || undefined,
      cost: Math.max(0, Math.round((c ? c.total : v.cost) || 0)),
      autoCost: auto || undefined,
      areaQty: auto ? v.areaQty : undefined,
    };
    if (cur) savePromoEvent(cur.id, d);
    else addPromo(d);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={cur ? "販促の予定を直す" : "販促の予定を追加"}
      footer={
        <>
          {cur && (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              onClick={() => {
                if (confirm(`「${cur.flyer}」（${jpDate(cur.date)}）の予定を削除しますか？`)) {
                  deletePromo(cur.id);
                  onClose();
                }
              }}
            >
              削除
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" disabled={!ok} onClick={save}>
            保存する
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="配る日">
          <Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} />
        </Field>
        <Field label="方法">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">
            {PROMO_METHODS.map((m) => (
              <button key={m} type="button" onClick={() => setV({ ...v, method: m })} className={cx("h-9 rounded-lg text-sm font-semibold", v.method === m ? "bg-surface shadow" : "text-muted")}>
                {m}
              </button>
            ))}
          </div>
        </Field>
        <div className="sm:col-span-2">
          <span className="mb-1 block text-[13px] font-medium text-muted">配布エリア（いくつでも選べます{sel.length ? `・${sel.length}か所` : ""}）</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="配布エリア">
            {areas.map((a) => {
              const on = sel.includes(a);
              return (
                <button key={a} type="button" aria-pressed={on} onClick={() => toggleArea(a)} className={cx("h-9 rounded-full border px-3 text-sm", on ? "border-accent bg-accent font-semibold text-accent-fg" : "border-line bg-surface text-fg hover:bg-surface-2")}>
                  {on ? "✓ " : ""}
                  {a}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex gap-2">
            <Input
              value={newArea}
              onChange={(e) => setNewArea(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addArea();
                }
              }}
              placeholder="ほかのエリア（例：富士吉田市 下吉田）"
            />
            <Button type="button" className="shrink-0" disabled={!newArea.trim()} onClick={addArea}>
              追加
            </Button>
          </div>
          <span className="mt-1 block text-xs text-muted">押すと選ぶ／もう一度押すと外れます。候補にないエリアは欄に入れて「追加」。</span>
        </div>
        <Field label="チラシ" hint="何のチラシか（例：冬の外壁塗装キャンペーン）">
          <Input list="promo-flyers" value={v.flyer} onChange={(e) => setV({ ...v, flyer: e.target.value })} placeholder="チラシの名前" />
          <datalist id="promo-flyers">
            {flyers.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </Field>
        <div className="sm:col-span-2 rounded-xl border border-line p-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="h-5 w-5" checked={auto} onChange={(e) => setV({ ...v, autoCost: e.target.checked, vendor: e.target.checked && !v.vendor?.trim() && rates?.vendor ? rates.vendor : v.vendor })} />
            エリアの部数・単価から費用を自動で計算する
          </label>
          {auto && !rates?.areas.length && <p className="mt-1 text-xs text-warn">エリアの部数・単価がまだ登録されていません（上の「エリアの部数・単価」から入れられます）。</p>}
          {auto && sel.length > 0 && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[440px] text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="text-left font-normal">エリア</th>
                    <th className="w-24 text-right font-normal">部数</th>
                    <th className="text-right font-normal">{v.method === "折込" ? "折込代" : "ポスティング代"}</th>
                    <th className="text-right font-normal">印刷代</th>
                    {v.method === "ポスティング" && <th className="text-right font-normal">2つ折り</th>}
                  </tr>
                </thead>
                <tbody>
                  {calc.rows.map((r) => (
                    <tr key={r.area} className="border-t border-line">
                      <td className="py-1">
                        {r.area}
                        {r.unit === null && <span className="ml-1 text-xs text-warn">（単価なし）</span>}
                      </td>
                      <td className="py-1 pl-2">
                        <NumberInput className="h-8 text-right text-sm" value={r.qty || null} step={50} min={0} onChange={(x) => setAreaQty(r.area, x)} />
                      </td>
                      <td className="num text-right">
                        {yen(r.delivery)}
                        {r.unit !== null && <div className="text-[11px] text-muted">@{r.unit}円</div>}
                      </td>
                      <td className="num text-right">
                        {yen(r.print)}
                        <div className="text-[11px] text-muted">@{rates?.printPerSheet ?? 0}円</div>
                      </td>
                      {v.method === "ポスティング" && (
                        <td className="num text-right">
                          {yen(r.fold)}
                          <div className="text-[11px] text-muted">@{rates?.foldPerSheet ?? 0}円</div>
                        </td>
                      )}
                    </tr>
                  ))}
                  <tr className="border-t-2 border-line font-semibold">
                    <td className="py-1">合計</td>
                    <td className="num pr-2 text-right">{calc.qty.toLocaleString()}部</td>
                    <td className="num text-right">{yen(calc.delivery)}</td>
                    <td className="num text-right">{yen(calc.print)}</td>
                    {v.method === "ポスティング" && <td className="num text-right">{yen(calc.fold)}</td>}
                  </tr>
                </tbody>
              </table>
              <p className="mt-1 text-xs text-muted">
                部数はエリアごとの標準（{v.method === "ポスティング" ? "ポスティングは戸建てのみ" : "折込"}）が入ります。変えるときは部数を直してください。{v.method === "ポスティング" ? "ポスティングは印刷代に2つ折り加工代を足しています。" : ""}
              </p>
              {calc.unknown.length > 0 && <p className="text-xs text-warn">{calc.unknown.join("・")}は単価が登録されていないため、配布代が入っていません。</p>}
            </div>
          )}
        </div>
        <Field label="枚数" hint={auto ? "エリアごとの部数の合計" : undefined}>
          <NumberInput value={shownQty ?? null} step={100} min={0} placeholder="例：5000" disabled={auto} onChange={(x) => setV({ ...v, qty: x ?? undefined })} />
        </Field>
        <Field label="費用（円）" hint={auto ? `配布代＋印刷代${v.method === "ポスティング" ? "＋2つ折り加工代" : ""}（自動）${unit ? `・1枚あたり 約${unit.toFixed(2)}円` : ""}` : unit ? `1枚あたり 約${unit.toFixed(1)}円` : undefined}>
          <NumberInput value={shownCost || null} step={1000} min={0} placeholder="例：30000" disabled={auto} onChange={(x) => setV({ ...v, cost: x ?? 0 })} />
        </Field>
        <Field label="チラシ業者">
          <Input list="promo-vendors" value={v.vendor ?? ""} onChange={(e) => setV({ ...v, vendor: e.target.value })} placeholder="頼む業者" />
          <datalist id="promo-vendors">
            {vendors.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </Field>
        <Field label="業者へ依頼する期限" hint={v.orderBy ? undefined : "空なら配る日の10日前"}>
          <Input type="date" value={orderBy} onChange={(e) => setV({ ...v, orderBy: e.target.value && e.target.value !== defaultOrderBy(v.date) ? e.target.value : undefined })} />
        </Field>
        <Field label="メモ" className="sm:col-span-2">
          <Textarea value={v.note ?? ""} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="入稿データの場所、新聞の種類、配布の条件など" />
        </Field>
        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-line p-3 sm:col-span-2">
          <input type="checkbox" className="h-5 w-5 accent-[var(--ok)]" checked={!!v.ordered} onChange={(e) => setV({ ...v, ordered: e.target.checked })} />
          <span className="font-semibold">チラシ業者へ依頼した</span>
          {cur?.ordered && cur.orderedAt && <span className="text-xs text-muted">（{jpDate(cur.orderedAt.slice(0, 10))}）</span>}
        </label>
      </div>
      {!v.ordered && v.date && orderBy < todayIso() && v.date >= todayIso() && <p className="mt-2 text-sm text-danger">依頼期限（{jpDate(orderBy)}）を過ぎています。早めに業者へ依頼してください。</p>}
      {v.date && v.date < addDays(todayIso(), 0) && !cur && <p className="mt-2 text-xs text-muted">過去の日付です（実績として残す場合はこのまま保存できます）。</p>}
    </Modal>
  );
}

/** エリアの部数・単価（折込・ポスティング）と印刷代・2つ折り加工代、いつものチラシ業者 */
function RatesModal({ rates, canEdit, onClose }: { rates?: PromoRates; canEdit: boolean; onClose: () => void }) {
  const [r, setR] = useState<PromoRates>(() => structuredClone(rates ?? { printPerSheet: 0, foldPerSheet: 0, areas: [] }));
  const setArea = (i: number, k: "area" | "insertQty" | "insertUnit" | "postingQty" | "postingUnit", val: string | number) =>
    setR({ ...r, areas: r.areas.map((a, j) => (j === i ? { ...a, [k]: val } : a)) });
  return (
    <Modal
      open
      onClose={onClose}
      title="エリアの部数・単価"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {canEdit ? "やめる" : "閉じる"}
          </Button>
          {canEdit && (
            <Button
              variant="primary"
              onClick={() => {
                setPromoRates({ ...r, areas: r.areas.filter((a) => a.area.trim()).map((a) => ({ ...a, area: a.area.trim() })) });
                onClose();
              }}
            >
              保存する
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="チラシ業者（自動で入る）">
            <Input value={r.vendor ?? ""} disabled={!canEdit} onChange={(e) => setR({ ...r, vendor: e.target.value })} />
          </Field>
          <Field label="印刷代（1枚・円）">
            <NumberInput value={r.printPerSheet} step={0.01} min={0} disabled={!canEdit} onChange={(x) => setR({ ...r, printPerSheet: x ?? 0 })} />
          </Field>
          <Field label="2つ折り加工代（1枚・円・ポスティング）">
            <NumberInput value={r.foldPerSheet} step={0.01} min={0} disabled={!canEdit} onChange={(x) => setR({ ...r, foldPerSheet: x ?? 0 })} />
          </Field>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px]">
            <thead className="text-xs text-muted">
              <tr>
                <th className="text-left font-normal">エリア</th>
                <th className="font-normal">折込 部数</th>
                <th className="font-normal">折込 単価</th>
                <th className="font-normal">ポスティング 部数（戸建て）</th>
                <th className="font-normal">ポスティング 単価</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {r.areas.map((a, i) => (
                <tr key={i}>
                  <td className="py-1 pr-1">
                    <Input className="h-9 text-sm" value={a.area} disabled={!canEdit} onChange={(e) => setArea(i, "area", e.target.value)} />
                  </td>
                  {(["insertQty", "insertUnit", "postingQty", "postingUnit"] as const).map((k) => (
                    <td key={k} className="pr-1">
                      <NumberInput className="h-9 text-right text-sm" value={a[k]} step={k.endsWith("Unit") ? 0.01 : 50} min={0} disabled={!canEdit} onChange={(x) => setArea(i, k, x ?? 0)} />
                    </td>
                  ))}
                  <td className="text-center">
                    {canEdit && (
                      <button className="text-muted hover:text-danger" aria-label="エリアを削除" onClick={() => setR({ ...r, areas: r.areas.filter((_, j) => j !== i) })}>
                        ×
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {canEdit ? (
          <Button size="sm" onClick={() => setR({ ...r, areas: [...r.areas, { area: "", insertQty: 0, insertUnit: 0, postingQty: 0, postingUnit: 0 }] })}>
            ＋ エリアを追加
          </Button>
        ) : (
          <p className="text-xs text-muted">直せるのは管理者だけです。</p>
        )}
        <p className="text-xs text-muted">単価は1部（1枚）あたりの円です。予定を入れるときにエリアを選ぶと、部数と費用（配布代＋印刷代、ポスティングは＋2つ折り加工代）が自動で入ります。</p>
      </div>
    </Modal>
  );
}
