"use client";
/**
 * 工程表
 * 現場シートの工程に、着工日から予定日を自動で入れる。気象庁の予報で雨・低温の日の塗装を避け、
 * 予報が変わったら「組み直し案」を出す（反映するかは人が決める）。印刷するとお客様・職人さんに渡せる。
 */
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useWeather, weatherIcon } from "@/lib/store/weather";
import { useAppState } from "@/lib/store/state";
import { useCaseBundle } from "@/lib/store/selectors";
import { ensureSiteSheet, patchSiteSheet } from "@/lib/store/actions-orders";
import { patchContract } from "@/lib/store/actions-sales";
import { addDaysIso, autoPlan, conflicts, isOffDay, nextWorkDay, quantitiesOf, ruleOf, shiftWorkDays, spanEnd, upgradeSteps, weekday, type AutoPlan, type DayWeather, type PlannedStep } from "@/lib/domain/schedule";
import { emptyStep } from "@/lib/domain/site-sheet";
import { coatsOf, normalizeJa } from "@/lib/domain/suborder";
import { Badge, Button, Callout, Card, Field, Input, Modal, NumberInput, Select, Toggle, cx } from "@/components/ui";
import type { SiteSheet, SiteStep } from "@/lib/domain/types";
import { jpDate, todayIso } from "@/lib/util/id";

const WD = ["日", "月", "火", "水", "木", "金", "土"];
const icon = weatherIcon;

