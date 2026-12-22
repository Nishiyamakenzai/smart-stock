"use client";
import { buildingAgeLabel, mapsUrl } from "@/lib/domain/andon";
import { INQUIRY_SOURCES } from "@/lib/domain/types";
import { Field, Input, NumberInput, Select, Textarea } from "@/components/ui";

export type EditVals = { title: string; customerName: string; inquiryDate: string; source: string; address: string; builtYear?: number | null; customerAgeRange: string; workContent: string; constructionPeriod: string };
export function AndonInfoFields({ v, set }: { v: EditVals; set: (p: Partial<EditVals>) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="案件名（必須）" className="sm:col-span-2">
        <Input value={v.title} onChange={(e) => set({ title: e.target.value })} placeholder="例 山田様邸 外壁・屋根塗装" />
      </Field>
      <Field label="お客様名（必須）">
        <Input value={v.customerName} onChange={(e) => set({ customerName: e.target.value })} />
      </Field>
      <Field label="発生日">
        <Input type="date" value={v.inquiryDate} onChange={(e) => set({ inquiryDate: e.target.value })} />
      </Field>
      <Field label="発生源">
        <Select value={v.source} onChange={(e) => set({ source: e.target.value })}>
          <option value="">―</option>
          {v.source && !INQUIRY_SOURCES.includes(v.source) && <option value={v.source}>{v.source}（以前の分け方）</option>}
          {INQUIRY_SOURCES.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </Select>
      </Field>
      <Field label="お客様年齢・年代">
        <Input value={v.customerAgeRange} onChange={(e) => set({ customerAgeRange: e.target.value })} placeholder="例 60代" />
      </Field>
      <Field
        label="住所"
        className="sm:col-span-2"
        hint={
          v.address ? (
            <a href={mapsUrl(v.address)} target="_blank" rel="noreferrer" className="text-accent">
              📍 地図で確認
            </a>
          ) : undefined
        }
      >
        <Input value={v.address} onChange={(e) => set({ address: e.target.value })} />
      </Field>
      <Field label="築年（西暦）" hint={buildingAgeLabel(v.builtYear ?? undefined)}>
        <NumberInput value={v.builtYear ?? null} onChange={(n) => set({ builtYear: n })} placeholder="例 2003" />
      </Field>
      <Field label="工期">
        <Input value={v.constructionPeriod} onChange={(e) => set({ constructionPeriod: e.target.value })} placeholder="契約後入力" />
      </Field>
      <Field label="工事内容" className="sm:col-span-2">
        <Textarea rows={2} value={v.workContent} onChange={(e) => set({ workContent: e.target.value })} placeholder="例 外壁塗装・屋根カバー工法" />
      </Field>
    </div>
  );
}

