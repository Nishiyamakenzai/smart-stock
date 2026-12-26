"use client";
import { PdfSaveButton } from "@/components/docs/PdfSave";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useCaseBundle, useMe } from "@/lib/store/selectors";
import { duplicateEstimate, patchEstimate, reviseEstimate } from "@/lib/store/actions";
import { computePlanTotals, loanMonthly, materialRequirement, pct, yen, type PlanTotals } from "@/lib/domain/estimate-calc";
import { suggestFromFindings, suggestionLine, buildPlan, DEFAULT_SCOPE } from "@/lib/domain/estimate-builder";
import { PART_MAP } from "@/lib/domain/diagnosis";
import type { Estimate, EstimatePlan, Discount, Quantities } from "@/lib/domain/types";
import { WORK_CATEGORIES } from "@/lib/domain/types";
import { Badge, Button, Callout, Card, Field, Input, Modal, NumberInput, Select, Tabs, cx } from "@/components/ui";
import { LinesTable } from "@/components/estimate/LinesTable";
import { CostCard } from "@/components/estimate/CostCard";
import { ContractPriceCard } from "@/components/estimate/ContractPriceCard";
import { VendorSeed } from "@/components/orders/VendorSeed";
import { setAdditionState } from "@/lib/store/actions-additions";
import { additionFigures } from "@/lib/domain/additions";
import { ADDITION_STATES, type AdditionState } from "@/lib/domain/types";
import Link from "next/link";
import { EstimateDocument } from "@/components/estimate/EstimateDocument";
import { jpDateTime } from "@/lib/util/id";
import { genericCsvAdapter } from "@/lib/integrations/adapters";
import { marginTargetOf, type MarginTarget } from "@/lib/domain/margin";
import { useSoraHandler, lineEditProposals } from "@/lib/sora/page-handlers";
import { areasFrom, parseLineEdit } from "@/lib/domain/line-voice";

