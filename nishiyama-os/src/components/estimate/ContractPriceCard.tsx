"use client";
/**
 * 契約金額の調整（契約時の値引き）。
 * 見積書（お客様に出したもの）の金額はそのままで、契約するときの金額だけを下げる。
 * まだ締結していない契約には自動で反映。締結済みの契約は承認できる人がボタンで直す。
 */
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { patchEstimate } from "@/lib/store/actions";
import { patchContract } from "@/lib/store/actions-sales";
import { contractFigures, discountForTotal, rescalePayments } from "@/lib/domain/sales";
import { pct, yen } from "@/lib/domain/estimate-calc";
import type { Estimate, EstimatePlan } from "@/lib/domain/types";
import { Button, Card, Field, LinkButton, NumberInput, cx } from "@/components/ui";

export function ContractPriceCard({ est, plan, caseId, target }: { est: Estimate; plan: EstimatePlan; caseId: string; target?: number }) {
  const s = useAppState()!;
  const { can } = useMe();
  const showCost = can("estimate.viewProfit");
  const f = contractFigures(plan, s.settings);
  const ct = s.contracts.find((c) => c.estimateId === est.id && c.planId === plan.id && c.status !== "取消");
  const signed = ct && ct.status === "締結済";
  const setCd = (v: number, why: string) => {
    const x = Math.max(0, Math.min(f.estimateNet, Math.round(v)));
    patchEstimate(est.id, (e) => {
      const p = e.plans.find((q) => q.id === plan.id);
      if (p) {
        p.contractDiscount = x || undefined;
        delete p.contractTotal;
      }
    }, { action: why, detail: `${plan.name} 値引き${x.toLocaleString()}円（税抜）` });
  };
  const setTotal = (v: number | null, why: string) =>
    patchEstimate(est.id, (e) => {
      const p = e.plans.find((q) => q.id === plan.id);
      if (!p) return;
      delete p.contractDiscount;
      if (v && v > 0 && v !== f.estimateTotal) p.contractTotal = Math.round(v);
      else delete p.contractTotal;
    }, { action: why, detail: `${plan.name} 契約金額${v ? `${v.toLocaleString()}円（税込）` : "を見積どおりに"}` });
  const orig = est.imported?.originalTotal ?? null;
  const cut = (unit: number) => setCd(discountForTotal(plan, s.settings, Math.floor(f.estimateTotal / unit) * unit), `契約金額を${yen(unit)}円未満カット`);
  const differs = ct && (ct.total !== f.total || ct.subtotal !== f.subtotal);

  return (
    <Card title="契約金額の調整（契約時の値引き）">
      <p className="mb-2 text-xs text-muted">見積書の金額はそのままで、契約するときの金額だけを変えられます（値引き・端数合わせ）。「契約金額（税込）を直接」に入れた金額がそのまま契約金額になります。契約書・請求・経営管理にはこの金額が入ります。</p>
      <dl className="num space-y-1 text-sm">
        <div className="flex justify-between text-muted">
          <dt>見積金額（税込）</dt>
          <dd>¥{yen(f.estimateTotal)}</dd>
        </div>
        <div className="flex justify-between text-muted">
          <dt>見積金額（税抜）</dt>
          <dd>¥{yen(f.estimateNet)}</dd>
        </div>
      </dl>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Field label="値引き（税抜・円）">
          <NumberInput value={f.contractDiscount || null} onChange={(v) => setCd(v ?? 0, "契約時の値引きを変更")} placeholder="0" />
        </Field>
        <Field label="契約金額（税込）を直接">
          <NumberInput value={f.total} onChange={(v) => v !== null && v > 0 && setTotal(v, "契約金額（税込）を手で入力")} />
        </Field>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {[1000, 10000, 100000].map((u) => (
          <Button key={u} size="sm" onClick={() => cut(u)}>
            {u === 1000 ? "千円" : u === 10000 ? "1万円" : "10万円"}未満カット
          </Button>
        ))}
        {(f.contractDiscount !== 0 || plan.contractTotal) && (
          <Button size="sm" variant="ghost" onClick={() => setTotal(null, "契約金額を見積どおりに戻した")}>
            見積どおりに戻す
          </Button>
        )}
      </div>
      {orig && orig !== f.total && Math.abs(orig - f.total) <= 1000 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-warn/10 px-3 py-2 text-sm">
          <span>取り込んだ見積書の合計は <b className="num">¥{yen(orig)}</b> です（端数の計算で ¥{yen(Math.abs(orig - f.total))} ずれています）。</span>
          <Button size="sm" variant="primary" onClick={() => setTotal(orig, "契約金額を取り込んだ見積書の合計に合わせた")}>
            ¥{yen(orig)} にする
          </Button>
        </div>
      )}
      <div className="hidden">
      </div>
      <dl className="num mt-3 space-y-1 border-t border-line pt-2 text-sm">
        {f.contractDiscount > 0 && (
          <div className="flex justify-between text-danger">
            <dt>{plan.contractTotal ? "契約金額の調整" : "契約時の値引き"}</dt>
            <dd>▲{yen(f.contractDiscount)}</dd>
          </div>
        )}
        {f.contractDiscount < 0 && (
          <div className="flex justify-between text-info">
            <dt>契約金額の調整（端数合わせ）</dt>
            <dd>＋{yen(-f.contractDiscount)}</dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt>契約金額（税抜）</dt>
          <dd className="font-semibold">¥{yen(f.subtotal)}</dd>
        </div>
        <div className="flex items-baseline justify-between">
          <dt className="font-semibold">契約金額（税込）</dt>
          <dd className="text-xl font-bold">¥{yen(f.total)}</dd>
        </div>
      </dl>
      {showCost && (
        <div className="mt-2 rounded-xl border border-warn/30 bg-warn/5 p-2 text-sm">
          <div className="num flex justify-between">
            <span>原価</span>
            <span>¥{yen(f.costPartial)}{!f.costKnown && <span className="ml-1 text-xs text-danger">（入っていない行あり）</span>}</span>
          </div>
          <div className="num flex justify-between font-semibold">
            <span>契約時の粗利</span>
            <span className={cx(f.margin !== null && target !== undefined && f.margin < target && "text-danger")}>
              ¥{yen(f.profit)}（{f.margin === null ? "—" : pct(f.margin)}）
            </span>
          </div>
        </div>
      )}
      <div className="mt-3 text-xs">
        {!ct ? (
          <LinkButton size="sm" variant="primary" href={`/cases/${caseId}/contract?est=${est.id}&plan=${plan.id}`}>
            この金額で契約書をつくる →
          </LinkButton>
        ) : !differs ? (
          <span className="text-ok">
            ✓ 契約書 {ct.number}（{ct.status}）はこの金額です。
          </span>
        ) : signed ? (
          <div className="space-y-1.5 rounded-xl bg-warn/10 p-2">
            <div>
              契約書 {ct.number} は<b>締結済み</b>で、金額が ¥{yen(ct.total)} のままです。
            </div>
            {can("estimate.approve") ? (
              <Button
                size="sm"
                onClick={() =>
                  confirm(`締結済みの契約金額を ¥${yen(ct.total)} → ¥${yen(f.total)}（税込）に直します。入金前の支払予定も配り直します。よろしいですか？`) &&
                  patchContract(
                    ct.id,
                    (c) => {
                      c.payments = rescalePayments(c.payments, c.total, f.total);
                      c.subtotal = f.subtotal;
                      c.tax = f.tax;
                      c.total = f.total;
                      c.cost = f.cost;
                    },
                    `締結済みの契約金額を調整（¥${ct.total.toLocaleString()}→¥${f.total.toLocaleString()}）`,
                  )
                }
              >
                締結済みの契約にもこの金額を入れる
              </Button>
            ) : (
              <div className="text-muted">締結済みの契約金額を直せるのは、見積の承認ができる人です。</div>
            )}
          </div>
        ) : (
          <span className="text-muted">契約書 {ct.number}（{ct.status}）に反映します。</span>
        )}
      </div>
    </Card>
  );
}
