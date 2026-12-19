"use client";
/** 契約後の追加見積：＋追加見積（NOSで作る／PDFを取り込む）と、当初＋追加の内訳 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { contractForAddition, createAdditionEstimate, setAdditionState } from "@/lib/store/actions-additions";
import { contractBreakdown } from "@/lib/domain/additions";
import { ADDITION_STATES, type AdditionState } from "@/lib/domain/types";
import { Badge, Button, Card, LinkButton, cx } from "@/components/ui";
import { jpDate } from "@/lib/util/id";

const TONE: Record<string, "ok" | "warn" | "neutral" | "danger"> = { 契約: "ok", 承認済み: "ok", 手入力: "ok", 提出済み: "warn", 作成中: "neutral", 見送り: "neutral" };

export function AdditionsCard({ caseId }: { caseId: string }) {
  const s = useAppState()!;
  const { can } = useMe();
  const router = useRouter();
  const [err, setErr] = useState("");
  const ct = contractForAddition(s, caseId);
  if (!ct) return null;
  const bd = contractBreakdown(ct, s.estimates, s.settings);
  const showCost = can("estimate.viewProfit");
  const cost = bd.rows.filter((r) => r.counted).reduce((n, r) => n + (r.cost ?? 0), 0);
  const run = (fn: () => void) => {
    setErr("");
    try {
      fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Card title="契約金額の内訳（当初＋追加）">
      <ul className="divide-y divide-line text-sm">
        {bd.rows.map((r) => (
          <li key={r.key} className={cx("py-2", !r.counted && "text-muted")}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                {r.estimateId ? (
                  <Link href={`/cases/${caseId}/estimates/${r.estimateId}`} className="font-medium underline-offset-2 hover:underline">
                    {r.label}
                  </Link>
                ) : (
                  <span className="font-medium">{r.label}</span>
                )}
                <div className="text-xs text-muted">{jpDate(r.date)}</div>
              </div>
              <div className="text-right">
                <div className={cx("num", !r.counted && "line-through")}>¥{r.total.toLocaleString("ja-JP")}</div>
                <div className="num text-xs text-muted">税抜 ¥{r.subtotal.toLocaleString("ja-JP")}</div>
              </div>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <Badge tone={TONE[r.state] ?? "neutral"}>{r.state}</Badge>
              {r.state !== "契約" && r.state !== "手入力" && (
                <select
                  className="h-8 rounded-md border border-line bg-surface px-1 text-xs"
                  value={r.state}
                  aria-label={`${r.label}の状態`}
                  onChange={(e) => run(() => setAdditionState(r.estimateId!, e.target.value as AdditionState))}
                >
                  {ADDITION_STATES.map((x) => (
                    <option key={x} value={x} disabled={x === "承認済み" && !can("estimate.approve")}>
                      {x === "承認済み" ? "承認（契約）済み" : x}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-2 rounded-xl bg-surface-2 p-3 text-sm">
        <div className="flex justify-between font-semibold">
          <span>契約金額（合計・税込）</span>
          <span className="num">¥{bd.total.toLocaleString("ja-JP")}</span>
        </div>
        <div className="num flex justify-between text-xs text-muted">
          <span>税抜</span>
          <span>¥{bd.subtotal.toLocaleString("ja-JP")}</span>
        </div>
        {showCost && cost > 0 && (
          <div className="num flex justify-between text-xs text-muted">
            <span>見積上の原価／粗利</span>
            <span>
              ¥{cost.toLocaleString("ja-JP")}／¥{(bd.subtotal - cost).toLocaleString("ja-JP")}（{bd.subtotal ? (((bd.subtotal - cost) / bd.subtotal) * 100).toFixed(1) : "0.0"}%）
            </span>
          </div>
        )}
        {bd.pending > 0 && <div className="mt-1 text-xs text-warn">承認待ちの追加 ¥{bd.pending.toLocaleString("ja-JP")}（承認済みにすると合計に入ります）</div>}
      </div>
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
      <div className="mt-3">
        <div className="mb-1 text-xs font-semibold text-muted">＋ 追加見積</div>
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" variant="primary" onClick={() => run(() => router.push(`/cases/${caseId}/estimates/${createAdditionEstimate(caseId)}`))}>
            NOSで作る
          </Button>
          <LinkButton size="sm" href={`/import?caseId=${caseId}&addition=1`}>
            PDFを取り込む
          </LinkButton>
        </div>
        <p className="mt-1 text-xs text-muted">「承認（契約）済み」のものだけが売上・請求・経営管理・ANDONの契約金額に入ります。</p>
      </div>
    </Card>
  );
}
