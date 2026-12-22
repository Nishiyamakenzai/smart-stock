"use client";
/**
 * ホームの「今日から1週間の予定」
 * Googleカレンダーの予定と、NOSの自分のタスク（期限）・担当現場の工程・追客の予定を日ごとにまとめて出す。
 */
import Link from "next/link";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { useGcal, type CalPatch } from "@/lib/store/gcal";
import { colorHex, GCAL_COLORS, type GcalCalMeta, type GcalColor } from "@/lib/domain/gcal-cals";
import { addDaysIso, weekday } from "@/lib/domain/schedule";
import { Button, Field, Input, Modal, Toggle, cx } from "@/components/ui";
import { todayIso } from "@/lib/util/id";

const WD = ["日", "月", "火", "水", "木", "金", "土"];
type Item = { key: string; date: string; time?: string; kind: "google" | "task" | "site" | "follow"; title: string; sub?: string; href?: string; overdue?: boolean; cals?: { name: string; hex: string }[] };
const KIND = {
  google: { label: "予定", cls: "bg-info/15 text-info" },
  task: { label: "タスク", cls: "bg-accent/15 text-accent" },
  site: { label: "工程", cls: "bg-ok/15 text-ok" },
  follow: { label: "追客", cls: "bg-warn/15 text-warn" },
} as const;