export default function EstimateEditor() {
  const { id, eid } = useParams<{ id: string; eid: string }>();
  const router = useRouter();
  const s = useAppState()!;
  const b = useCaseBundle(id)!;
  const { me, can } = useMe();
  const est = s.estimates.find((e) => e.id === eid);
  const [tab, setTab] = useState<string>("plan-0");
  const [view, setView] = useState<"edit" | "print">("edit");
  const [bulk, setBulk] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [ackMargin, setAckMargin] = useState(false);
  const showCost = can("estimate.viewProfit");

  const totals = useMemo(() => (est ? est.plans.map((p) => computePlanTotals(p, s.settings)) : []), [est, s.settings]);
  // ソラ：開いているプランの明細の数量・単価を声で直す（下書き・差戻しのときだけ）
  useSoraHandler((text) => {
    if (!est || !tab.startsWith("plan-")) return null;
    const pi = Number(tab.slice(5));
    const p = est.plans[pi];
    if (!p) return null;
    const lines = p.lines.map((l) => ({ key: l.id, name: l.name, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice, group: p.name }));
    const r = parseLineEdit(text, lines, areasFrom(b.property.quantities, p.lines));
    const isLocked = est.addition ? est.addition.state === "承認済み" : est.status !== "下書き" && est.status !== "差戻し";
    if (r?.edits.length && isLocked) return { proposals: [], notes: [`この見積は「${est.status}」のため明細は直せません。直すときは「修正版をつくる」で新しい版にしてから話してください。`] };
    return lineEditProposals(r, "見積", (e) =>
      patchEstimate(
        est.id,
        (x) => {
          const l = x.plans[pi]?.lines.find((y) => y.id === e.key);
          if (!l) return;
          if (e.field === "qty") l.qty = e.to;
          else l.unitPrice = e.to;
        },
        { action: `ソラ：${e.name}の${e.field === "qty" ? "数量" : "単価"}を${e.to}に`, detail: e.reason },
      ),
    );
  });
  if (!est) return <div>見積が見つかりません</div>;

  // 追加見積は「承認済み」になるまで直せる（直した金額は承認済みのとき契約にも反映）
  const locked = est.addition ? est.addition.state === "承認済み" : est.status !== "下書き" && est.status !== "差戻し";
  const planIdx = tab.startsWith("plan-") ? Number(tab.slice(5)) : -1;
  const plan = planIdx >= 0 ? est.plans[planIdx] : undefined;
  const t = plan ? totals[planIdx] : undefined;
  const versions = s.estimates.filter((e) => e.number === est.number).sort((a, c) => c.revision - a.revision);

  const editPlan = (fn: (p: EstimatePlan) => void, audit?: string) =>
    patchEstimate(
      est.id,
      (e) => {
        const p = e.plans[planIdx];
        if (p) fn(p);
      },
      audit ? { action: audit } : undefined,
    );

  const anyUnresolved = totals.some((x) => x.unresolved.length > 0);
  const anyUnconfirmed = totals.some((x) => x.unconfirmed.length > 0);
  const targets = est.plans.map((p) => marginTargetOf(p, est.workType, b.case, s.settings));
  const lowMargin = totals.some((x, i) => x.margin !== null && (x.margin < s.settings.marginBlockBelow || x.margin < targets[i].target));
  const canSubmit = !anyUnresolved && !anyUnconfirmed;

  // 診断連携の提案
  const findings = b.findings;
  const suggestions = plan ? suggestFromFindings(plan, findings, s.workItems) : [];

  const addPlan = (templateId: string) => {
    const tpl = s.plans.find((p) => p.id === templateId);
    if (!tpl) return;
    const q: Quantities = b.property.quantities;
    const np = buildPlan(tpl, q, { workItems: s.workItems, paints: s.paints, plans: s.plans, settings: s.settings }, DEFAULT_SCOPE);
    patchEstimate(est.id, (e) => void e.plans.push(np), { action: `プランを追加：${tpl.name}` });
    setTab(`plan-${est.plans.length}`);
  };

  if (view === "print")
    return (
      <div>
        <div className="no-print mb-4 flex items-center gap-2">
          <Button onClick={() => setView("edit")}>‹ 編集に戻る</Button>
          <Button variant="primary" onClick={() => window.print()}>
            印刷
          </Button>
<PdfSaveButton name="見積書" />
          {(!canSubmit || est.status === "下書き") && <Badge tone="warn">承認前の見積です</Badge>}
        </div>
        <div className="overflow-x-auto rounded-2xl bg-neutral-200 py-6 dark:bg-neutral-800 print:overflow-visible print:bg-white print:p-0">
          <EstimateDocument est={est} company={s.company} settings={s.settings} customerName={b.customer.name} address={b.property.address} paints={s.paints} staffName={b.sales?.name} />
        </div>
      </div>
    );

  return (
    <div>
      {/* ヘッダー */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold">{est.number}</h1>
            <Select value={est.id} onChange={(e) => router.push(`/cases/${id}/estimates/${e.target.value}`)} className="h-9 w-auto text-sm">
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  第{v.revision}版（{v.status}）
                </option>
              ))}
            </Select>
            <Badge tone={est.status === "承認済" ? "ok" : est.status === "承認待ち" ? "warn" : est.status === "差戻し" ? "danger" : est.status === "提出済" ? "accent" : "neutral"}>{est.status}</Badge>
            <Badge>{est.workType}</Badge>
          </div>
          <div className="mt-1 text-xs text-muted">
            作成 {jpDateTime(est.createdAt)}・更新 {jpDateTime(est.updatedAt)}
            {est.approvedAt && `・承認 ${s.users.find((u) => u.id === est.approvedBy)?.name} ${jpDateTime(est.approvedAt)}`}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setView("print")}>プレビュー・PDF</Button>
          <Button
            onClick={async () => {
              const r = await genericCsvAdapter.export!({ customer: b.customer, property: b.property, estimate: est }, s.settings);
              if ("content" in r) {
                const a = document.createElement("a");
                a.href = URL.createObjectURL(new Blob([r.content], { type: r.mimeType }));
                a.download = r.fileName;
                a.click();
              }
            }}
          >
            CSV出力
          </Button>
          <Button onClick={() => router.push(`/cases/${id}/estimates/${reviseEstimate(est.id)}`)}>新しい版を作成</Button>
          <Button onClick={() => router.push(`/cases/${id}/estimates/${duplicateEstimate(est.id)}`)}>複製</Button>
        </div>
      </div>

      {est.addition ? (
        <AdditionPanel est={est} caseId={id} />
      ) : (
        <>
      <Card className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 text-sm">
            {est.status === "下書き" || est.status === "差戻し" ? (
              <>
                {est.status === "差戻し" && <div className="text-danger">差戻し理由：{est.rejectReason}</div>}
                {canSubmit ? <div>すべての明細が確認済みです。承認依頼できます。</div> : <div className="text-warn">承認依頼の前に、未確定（{totals.reduce((a, x) => a + x.unresolved.length, 0)}件）・未確認（{totals.reduce((a, x) => a + x.unconfirmed.length, 0)}件）の明細を確定してください。</div>}
              </>
            ) : est.status === "承認待ち" ? (
              <div>承認待ちです。編集するには差戻しするか、新しい版を作成してください。</div>
            ) : (
              <div>承認済みの見積は変更できません。修正は「新しい版を作成」から行います。</div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(est.status === "下書き" || est.status === "差戻し") && (
              <>
                {!locked && anyUnconfirmed && (
                  <Button onClick={() => patchEstimate(est.id, (e) => e.plans.forEach((p) => p.lines.forEach((l) => l.qty !== null && l.unitPrice !== null && (l.confirmed = true))), { action: "数量・単価が入っている明細を一括で確認済にした" })}>
                    ✓ 数量・単価入力済の行を確認済にする
                  </Button>
                )}
                <Button variant="primary" disabled={!canSubmit} onClick={() => patchEstimate(est.id, (e) => ((e.status = "承認待ち"), (e.submittedAt = new Date().toISOString())), { action: "見積の承認依頼" })}>
                  承認依頼
                </Button>
              </>
            )}
            {est.status === "承認待ち" &&
              (can("estimate.approve") ? (
                <>
                  {lowMargin && (
                    <label className="flex items-center gap-1 text-sm text-danger">
                      <input type="checkbox" checked={ackMargin} onChange={(e) => setAckMargin(e.target.checked)} className="h-5 w-5" />
                      粗利が目標（{targets.map((x) => pct(x.target, 0)).filter((v, i, a) => a.indexOf(v) === i).join("・")}）未満なのを確認した
                    </label>
                  )}
                  <Input value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="差戻し理由" className="h-10 w-44" />
                  <Button onClick={() => patchEstimate(est.id, (e) => ((e.status = "差戻し"), (e.rejectReason = rejectReason || "（理由未記入）")), { action: "見積を差戻し", detail: rejectReason })}>差戻し</Button>
                  <Button variant="primary" disabled={lowMargin && !ackMargin} onClick={() => patchEstimate(est.id, (e) => ((e.status = "承認済"), (e.approvedBy = me?.id), (e.approvedAt = new Date().toISOString())), { action: "見積を承認", detail: lowMargin ? "低粗利を確認のうえ承認" : undefined })}>
                    承認
                  </Button>
                </>
              ) : (
                <span className="text-sm text-muted">承認権限がありません</span>
              ))}
            {est.status === "承認済" && (
              <Button variant="primary" onClick={() => patchEstimate(est.id, (e) => ((e.status = "提出済"), (e.submittedAt = new Date().toISOString())), { action: "見積をお客様に提出" })}>
                お客様に提出済にする
              </Button>
            )}
          </div>
        </div>
        {est.instruction && (
          <div className="mt-3 rounded-xl bg-surface-2 px-3 py-2 text-sm">
            <span className="text-xs text-muted">見積指示：</span>
            {est.instruction}
          </div>
        )}
        {est.parseNotes.length > 0 && <div className="mt-2 text-xs text-muted">{est.parseNotes.join(" ／ ")}</div>}
      </Card>

        </>
      )}

      {/* 基本情報 */}
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="件名" className="sm:col-span-2">
            <Input value={est.title} disabled={locked} onChange={(e) => patchEstimate(est.id, (x) => void (x.title = e.target.value))} />
          </Field>
          <Field label="見積作成日">
            <Input type="date" value={est.issueDate} disabled={locked} onChange={(e) => patchEstimate(est.id, (x) => void (x.issueDate = e.target.value))} />
          </Field>
          <Field label="有効期限">
            <Input type="date" value={est.validUntil} disabled={locked} onChange={(e) => patchEstimate(est.id, (x) => void (x.validUntil = e.target.value))} />
          </Field>
        </div>
      </Card>

      {/* プランタブ */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            ...est.plans.map((p, i) => ({
              value: `plan-${i}`,
              label: (
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
                  {p.name}
                  {totals[i].unresolved.length + totals[i].unconfirmed.length > 0 && <span className="h-1.5 w-1.5 rounded-full bg-warn" />}
                </span>
              ),
            })),
            { value: "compare", label: "⇆ プラン比較" },
            { value: "materials", label: "必要材料（発注準備）" },
          ]}
        />
        {!locked && (
          <Select value="" onChange={(e) => addPlan(e.target.value)} className="h-10 w-44 text-sm">
            <option value="">＋ プランを追加</option>
            {s.plans
              .filter((p) => p.active)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </Select>
        )}
      </div>

      {plan && t && (
        <div className="grid gap-4 2xl:grid-cols-[1fr_21rem]">
          <div className="space-y-4">
            {suggestions.length > 0 && (
              <Card title={<span className="text-ai">診断結果からの補修項目の提案</span>} action={<span className="text-xs text-muted">提案は確定項目ではありません</span>}>
                <ul className="space-y-1.5">
                  {suggestions.map((sg) => {
                    const linked = sg.existingLineId && plan.lines.find((l) => l.id === sg.existingLineId)?.findingIds?.includes(sg.finding.id);
                    return (
                      <li key={`${sg.finding.id}-${sg.workItem.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-ai/5 px-3 py-2 text-sm">
                        <span>
                          <Badge tone="ai">所見</Badge> {PART_MAP[sg.finding.part].label}「{sg.finding.type}」（評価{sg.finding.severity}） → <b>{sg.workItem.name}</b>
                        </span>
                        {sg.alreadyIncluded ? (
                          linked ? (
                            <Badge tone="ok">見積に反映済・紐付け済</Badge>
                          ) : (
                            <Button size="sm" disabled={locked} onClick={() => editPlan((p) => { const l = p.lines.find((x) => x.id === sg.existingLineId)!; l.findingIds = [...(l.findingIds ?? []), sg.finding.id]; }, "所見と見積明細を紐付け")}>
                              既存の明細と紐付け
                            </Button>
                          )
                        ) : (
                          <Button size="sm" variant="ai" disabled={locked} onClick={() => editPlan((p) => {
                            const line = suggestionLine(sg, b.property.quantities);
                            const lastIdx = p.lines.map((x) => x.category).lastIndexOf(line.category);
                            p.lines.splice(lastIdx >= 0 ? lastIdx + 1 : p.lines.length, 0, line);
                          }, `診断連携で明細を追加：${sg.workItem.name}`)}>
                            ＋ 提案として追加（要確認）
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
            <Card
              title={
                <span className="flex items-center gap-2">
                  {!locked ? <Input value={plan.name} onChange={(e) => editPlan((p) => void (p.name = e.target.value))} className="h-9 w-48 font-semibold" /> : plan.name}
                  <span className="text-xs font-normal text-muted">紫の背景＝未確認、黄色＝未確定</span>
                </span>
              }
              action={
                !locked && (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => setBulk(true)}>
                      一括変更
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (confirm(`「${plan.name}」を削除しますか？`)) {
                          patchEstimate(est.id, (e) => void e.plans.splice(planIdx, 1), { action: `プランを削除：${plan.name}` });
                          setTab("plan-0");
                        }
                      }}
                    >
                      プラン削除
                    </Button>
                  </div>
                )
              }
            >
              <LinesTable plan={plan} settings={s.settings} locked={locked} showCost={showCost} workItems={s.workItems} paints={s.paints} onChange={editPlan} />
            </Card>
          </div>

          <div className="space-y-4 2xl:sticky 2xl:top-20 2xl:self-start">
            <TotalsCard target={targets[planIdx]} t={t} plan={plan} locked={locked} showCost={showCost} onDiscount={(d) => editPlan((p) => void (p.discount = d), "値引きを変更")} />
            {!est.addition && <ContractPriceCard est={est} plan={plan} caseId={id} target={targets[planIdx]?.target} />}
            {showCost && <VendorSeed />}
            {/* 原価は社内だけの数字なので、提出済・取り込んだ見積でも入れられる */}
            {showCost && <CostCard key={plan.id} plan={plan} locked={false} onChange={editPlan} />}
            <Card title="ローン目安">
              <ul className="num space-y-1 text-sm">
                {s.settings.loanMonths.map((m) => (
                  <li key={m} className="flex justify-between">
                    <span>
                      {m}回（年{(s.settings.loanRate * 100).toFixed(3)}%）
                    </span>
                    <span>月々 {yen(loanMonthly(t.total, s.settings.loanRate, m))}円</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="保証">
              {plan.warranty.map((w, i) => (
                <div key={i} className="flex items-center justify-between gap-2 py-1 text-sm">
                  <span>{w.label}</span>
                  {locked ? <span>{w.years}年</span> : <NumberInput value={w.years} onChange={(v) => editPlan((p) => void (p.warranty[i].years = v ?? 0))} className="h-9 w-20" />}
                </div>
              ))}
            </Card>
          </div>
        </div>
      )}

      {tab === "compare" && <Compare est={est} totals={totals} showCost={showCost} />}
      {tab === "materials" && <Materials est={est} />}

      {bulk && plan && <BulkModal plan={plan} onClose={() => setBulk(false)} onApply={(fn, a) => editPlan(fn, a)} />}
    </div>
  );
}

function TotalsCard({ t, plan, locked, showCost, onDiscount, target }: { t: PlanTotals; plan: EstimatePlan; locked: boolean; showCost: boolean; onDiscount: (d: Discount) => void; target?: MarginTarget }) {
  const d = plan.discount;
  return (
    <Card title="工事金額（プログラム計算）">
      <dl className="num space-y-1.5 text-sm">
        {t.categories.map((c) => (
          <div key={c.category} className="flex justify-between text-muted">
            <dt>{c.category}</dt>
            <dd>{yen(c.amount)}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-line pt-1.5">
          <dt>工事金額</dt>
          <dd>{yen(t.gross)}</dd>
        </div>
        <div className="flex items-center justify-between">
          <dt>値引き</dt>
          <dd className="text-danger">▲{yen(t.discount)}</dd>
        </div>
        {!locked && (
          <div className="flex gap-1">
            <Select value={d.mode} onChange={(e) => onDiscount({ ...d, mode: e.target.value as Discount["mode"] })} className="h-9 text-xs">
              <option value="none">値引きなし</option>
              <option value="roundDown">端数値引き</option>
              <option value="amount">金額指定</option>
            </Select>
            {d.mode === "roundDown" && (
              <Select value={d.unit} onChange={(e) => onDiscount({ ...d, unit: Number(e.target.value) })} className="h-9 text-xs">
                {[1000, 10000, 100000].map((u) => (
                  <option key={u} value={u}>
                    {yen(u)}円未満
                  </option>
                ))}
              </Select>
            )}
            {d.mode === "amount" && <NumberInput value={d.amount} onChange={(v) => onDiscount({ ...d, amount: v ?? 0 })} className="h-9 text-xs" />}
          </div>
        )}
        <div className="flex justify-between">
          <dt>工事金額（税抜）</dt>
          <dd className="font-semibold">{yen(t.net)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>消費税</dt>
          <dd>{yen(t.tax)}</dd>
        </div>
        <div className="flex items-baseline justify-between border-t border-line pt-2">
          <dt className="font-semibold">工事金額（税込）</dt>
          <dd className="text-2xl font-bold">¥{yen(t.total)}</dd>
        </div>
      </dl>
      {showCost && (
        <div className="mt-3 rounded-xl border border-warn/30 bg-warn/5 p-3 text-sm">
          <div className="mb-1 text-xs font-semibold text-warn">社内情報（お客様に表示しない）</div>
          <div className="num flex justify-between">
            <span>想定原価</span>
            <span>{yen(t.cost)}</span>
          </div>
          <div className="num flex justify-between">
            <span>想定粗利益</span>
            <span>{yen(t.profit)}</span>
          </div>
          <div className="num flex justify-between font-semibold">
            <span>粗利益率</span>
            <span className={cx(t.margin !== null && t.margin < (target?.target ?? 0.2) && "text-danger")}>{t.margin === null ? "—" : pct(t.margin)}</span>
          </div>
          {target && (
            <div className="num flex justify-between text-xs">
              <span>{target.label}</span>
              <span className={cx(t.margin !== null && t.margin < target.target ? "font-bold text-danger" : "text-ok")}>
                {t.margin === null ? "" : t.margin < target.target ? `🚩 あと${yen(Math.ceil(target.target * t.net - t.profit))}円の粗利不足` : "✓ 目標クリア"}
              </span>
            </div>
          )}
        </div>
      )}
      {t.warnings.length > 0 && (
        <ul className="mt-3 space-y-1">
          {t.warnings
            .filter((w) => showCost || !w.includes("粗利") && !w.includes("原価"))
            .map((w) => (
              <li key={w} className="rounded-lg bg-warn/10 px-2 py-1 text-xs text-warn">
                ⚠ {w}
              </li>
            ))}
        </ul>
      )}
    </Card>
  );
}

function Compare({ est, totals, showCost }: { est: Estimate; totals: PlanTotals[]; showCost: boolean }) {
  const s = useAppState()!;
  const maxTotal = Math.max(...totals.map((t) => t.total), 1);
  return (
    <Card title="プラン比較">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="text-left">
              <th className="py-2 text-xs text-muted" />
              {est.plans.map((p) => (
                <th key={p.id} className="py-2">
                  <span className="mr-1.5 inline-block h-3 w-3 rounded-sm" style={{ background: p.color }} />
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="num divide-y divide-line">
            <tr>
              <td className="py-2 text-muted">税込金額</td>
              {totals.map((t, i) => (
                <td key={i} className="py-2">
                  <div className="text-lg font-bold">¥{yen(t.total)}</div>
                  <div className="mt-1 h-1.5 rounded-full bg-line">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${(t.total / maxTotal) * 100}%` }} />
                  </div>
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2 text-muted">税抜金額</td>
              {totals.map((t, i) => (
                <td key={i}>{yen(t.net)}</td>
              ))}
            </tr>
            <tr>
              <td className="py-2 text-muted">使用塗料</td>
              {est.plans.map((p) => (
                <td key={p.id} className="py-2 text-xs">
                  {p.lines
                    .filter((l) => l.paintId)
                    .map((l) => (
                      <div key={l.id}>{l.name}</div>
                    ))}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2 text-muted">期待耐用年数</td>
              {est.plans.map((p) => (
                <td key={p.id}>{s.plans.find((x) => x.id === p.templateId)?.durabilityText ?? "—"}</td>
              ))}
            </tr>
            <tr>
              <td className="py-2 text-muted">1年あたり（目安）</td>
              {est.plans.map((p, i) => {
                const dur = s.plans.find((x) => x.id === p.templateId)?.durabilityText.match(/(\d+)年〜(\d+)年/);
                const mid = dur ? (Number(dur[1]) + Number(dur[2])) / 2 : null;
                return <td key={p.id}>{mid ? `約${(totals[i].total / mid / 10000).toFixed(1)}万円` : "—"}</td>;
              })}
            </tr>
            <tr>
              <td className="py-2 text-muted">保証</td>
              {est.plans.map((p) => (
                <td key={p.id} className="text-xs">
                  {p.warranty.map((w) => `${w.label.replace("工事", "")}${w.years}年`).join("・")}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2 text-muted">ローン60回</td>
              {totals.map((t, i) => (
                <td key={i}>月々 {yen(loanMonthly(t.total, s.settings.loanRate, 60))}円</td>
              ))}
            </tr>
            {showCost && (
              <tr className="text-warn">
                <td className="py-2">粗利益率（社内）</td>
                {totals.map((t, i) => (
                  <td key={i}>
                    {t.margin === null ? "—" : pct(t.margin)}（{yen(t.profit)}）
                  </td>
                ))}
              </tr>
            )}
            <tr>
              <td className="py-2 text-muted">未確定・未確認</td>
              {totals.map((t, i) => (
                <td key={i}>{t.unresolved.length + t.unconfirmed.length ? <Badge tone="warn">{t.unresolved.length}件 / {t.unconfirmed.length}件</Badge> : <Badge tone="ok">なし</Badge>}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Materials({ est }: { est: Estimate }) {
  const s = useAppState()!;
  return (
    <Card title="必要材料の算出（将来の自動発注の準備）">
      <Callout tone="info">
        契約後は「契約プラン → 必要材料 → スマートストック在庫照合 → 不足分の発注書案 → 担当者承認 → 発注確定」の流れになります。第1期では必要缶数の計算までを行い、発注は行いません。
      </Callout>
      {est.plans.map((p) => {
        const reqs = p.lines
          .filter((l) => l.paintId && l.qty !== null)
          .map((l) => {
            const paint = s.paints.find((x) => x.id === l.paintId);
            if (!paint) return null;
            const area = (l.qty! * paint.canKg) / paint.coverageMin;
            return { line: l, req: materialRequirement(paint, Math.round(area * 100) / 100), paint };
          })
          .filter((x): x is NonNullable<typeof x> => !!x);
        return (
          <div key={p.id} className="mt-4">
            <div className="mb-1 font-semibold">{p.name}</div>
            <table className="num w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-1">塗料</th>
                  <th>荷姿</th>
                  <th>塗布量</th>
                  <th>理論缶数</th>
                  <th>ロス率</th>
                  <th>発注缶数</th>
                  <th>在庫（スマートストック）</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {reqs.map(({ line, req, paint }) => (
                  <tr key={line.id}>
                    <td className="py-1.5">{paint.name}</td>
                    <td>{paint.canKg}kg</td>
                    <td>{paint.coverageMin}kg/㎡</td>
                    <td>{req.theoreticalCans}</td>
                    <td>{pct(req.lossRate, 0)}</td>
                    <td className="font-semibold">{req.orderCans}缶</td>
                    <td className="text-xs text-muted">連携後に表示</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </Card>
  );
}

function BulkModal({ plan, onClose, onApply }: { plan: EstimatePlan; onClose: () => void; onApply: (fn: (p: EstimatePlan) => void, audit: string) => void }) {
  const [target, setTarget] = useState<string>("all");
  const [kind, setKind] = useState<"pricePct" | "qtySet" | "qtyPct">("pricePct");
  const [val, setVal] = useState<number | null>(null);
  const cats = WORK_CATEGORIES.filter((c) => plan.lines.some((l) => l.category === c));
  const units = [...new Set(plan.lines.map((l) => l.unit))];
  const match = (l: EstimatePlan["lines"][number]) => target === "all" || l.category === target || `unit:${l.unit}` === target;
  const n = plan.lines.filter(match).length;
  const apply = () => {
    if (val === null) return;
    onApply(
      (p) =>
        p.lines.filter(match).forEach((l) => {
          if (kind === "pricePct" && l.unitPrice !== null) l.unitPrice = Math.round(l.unitPrice * (1 + val / 100));
          if (kind === "qtyPct" && l.qty !== null) l.qty = Math.round(l.qty * (1 + val / 100) * 100) / 100;
          if (kind === "qtySet") l.qty = val;
          l.confirmed = true;
        }),
      `一括変更（${kind} ${val}）対象${n}行`,
    );
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="数量・単価の一括変更"
      footer={
        <>
          <Button onClick={onClose}>キャンセル</Button>
          <Button variant="primary" disabled={val === null || !n} onClick={apply}>
            {n}行に適用
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="対象">
          <Select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="all">すべての明細</option>
            {cats.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
            {units.map((u) => (
              <option key={u} value={`unit:${u}`}>
                単位が「{u}」の明細
              </option>
            ))}
          </Select>
        </Field>
        <Field label="変更内容">
          <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="pricePct">単価を％で増減</option>
            <option value="qtyPct">数量を％で増減</option>
            <option value="qtySet">数量を指定値にする</option>
          </Select>
        </Field>
        <Field label={kind === "qtySet" ? "数量" : "増減率（％、マイナスで減額）"}>
          <NumberInput value={val} onChange={setVal} placeholder={kind === "qtySet" ? "例 150" : "例 5 / -3"} />
        </Field>
        <p className="text-xs text-muted">変更した行は「確認済」になります。変更内容は監査ログに記録されます。</p>
      </div>
    </Modal>
  );
}


/** 追加見積の状態（作成中・提出済み・承認済み・見送り） */
function AdditionPanel({ est, caseId }: { est: Estimate; caseId: string }) {
  const s = useAppState()!;
  const { can } = useMe();
  const [err, setErr] = useState("");
  const a = est.addition!;
  const f = additionFigures(est, s.settings);
  const by = s.users.find((u) => u.id === a.stateBy)?.name;
  return (
    <Card className="mb-4" title={`追加見積${a.no}（契約後の追加工事）`}>
      <p className="text-sm text-muted">
        金額 <b className="num text-fg">¥{f.total.toLocaleString("ja-JP")}</b>（税込）。「承認（契約）済み」にしたものだけが、契約金額（売上）・請求・経営管理・ANDONに加算されます。
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {ADDITION_STATES.map((x) => (
          <button
            key={x}
            disabled={x === "承認済み" && !can("estimate.approve")}
            onClick={() => {
              setErr("");
              try {
                setAdditionState(est.id, x as AdditionState);
              } catch (e) {
                setErr(e instanceof Error ? e.message : String(e));
              }
            }}
            className={cx("h-10 rounded-xl border px-3 text-sm disabled:opacity-40", a.state === x ? "border-accent bg-accent text-accent-fg" : "border-line")}
          >
            {x === "承認済み" ? "承認（契約）済み" : x}
          </button>
        ))}
      </div>
      {a.stateAt && <p className="mt-2 text-xs text-muted">「{a.state}」{by ? `：${by}` : ""} {jpDateTime(a.stateAt)}</p>}
      {!can("estimate.approve") && <p className="mt-1 text-xs text-muted">承認（契約）済みにできるのは、見積の承認ができる人です。</p>}
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
      <Link href={`/cases/${caseId}`} className="mt-2 inline-block text-sm text-accent">
        案件の契約金額の内訳を見る →
      </Link>
    </Card>
  );
}
