"use client";
/** 案件ページの上に出す、案件進捗（ANDON）の進み具合と抜け・漏れ */
import Link from "next/link";
import { useState } from "react";
import type { AndonProcess, AndonTrack } from "@/lib/domain/andon";
import { PROC_STATUS_COLORS } from "@/lib/domain/andon";
import { cx } from "@/components/ui";

const resolved = (p: AndonProcess) => p.status === "完了" || p.status === "不要";

/** 抜け・漏れ：後ろの工程が終わっているのに残っている工程／問題あり・保留／期限切れ */
export function andonGaps(ps: AndonProcess[], today: string) {
  const sorted = [...ps].sort((a, b) => a.sortOrder - b.sortOrder);
  const lastDone = Math.max(-1, ...sorted.filter((p) => p.status === "完了").map((p) => p.sortOrder));
  const out: { p: AndonProcess; why: string }[] = [];
  for (const p of sorted) {
    if (p.status === "問題あり") out.push({ p, why: "問題あり" });
    else if (p.status === "保留") out.push({ p, why: "保留中" });
    else if (!resolved(p) && p.sortOrder < lastDone) out.push({ p, why: "抜け（後の工程は終わっています）" });
    else if (!resolved(p) && p.dueDate && p.dueDate.slice(0, 10) < today) out.push({ p, why: `期限切れ（${p.dueDate.slice(5, 10).replace("-", "/")}）` });
  }
  return out;
}

export function AndonProgress({ track, href }: { track: AndonTrack; href: string }) {
  const [open, setOpen] = useState(false);
  const sorted = [...track.processes].sort((a, b) => a.sortOrder - b.sortOrder);
  const today = new Date().toISOString().slice(0, 10);
  const gaps = andonGaps(sorted, today);
  const cur = sorted.find((p) => !resolved(p));
  const cats = Array.from(new Set(sorted.map((p) => p.category)));
  return (
    <div className="mb-2 rounded-2xl border border-line bg-surface px-3 py-2">
      <button className="flex w-full items-center gap-2 text-left text-xs" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="flex min-w-0 flex-1 items-center gap-[3px] overflow-hidden" aria-label="工程の進み具合">
          {sorted.map((p) => (
            <span
              key={p.id}
              title={`${p.name}：${p.status}`}
              className={cx("h-2.5 min-w-[6px] flex-1 rounded-sm", p.id === cur?.id && "ring-2 ring-accent ring-offset-1 ring-offset-surface")}
              style={{ background: p.status === "未完了" ? "var(--color-line, #e2e8f0)" : PROC_STATUS_COLORS[p.status], opacity: p.status === "不要" ? 0.35 : 1 }}
            />
          ))}
        </span>
        {gaps.length > 0 ? <span className="shrink-0 rounded-full bg-danger/10 px-2 py-0.5 font-semibold text-danger">抜け・注意 {gaps.length}</span> : <span className="shrink-0 rounded-full bg-ok/10 px-2 py-0.5 text-ok">抜けなし</span>}
        <span className="shrink-0 text-muted">{open ? "閉じる ▲" : "くわしく ▼"}</span>
      </button>
      {gaps.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
          {gaps.slice(0, open ? 99 : 4).map(({ p, why }) => (
            <Link key={p.id} href={href} className="rounded-lg border border-danger/30 bg-danger/5 px-2 py-0.5 text-danger hover:bg-danger/10">
              {p.name}：{why}
            </Link>
          ))}
          {!open && gaps.length > 4 && <span className="text-muted">ほか{gaps.length - 4}件</span>}
        </div>
      )}
      {open && (
        <div className="mt-2 grid gap-2 md:grid-cols-3">
          {cats.map((c) => (
            <div key={c} className="rounded-xl bg-surface-2 p-2">
              <div className="mb-1 text-xs font-semibold">{c}</div>
              <ul className="space-y-0.5 text-xs">
                {sorted
                  .filter((p) => p.category === c)
                  .map((p) => (
                    <li key={p.id} className={cx("flex items-center gap-1.5", p.id === cur?.id && "font-semibold text-accent")}>
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.status === "未完了" ? "#cbd5e1" : PROC_STATUS_COLORS[p.status] }} />
                      <span className={cx("min-w-0 flex-1 truncate", p.status === "不要" && "text-muted line-through")}>{p.name}</span>
                      <span className="shrink-0 text-muted">{p.id === cur?.id ? "いまここ" : p.status === "未完了" ? "" : p.status}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          <Link href={href} className="text-xs text-accent underline md:col-span-3">
            案件進捗を開いて直す →
          </Link>
        </div>
      )}
    </div>
  );
}
