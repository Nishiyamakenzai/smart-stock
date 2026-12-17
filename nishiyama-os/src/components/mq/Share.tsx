"use client";
import { useState } from "react";
import { Input, cx } from "@/components/ui";
import { updateBook } from "@/lib/store/actions-mq";
import { demandOf, fyRangeLabel, shareStats, YAMANASHI, type MqBook, type MqProject } from "@/lib/domain/mq";

const KINDS = [
  { k: "done", label: "完工済み", desc: "状況が「完了」の案件", color: "#10b981", text: "text-[#059669]" },
  { k: "forecast", label: "完工見込み", desc: "今期の全案件", color: "#3b82f6", text: "text-[#1d4ed8]" },
  { k: "contract", label: "契約", desc: "今期に契約した案件", color: "#f97316", text: "text-[#ea580c]" },
] as const;

export function Share({ book, projects }: { book: MqBook; projects: MqProject[] }) {
  const [q, setQ] = useState("");
  const stats = shareStats(projects, book.fy);
  const fav = new Set(book.favorites);
  const toggle = (id: string) => updateBook(book.fy, (b) => void (b.favorites = b.favorites.includes(id) ? b.favorites.filter((x) => x !== id) : [...b.favorites, id]));
  const sorted = [...YAMANASHI].sort((a, b) => (fav.has(a.id) !== fav.has(b.id) ? (fav.has(a.id) ? -1 : 1) : b.homes - a.homes));
  const list = q ? sorted.filter((m) => m.name.includes(q)) : sorted;
  const chart = sorted.filter((m) => fav.has(m.id) || stats.get(m.id));
  const max = Math.max(15, ...chart.flatMap((m) => KINDS.map((k) => ((stats.get(m.id)?.[k.k] ?? 0) / demandOf(m.homes)) * 100)));

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-line bg-surface p-4 md:p-5">
        <h2 className="font-semibold">山梨県 エリア別シェア率</h2>
        <p className="mt-1 text-sm text-muted">戸建て棟数 × 0.8% ＝ 年間の塗装需要（＝100%）　今期：{fyRangeLabel(book.fy)}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <span key={k.k} className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2 py-1 text-xs text-muted">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: k.color }} />
              <b className="text-fg">{k.label}</b>：{k.desc}
            </span>
          ))}
        </div>
        {chart.length > 0 && (
          <ul className="mt-4 space-y-3">
            {chart.map((m) => {
              const d = demandOf(m.homes);
              const s = stats.get(m.id);
              return (
                <li key={m.id} className="grid grid-cols-[5.5rem_1fr] gap-2">
                  <span className="pt-0.5 text-right text-xs text-muted">{m.name}</span>
                  <div className="space-y-1">
                    {KINDS.map((k) => {
                      const pct = ((s?.[k.k] ?? 0) / d) * 100;
                      return (
                        <div key={k.k} className="flex items-center gap-1.5">
                          <div className="h-3 rounded-[3px]" style={{ width: `${(pct / max) * 85}%`, minWidth: pct > 0 ? 3 : 0, background: k.color }} />
                          {pct > 0 && <span className={cx("num text-[10px] font-bold", k.text)}>{pct.toFixed(1)}%</span>}
                        </div>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="市町村を検索…" className="max-w-xs" />
      <div className="grid gap-2 md:grid-cols-2">
        {list.map((m) => {
          const d = demandOf(m.homes);
          const s = stats.get(m.id) ?? { done: 0, forecast: 0, contract: 0 };
          const isFav = fav.has(m.id);
          return (
            <div key={m.id} className={cx("rounded-2xl border p-3", isFav ? "border-info/40 bg-info/5" : "border-line bg-surface")}>
              <div className="mb-2 flex items-center gap-2">
                <button onClick={() => toggle(m.id)} className={cx("text-lg leading-none", isFav ? "text-[#f59e0b]" : "text-muted/50")} aria-label={isFav ? "お気に入りから外す" : "お気に入りに追加"}>
                  {isFav ? "★" : "☆"}
                </button>
                <span className="flex-1 font-semibold">{m.name}</span>
                <span className="text-xs text-muted">{m.homes.toLocaleString()}棟</span>
                <span className="rounded-md bg-info/10 px-1.5 py-0.5 text-xs font-semibold text-info">需要 {d}棟/年</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {KINDS.map((k) => {
                  const pct = (s[k.k] / d) * 100;
                  return (
                    <div key={k.k} className="rounded-xl p-2" style={{ background: k.color + "14" }}>
                      <div className={cx("text-[10px] font-bold", k.text)}>{k.label}</div>
                      <div className={cx("num text-lg font-black", k.text)}>
                        {pct.toFixed(1)}
                        <span className="text-[10px]">%</span>
                      </div>
                      <div className={cx("num text-xs font-bold", k.text)}>{s[k.k]}件</div>
                      <div className="mt-1 h-1 rounded-full" style={{ background: k.color + "40" }}>
                        <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: k.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
