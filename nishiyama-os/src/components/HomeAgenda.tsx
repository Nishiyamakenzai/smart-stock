"use client";
/**
 * ホームの「今日から1週間の予定」
 * Googleカレンダーの予定と、NOSの自分のタスク（期限）・担当現場の工程・追客の予定を日ごとにまとめて出す。
 */
import Link from "next/link";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { useGcal } from "@/lib/store/gcal";
import { addDaysIso, weekday } from "@/lib/domain/schedule";
import { Button, Field, Input, Modal, cx } from "@/components/ui";
import { todayIso } from "@/lib/util/id";

const WD = ["日", "月", "火", "水", "木", "金", "土"];
type Item = { key: string; date: string; time?: string; kind: "google" | "task" | "site" | "follow"; title: string; sub?: string; href?: string; overdue?: boolean };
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
  for (const e of g.events) items.push({ key: `g-${e.id}`, date: e.date < today ? today : e.date, time: e.allDay ? undefined : e.start, kind: "google", title: e.title, sub: [e.allDay ? (e.endDate ? `〜${e.endDate.slice(5).replace("-", "/")}` : "終日") : `${e.start}〜${e.end}`, e.location].filter(Boolean).join("・") });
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
              <span>Googleカレンダー連動中{g.account ? `（${g.account}）` : ""}</span>
              <button className="text-accent underline" onClick={() => setOpen(true)}>
                設定
              </button>
            </>
          ) : g.connected === false ? (
            <Button size="sm" onClick={() => setOpen(true)}>
              Googleカレンダーをつなぐ
            </Button>
          ) : null}
        </div>
      </div>
      {g.error && <p className="mb-2 text-xs text-danger">Googleカレンダー：{g.error}（前に読んだ予定を出しています）</p>}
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
                      <div className={cx("rounded-lg px-2 py-1.5 text-sm", x.overdue ? "bg-danger/10" : "bg-surface-2")}>
                        <div className="flex items-start gap-1.5">
                          <span className={cx("mt-0.5 shrink-0 rounded px-1 text-[10px] font-semibold", KIND[x.kind].cls)}>{KIND[x.kind].label}</span>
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
      <p className="mt-2 text-[11px] text-muted">予定＝Googleカレンダー、タスク＝自分のタスクの期限、工程＝担当現場の工程表、追客＝担当案件の次の連絡予定。</p>
      {open && <GcalModal connected={!!g.connected} account={g.account} onConnect={g.connect} onDisconnect={g.disconnect} onClose={() => setOpen(false)} />}
    </section>
  );
}


function GcalModal({ connected, account, onConnect, onDisconnect, onClose }: { connected: boolean; account?: string; onConnect: (url: string) => Promise<void>; onDisconnect: () => Promise<void>; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      await onConnect(url);
      onClose();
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
      title="Googleカレンダーをつなぐ（自分の予定を読むだけ）"
      footer={
        <>
          {connected && (
            <Button variant="ghost" className="mr-auto text-danger" onClick={() => void onDisconnect().then(onClose)}>
              つなぐのをやめる
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            閉じる
          </Button>
          <Button variant="primary" disabled={busy || !url.trim()} onClick={save}>
            {busy ? "確認中…" : "つなぐ"}
          </Button>
        </>
      }
    >
      {connected && <p className="mb-3 rounded-xl bg-ok/10 px-3 py-2 text-sm">いまつながっています{account ? `（${account}）` : ""}。別のカレンダーにするときは、下に新しいURLを貼ってください。</p>}
      <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm">
        <li>パソコンで Googleカレンダー（calendar.google.com）を開く</li>
        <li>左の「マイカレンダー」で自分のカレンダーの「︙」→「設定と共有」</li>
        <li>下のほうの「カレンダーの統合」にある <b>「iCal 形式の非公開URL」</b> をコピー</li>
        <li>下の欄に貼って「つなぐ」</li>
      </ol>
      <Field label="iCal 形式の非公開URL">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/…/private-…/basic.ics" autoComplete="off" />
      </Field>
      <p className="mt-2 text-xs text-muted">
        このURLを知っている人は予定を見られるので、人に教えないでください。NOSではサーバーにだけ保存し、画面には出しません。予定は読むだけで、Googleカレンダーを書き換えることはありません。もし漏れたときは、同じ設定画面の「リセット」で無効にできます。
      </p>
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
    </Modal>
  );
}
