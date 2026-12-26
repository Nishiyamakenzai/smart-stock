"use client";
/**
 * 契約・入金・発注
 * 見積プラン → 契約書（承認で締結）→ 入金予定・入金記録 → 必要材料 → 発注書案（承認後に発注）
 */
import { PdfSaveButton } from "@/components/docs/PdfSave";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { andonDates } from "@/lib/domain/andon-dates";
import { useAppState } from "@/lib/store/state";
import { useCaseBundle, useMe } from "@/lib/store/selectors";
import { approveContract, approveOrder, cancelContract, createContract, createOrderDraft, patchContract, patchOrder, recordPayment, repartitionPayments, setStock, submitContract } from "@/lib/store/actions-sales";
import { ensureSiteSheet } from "@/lib/store/actions-orders";
import { MqDupCard } from "@/components/mq/MqDupCard";
import { DEFAULT_PAYMENT_PATTERNS, contractFigures, materialsFromPlan, paidTotal } from "@/lib/domain/sales";
import { standardPayments } from "@/lib/domain/invoice";
import { uid } from "@/lib/util/id";
import { ContractPriceCard } from "@/components/estimate/ContractPriceCard";
import { pct, yen } from "@/lib/domain/estimate-calc";
import { Badge, Button, Callout, Card, Empty, Field, Input, LinkButton, NumberInput, Select, Textarea, cx } from "@/components/ui";
import { jpDate, todayIso } from "@/lib/util/id";
import type { Contract } from "@/lib/domain/types";
import { adviceForCase, adviceText, allocate, needsOf } from "@/lib/domain/stock";
import { useSmartStock } from "@/lib/store/smartstock";

const CT_TONE = { 下書き: "neutral", 承認待ち: "warn", 締結済: "ok", 取消: "danger" } as const;
const PO_TONE = { 案: "neutral", 承認待ち: "warn", 承認済: "info", 発注済: "ok", 取消: "danger" } as const;