export default function SchedulePage() {
  const { id } = useParams<{ id: string }>();
  const s = useAppState()!;
  const b = useCaseBundle(id)!;
  const sheet = s.siteSheets.find((x) => x.caseId === id);
  const ct = s.contracts.find((c) => c.caseId === id && c.status !== "取消");
  const wx = useWeather();
  const weather = useMemo(() => new Map((wx?.days ?? []).map((d) => [d.date, d])), [wx]);
  const [start, setStart] = useState(sheet?.startDate ?? ct?.startDate ?? addDaysIso(todayIso(), 14));
  const sat = !!sheet?.offSaturday;
  const sunday = !!sheet?.workSunday;
  const setSat = (v: boolean) => sheet && patchSiteSheet(sheet.id, (sh) => void (sh.offSaturday = v));
  const setSunday = (v: boolean) => sheet && patchSiteSheet(sheet.id, (sh) => void (sh.workSunday = v));
  const [editNo, setEditNo] = useState<string | "new" | null>(null);
  const [chain, setChain] = useState(true);
  const [newYear, setNewYear] = useState(true);
  const [plan, setPlan] = useState<AutoPlan | null>(null);
  const preview = plan?.steps ?? null;
  const setPreview = (p: null) => setPlan(p);
  // 契約したプランから塗り回数を読む（書いていなければ3回）
  const est = ct ? s.estimates.find((e) => e.id === ct.estimateId) : undefined;
  const cplan = est?.plans.find((p) => p.id === ct?.planId);
  const coatsIn = (cat: string) => {
    const l = cplan?.lines.find((x) => x.category === cat && /塗|施工費/.test(normalizeJa(x.name)) && x.unit !== "缶");
    return l ? coatsOf(l) : 3;
  };
  const [wallCoats, setWallCoats] = useState(() => coatsIn("外壁工事"));
  const [roofCoats, setRoofCoats] = useState(() => coatsIn("屋根工事"));
  const [sealingDays, setSealingDays] = useState(3);
  const [endBy, setEndBy] = useState(ct?.endDate ?? sheet?.endDate ?? "");
  const q = quantitiesOf(b.property.quantities);
  const today = todayIso();
  const opts = { start, offDays: [...(sunday ? [] : [0]), ...(sat ? [6] : [])], weather, holidays: newYear ? yearEnd(start) : [], sealingDays, wallCoats, roofCoats };

  if (!sheet)
    return (
      <Card title="工程表">
        <p className="mb-3 text-sm text-muted">工程表は現場シートの工程をもとに作ります。まず現場シートを作ってください（契約・見積から自動で埋まります）。</p>
        <Button variant="primary" onClick={() => ensureSiteSheet(id)}>
          現場シートをつくる
        </Button>
      </Card>
    );

  // 付帯部を「下塗り・中塗り」と「上塗り」に分けた工程で組む（古い現場シートもここで分ける）
  const allSteps = [...upgradeSteps(sheet.steps, (no, name, excluded) => ({ ...emptyStep(no, "", name), excluded })), ...sheet.extraSteps.filter((x) => x.name.trim())];
  const steps = allSteps.filter((x) => !x.excluded);
  const hasPlan = steps.some((x) => x.planned);
  const conf = conflicts(sheet.steps, weather);
  const started = steps.some((x) => x.done);

  const daysOf = (x: Pick<SiteStep, "name" | "days">) => x.days ?? ruleOf(x.name).days(q, opts);
  /** 現場シートの工程を、いまの段取りに合わせる（付帯部を分ける） */
  const upgrade = (sh: SiteSheet) => {
    if (sh.steps.some((x) => /^付帯部塗装/.test(x.name)) && !sh.steps.some((x) => /付帯.*上塗/.test(x.name))) sh.steps = upgradeSteps(sh.steps, (no, name, excluded) => ({ ...emptyStep(no, "", name), excluded }));
  };
  /** 工程表の終わりの日を現場シートに入れる */
  const fixEnd = (sh: SiteSheet) => {
    const live = [...sh.steps, ...sh.extraSteps].filter((x) => !x.excluded && x.name.trim() && (x.planned || x.done));
    const ends = live.map((x) => x.done ?? spanEnd(x.planned!, daysOf(x), opts)).sort();
    const starts = live.filter((x) => daysOf(x) > 0).map((x) => x.done ?? x.planned!).sort();
    if (ends.length) sh.endDate = ends.at(-1);
    if (starts.length && !sh.steps.some((x) => x.done)) sh.startDate = starts[0];
  };
  const editStep = (no: string, fn: (st: SiteStep, sh: SiteSheet) => void) =>
    patchSiteSheet(sheet.id, (sh) => {
      upgrade(sh);
      const st = [...sh.steps, ...sh.extraSteps].find((x) => x.no === no);
      if (st) fn(st, sh);
      fixEnd(sh);
    });
  /** 稼働日で n 日ずらす（「後ろもいっしょに」なら、その日以降の未完了の工程もずらす） */
  const shift = (no: string, n: number) =>
    editStep(no, (st, sh) => {
      if (!st.planned) return;
      const from = st.planned;
      const list = chain ? [...sh.steps, ...sh.extraSteps].filter((x) => !x.done && !x.excluded && x.planned && x.planned >= from) : [st];
      for (const x of list) x.planned = shiftWorkDays(x.planned!, n, opts);
    });
  /** 表のマスを押したら、その日から始める（休みなら次の稼働日） */
  const moveTo = (no: string, day: string) =>
    editStep(no, (st, sh) => {
      const to = nextWorkDay(day, opts);
      if (!st.planned || st.done) return void (st.done || (st.planned = to));
      if (chain) {
        const from = st.planned;
        // 稼働日の差の分だけ、後ろの工程もずらす
        let n = 0;
        if (to > from) for (let d = from; d < to; d = addDaysIso(d, 1)) n += isOffDay(addDaysIso(d, 1), opts) ? 0 : 1;
        else for (let d = from; d > to; d = addDaysIso(d, -1)) n -= isOffDay(addDaysIso(d, -1), opts) ? 0 : 1;
        for (const x of [...sh.steps, ...sh.extraSteps].filter((y) => !y.done && !y.excluded && y.planned && y.planned >= from)) x.planned = x === st ? to : shiftWorkDays(x.planned!, n, opts);
      } else st.planned = to;
    });
  const syncContractEnd = () => {
    const last = sheet.endDate;
    if (ct && last && ct.endDate !== last)
      patchContract(ct.id, (c) => {
        if (sheet.startDate && !started) c.startDate = sheet.startDate;
        c.endDate = last;
      }, "工程表に合わせて工期を変更");
  };

  const make = (fromToday: boolean) => setPlan(autoPlan(allSteps, q, { ...opts, notBefore: fromToday ? today : undefined, endBy: endBy || undefined }));
  const apply = (p: PlannedStep[]) => {
    const byNo = new Map(p.map((x) => [x.no, x]));
    const first = p.filter((x) => x.days > 0).map((x) => x.date).sort()[0];
    const last = p.map((x) => x.endDate).sort().at(-1);
    patchSiteSheet(sheet.id, (sh) => {
      upgrade(sh);
      for (const st of [...sh.steps, ...sh.extraSteps]) {
        const x = byNo.get(st.no);
        if (x && !st.done) st.planned = x.date;
      }
      if (first && !started) sh.startDate = first;
      if (last) sh.endDate = last;
    });
    if (ct && last && ct.endDate !== last && confirm(`契約の完工予定日も ${jpDate(ct.endDate)} → ${jpDate(last)} に直しますか？（完工金の期日の目安になります）`))
      patchContract(ct.id, (c) => {
        if (first && !started) c.startDate = first;
        c.endDate = last;
      }, "工程表に合わせて工期を変更");
    setPreview(null);
  };

  // 表示する予定（プレビューがあればそれ）
  const shown: { no: string; name: string; date?: string; endDate?: string; done?: string; moved?: string }[] = preview
    ? [...preview].sort((a, z) => a.date.localeCompare(z.date)).map((p) => ({ ...p, done: sheet.steps.find((x) => x.no === p.no)?.done }))
    : steps
        .map((x) => {
          const d = daysOf(x);
          const end = x.planned ? spanEnd(x.planned, d, opts) : undefined;
          return { no: x.no, name: x.name, date: x.done ?? x.planned, endDate: x.done ?? end, done: x.done, days: d };
        })
        .sort((a, z) => (a.date ?? "9").localeCompare(z.date ?? "9"));
  const dates = shown.flatMap((x) => [x.date, x.endDate]).filter((x): x is string => !!x).sort();
  const from = dates[0];
  const to = dates.at(-1);
  const cols: string[] = [];
  if (from && to) for (let d = from, i = 0; d <= to && i < 60; d = addDaysIso(d, 1), i++) cols.push(d);

  return (
    <div className="mb-24 space-y-4">
      <div className="no-print grid gap-4 lg:grid-cols-3">
        <Card title="工程表をつくる" className="lg:col-span-2">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="着工日">
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="w-44" />
            </Field>
            <Field label="この日までに終える（契約の工期）">
              <Input type="date" value={endBy} onChange={(e) => setEndBy(e.target.value)} className="w-44" />
            </Field>
            <Field label="シーリング">
              <Select value={sealingDays} onChange={(e) => setSealingDays(Number(e.target.value))} className="w-36">
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}日{n === 3 ? "（基本）" : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="外壁の塗り回数">
              <Select value={wallCoats} onChange={(e) => setWallCoats(Number(e.target.value))} className="w-28">
                {[2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}回
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="屋根の塗り回数">
              <Select value={roofCoats} onChange={(e) => setRoofCoats(Number(e.target.value))} className="w-28">
                {[2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}回
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex h-11 items-center gap-2 text-sm">
              <Toggle checked={sat} onChange={setSat} label="土曜も休み" />
            </label>
            <label className="flex h-11 items-center gap-2 text-sm">
              <Toggle checked={sunday} onChange={setSunday} label="日曜も作業する（基本は休み）" />
            </label>
            <label className="flex h-11 items-center gap-2 text-sm">
              <Toggle checked={newYear} onChange={setNewYear} label="年末年始（12/29〜1/3）休み" />
            </label>
            <Button variant="primary" onClick={() => make(false)}>
              {hasPlan ? "着工日から作り直す" : "工程表を自動でつくる"}
            </Button>
            {hasPlan && <Button onClick={() => make(true)}>今日から組み直す（雨を避ける）</Button>}
          </div>
          <p className="mt-2 text-xs text-muted">
            段取り：足場 → 洗浄 → 下地 → シーリング → 養生（丸1日・他と重ねない）→ 屋根 下塗り・中塗り → 付帯部 下塗り・中塗り → 外壁 下・中・上塗り（1日1工程）→ 屋根 上塗り → 付帯部 上塗り → 防水 → 検査・片付け → 足場解体。契約の工期に収まらないときは、屋根の下塗り・中塗りをシーリングの日に並行させて詰めます。
            日曜は休み。塗る工程は降水確率50%以上・最高気温5℃以下の日を避け、足場・洗浄は降水確率80%以上の日を避けます。外壁{q.wall || "—"}㎡・屋根{q.roof || "—"}㎡ から日数を見積もっています。できた工程表は、下の表で ◀ ▶（1日ずらす）・マスを押す（その日に動かす）・✎（日数・名前・不要・完了）で直せます。
          </p>
          {preview && (
            <div className="mt-3 rounded-xl border border-accent/40 bg-accent/5 p-3">
              <div className="mb-2 font-semibold">この案で入れますか？（まだ保存していません）</div>
              <ul className="space-y-0.5 text-sm">
                {preview
                  .filter((p) => p.moved)
                  .map((p) => (
                    <li key={p.no} className="text-warn">
                      ☂ {p.name}：{p.moved} {jpDate(p.date)} にずらしました
                    </li>
                  ))}
                <li className="text-muted">
                  完工予定 {jpDate(preview.map((p) => p.endDate).sort().at(-1))}（{preview.filter((p) => p.days > 0).length}工程）
                </li>
                {plan?.endBy && !plan.overBy && (
                  <li className="font-semibold text-ok">
                    ✓ 契約の工期（{jpDate(plan.endBy)}まで）に収まります{plan.spare ? `（あと${plan.spare}日の余裕）` : ""}
                  </li>
                )}
                {plan?.endBy && plan.overBy > 0 && (
                  <li className="font-semibold text-danger">
                    ⚠ 契約の工期（{jpDate(plan.endBy)}まで）から {plan.overBy}日 はみ出します。着工日を早める・シーリングの日数を減らす・土曜も作業する、などを検討してください。
                  </li>
                )}
                {plan?.compressed.map((c) => (
                  <li key={c} className="text-info">
                    ↺ 工期に合わせて詰めました：{c}
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex gap-2">
                <Button variant="primary" onClick={() => apply(preview)}>
                  この案で反映
                </Button>
                <Button variant="ghost" onClick={() => setPreview(null)}>
                  やめる
                </Button>
              </div>
            </div>
          )}
        </Card>
        <Card title="天気予報（東部・富士五湖）">
          {!wx && <p className="text-sm text-muted">読み込み中…</p>}
          {wx?.error && <p className="text-sm text-warn">{wx.error}（天気を考えずに作ります）</p>}
          <ul className="grid grid-cols-4 gap-1 text-center text-xs sm:grid-cols-7 lg:grid-cols-4">
            {(wx?.days ?? []).filter((d) => d.date >= today).slice(0, 8).map((d) => (
              <li key={d.date} className={cx("rounded-lg p-1", (d.pop ?? 0) >= 50 ? "bg-info/10" : "bg-surface-2")}>
                <div className={cx(weekday(d.date) === 0 && "text-danger", weekday(d.date) === 6 && "text-info")}>
                  {d.date.slice(5).replace("-", "/")}({WD[weekday(d.date)]})
                </div>
                <div className="text-lg">{icon(d)}</div>
                <div>{d.pop !== undefined ? `${d.pop}%` : "—"}</div>
                <div className="text-muted">
                  {d.tempMax ?? "—"}/{d.tempMin ?? "—"}℃
                </div>
              </li>
            ))}
          </ul>
          {wx?.source && <p className="mt-2 text-[10px] text-muted">出典：{wx.source}。気温は河口湖（予報が無い日は甲府の値から目安で−3℃）。</p>}
        </Card>
      </div>

      {conf.length > 0 && !preview && (
        <div className="no-print">
          <Callout tone="warn" title={`☂ 予報で作業できなさそうな日が${conf.length}件あります`}>
            <ul>
              {conf.map((c) => (
                <li key={c.no}>
                  {jpDate(c.date)} {c.name}（{c.reason}）
                </li>
              ))}
            </ul>
            <Button size="sm" className="mt-2" onClick={() => make(true)}>
              組み直し案を見る
            </Button>
          </Callout>
        </div>
      )}

      <Card
        title={<span>工程表 {preview && <Badge tone="accent">案</Badge>}</span>}
        action={
          <div className="no-print flex flex-wrap gap-2">
            {!preview && (
              <Button size="sm" onClick={() => setEditNo("new")}>
                ＋ 工程を追加
              </Button>
            )}
            <Button size="sm" onClick={() => window.print()}>
              印刷・PDF
            </Button>
          </div>
        }
      >
        {!preview && cols.length > 0 && (
          <div className="no-print mb-2 flex flex-wrap items-center gap-3 text-sm">
            <Toggle checked={chain} onChange={setChain} label="ずらすときは後ろの工程もいっしょに" />
            {ct && sheet.endDate && ct.endDate !== sheet.endDate && (
              <Button size="sm" onClick={syncContractEnd}>
                契約の完工予定日（{jpDate(ct.endDate)}）を工程表の{jpDate(sheet.endDate)}に合わせる
              </Button>
            )}
          </div>
        )}
        <div className="print-only mb-2 text-sm">
          {b.customer.name} 様邸　{b.property.address}　工期 {jpDate(from)} 〜 {jpDate(to)}　{s.company.brandName}
        </div>
        {!cols.length ? (
          <p className="text-sm text-muted">まだ予定が入っていません。上の「工程表を自動でつくる」を押してください。</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-max border-collapse text-xs">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 min-w-[11rem] bg-surface px-2 py-1 text-left font-normal text-muted">工程</th>
                  {cols.map((d) => {
                    const w = weather.get(d);
                    return (
                      <th key={d} className={cx("w-9 border-l border-line px-0.5 py-1 text-center font-normal", weekday(d) === 0 && "bg-danger/10 text-danger", weekday(d) === 6 && "text-info", d === today && "bg-accent/15")}>
                        <div>{d.slice(8)}</div>
                        <div>{WD[weekday(d)]}</div>
                        <div className="h-4">{icon(w)}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {shown.map((x) => (
                  <tr key={x.no} className="border-t border-line">
                    <td className="sticky left-0 z-10 bg-surface px-2 py-1">
                      <div className="flex items-center gap-1">
                        <span className="min-w-0 flex-1">
                          {x.name}
                          {x.moved && <span className="ml-1 text-warn">☂</span>}
                          {x.done && <span className="ml-1 text-ok">✓</span>}
                        </span>
                        {!preview && !x.done && (
                          <span className="no-print flex shrink-0 gap-0.5">
                            {x.date && (
                              <>
                                <button type="button" className="h-6 w-6 rounded border border-line hover:bg-black/5" aria-label={`${x.name}を1日前へ`} onClick={() => shift(x.no, -1)}>
                                  ◀
                                </button>
                                <button type="button" className="h-6 w-6 rounded border border-line hover:bg-black/5" aria-label={`${x.name}を1日後ろへ`} onClick={() => shift(x.no, 1)}>
                                  ▶
                                </button>
                              </>
                            )}
                            <button type="button" className="h-6 w-6 rounded border border-line hover:bg-black/5" aria-label={`${x.name}を直す`} onClick={() => setEditNo(x.no)}>
                              ✎
                            </button>
                          </span>
                        )}
                      </div>
                    </td>
                    {cols.map((d) => {
                      const off = isOffDay(d, opts);
                      const on = x.date && x.endDate && d >= x.date && d <= x.endDate && (!off || x.date === d);
                      return (
                        <td
                          key={d}
                          className={cx("h-6 border-l border-line", off && "bg-danger/5", !preview && !x.done && "cursor-pointer hover:bg-accent/10")}
                          title={!preview && !x.done ? `${x.name}を ${d.slice(5).replace("-", "/")} からにする` : undefined}
                          onClick={!preview && !x.done ? () => moveTo(x.no, d) : undefined}
                        >
                          {on && <div className={cx("mx-0.5 h-3.5 rounded", x.done ? "bg-ok" : preview ? "bg-accent" : "bg-info")} />}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-muted">緑＝完了、{preview ? "橙＝案" : "色付き＝予定"}。赤い列は休み（{sunday ? "" : "日曜"}{sat ? "・土曜" : ""}・年末年始）で、工程は休みを飛ばして数えます。天気により前後します。</p>
      </Card>
      {editNo && (
        <StepModal
          step={editNo === "new" ? null : allSteps.find((x) => x.no === editNo) ?? null}
          defDays={(st) => ruleOf(st).days(q, opts)}
          onClose={() => setEditNo(null)}
          onSave={(v) => {
            if (editNo === "new") {
              patchSiteSheet(sheet.id, (sh) => {
                let slot = sh.extraSteps.find((x) => !x.name.trim());
                if (!slot) {
                  slot = emptyStep(`追${sh.extraSteps.length + 1}`, "", "");
                  sh.extraSteps.push(slot);
                }
                Object.assign(slot, { name: v.name, planned: v.planned ? nextWorkDay(v.planned, opts) : undefined, days: v.days, excluded: false });
                fixEnd(sh);
              });
            } else
              editStep(editNo, (st) => {
                st.name = v.name;
                st.planned = v.planned ? (v.planned === st.planned ? v.planned : nextWorkDay(v.planned, opts)) : undefined;
                st.days = v.days;
                st.done = v.done || undefined;
                st.excluded = v.excluded;
              });
            setEditNo(null);
          }}
          onRemove={
            editNo !== "new" && sheet.extraSteps.some((x) => x.no === editNo)
              ? () => {
                  editStep(editNo, (st) => Object.assign(st, { name: "", planned: undefined, days: undefined, done: undefined }));
                  setEditNo(null);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

/** 年末年始の休み（着工年とその翌年） */
function yearEnd(start: string): string[] {
  const y = Number(start.slice(0, 4));
  const out: string[] = [];
  for (const yy of [y - 1, y]) for (const d of ["12-29", "12-30", "12-31"]) out.push(`${yy}-${d}`);
  for (const yy of [y, y + 1]) for (const d of ["01-01", "01-02", "01-03"]) out.push(`${yy}-${d}`);
  return out;
}

/** 工程を直す・足す（名前・始める日・日数・完了・不要） */
function StepModal({ step, defDays, onClose, onSave, onRemove }: { step: SiteStep | null; defDays: (name: string) => number; onClose: () => void; onSave: (v: { name: string; planned?: string; days?: number; done?: string; excluded: boolean }) => void; onRemove?: () => void }) {
  const [name, setName] = useState(step?.name ?? "");
  const [planned, setPlanned] = useState(step?.planned ?? "");
  const [days, setDays] = useState<number | null>(step?.days ?? null);
  const [done, setDone] = useState(step?.done ?? "");
  const [excluded, setExcluded] = useState(!!step?.excluded);
  const std = defDays(name || "工程");
  const sunday = planned && weekday(planned) === 0;
  return (
    <Modal
      open
      onClose={onClose}
      title={step ? `工程を直す：${step.name}` : "工程を追加"}
      footer={
        <>
          {onRemove && (
            <Button variant="ghost" className="mr-auto text-danger" onClick={() => confirm("この工程を消しますか？") && onRemove()}>
              消す
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), planned: planned || undefined, days: days ?? undefined, done: done || undefined, excluded })}>
            保存
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="工程の名前" className="sm:col-span-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例：ベランダ防水" autoFocus={!step} />
        </Field>
        <Field label="始める日">
          <Input type="date" value={planned} onChange={(e) => setPlanned(e.target.value)} />
        </Field>
        <Field label={`日数（空なら標準の${std}日。0.5＝半日）`}>
          <NumberInput value={days} step={0.5} min={0} placeholder={String(std)} onChange={setDays} />
        </Field>
        <Field label="終わった日（完了）">
          <Input type="date" value={done} onChange={(e) => setDone(e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-3 text-sm">
          <input type="checkbox" checked={excluded} onChange={(e) => setExcluded(e.target.checked)} className="h-5 w-5" />
          この現場では不要（工程表に出さない）
        </label>
      </div>
      {sunday && <p className="mt-2 text-sm text-warn">日曜日は基本お休みです。保存すると次の稼働日（月曜）にします。日曜も作業するときは上の「日曜も作業する」をオンにしてください。</p>}
    </Modal>
  );
}
