"use client";
import { cx } from "@/components/ui";
import { updateBook } from "@/lib/store/actions-mq";
import { fmt1, type BSData, type MqBook } from "@/lib/domain/mq";
import { ManInput, Section } from "./common";

const ASSETS: { k: keyof BSData; l: string }[] = [
  { k: "cash", l: "現金・預金" },
  { k: "receivable", l: "売掛金" },
  { k: "inventory", l: "棚卸資産" },
  { k: "fixedAsset", l: "固定資産" },
  { k: "otherAsset", l: "その他資産" },
];
const DEBTS: { k: keyof BSData; l: string }[] = [
  { k: "payable", l: "買掛金" },
  { k: "shortLoan", l: "短期借入" },
  { k: "longLoan", l: "長期借入" },
  { k: "otherDebt", l: "その他負債" },
];

export function BalanceSheet({ book }: { book: MqBook }) {
  const bs = book.bs;
  const ta = ASSETS.reduce((s, a) => s + (bs[a.k] || 0), 0);
  const td = DEBTS.reduce((s, a) => s + (bs[a.k] || 0), 0);
  const eq = ta - td;
  const r = ta > 0 ? (eq / ta) * 100 : 0;
  const set = (k: keyof BSData, v: number) => updateBook(book.fy, (b) => void (b.bs[k] = v));
  const msg = r >= 50 ? "自己資本比率50%超 — 非常に健全" : r >= 30 ? "30〜50% — 平均的な水準" : "30%未満 — 借入比率が高め。利益の積み上げを推奨";
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {[
          { l: "総資産", v: ta, c: "bg-info" },
          { l: "負債合計", v: td, c: "bg-danger" },
          { l: "純資産", v: eq, c: eq >= 0 ? "bg-ok" : "bg-danger" },
        ].map((x) => (
          <div key={x.l} className={cx("rounded-2xl p-4 text-center text-white", x.c)}>
            <div className="text-xs opacity-90">{x.l}</div>
            <div className="num text-xl font-black">
              {fmt1(x.v)}
              <span className="text-xs opacity-80">万</span>
            </div>
          </div>
        ))}
      </div>
      <Section title="自己資本比率">
        <div className="flex items-center justify-between gap-4">
          <div className={cx("num text-4xl font-black", r >= 40 ? "text-ok" : "text-warn")}>
            {r.toFixed(1)}
            <span className="text-lg">%</span>
          </div>
          <div className="h-20 w-20 rounded-full" style={{ background: `conic-gradient(${r >= 40 ? "var(--ok)" : "var(--warn)"} ${Math.max(0, r)}%, var(--line) 0)` }}>
            <div className="m-[11px] h-[58px] w-[58px] rounded-full bg-surface" />
          </div>
        </div>
        <p className={cx("mt-2 rounded-xl px-3 py-2 text-sm", r >= 50 ? "bg-ok/10 text-ok" : r >= 30 ? "bg-warn/10 text-warn" : "bg-danger/10 text-danger")}>{msg}</p>
      </Section>
      <div className="grid gap-4 md:grid-cols-2">
        {[
          { t: "資産", items: ASSETS, total: ta },
          { t: "負債", items: DEBTS, total: td },
        ].map((g) => (
          <Section key={g.t} title={`${g.t}（${fmt1(g.total)}万）`}>
            <ul className="space-y-2">
              {g.items.map((a) => (
                <li key={a.k} className="grid grid-cols-[1fr_8rem] items-center gap-2 text-sm">
                  <span>{a.l}</span>
                  <ManInput value={bs[a.k]} onChange={(v) => set(a.k, v)} ariaLabel={a.l} />
                </li>
              ))}
            </ul>
            {g.t === "負債" && (
              <div className="mt-3 flex justify-between rounded-xl bg-ok/10 px-3 py-2 text-sm font-semibold text-ok">
                <span>純資産</span>
                <span className="num">{fmt1(eq)}万</span>
              </div>
            )}
          </Section>
        ))}
      </div>
      <p className="text-xs text-muted">単位は万円。決算書や試算表の数字を入れてください（期ごとに保存されます）。</p>
    </div>
  );
}
