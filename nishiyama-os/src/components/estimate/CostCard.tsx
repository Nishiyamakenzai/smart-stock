"use client";
/**
 * 原価の自動計算（たたき台）と漏れのチェック。
 * 空欄の原価は開いたときに自動で入れ、手で直した原価は触らない。標準値（いえかるて・足場）や外注先はここで変えられる。
 */
import { useEffect, useMemo } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { patchSettings } from "@/lib/store/actions";
import { sealMaterial, suggestLineCost, withDefaults } from "@/lib/domain/cost-auto";
import { defaultVendor, isRoofOnly, normalizeJa, vendorAlwaysTotal } from "@/lib/domain/suborder";
import { yen } from "@/lib/domain/estimate-calc";
import type { EstimatePlan } from "@/lib/domain/types";
import { Button, Card, Field, NumberInput, Select, Toggle } from "@/components/ui";
import { useApRows } from "@/components/orders/VendorSeed";
import { paintUseFromLines } from "@/lib/domain/paint-usage";

export function CostCard({ plan, locked, onChange }: { plan: EstimatePlan; locked: boolean; onChange: (fn: (p: EstimatePlan) => void, audit?: string) => void }) {
  const s = useAppState()!;
  const { me, can } = useMe();
  const admin = can("masters.edit");
  const painters = s.subcontractors.filter((v) => v.active && v.trades.includes("塗装")).sort((a, z) => a.sortOrder - z.sortOrder);
  // 外注先：見積で選んだ業者 → この見積で作った発注書の塗装業者 → 標準の業者
  const ordered = s.subOrders.find((o) => o.planId === plan.id && o.status !== "取消" && o.trades.includes("塗装"))?.subcontractorId;
  const vendor = painters.find((v) => v.id === plan.costVendorId) ?? painters.find((v) => v.id === ordered) ?? defaultVendor("塗装", s.subcontractors);
  const setVid = (id: string) => onChange((p) => void (p.costVendorId = id), `原価の外注先を「${painters.find((v) => v.id === id)?.name ?? ""}」にした`);
  const defaults = withDefaults(s.settings.costDefaults);
  const setDef = (k: Exclude<keyof typeof defaults, "sealLabel">, v: number | null) => patchSettings({ costDefaults: { ...defaults, [k]: v ?? 0 } });
  const sealSupplied = plan.sealSupplied !== false;
  const apRows = useApRows();
  const ctx = useMemo(() => ({ paints: s.paints, vendor, defaults, lines: plan.lines, sealSupplied, apRows }), [s.paints, vendor, defaults, plan.lines, sealSupplied, apRows]);
  const seal = sealMaterial(plan.lines, defaults);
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
  // 自動で入れた行は、標準値や外注先・シール材の数が変わったら自動で入れ直す（手で直した行は触らない）
  const fillable = plan.lines.filter((l) => {
    const x = sugg.get(l.id)?.unitCost;
    if (x == null) return false;
    return l.costUnitPrice === null || (!!l.costAuto && l.costUnitPrice !== x);
  }).length;
  // 初めて開いたとき：マスターから入っていた原価も、外注費・AP ONLINE の値に入れ替える（1回だけ）
  const first = !!vendor && !plan.costAutoAt && plan.lines.some((l) => sugg.get(l.id)?.unitCost != null);
  useEffect(() => {
    if (locked) return;
    if (first) apply(true);
    else if (fillable > 0) apply(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, fillable, first, plan.id]);

  const use = useMemo(() => paintUseFromLines(plan.lines, s.paints, apRows), [plan.lines, s.paints, apRows]);
  const missing = plan.lines.filter((l) => (l.unitPrice ?? 0) > 0 && l.qty !== null && l.costUnitPrice === null);
  const hasOverhead = plan.lines.some((l) => l.category === "諸経費" && /諸経費|管理費/.test(normalizeJa(l.name)));
  const roofOnly = isRoofOnly(plan.lines);
  const vendorOverhead = vendor ? vendorAlwaysTotal(vendor, roofOnly, defaults.roofOnlyOverhead) : 0;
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
          <details className="rounded-xl bg-surface-2 p-2">
            <summary className="cursor-pointer text-xs font-semibold">標準の原価を変える（全現場共通）</summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Field label="いえかるて 一式（円）">
                <NumberInput value={defaults.iekarte} onChange={(v) => setDef("iekarte", v)} />
              </Field>
              <Field label="HOME SHIELD 一式（円）">
                <NumberInput value={defaults.homeShield} onChange={(v) => setDef("homeShield", v)} />
              </Field>
              <Field label="足場 ㎡あたり（円）">
                <NumberInput value={defaults.scaffoldPerM2} onChange={(v) => setDef("scaffoldPerM2", v)} />
              </Field>
              <Field label="光触媒の材料 1現場（円）">
                <NumberInput value={defaults.photocat} onChange={(v) => setDef("photocat", v)} />
              </Field>
              <Field label="外壁下地処理の外注 1㎡あたり（円・全社）">
                <NumberInput value={defaults.wallPrepPerM2} onChange={(v) => setDef("wallPrepPerM2", v)} />
              </Field>
              <Field label="雨戸・戸袋の外注 1枚あたり（円）">
                <NumberInput value={defaults.amadoPerSheet} onChange={(v) => setDef("amadoPerSheet", v)} />
              </Field>
              <Field label="屋根塗装のみの外注諸経費（円）">
                <NumberInput value={defaults.roofOnlyOverhead} onChange={(v) => setDef("roofOnlyOverhead", v)} />
              </Field>
              <Field label="シール材 1箱（円）">
                <NumberInput value={defaults.sealBox} onChange={(v) => setDef("sealBox", v)} />
              </Field>
              <Field label="シール材 1箱で打てる長さ（m）">
                <NumberInput value={defaults.sealMPerBox} onChange={(v) => setDef("sealMPerBox", v && v > 0 ? v : 80)} />
              </Field>
            </div>
          </details>
        )}
        {seal.m > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-2 text-xs">
            <Toggle checked={sealSupplied} onChange={(v) => !locked && onChange((p) => void (p.sealSupplied = v), v ? "シール材を弊社支給にした" : "シール材を業者持ちにした")} label="シール材は弊社支給" />
            {sealSupplied ? (
              <span>
                打替・増打 計{seal.m}m ÷ {defaults.sealMPerBox}m → <b>{seal.boxes}箱</b> × {defaults.sealLabel ? `${defaults.sealLabel} ` : ""}{yen(defaults.sealBox)}円 = <b>{yen(seal.total)}円</b>（シーリングの行の原価に含めます）
              </span>
            ) : (
              <span className="text-muted">この現場はシール材を業者が用意（外注費だけで計算）</span>
            )}
          </div>
        )}
        {(use.items.length > 0 || use.missing.length > 0) && (
          <div className="rounded-xl border border-line p-2 text-xs">
            <div className="font-semibold">
              屋根・付帯部の塗料（説明の「塗料名 ◯回塗り」「錆止め」から計算）：{yen(use.total)}円
            </div>
            <ul className="mt-1 space-y-0.5">
              {use.items.map((i) => (
                <li key={i.label}>
                  {i.label}：計{i.area}㎡・約{i.kg}kg → {i.cans}缶（{i.canKg}kg）× {yen(i.pricePerCan)}円 = <b>{yen(i.cost)}円</b>
                </li>
              ))}
            </ul>
            {use.missing.length > 0 && (
              <ul className="mt-1 list-disc pl-4 text-warn">
                {use.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-muted">この塗料代は明細の原価（外注費）とは別に、粗利の「材料代」に入ります。</p>
          </div>
        )}
        {vendorOverhead > 0 && (
          <div className="text-xs text-muted">
            外注の諸経費（現場管理費・廃材処分費）：{yen(vendorOverhead)}円{roofOnly ? "（屋根塗装のみのため）" : ""}。現場ごとに変えるときは、明細の諸経費の「原価」欄か、発注書の諸経費の単価を直してください。
          </div>
        )}
        <p className="text-xs text-muted">塗料は塗料マスターの仕入原価（AP ONLINE参考）で、缶数は半端でも切り上げ（1.6缶→2缶分）。施工は外注先の単価表、足場は階段・シート込み、光触媒は材料のみ（自社で吹付け）。原価は明細の「原価」欄で1行ずつ直せます（直した行は自動で上書きしません）。</p>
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
