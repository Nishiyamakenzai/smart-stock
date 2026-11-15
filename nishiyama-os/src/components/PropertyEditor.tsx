"use client";
import type { Property, QtyKey, QtySource } from "@/lib/domain/types";
import { QTY_DEFS } from "@/lib/domain/types";
import { patchProperty } from "@/lib/store/actions";
import { Card, Field, Input, NumberInput, Select, Textarea, cx } from "./ui";
import { ROOFS, WALLS } from "./NewCustomerModal";

const SOURCES: QtySource[] = ["CAD", "図面", "実測", "推定", "未確定"];

export function BuildingInfoCard({ p }: { p: Property }) {
  const set = (patch: Partial<Property>) => patchProperty(p.id, patch);
  const age = p.builtYear ? new Date().getFullYear() - p.builtYear : null;
  return (
    <Card title="建物情報">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Field label="物件名" className="col-span-2 md:col-span-1">
          <Input value={p.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="所在地" className="col-span-2">
          <Input value={p.address} onChange={(e) => set({ address: e.target.value })} />
        </Field>
        <Field label="建物構造">
          <Input value={p.structure} onChange={(e) => set({ structure: e.target.value })} />
        </Field>
        <Field label="建築年" hint={age !== null ? `築${age}年` : undefined}>
          <NumberInput value={p.builtYear} onChange={(v) => set({ builtYear: v ?? undefined })} placeholder="西暦" />
        </Field>
        <Field label="階数">
          <NumberInput value={p.floors} onChange={(v) => set({ floors: v ?? undefined })} />
        </Field>
        <Field label="屋根材">
          <Select value={p.roofMaterial ?? ""} onChange={(e) => set({ roofMaterial: e.target.value })}>
            <option value="">未選択</option>
            {ROOFS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="外壁材">
          <Select value={p.wallMaterial ?? ""} onChange={(e) => set({ wallMaterial: e.target.value })}>
            <option value="">未選択</option>
            {WALLS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="延床面積（㎡）">
          <NumberInput value={p.totalFloorArea} onChange={(v) => set({ totalFloorArea: v ?? undefined })} />
        </Field>
        <Field label="過去の塗装履歴" className="col-span-2 md:col-span-3">
          <Textarea value={p.paintHistory ?? ""} onChange={(e) => set({ paintHistory: e.target.value })} className="min-h-16" placeholder="例：2010年 外壁シリコン塗装（他社）" />
        </Field>
      </div>
    </Card>
  );
}

export function QuantitiesCard({ p, compact }: { p: Property; compact?: boolean }) {
  const setQ = (k: QtyKey, patch: Partial<{ value: number | null; source: QtySource }>) => {
    const cur = p.quantities[k] ?? { value: null, source: "未確定" as QtySource };
    const next = { ...cur, ...patch };
    if (patch.value !== undefined && patch.value !== null && cur.source === "未確定" && !patch.source) next.source = "実測";
    if (patch.value === null) next.source = "未確定";
    patchProperty(p.id, { quantities: { ...p.quantities, [k]: next } });
  };
  return (
    <Card title="積算数量（外装リフォーム図面・実測）" action={<span className="text-xs text-muted">見積の数量に自動連携</span>}>
      <p className="mb-3 text-xs text-muted">未入力の項目は見積で「未確定」として扱われ、金額に含まれません。AIが数量を推測して埋めることはありません。</p>
      <div className={cx("grid gap-x-6 gap-y-2", compact ? "md:grid-cols-1" : "md:grid-cols-2")}>
        {(Object.keys(QTY_DEFS) as QtyKey[]).map((k) => {
          const d = QTY_DEFS[k];
          const v = p.quantities[k];
          return (
            <div key={k} className="grid grid-cols-[1fr_7.5rem_6rem] items-center gap-2">
              <div className="text-sm">
                {d.label}
                <span className="ml-1 text-xs text-muted">({d.unit})</span>
              </div>
              <NumberInput value={v?.value ?? null} onChange={(val) => setQ(k, { value: val })} className={cx("h-10", (!v || v.value === null) && "border-warn/50")} />
              <Select value={v?.source ?? "未確定"} onChange={(e) => setQ(k, { source: e.target.value as QtySource })} className="h-10 text-sm">
                {SOURCES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
