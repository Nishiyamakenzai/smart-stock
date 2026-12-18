"use client";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { addPaint, addWorkItem, patchPaint, patchPlanTemplate, patchSettings, patchWorkItem } from "@/lib/store/actions";
import { WORK_CATEGORIES, QTY_DEFS, type Paint, type QtyKey, type RoundingMode, type Unit, type WorkCategory, type WorkItem } from "@/lib/domain/types";
import { pct, yen } from "@/lib/domain/estimate-calc";
import { Badge, Button, Callout, Card, Field, Input, NumberInput, PageHeader, Select, Tabs, Textarea, Toggle } from "@/components/ui";
import { jpDateTime, uid } from "@/lib/util/id";
import { MARGIN_GROUPS, MARGIN_GROUP_HINT, marginRulesOf } from "@/lib/domain/margin";

type Tab = "items" | "paints" | "plans" | "settings" | "history";

export default function MastersPage() {
  const s = useAppState()!;
  const { can } = useMe();
  const editable = can("masters.edit");
  const showCost = can("estimate.viewProfit");
  const [tab, setTab] = useState<Tab>("items");
  const [cat, setCat] = useState<WorkCategory | "all">("all");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const guard = (fn: () => void) => {
    try {
      setErr(null);
      fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="見積マスター" subtitle="工事項目・塗料・プラン・計算設定。単価の変更は管理者のみ可能で、変更履歴が残ります。" />
      {!editable && (
        <div className="mb-4">
          <Callout tone="info" title="閲覧のみ">
            単価マスターを変更できるのは管理者のみです（左下のユーザー切替で「代表（管理者）」を選ぶと編集できます）。
          </Callout>
        </div>
      )}
      {err && <p className="mb-3 text-sm text-danger">{err}</p>}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: "items", label: `工事項目（${s.workItems.length}）` },
            { value: "paints", label: `塗料（${s.paints.length}）` },
            { value: "plans", label: "プラン" },
            { value: "settings", label: "計算設定" },
            { value: "history", label: `単価変更履歴（${s.priceHistory.length}）` },
          ]}
        />
        {editable && tab !== "history" && <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="変更理由（履歴に記録）" className="h-10 max-w-xs" />}
      </div>

      {tab === "items" && (
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Select value={cat} onChange={(e) => setCat(e.target.value as WorkCategory | "all")} className="h-10 w-48">
              <option value="all">すべての工事区分</option>
              {WORK_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
            {editable && (
              <Button
                onClick={() =>
                  guard(() =>
                    addWorkItem({ id: uid("wi"), code: `X-${Date.now().toString(36).toUpperCase()}`, category: cat === "all" ? "外壁工事" : cat, name: "新しい工事項目", spec: [], unit: "式", unitPrice: 0, cost: { material: 0, labor: 0, subcontract: 0 }, active: true }),
                  )
                }
              >
                ＋ 工事項目を追加
              </Button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[60rem] text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-2">コード</th>
                  <th>区分</th>
                  <th>名称</th>
                  <th>備考（見積書に表示）</th>
                  <th>単位</th>
                  <th className="text-right">標準単価</th>
                  {showCost && <th className="text-right text-warn">材料/労務/外注 原価</th>}
                  <th>数量連携</th>
                  <th>有効</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {s.workItems
                  .filter((w) => cat === "all" || w.category === cat)
                  .map((w) => (
                    <WorkItemRow key={w.id} w={w} editable={editable} showCost={showCost} onPatch={(p) => guard(() => patchWorkItem(w.id, p, reason || undefined))} />
                  ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "paints" && (
        <Card>
          {editable && (
            <Button
              className="mb-3"
              onClick={() =>
                guard(() => addPaint({ id: uid("pt"), maker: "", name: "新しい塗料", role: "上塗", target: "外壁", resin: "", description: "", coats: 2, canKg: 15, coverageMin: 0.25, coverageMax: 0.35, pricePerCan: 0, costPerCan: 0, lossRate: 0.05, active: true }))
              }
            >
              ＋ 塗料を追加
            </Button>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[64rem] text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-2">塗料名</th>
                  <th>区分</th>
                  <th>対象</th>
                  <th>荷姿kg</th>
                  <th>塗布量(最低〜最高)</th>
                  <th className="text-right">販売単価/缶</th>
                  {showCost && <th className="text-right text-warn">原価/缶</th>}
                  <th>ロス率</th>
                  <th>有効</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {s.paints.map((p) => (
                  <PaintRow key={p.id} p={p} editable={editable} showCost={showCost} onPatch={(x) => guard(() => patchPaint(p.id, x, reason || undefined))} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-muted">缶数 = 塗装面積 × 基準塗布量（最低） ÷ 荷姿。発注缶数はロス率を加えて切り上げます。</p>
        </Card>
      )}

      {tab === "plans" && (
        <div className="grid gap-4 md:grid-cols-2">
          {s.plans.map((p) => (
            <Card key={p.id} title={<span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: p.color }} />{p.name}</span>} action={<Toggle checked={p.active} onChange={(v) => editable && guard(() => patchPlanTemplate(p.id, { active: v }))} label="使用" />}>
              <div className="space-y-2 text-sm">
                <Field label="説明">
                  <Textarea value={p.description} disabled={!editable} onChange={(e) => guard(() => patchPlanTemplate(p.id, { description: e.target.value }))} className="min-h-16" />
                </Field>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="耐用年数（表示）">
                    <Input value={p.durabilityText} disabled={!editable} onChange={(e) => guard(() => patchPlanTemplate(p.id, { durabilityText: e.target.value }))} />
                  </Field>
                  <Field label="外壁保証(年)">
                    <NumberInput value={p.warrantyWallYears} disabled={!editable} onChange={(v) => guard(() => patchPlanTemplate(p.id, { warrantyWallYears: v ?? 0 }))} />
                  </Field>
                  <Field label="屋根保証(年)">
                    <NumberInput value={p.warrantyRoofYears} disabled={!editable} onChange={(v) => guard(() => patchPlanTemplate(p.id, { warrantyRoofYears: v ?? 0 }))} />
                  </Field>
                </div>
                <div>
                  <span className="text-xs text-muted">外壁：</span>
                  {p.wallPaintIds.map((id) => s.paints.find((x) => x.id === id)?.name).join(" → ")}
                </div>
                <div>
                  <span className="text-xs text-muted">屋根：</span>
                  {p.roofPaintIds.map((id) => s.paints.find((x) => x.id === id)?.name).join(" → ")}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "settings" && (
        <Card title="見積計算設定">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="消費税率（%）">
              <NumberInput value={s.settings.taxRate * 100} disabled={!editable} onChange={(v) => guard(() => patchSettings({ taxRate: (v ?? 0) / 100 }))} />
            </Field>
            <Field label="消費税の端数処理">
              <RoundSelect value={s.settings.taxRounding} disabled={!editable} onChange={(v) => guard(() => patchSettings({ taxRounding: v }))} />
            </Field>
            <Field label="明細金額の端数処理">
              <RoundSelect value={s.settings.lineRounding} disabled={!editable} onChange={(v) => guard(() => patchSettings({ lineRounding: v }))} />
            </Field>
            <Field label="端数値引きの単位（円）">
              <NumberInput value={s.settings.discountUnit} disabled={!editable} onChange={(v) => guard(() => patchSettings({ discountUnit: v ?? 10000 }))} />
            </Field>
            <Field label={`粗利率 警告ライン（現在 ${pct(s.settings.marginWarnBelow, 0)}）`}>
              <NumberInput value={s.settings.marginWarnBelow * 100} disabled={!editable} onChange={(v) => guard(() => patchSettings({ marginWarnBelow: (v ?? 0) / 100 }))} />
            </Field>
            <Field label={`粗利率 承認必須ライン（現在 ${pct(s.settings.marginBlockBelow, 0)}）`}>
              <NumberInput value={s.settings.marginBlockBelow * 100} disabled={!editable} onChange={(v) => guard(() => patchSettings({ marginBlockBelow: (v ?? 0) / 100 }))} />
            </Field>
            <Field label="ローン年利（%）">
              <NumberInput value={Math.round(s.settings.loanRate * 100000) / 1000} disabled={!editable} onChange={(v) => guard(() => patchSettings({ loanRate: (v ?? 0) / 100 }))} />
            </Field>
            <Field label="見積有効期間（日）">
              <NumberInput value={s.settings.validDays} disabled={!editable} onChange={(v) => guard(() => patchSettings({ validDays: v ?? 30 }))} />
            </Field>
            <Field label="缶数の小数桁">
              <NumberInput value={s.settings.canDecimals} disabled={!editable} onChange={(v) => guard(() => patchSettings({ canDecimals: v ?? 2 }))} />
            </Field>
          </div>
        </Card>
      )}
      {tab === "settings" && <MarginRulesCard editable={editable} guard={guard} />}

      {tab === "history" && (
        <Card>
          {!s.priceHistory.length && <p className="text-sm text-muted">まだ変更はありません</p>}
          <table className="w-full text-sm">
            <tbody className="divide-y divide-line">
              {s.priceHistory.map((h) => (
                <tr key={h.id}>
                  <td className="py-2 text-xs text-muted">{jpDateTime(h.changedAt)}</td>
                  <td className="py-2">{h.masterName}</td>
                  <td className="py-2 text-xs">{h.field}</td>
                  <td className="py-2 font-mono text-xs">
                    {h.oldValue} → <b>{h.newValue}</b>
                  </td>
                  <td className="py-2 text-xs">{s.users.find((u) => u.id === h.changedBy)?.name}</td>
                  <td className="py-2 text-xs text-muted">{h.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

function RoundSelect({ value, onChange, disabled }: { value: RoundingMode; onChange: (v: RoundingMode) => void; disabled?: boolean }) {
  return (
    <Select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as RoundingMode)}>
      <option value="floor">切り捨て</option>
      <option value="round">四捨五入</option>
      <option value="ceil">切り上げ</option>
    </Select>
  );
}

function WorkItemRow({ w, editable, showCost, onPatch }: { w: WorkItem; editable: boolean; showCost: boolean; onPatch: (p: Partial<WorkItem>) => void }) {
  if (!editable)
    return (
      <tr className={w.active ? "" : "opacity-50"}>
        <td className="py-2 font-mono text-xs">{w.code}</td>
        <td className="text-xs">{w.category}</td>
        <td>{w.name}</td>
        <td className="text-xs text-muted">{w.spec.join(" / ")}</td>
        <td>{w.unit}</td>
        <td className="num text-right">{yen(w.unitPrice)}</td>
        {showCost && <td className="num text-right text-xs text-warn">{yen(w.cost.material)} / {yen(w.cost.labor)} / {yen(w.cost.subcontract)}</td>}
        <td className="text-xs">{w.qtyKey ? QTY_DEFS[w.qtyKey].label : "—"}</td>
        <td>{w.active ? <Badge tone="ok">有効</Badge> : <Badge>無効</Badge>}</td>
      </tr>
    );
  return (
    <tr className={w.active ? "align-top" : "align-top opacity-50"}>
      <td className="py-1.5 pr-1">
        <Input value={w.code} onChange={(e) => onPatch({ code: e.target.value })} className="h-9 w-24 font-mono text-xs" />
      </td>
      <td className="pr-1">
        <Select value={w.category} onChange={(e) => onPatch({ category: e.target.value as WorkCategory })} className="h-9 text-xs">
          {WORK_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
      </td>
      <td className="pr-1">
        <Input value={w.name} onChange={(e) => onPatch({ name: e.target.value })} className="h-9 text-sm" />
      </td>
      <td className="pr-1">
        <textarea value={w.spec.join("\n")} onChange={(e) => onPatch({ spec: e.target.value.split("\n") })} rows={Math.max(1, w.spec.length)} className="w-full rounded-lg border border-line bg-surface-2 p-1 text-xs" />
      </td>
      <td className="pr-1">
        <Select value={w.unit} onChange={(e) => onPatch({ unit: e.target.value as Unit })} className="h-9 w-20 text-xs">
          {["㎡", "m", "式", "基", "缶", "枚", "ヶ所", "本", "個"].map((u) => (
            <option key={u}>{u}</option>
          ))}
        </Select>
      </td>
      <td className="pr-1">
        <NumberInput value={w.unitPrice} onChange={(v) => onPatch({ unitPrice: v ?? 0 })} className="h-9 w-24 text-sm" />
      </td>
      {showCost && (
        <td className="pr-1">
          <div className="flex gap-1">
            {(["material", "labor", "subcontract"] as const).map((k) => (
              <NumberInput key={k} value={w.cost[k]} onChange={(v) => onPatch({ cost: { ...w.cost, [k]: v ?? 0 } })} className="h-9 w-20 text-xs" title={k} />
            ))}
          </div>
        </td>
      )}
      <td className="pr-1">
        <Select value={w.qtyKey ?? ""} onChange={(e) => onPatch({ qtyKey: (e.target.value || undefined) as QtyKey | undefined })} className="h-9 text-xs">
          <option value="">—</option>
          {(Object.keys(QTY_DEFS) as QtyKey[]).map((k) => (
            <option key={k} value={k}>
              {QTY_DEFS[k].label}
            </option>
          ))}
        </Select>
      </td>
      <td>
        <input type="checkbox" checked={w.active} onChange={(e) => onPatch({ active: e.target.checked })} className="h-5 w-5" />
      </td>
    </tr>
  );
}

function PaintRow({ p, editable, showCost, onPatch }: { p: Paint; editable: boolean; showCost: boolean; onPatch: (x: Partial<Paint>) => void }) {
  return (
    <tr className={p.active ? "align-top" : "align-top opacity-50"}>
      <td className="py-1.5 pr-1">
        {editable ? <Input value={p.name} onChange={(e) => onPatch({ name: e.target.value })} className="h-9 text-sm" /> : p.name}
        <div className="mt-0.5 text-xs text-muted">{editable ? <Input value={p.description} onChange={(e) => onPatch({ description: e.target.value })} className="h-8 text-xs" /> : p.description}</div>
      </td>
      <td className="text-xs">{p.role}</td>
      <td className="text-xs">{p.target}</td>
      <td>{editable ? <NumberInput value={p.canKg} onChange={(v) => onPatch({ canKg: v ?? 1 })} className="h-9 w-16 text-xs" /> : p.canKg}</td>
      <td>
        {editable ? (
          <div className="flex items-center gap-1">
            <NumberInput value={p.coverageMin} onChange={(v) => onPatch({ coverageMin: v ?? 0 })} className="h-9 w-16 text-xs" />〜
            <NumberInput value={p.coverageMax} onChange={(v) => onPatch({ coverageMax: v ?? 0 })} className="h-9 w-16 text-xs" />
          </div>
        ) : (
          `${p.coverageMin}〜${p.coverageMax} kg/㎡`
        )}
      </td>
      <td className="num text-right">{editable ? <NumberInput value={p.pricePerCan} onChange={(v) => onPatch({ pricePerCan: v ?? 0 })} className="h-9 w-24 text-sm" /> : yen(p.pricePerCan)}</td>
      {showCost && <td className="num text-right text-warn">{editable ? <NumberInput value={p.costPerCan} onChange={(v) => onPatch({ costPerCan: v ?? 0 })} className="h-9 w-24 text-sm" /> : yen(p.costPerCan)}</td>}
      <td>{editable ? <NumberInput value={p.lossRate * 100} onChange={(v) => onPatch({ lossRate: (v ?? 0) / 100 })} className="h-9 w-16 text-xs" /> : pct(p.lossRate, 0)}</td>
      <td>{editable ? <input type="checkbox" checked={p.active} onChange={(e) => onPatch({ active: e.target.checked })} className="h-5 w-5" /> : p.active ? "有効" : "無効"}</td>
    </tr>
  );
}

/** 工事種別ごとの目標粗利率 */
function MarginRulesCard({ editable, guard }: { editable: boolean; guard: (fn: () => void) => void }) {
  const s = useAppState()!;
  const r = marginRulesOf(s.settings);
  const save = (patch: Partial<typeof r>) => guard(() => patchSettings({ marginRules: { targets: { ...r.targets, ...(patch.targets ?? {}) }, portalCut: patch.portalCut ?? r.portalCut } }));
  return (
    <Card className="mt-4">
      <h3 className="mb-1 font-bold">工事種別ごとの目標粗利率</h3>
      <p className="mb-3 text-xs text-muted">見積の粗利がこの目標を下回ると、見積画面と「承認まとめ」に🚩が付きます。ポータルサイト経由の案件は、さらに下の％だけ目標を下げます。</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {MARGIN_GROUPS.map((g) => (
          <Field key={g} label={`${g}（%）`} hint={MARGIN_GROUP_HINT[g]}>
            <NumberInput value={r.targets[g]} disabled={!editable} onChange={(v) => save({ targets: { ...r.targets, [g]: v ?? 0 } })} />
          </Field>
        ))}
        <Field label="ポータル案件は −（%）" hint="例 8 → 塗装48%なら40%">
          <NumberInput value={r.portalCut} disabled={!editable} onChange={(v) => save({ portalCut: v ?? 0 })} />
        </Field>
      </div>
    </Card>
  );
}
