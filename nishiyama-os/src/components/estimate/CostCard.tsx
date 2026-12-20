"use client";
/**
 * 原価の自動計算（たたき台）と漏れのチェック。
 * 空欄の原価は開いたときに自動で入れ、手で直した原価は触らない。標準値（いえかるて・足場）や外注先はここで変えられる。
 */
import { useEffect, useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { patchSettings } from "@/lib/store/actions";
import { COST_DEFAULTS, suggestLineCost } from "@/lib/domain/cost-auto";
import { defaultVendor, normalizeJa, vendorAlwaysTotal } from "@/lib/domain/suborder";
import { yen } from "@/lib/domain/estimate-calc";
import type { EstimatePlan } from "@/lib/domain/types";
import { Button, Card, Field, NumberInput, Select } from "@/components/ui";

export function CostCard({ plan, locked, onChange }: { plan: EstimatePlan; locked: boolean; onChange: (fn: (p: EstimatePlan) => void, audit?: string) => void }) {
  const s = useAppState()!;
  const { me } = useMe();
  const admin = me?.role === "admin";
  const painters = s.subcontractors.filter((v) => v.active && v.trades.includes("塗装")).sort((a, z) => a.sortOrder - z.sortOrder);
  const [vid, setVid] = useState("");
  const vendor = painters.find((v) => v.id === vid) ?? defaultVendor("塗装", s.subcontractors);
  const defaults = s.settings.costDefaults ?? COST_DEFAULTS;
  const ctx = useMemo(() => ({ paints: s.paints, vendor, defaults }), [s.paints, vendor, defaults]);
  const sugg = useMemo(() => new Map(plan.lines.map((l) => [l.id, suggestLineCost(l, ctx)])), [plan.lines, ctx]);

  const apply = (all: boolean) =>
    onChange(
      (p) => {
        p.costAutoAt ??= new Date().toISOString();
        for (const l of p.lines) {
          const x = sugg.get(l.id);
          if (!x || x.unitCost === null) continue;
          if (!all && l.costUnitPrice !== null && !l.costAuto) continue;
          l.costUnitPrice = x.unitCost;
          l.costAuto = x.source;
        }
      },
      all ? "原価をすべて自動で入れ直した" : "原価を自動で入れた",
    );
  // 開いたとき：原価が空欄で、自動で決められる行があれば入れる（手で直した原価は触らない）
  const fillable = plan.lines.filter((l) => l.costUnitPrice === null && sugg.get(l.id)?.unitCost != null).length;
  // 初めて開いたとき：マスターから入っていた原価も、外注費・AP ONLINE の値に入れ替える（1回だけ）
  const first = !!vendor && !plan.costAutoAt && plan.lines.some((l) => sugg.get(l.id)?.unitCost != null);
  useEffect(() => {
    if (locked) return;
    if (first) apply(true);
    else if (fillable > 0) apply(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, fillable, first, plan.id]);

  const missing = plan.lines.filter((l) => (l.unitPrice ?? 0) > 0 && l.qty !== null && l.costUnitPrice === null);
  const hasOverhead = plan.lines.some((l) => l.category === "諸経費" && /諸経費|管理費/.test(normalizeJa(l.name)));
  const vendorOverhead = vendor ? vendorAlwaysTotal(vendor) : 0;
  const manual = plan.lines.filter((l) => l.costUnitPrice !== null && !l.costAuto && (l.unitPrice ?? 0) > 0).length;

  return (
    <Card title="原価（自動計算・あとで直せます）">
      <div className="space-y-2 text-sm">
        <Field label="施工の原価にする外注先（協力業者の単価表）">
          <Select value={vendor?.id ?? ""} onChange={(e) => setVid(e.target.value)} disabled={!painters.length}>
            {!painters.length && <option value="">協力業者が未登録です</option>}
            {painters.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </Select>
        </Field>
        {admin && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="いえかるて 一式（円）">
              <NumberInput value={defaults.iekarte} onChange={(v) => patchSettings({ costDefaults: { ...defaults, iekarte: v ?? 0 } })} />
            </Field>
            <Field label="足場 ㎡あたり（円）">
              <NumberInput value={defaults.scaffoldPerM2} onChange={(v) => patchSettings({ costDefaults: { ...defaults, scaffoldPerM2: v ?? 0 } })} />
            </Field>
          </div>
        )}
        <p className="text-xs text-muted">塗料は塗料マスターの仕入原価（AP ONLINE参考）で、缶数は半端でも切り上げ（1.6缶→2缶分）。施工は外注先の単価表、足場は階段・シート込み。原価は明細の「原価」欄で1行ずつ直せます（直した行は自動で上書きしません）。</p>
        {!locked && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => apply(false)}>
              空欄・自動の行を入れ直す
            </Button>
            <Button size="sm" variant="ghost" onClick={() => confirm(`手で直した原価（${manual}行）も含めて、すべて自動の値に入れ直しますか？`) && apply(true)}>
              すべて入れ直す
            </Button>
          </div>
        )}
        {missing.length > 0 ? (
          <div className="rounded-xl bg-danger/10 p-2 text-xs">
            <div className="font-semibold text-danger">原価が入っていない行が{missing.length}行あります（粗利が高く見えます）</div>
            <ul className="mt-1 list-disc pl-4">
              {missing.map((l) => (
                <li key={l.id}>
                  {normalizeJa(l.name)}：{sugg.get(l.id)?.source}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="text-xs text-ok">✓ すべての行に原価が入っています</div>
        )}
        {vendorOverhead > 0 && !hasOverhead && (
          <div className="rounded-xl bg-warn/10 p-2 text-xs">
            外注の諸経費（{vendor?.name}：{yen(vendorOverhead)}円）を載せる「諸経費」の行が見積にありません。原価に入っていないので、必要なら諸経費の行を足すか、ほかの行の原価に含めてください。
          </div>
        )}
      </div>
    </Card>
  );
}