export function HomeAgenda() {
  const s = useAppState()!;
  const { me } = useMe();
  const today = todayIso();
  const to = addDaysIso(today, 6);
  const g = useGcal(today, to);
  const [open, setOpen] = useState(false);
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(today, i));
  const myId = me?.id ?? s.currentUserId;
  const custName = (caseId?: string) => {
    const c = s.cases.find((x) => x.id === caseId);
    const cu = s.customers.find((x) => x.id === c?.customerId);
    return cu ? `${cu.name}様` : (c?.title ?? "");
  };
  const mine = new Set(s.cases.filter((c) => c.salesUserId === myId || c.constructionUserId === myId).map((c) => c.id));

  const items: Item[] = [];
  const calOf = (id: string) => g.cals.find((c) => c.id === id);
  for (const e of g.events) items.push({ key: `g-${e.id}`, cals: e.calIds.map(calOf).filter((c): c is GcalCalMeta => !!c).map((c) => ({ name: c.name, hex: colorHex(c.color) })), date: e.date < today ? today : e.date, time: e.allDay ? undefined : e.start, kind: "google", title: e.title, sub: [e.allDay ? (e.endDate ? `〜${e.endDate.slice(5).replace("-", "/")}` : "終日") : `${e.start}〜${e.end}`, e.location].filter(Boolean).join("・") });
  for (const t of s.tasks) {
    if (t.done || t.assigneeId !== myId || !t.due || t.due > to) continue;
    items.push({ key: `t-${t.id}`, date: t.due < today ? today : t.due, kind: "task", title: t.title, sub: [t.due < today ? `期限切れ（${t.due.slice(5).replace("-", "/")}）` : "", t.caseId ? custName(t.caseId) : ""].filter(Boolean).join("・"), href: "/tasks", overdue: t.due < today });
  }
  for (const sh of s.siteSheets) {
    if (!mine.has(sh.caseId)) continue;
    for (const st of sh.steps) {
      if (st.excluded || st.done || !st.planned || st.planned < today || st.planned > to) continue;
      items.push({ key: `s-${sh.id}-${st.no}`, date: st.planned, kind: "site", title: `${custName(sh.caseId)} ${st.name}`, href: `/cases/${sh.caseId}/schedule` });
    }
  }
  for (const c of s.cases) {
    if (c.salesUserId !== myId || !c.nextActionDate || c.nextActionDate > to || ["完工", "失注"].includes(c.status)) continue;
    items.push({ key: `f-${c.id}`, date: c.nextActionDate < today ? today : c.nextActionDate, kind: "follow", title: `${custName(c.id)} ${c.nextAction ?? "追客"}`, sub: c.nextActionDate < today ? `予定日を過ぎています（${c.nextActionDate.slice(5).replace("-", "/")}）` : undefined, href: `/cases/${c.id}`, overdue: c.nextActionDate < today });
  }
  const byDay = (d: string) => items.filter((x) => x.date === d).sort((a, b) => (a.time ? 1 : 0) - (b.time ? 1 : 0) || (a.time ?? "").localeCompare(b.time ?? "") || a.kind.localeCompare(b.kind));

  return (
    <section className="mb-6 rounded-3xl border border-line bg-surface p-4 shadow-sm md:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">今日から1週間の予定</h2>
        <div className="flex items-center gap-2 text-xs text-muted">
          {g.connected ? (
            <>
              <span>Googleカレンダー {g.cals.filter((c) => c.visible).length}/{g.cals.length} 表示中</span>
              <button className="text-accent underline" onClick={() => setOpen(true)}>
                設定・追加
              </button>
            </>
          ) : g.connected === false ? (
            <Button size="sm" onClick={() => setOpen(true)}>
              Googleカレンダーをつなぐ
            </Button>
          ) : null}
        </div>
      </div>
      {g.cals.length > 0 && (
        <div className="-mx-1 mb-3 flex flex-wrap gap-1.5" aria-label="表示するカレンダー">
          {g.cals.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={c.visible}
              title={c.visible ? `${c.name}を隠す` : `${c.name}を表示する`}
              onClick={() => void g.update(c.id, { visible: !c.visible }).catch(() => {})}
              className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition", c.visible ? "border-line bg-surface-2 text-fg" : "border-dashed border-line text-muted line-through opacity-60")}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c.visible ? colorHex(c.color) : "transparent", boxShadow: `inset 0 0 0 2px ${colorHex(c.color)}` }} />
              {c.name}
            </button>
          ))}
        </div>
      )}
      {g.error && <p className="mb-2 text-xs text-danger">Googleカレンダー：{g.error}（前に読んだ予定を出しています）</p>}
      {g.errors.map((e) => (
        <p key={e.id} className="mb-2 text-xs text-danger">
          「{e.name}」：{e.error}（前に読んだ予定を出しています）
        </p>
      ))}
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-7">
        {days.map((d) => {
          const list = byDay(d);
          const wd = weekday(d);
          return (
            <div key={d} className={cx("rounded-2xl border p-2.5", d === today ? "border-accent bg-accent/5" : "border-line")}>
              <div className={cx("mb-1.5 text-sm font-semibold", wd === 0 && "text-danger", wd === 6 && "text-info")}>
                {d === today ? "今日 " : d === addDaysIso(today, 1) ? "明日 " : ""}
                {Number(d.slice(5, 7))}/{Number(d.slice(8))}（{WD[wd]}）
              </div>
              {!list.length ? (
                <p className="text-xs text-muted">予定なし</p>
              ) : (
                <ul className="space-y-1">
                  {list.map((x) => {
                    const body = (
                      <div className={cx("rounded-lg px-2 py-1.5 text-sm", x.overdue ? "bg-danger/10" : "bg-surface-2", !!x.cals?.length && "border-l-4")} style={x.cals?.length ? { borderLeftColor: x.cals[0]!.hex } : undefined}>
                        {x.cals?.length ? (
                          <div className="mb-0.5 flex flex-wrap gap-x-2 text-[10px] font-semibold text-muted">
                            {x.cals.map((c) => (
                              <span key={c.name} className="inline-flex items-center gap-1">
                                <span className="h-2 w-2 rounded-full" style={{ background: c.hex }} />
                                {c.name}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        <div className="flex items-start gap-1.5">
                          {!x.cals?.length && <span className={cx("mt-0.5 shrink-0 rounded px-1 text-[10px] font-semibold", KIND[x.kind].cls)}>{KIND[x.kind].label}</span>}
                          <span className="min-w-0 break-words">
                            {x.time && <b className="num mr-1">{x.time}</b>}
                            {x.title}
                          </span>
                        </div>
                        {x.sub && <div className={cx("mt-0.5 text-[11px]", x.overdue ? "text-danger" : "text-muted")}>{x.sub}</div>}
                      </div>
                    );
                    return <li key={x.key}>{x.href ? <Link href={x.href}>{body}</Link> : body}</li>;
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-muted">色つきの予定＝Googleカレンダー（色と名前でどのカレンダーかわかります。同じ予定が複数のカレンダーにあるときは1つにまとめています）、タスク＝自分のタスクの期限、工程＝担当現場の工程表、追客＝担当案件の次の連絡予定。</p>
      {open && <GcalModal cals={g.cals} counts={Object.fromEntries(g.cals.map((c) => [c.id, g.raw.filter((e) => e.calId === c.id).length]))} errors={g.errors} fetchedAt={g.fetchedAt} onAdd={g.add} onUpdate={g.update} onRemove={g.remove} onClose={() => setOpen(false)} />}
    </section>
  );
}


function ColorPick({ value, onChange }: { value: GcalColor; onChange: (c: GcalColor) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="色">
      {GCAL_COLORS.map((c) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={value === c.id}
          title={c.name}
          onClick={() => onChange(c.id)}
          className={cx("h-7 w-7 rounded-full ring-offset-2 ring-offset-surface transition", value === c.id ? "ring-2 ring-fg" : "hover:scale-110")}
          style={{ background: c.hex }}
        >
          <span className="sr-only">{c.name}</span>
        </button>
      ))}
    </div>
  );
}

function CalRow({ c, count, error, onUpdate, onRemove }: { c: GcalCalMeta; count: number; error?: string; onUpdate: (id: string, p: CalPatch) => Promise<void>; onRemove: (id: string) => Promise<void> }) {
  const [name, setName] = useState(c.name);
  const [colors, setColors] = useState(false);
  const [err, setErr] = useState("");
  const run = (p: Promise<void>) => p.then(() => setErr("")).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  const saveName = () => {
    const n = name.trim();
    if (!n) return setName(c.name);
    if (n !== c.name) void run(onUpdate(c.id, { name: n }));
  };
  return (
    <li className="rounded-2xl border border-line p-3">
      <div className="flex items-center gap-2">
        <button type="button" title="色を変える" aria-label={`${c.name}の色を変える`} onClick={() => setColors((v) => !v)} className="h-6 w-6 shrink-0 rounded-full" style={{ background: colorHex(c.color) }} />
        <Input aria-label="カレンダーの名前" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="min-w-0 flex-1" />
        <Toggle checked={c.visible} onChange={(v) => void run(onUpdate(c.id, { visible: v }))} label={<span className="hidden text-xs sm:inline">{c.visible ? "表示" : "非表示"}</span>} />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 pl-8 text-[11px] text-muted">
        <span>{c.account ? `${c.account}・` : ""}{c.savedAt ? `${c.savedAt.slice(0, 10).replace(/-/g, "/")} につないだ` : "前からつないでいるカレンダー"}</span>
        <button
          type="button"
          className="text-danger underline"
          onClick={() => {
            if (confirm(`「${c.name}」を外しますか？（Googleカレンダーの予定は消えません。もう一度つなぐにはURLを貼り直します）`)) void run(onRemove(c.id));
          }}
        >
          外す
        </button>
      </div>
      <p className={cx("mt-1 pl-8 text-xs font-semibold", error ? "text-danger" : c.visible ? "text-ok" : "text-muted")}>
        {error ? `✕ 読み込めませんでした：${error}` : c.visible ? `✓ 読み込みOK・今日から1週間の予定 ${count}件` : "非表示中（読み込んでいません）"}
      </p>
      {colors && (
        <div className="mt-2 pl-8">
          <ColorPick
            value={c.color}
            onChange={(col) => {
              setColors(false);
              void run(onUpdate(c.id, { color: col }));
            }}
          />
        </div>
      )}
      {err && <p className="mt-1 pl-8 text-xs text-danger">{err}</p>}
    </li>
  );
}

function GcalModal({ cals, counts, errors, fetchedAt, onAdd, onUpdate, onRemove, onClose }: { cals: GcalCalMeta[]; counts: Record<string, number>; errors: { id: string; error: string }[]; fetchedAt?: string; onAdd: (url: string, name?: string, color?: GcalColor) => Promise<void>; onUpdate: (id: string, p: CalPatch) => Promise<void>; onRemove: (id: string) => Promise<void>; onClose: () => void }) {
  const { me } = useMe();
  const used = cals.map((c) => c.color as string);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState<GcalColor>(() => (GCAL_COLORS.find((c) => !used.includes(c.id)) ?? GCAL_COLORS[cals.length % GCAL_COLORS.length]!).id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const add = async () => {
    setBusy(true);
    setErr("");
    setDone("");
    try {
      await onAdd(url, name, color);
      setDone(`「${name.trim() || "カレンダー"}」をつなぎました。続けて別のカレンダーも追加できます。`);
      setUrl("");
      setName("");
      const nu = [...used, color];
      setColor((GCAL_COLORS.find((c) => !nu.includes(c.id)) ?? GCAL_COLORS[nu.length % GCAL_COLORS.length]!).id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Googleカレンダー（${me?.name ?? "自分"}さん専用・読むだけ）`}
      footer={
        <Button variant="primary" onClick={onClose}>
          閉じる
        </Button>
      }
    >
      {cals.length > 0 && (
        <>
          <h3 className="mb-2 text-sm font-bold">
            つないでいるカレンダー（{cals.length}）
            {fetchedAt && <span className="ml-2 text-xs font-normal text-muted">最後に読んだ時刻 {new Date(fetchedAt).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}</span>}
          </h3>
          <ul className="mb-2 space-y-2">
            {cals.map((c) => (
              <CalRow key={c.id} c={c} count={counts[c.id] ?? 0} error={errors.find((e) => e.id === c.id)?.error} onUpdate={onUpdate} onRemove={onRemove} />
            ))}
          </ul>
          <p className="mb-4 text-[11px] text-muted">名前は書きかえるとそのまま保存されます。左の丸で色、右のスイッチでホームに出す・出さないを切りかえます。</p>
        </>
      )}
      <p className="mb-3 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">ここでつなぐカレンダーは <b>{me?.name ?? "ログインしている人"}さんだけ</b> のものです。ほかの社員には見えません。社員は自分のアカウントでログインして、自分のGoogleカレンダーをつなぎます。</p>
      <h3 className="mb-2 text-sm font-bold">{cals.length ? "カレンダーを追加する" : "カレンダーをつなぐ"}</h3>
      <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm">
        <li>パソコンで Googleカレンダー（calendar.google.com）を開く</li>
        <li>左の「マイカレンダー」で出したいカレンダー（例：現調&amp;CL）の「︙」→「設定と共有」</li>
        <li>下のほうの「カレンダーの統合」にある <b>「iCal 形式の非公開URL」</b> をコピー</li>
        <li>下の欄に貼って、名前と色を決めて「追加する」。カレンダーの数だけくり返します</li>
      </ol>
      <div className="space-y-3">
        <Field label="iCal 形式の非公開URL">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/…/private-…/basic.ics" autoComplete="off" />
        </Field>
        <Field label="名前（空ならGoogleカレンダーの名前）">
          <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="例：現調&CL" />
        </Field>
        <Field label="色">
          <ColorPick value={color} onChange={setColor} />
        </Field>
        <div className="flex justify-end">
          <Button variant="primary" disabled={busy || !url.trim()} onClick={add}>
            {busy ? "確認中…" : "追加する"}
          </Button>
        </div>
      </div>
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
      {done && <p className="mt-2 rounded-xl bg-ok/10 px-3 py-2 text-sm">{done}</p>}
      <p className="mt-3 text-xs text-muted">
        このURLを知っている人は予定を見られるので、人に教えないでください。このシステムではサーバーにだけ保存し、画面には出しません。予定は読むだけで、Googleカレンダーを書き換えることはありません。もし漏れたときは、同じ設定画面の「リセット」で無効にできます。
      </p>
    </Modal>
  );
}