export default function ContractPage() {
  const { id } = useParams<{ id: string }>();
  const s = useAppState()!;
  const b = useCaseBundle(id)!;
  const { me, can } = useMe();
  const contracts = s.contracts.filter((c) => c.caseId === id).sort((a, z) => z.createdAt.localeCompare(a.createdAt));
  const active = contracts.find((c) => c.status !== "取消");
  const [print, setPrint] = useState<"contract" | "order" | null>(null);

  if (print && active) {
    return <Printable kind={print} contract={active} caseId={id} onClose={() => setPrint(null)} />;
  }

  if (!active) return <NewContract caseId={id} cancelled={contracts.length} />;

  const ct = active;
  const est = s.estimates.find((e) => e.id === ct.estimateId);
  const plan = est?.plans.find((p) => p.id === ct.planId);
  const editable = ct.status === "下書き";
  const paid = paidTotal(ct);
  const orders = s.orders.filter((o) => o.contractId === ct.id);
  const mats = plan ? materialsFromPlan(plan, s.paints, s.stock) : [];
  const set = (fn: (c: Contract) => void, audit?: string) => patchContract(ct.id, fn, audit);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card
          title={
            <span className="flex flex-wrap items-center gap-2">
              工事請負契約 {ct.number}
              <Badge tone={CT_TONE[ct.status]}>{ct.status}</Badge>
            </span>
          }
          action={
            <Button size="sm" onClick={() => setPrint("contract")}>
              契約書を表示・印刷
            </Button>
          }
        >
          <div className="mb-4 grid gap-3 rounded-2xl bg-surface-2 p-4 sm:grid-cols-3">
            <div>
              <div className="text-xs text-muted">プラン</div>
              <div className="font-semibold">{ct.planName}</div>
            </div>
            <div>
              <div className="text-xs text-muted">契約金額（税込）</div>
              <div className="num text-2xl font-bold">¥{yen(ct.total)}</div>
              <div className="num text-xs text-muted">
                税抜 ¥{yen(ct.subtotal)} ＋ 消費税 ¥{yen(ct.tax)}
              </div>
            </div>
            {can("estimate.viewProfit") && (
              <div>
                <div className="text-xs text-muted">想定粗利</div>
                <div className="num font-semibold">{ct.cost === null ? "原価未登録" : `¥${yen(ct.subtotal - ct.cost)}（${pct((ct.subtotal - ct.cost) / ct.subtotal)}）`}</div>
              </div>
            )}
          </div>
          {est && (
            <div className="mb-3 text-sm text-muted">
              元の見積：{est.number} 第{est.revision}版（{est.status}）
            </div>
          )}
          {editable && <AndonDateFill ct={ct} />}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="契約日">
              <Input type="date" disabled={!editable && !(ct.status === "締結済" && can("estimate.approve"))} value={ct.contractDate} onChange={(e) => e.target.value && set((c) => void ((c.contractDate = e.target.value), (c.contractDateSet = true)), editable ? undefined : `契約日を${e.target.value}に変更`)} />
            </Field>
            <Field label="着工予定日">
              <Input type="date" value={ct.startDate ?? ""} onChange={(e) => set((c) => void (c.startDate = e.target.value || undefined))} />
            </Field>
            <Field label="完工予定日（月だけでも可）">
              <div className="flex gap-1">
                <Input type="date" value={ct.endDate ?? ""} onChange={(e) => set((c) => void (c.endDate = e.target.value || undefined))} className="min-w-0" />
                <Input type="month" aria-label="完工予定月" value={ct.endDate?.slice(0, 7) ?? ""} onChange={(e) => set((c) => void (c.endDate = e.target.value ? monthEnd(e.target.value) : undefined), "完工予定月を変更")} className="w-36 shrink-0" />
              </div>
            </Field>
          </div>
          {can("mq.view") && (
            <div className="mt-2">
              <MqMonthNote date={ct.endDate} subtotal={ct.subtotal} />
            </div>
          )}
          <div className="mt-4">
            <div className="mb-2 text-sm font-semibold">色・仕様の確定</div>
            <div className="grid gap-2 sm:grid-cols-3">
              {ct.colors.map((col, i) => (
                <Field key={i} label={col.part}>
                  <Input value={col.color} placeholder="例：日塗工 N-85" onChange={(e) => set((c) => void (c.colors[i].color = e.target.value))} />
                </Field>
              ))}
            </div>
          </div>
          <Field label="特記事項" className="mt-3">
            <Textarea value={ct.specialNote} onChange={(e) => set((c) => void (c.specialNote = e.target.value))} placeholder="例：駐車場は工事期間中、お客様の車を移動していただく" />
          </Field>

          {ct.status === "締結済" && (
            <div className="mt-4">
              <MqDupCard caseId={ct.caseId} />
            </div>
          )}
          {ct.status === "締結済" && (
            <div className="mt-4 rounded-2xl border border-ok/40 bg-ok/5 p-4">
              <div className="font-semibold">契約が締結されました。次は外注への発注と現場シートです。</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {can("order.view") && (
                  <LinkButton variant="primary" href={`/cases/${ct.caseId}/orders`}>
                    外注発注書をつくる →
                  </LinkButton>
                )}
                <LinkButton href={`/cases/${ct.caseId}/site`}>現場管理シートを開く →</LinkButton>
                {can("mq.view") && <LinkButton href="/mq?tab=proj">経営管理に計上済み（確認する） →</LinkButton>}
              </div>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
            {ct.status === "下書き" && (
              <Button variant="primary" onClick={() => submitContract(ct.id)}>
                承認を依頼する
              </Button>
            )}
            {ct.status === "承認待ち" &&
              (can("estimate.approve") ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    if (confirm(`契約 ${ct.number}（¥${yen(ct.total)}）を承認し、締結済にします。\n契約日：${jpDate(ct.contractDate)}\n（契約日が違うときは「キャンセル」を押して、上の契約日を直してください）`)) {
                      approveContract(ct.id);
                      ensureSiteSheet(ct.caseId);
                    }
                  }}
                >
                  承認して締結済にする
                </Button>
              ) : (
                <Callout tone="warn">店長・管理者の承認待ちです</Callout>
              ))}
            {ct.status === "承認待ち" && (
              <Button onClick={() => set((c) => void (c.status = "下書き"), "契約を下書きに戻す")}>下書きに戻す</Button>
            )}
            {ct.status !== "取消" && (
              <Button
                variant="ghost"
                className="ml-auto text-danger"
                onClick={() => {
                  const r = prompt("契約を取り消す理由を入力してください");
                  if (r) cancelContract(ct.id, r);
                }}
              >
                契約を取消
              </Button>
            )}
          </div>
          {ct.approvedAt && (
            <p className="mt-2 text-xs text-muted">
              承認：{s.users.find((u) => u.id === ct.approvedBy)?.name}（{jpDate(ct.approvedAt)}）
            </p>
          )}
        </Card>

        <Card title="必要材料と発注書案" action={<span className="text-xs text-muted">ロス率込み・切上げ</span>}>
          {!plan ? (
            <Empty title="見積プランが見つかりません">契約の元になった見積が削除された可能性があります。</Empty>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="num w-full min-w-[560px] text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="py-1 text-left font-normal">塗料</th>
                      <th className="text-right font-normal">計算缶数</th>
                      <th className="text-right font-normal">発注缶数</th>
                      <th className="text-right font-normal">在庫</th>
                      <th className="text-right font-normal">不足</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {mats.map((m) => (
                      <tr key={m.paintId}>
                        <td className="py-2">{m.paintName}</td>
                        <td className="text-right">{m.theoreticalCans}</td>
                        <td className="text-right font-semibold">{m.orderCans}</td>
                        <td className="text-right">
                          <NumberInput value={s.stock[m.paintId] ?? null} onChange={(v) => setStock(m.paintId, v)} className="ml-auto h-9 w-20 text-right" placeholder="—" />
                        </td>
                        <td className={cx("text-right", (m.shortageCans ?? m.orderCans) > 0 && "font-semibold text-danger")}>{m.shortageCans ?? m.orderCans}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!mats.length && <p className="text-sm text-muted">缶数が確定した塗料の行がありません。</p>}
              <StockAdvicePanel ct={ct} />
              {mats.length > 0 && ct.status === "締結済" && (
                <Button className="mt-3" onClick={() => createOrderDraft(ct.id)}>
                  発注書案をつくる
                </Button>
              )}
              {ct.status !== "締結済" && <p className="mt-3 text-sm text-muted">契約が締結されると、発注書案をつくれます。</p>}
              {orders.map((o) => (
                <div key={o.id} className="mt-4 rounded-2xl border border-line p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="font-semibold">発注書案</span>
                    <Badge tone={PO_TONE[o.status]}>{o.status}</Badge>
                    <span className="text-xs text-muted">{jpDate(o.createdAt)}</span>
                    <Button size="sm" className="ml-auto" onClick={() => setPrint("order")}>
                      発注書を表示
                    </Button>
                  </div>
                  <Field label="発注先">
                    <Input value={o.supplier ?? ""} disabled={o.status === "発注済"} onChange={(e) => patchOrder(o.id, (x) => void (x.supplier = e.target.value))} placeholder="例：〇〇塗料店" />
                  </Field>
                  <ul className="mt-2 text-sm">
                    {o.lines.map((l) => (
                      <li key={l.paintId} className="num flex justify-between">
                        <span>{l.paintName}</span>
                        <span>
                          {l.shortageCans ?? l.orderCans} 缶{l.stockCans !== undefined && <span className="text-xs text-muted">（在庫{l.stockCans}を差引）</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {o.status === "案" && <Button size="sm" variant="primary" onClick={() => patchOrder(o.id, (x) => void (x.status = "承認待ち"), "発注の承認を依頼")}>承認を依頼</Button>}
                    {o.status === "承認待ち" && can("order.approve") && <Button size="sm" variant="primary" onClick={() => approveOrder(o.id)}>発注を承認</Button>}
                    {o.status === "承認待ち" && !can("order.approve") && <span className="text-sm text-warn">店長・管理者の承認待ち</span>}
                    {o.status === "承認済" && (
                      <Button size="sm" variant="primary" onClick={() => patchOrder(o.id, (x) => void ((x.status = "発注済"), (x.orderedAt = new Date().toISOString())), "発注済にする")}>
                        発注した（電話・FAX等）
                      </Button>
                    )}
                    {o.status !== "発注済" && o.status !== "取消" && (
                      <Button size="sm" variant="ghost" className="text-danger" onClick={() => patchOrder(o.id, (x) => void (x.status = "取消"), "発注書案を取消")}>
                        取消
                      </Button>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-muted">このシステムから自動で発注はしません。承認後に担当者が発注し、「発注した」を押してください。</p>
                </div>
              ))}
            </>
          )}
        </Card>
      </div>

      <div className="space-y-4">
        <Card title="入金予定と入金記録">
          <div className="mb-3">
            <div className="mb-1 flex justify-between text-sm">
              <span>入金済み</span>
              <span className="num font-semibold">
                ¥{yen(paid)} / ¥{yen(ct.total)}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-ok" style={{ width: `${(paid / ct.total) * 100}%` }} />
            </div>
          </div>
          {editable && (
            <Field label="支払条件">
              <Select defaultValue="" onChange={(e) => e.target.value && repartitionPayments(ct.id, DEFAULT_PAYMENT_PATTERNS[e.target.value])}>
                <option value="">変更する…</option>
                {Object.keys(DEFAULT_PAYMENT_PATTERNS).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </Select>
            </Field>
          )}
          <ul className="mt-3 space-y-2">
            {ct.payments.map((p, i) => {
              const late = !p.paidAt && p.dueDate && p.dueDate < todayIso();
              return (
                <li key={p.id} className={cx("rounded-2xl border p-3", p.paidAt ? "border-ok/40 bg-ok/5" : late ? "border-danger/40 bg-danger/5" : "border-line")}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{p.label}</span>
                    <span className="num font-semibold">¥{yen(p.amount)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted">期日</span>
                    <Input type="date" value={p.dueDate ?? ""} onChange={(e) => set((c) => void (c.payments[i].dueDate = e.target.value || undefined))} className="h-9 w-40" />
                  </div>
                  <div className="mt-2">
                    {p.paidAt ? (
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-ok">✓ {jpDate(p.paidAt)} 入金済</span>
                        <button className="text-xs text-muted underline" onClick={() => recordPayment(ct.id, p.id, undefined)}>
                          取消
                        </button>
                      </div>
                    ) : (
                      <Button size="sm" className="w-full" disabled={ct.status !== "締結済"} onClick={() => recordPayment(ct.id, p.id, todayIso())}>
                        {late ? "⚠ 期日超過 ・ 入金を記録" : "入金を記録（今日）"}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {ct.status !== "締結済" && <p className="mt-2 text-xs text-muted">入金の記録は契約締結後にできます。</p>}
          <LinkButton href={`/cases/${id}/billing`} className="mt-3 w-full">
            請求書・領収書・追加工事へ
          </LinkButton>
        </Card>
        <Card title="お客様">
          <div className="text-base font-semibold">{b.customer.name} 様</div>
          <div className="text-sm text-muted">{b.customer.address}</div>
          <div className="text-sm text-muted">{b.customer.phone}</div>
          <div className="mt-3 text-xs text-muted">担当：{b.sales?.name} ／ 操作中：{me?.name}</div>
        </Card>
      </div>
    </div>
  );
}

/** 完工予定月（YYYY-MM）→ その月の末日 */
const monthEnd = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${ym}-${String(new Date(y!, m!, 0).getDate()).padStart(2, "0")}`;
};
/** 経営管理での売上の計上月（完工予定日の月） */
function MqMonthNote({ date, subtotal }: { date?: string; subtotal: number }) {
  if (!date) return <p className="text-xs text-muted">完工予定月を入れると、その月の売上として経営管理に入ります。</p>;
  const [y, m] = date.split("-");
  return (
    <p className="rounded-xl bg-ok/10 px-3 py-2 text-xs">
      締結すると、経営管理の <b>{Number(y)}年{Number(m)}月の売上</b>（税抜 ¥{yen(subtotal)}）として、原価といっしょにこの案件で計上します。
    </p>
  );
}

function NewContract({ caseId, cancelled }: { caseId: string; cancelled: number }) {
  const s = useAppState()!;
  const q = useSearchParams();
  const ests = s.estimates.filter((e) => e.caseId === caseId && e.status !== "失効" && !e.addition).sort((a, z) => z.createdAt.localeCompare(a.createdAt));
  const [estId, setEstId] = useState(ests.find((e) => e.id === q.get("est"))?.id ?? ests.find((e) => e.status === "承認済" || e.status === "提出済")?.id ?? ests[0]?.id ?? "");
  const est = ests.find((e) => e.id === estId);
  const [planId, setPlanId] = useState(q.get("plan") ?? "");
  const [pattern, setPattern] = useState("標準（着手金ルール）");
  // ANDONですでに契約していれば、契約日・着工日・完工日をそこから入れておく（違えば直す）
  const [ax] = useState(() => andonDates(s.andonTracks.find((t) => t.caseId === caseId)));
  const [cdate, setCdate] = useState(ax.contractDate ?? todayIso());
  const [start, setStart] = useState(ax.startDate ?? "");
  const [endMonth, setEndMonth] = useState(ax.endMonth ?? ax.endDate?.slice(0, 7) ?? "");
  const [err, setErr] = useState<string | null>(null);
  const chosen = est?.plans.find((p) => p.id === planId) ?? est?.plans.find((p) => p.id === est.chosenPlanId) ?? est?.plans[0];
  const cf = chosen ? contractFigures(chosen, s.settings) : null;

  if (!ests.length) {
    return (
      <Empty icon="✍" title="まだ見積がありません">
        <div className="space-y-3">
          <div>契約書は、見積のプランから作成します。</div>
          <LinkButton href={`/cases/${caseId}/estimates`} variant="primary">
            見積をつくる
          </LinkButton>
        </div>
      </Empty>
    );
  }
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {cancelled > 0 && <Callout tone="warn">取り消された契約が{cancelled}件あります。新しく作り直せます。</Callout>}
      <Card title="1. 見積を選ぶ">
        <Select value={estId} onChange={(e) => (setEstId(e.target.value), setPlanId(""))}>
          {ests.map((e) => (
            <option key={e.id} value={e.id}>
              {e.number} 第{e.revision}版（{e.status}）{e.title}
            </option>
          ))}
        </Select>
        {est && est.status !== "承認済" && est.status !== "提出済" && <Callout tone="warn">この見積はまだ承認されていません（{est.status}）。契約前に見積の承認をおすすめします。</Callout>}
      </Card>
      <Card title="2. お客様が選んだプラン">
        <div className="grid gap-2 sm:grid-cols-2">
          {est?.plans.map((p) => {
            const f = contractFigures(p, s.settings);
            const on = (chosen?.id ?? "") === p.id;
            return (
              <button key={p.id} onClick={() => setPlanId(p.id)} className={cx("rounded-2xl border p-4 text-left", on ? "border-accent ring-2 ring-accent/30" : "border-line")}>
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full" style={{ background: p.color }} />
                  <span className="font-semibold">{p.name}</span>
                </div>
                <div className="num mt-1 text-xl font-bold">¥{yen(f.total)}</div>
                {f.contractDiscount > 0 && <div className="num text-xs text-danger">見積 ¥{yen(f.estimateTotal)} から値引き ▲{yen(f.contractDiscount)}（税抜）</div>}
                {f.unresolved > 0 && <div className="text-xs text-danger">未確定の行 {f.unresolved}行（見積で確定が必要）</div>}
                {f.unconfirmed > 0 && <div className="text-xs text-warn">担当者未確認の行 {f.unconfirmed}行</div>}
              </button>
            );
          })}
        </div>
      </Card>
      {est && chosen && <ContractPriceCard est={est} plan={chosen} caseId={caseId} />}
      <Card title="3. 契約日・工期（完工予定月が売上の月になります）">
        {ax.from.length > 0 && <div className="mb-3 rounded-xl bg-info/10 px-3 py-2 text-sm text-info">🏮 ANDONから入れました（{ax.from.join("・")}）。違っていたら直してください。</div>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="契約日" hint="お客様と契約した日（営業の数字の契約月になります）">
            <Input type="date" value={cdate} onChange={(e) => setCdate(e.target.value)} />
          </Field>
          <Field label="着工予定日">
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="完工予定月">
            <Input type="month" value={endMonth} onChange={(e) => setEndMonth(e.target.value)} />
          </Field>
        </div>
        <div className="mt-2">
          <MqMonthNote date={endMonth ? monthEnd(endMonth) : undefined} subtotal={cf?.subtotal ?? 0} />
        </div>
      </Card>
      <Card title="4. 支払条件">
        <div className="flex flex-wrap gap-2">
          {Object.keys(DEFAULT_PAYMENT_PATTERNS).map((k) => (
            <button key={k} onClick={() => setPattern(k)} className={cx("h-11 rounded-xl border px-4 text-sm", pattern === k ? "border-accent bg-accent text-accent-fg" : "border-line")}>
              {k}
            </button>
          ))}
        </div>
      </Card>
      {err && <Callout tone="danger">{err}</Callout>}
      <Button
        variant="primary"
        size="lg"
        className="w-full"
        disabled={!chosen}
        onClick={() => {
          setErr(null);
          try {
            const pat = DEFAULT_PAYMENT_PATTERNS[pattern];
            const cid = createContract(caseId, estId, chosen!.id, pat, cdate);
            if (start || endMonth)
              patchContract(cid, (c) => {
                if (start) c.startDate = start;
                if (endMonth) c.endDate = ax.endDate && ax.endDate.startsWith(endMonth) ? ax.endDate : monthEnd(endMonth);
                // 標準ルールは着工日で着手金が変わるので、日付が決まってから計算し直す
                if (!pat.length) c.payments = standardPayments(c.total, c.contractDate, c.startDate, c.endDate).map((p) => ({ ...p, id: uid("pay") }));
              });
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          }
        }}
      >
        契約書（下書き）をつくる
      </Button>
      <p className="text-center text-xs text-muted">金額は見積の金額から「契約時の値引き」を引いたものです。締結には店長・管理者の承認が必要です。</p>
    </div>
  );
}

function Printable({ kind, contract: ct, caseId, onClose }: { kind: "contract" | "order"; contract: Contract; caseId: string; onClose: () => void }) {
  const s = useAppState()!;
  const b = useCaseBundle(caseId)!;
  const order = s.orders.find((o) => o.contractId === ct.id && o.status !== "取消");
  const co = s.company;
  return (
    <div>
      <div className="no-print mb-4 flex gap-2">
        <Button onClick={onClose}>← 戻る</Button>
        <Button variant="primary" onClick={() => window.print()}>
          印刷
        </Button>
<PdfSaveButton name="契約書" />
      </div>
      <div className="a4-page mx-auto bg-white p-[16mm] text-[12px] leading-relaxed text-black shadow-lg" style={{ width: "210mm", minHeight: "297mm" }}>
        {kind === "contract" ? (
          <>
            <h1 className="mb-6 text-center text-2xl font-bold tracking-[.3em]">工事請負契約書</h1>
            <div className="mb-4 flex justify-between">
              <div>
                <div className="text-base font-semibold">{b.customer.name} 様（注文者）</div>
                <div>{b.customer.address}</div>
              </div>
              <div className="text-right">
                <div>契約番号 {ct.number}</div>
                <div>契約日 {jpDate(ct.contractDate)}</div>
              </div>
            </div>
            <table className="mb-4 w-full border-collapse [&_td]:border [&_td]:border-black/40 [&_td]:px-2 [&_td]:py-1.5 [&_th]:border [&_th]:border-black/40 [&_th]:bg-black/5 [&_th]:px-2 [&_th]:text-left [&_th]:font-normal">
              <tbody>
                <tr>
                  <th className="w-32">工事名</th>
                  <td>{b.case.title}</td>
                </tr>
                <tr>
                  <th>工事場所</th>
                  <td>{b.property.address}</td>
                </tr>
                <tr>
                  <th>工期</th>
                  <td>
                    着工 {jpDate(ct.startDate)} 〜 完工 {jpDate(ct.endDate)}（天候等により前後します）
                  </td>
                </tr>
                <tr>
                  <th>仕様</th>
                  <td>
                    {ct.planName}
                    {ct.colors.filter((c) => c.color).length > 0 && ` ／ ${ct.colors.filter((c) => c.color).map((c) => `${c.part}：${c.color}`).join("、")}`}
                  </td>
                </tr>
                <tr>
                  <th>請負代金</th>
                  <td className="text-base font-bold">
                    金 {yen(ct.total)} 円（税込）<span className="ml-2 text-xs font-normal">うち消費税 {yen(ct.tax)} 円</span>
                  </td>
                </tr>
                <tr>
                  <th>支払方法</th>
                  <td>
                    {ct.payments.map((p) => (
                      <div key={p.id}>
                        {p.label}：{yen(p.amount)} 円（{jpDate(p.dueDate)}まで）
                      </div>
                    ))}
                  </td>
                </tr>
                {ct.specialNote && (
                  <tr>
                    <th>特記事項</th>
                    <td className="whitespace-pre-wrap">{ct.specialNote}</td>
                  </tr>
                )}
              </tbody>
            </table>
            <p className="mb-8 text-[11px]">工事内容の詳細は、見積書（{s.estimates.find((e) => e.id === ct.estimateId)?.number ?? "—"}）および別紙の契約約款によります。※本書は試作版の書式です。正式な契約書式・約款は、法務確認のうえ差し替えてください。</p>
            <div className="grid grid-cols-2 gap-8">
              <div>
                <div className="mb-10">注文者</div>
                <div className="border-b border-black/60 pb-1">住所</div>
                <div className="mt-6 border-b border-black/60 pb-1">氏名　　　　　　　　　　　　　　　印</div>
              </div>
              <div>
                <div className="mb-2">請負者</div>
                <div>{co.companyName}</div>
                <div>{co.brandName}</div>
                <div>{co.address}</div>
                <div>TEL {co.tel}</div>
                <div className="mt-4 border-b border-black/60 pb-1">代表者　　　　　　　　　　　　　印</div>
              </div>
            </div>
          </>
        ) : (
          <>
            <h1 className="mb-6 text-center text-2xl font-bold tracking-[.3em]">発注書</h1>
            <div className="mb-4 flex justify-between">
              <div className="text-base font-semibold">{order?.supplier || "（発注先）"} 御中</div>
              <div className="text-right">
                <div>{jpDate(todayIso())}</div>
                <div>{co.companyName}</div>
                <div>TEL {co.tel} ／ FAX {co.fax}</div>
              </div>
            </div>
            <div className="mb-2">現場：{b.case.title}（{b.property.address}）</div>
            <div className="mb-4">納品希望：{jpDate(ct.startDate)} までに</div>
            <table className="w-full border-collapse [&_td]:border [&_td]:border-black/40 [&_td]:px-2 [&_td]:py-1.5 [&_th]:border [&_th]:border-black/40 [&_th]:bg-black/5 [&_th]:px-2 [&_th]:py-1">
              <thead>
                <tr>
                  <th className="text-left">品名</th>
                  <th className="w-24 text-right">数量</th>
                </tr>
              </thead>
              <tbody>
                {(order?.lines ?? []).map((l) => (
                  <tr key={l.paintId}>
                    <td>{l.paintName}</td>
                    <td className="text-right">{l.shortageCans ?? l.orderCans} 缶</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {order?.status !== "承認済" && order?.status !== "発注済" && <p className="mt-6 text-center text-lg font-bold text-red-600">※ 未承認（承認後に発注してください）</p>}
          </>
        )}
      </div>
    </div>
  );
}

/** スマートストックの在庫から「この現場でいくつ使えて、いくつ注文が必要か」 */
function StockAdvicePanel({ ct }: { ct: Contract }) {
  const s = useAppState()!;
  const ss = useSmartStock();
  if (!ss.snap)
    return (
      <p className="mt-2 text-xs text-muted">
        上の「在庫」は手入力です。<a href="/stock" className="text-accent underline">在庫（スマートストック）</a>とつなぐと、ほかの現場で使う予定を差し引いた「使える在庫」を自動で出します。
      </p>
    );
  const links = s.settings.stockLinks;
  const { needs, allocations } = allocate({ items: ss.snap.items, links, contracts: s.contracts, estimates: s.estimates, cases: s.cases, paints: s.paints });
  const mine = needs.some((n) => n.caseId === ct.caseId) ? needs : [...needs, ...needsOf(ct, s.estimates.find((e) => e.id === ct.estimateId), s.paints)];
  const adv = adviceForCase(ct.caseId, mine, ss.snap.items, links, allocations);
  const caseName = (id: string) => {
    const c = s.cases.find((x) => x.id === id);
    return `${s.customers.find((x) => x.id === c?.customerId)?.name ?? c?.title ?? ""}様邸`;
  };
  if (!adv.length) return null;
  return (
    <div className="mt-3 rounded-xl border border-info/30 bg-info/5 p-3">
      <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-info">
        ▦ スマートストックの在庫から
        <span className="text-xs font-normal text-muted">{jpDate(ss.snap.fetchedAt)} 時点</span>
      </div>
      <ul className="space-y-1.5 text-sm">
        {adv.map((a, i) => (
          <li key={i} className={cx("rounded-lg px-2 py-1", a.toOrder > 0 || !a.linked ? "bg-warn/10" : "bg-ok/10")}>
            {adviceText(a, caseName)}
          </li>
        ))}
      </ul>
      {ct.colors.some((c) => !c.color.trim()) && <p className="mt-1 text-xs text-muted">※色が未記入の部位は、色の合う在庫を探せません。上の「色」を入れてください。</p>}
    </div>
  );
}

/** 下書きの契約に、ANDONの契約日・着工日・完工日を自動で入れる（空いている所だけ。契約日は手で直していなければ） */
function AndonDateFill({ ct }: { ct: Contract }) {
  const s = useAppState()!;
  const ax = andonDates(s.andonTracks.find((t) => t.caseId === ct.caseId));
  const end = ax.endDate ?? (ax.endMonth ? monthEnd(ax.endMonth) : undefined);
  const need = (ax.contractDate && !ct.contractDateSet && ct.contractDate !== ax.contractDate) || (ax.startDate && !ct.startDate) || (end && !ct.endDate);
  useEffect(() => {
    if (!need) return;
    patchContract(
      ct.id,
      (c) => {
        if (ax.contractDate && !c.contractDateSet) c.contractDate = ax.contractDate;
        if (ax.startDate && !c.startDate) c.startDate = ax.startDate;
        if (end && !c.endDate) c.endDate = end;
      },
      "ANDONの契約日・工期を自動で入力",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [need]);
  if (!ax.from.length) return null;
  return <div className="mb-3 rounded-xl bg-info/10 px-3 py-2 text-sm text-info">🏮 ANDONの内容（{ax.from.join("・")}）から入れています。確かめて、違っていたら直してください。</div>;
}
