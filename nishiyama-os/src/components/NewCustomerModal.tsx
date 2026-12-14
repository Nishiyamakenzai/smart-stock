"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createCustomerWithCase } from "@/lib/store/actions";
import { Button, Field, Input, Modal, NumberInput, Select, Textarea, cx } from "./ui";
import { INQUIRY_SOURCES, type InquirySource } from "@/lib/domain/types";

const WALLS = ["窯業系サイディング", "金属サイディング", "モルタル", "ALC", "RC（コンクリート）", "木部", "その他"];
const ROOFS = ["化粧スレート", "金属（ガルバリウム等）", "瓦棒（金属）", "セメント瓦", "日本瓦", "アスファルトシングル", "シート防水", "その他"];

export function NewCustomerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ name: "", kana: "", phone: "", email: "", address: "", buildingType: "戸建", structure: "木造（在来工法）", builtYear: null as number | null, floors: 2 as number | null, wallMaterial: "窯業系サイディング", roofMaterial: "化粧スレート", note: "", source: "" as InquirySource | "" });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const submit = () => {
    const { caseId } = createCustomerWithCase({
      customer: { name: f.name.trim(), kana: f.kana, phone: f.phone, email: f.email, address: f.address, note: f.note },
      source: f.source || undefined,
      property: { buildingType: f.buildingType, structure: f.structure, builtYear: f.builtYear ?? undefined, floors: f.floors ?? undefined, wallMaterial: f.wallMaterial, roofMaterial: f.roofMaterial },
    });
    onClose();
    router.push(`/cases/${caseId}`);
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="新規顧客・案件の登録"
      footer={
        <>
          <Button onClick={onClose}>キャンセル</Button>
          <Button variant="primary" disabled={!f.name.trim()} onClick={submit}>
            登録して案件を開く
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-muted">顧客・物件・案件を一度に登録します。以降の現地調査・報告書・見積はこの案件IDに自動で紐付きます。</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="顧客名 *">
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="山田 太郎" autoFocus />
        </Field>
        <Field label="フリガナ">
          <Input value={f.kana} onChange={(e) => set("kana", e.target.value)} />
        </Field>
        <Field label="電話番号">
          <Input value={f.phone} inputMode="tel" onChange={(e) => set("phone", e.target.value)} />
        </Field>
        <Field label="メールアドレス">
          <Input value={f.email} type="email" onChange={(e) => set("email", e.target.value)} />
        </Field>
        <Field label="住所（物件所在地）" className="sm:col-span-2">
          <Input value={f.address} onChange={(e) => set("address", e.target.value)} placeholder="山梨県富士吉田市…" />
        </Field>
        <Field label="建物種別">
          <Select value={f.buildingType} onChange={(e) => set("buildingType", e.target.value)}>
            {["戸建", "アパート", "マンション", "店舗", "工場・倉庫", "その他"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="構造">
          <Select value={f.structure} onChange={(e) => set("structure", e.target.value)}>
            {["木造（在来工法）", "木造（2×4）", "軽量鉄骨造", "重量鉄骨造", "RC造", "その他"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="建築年（西暦）">
          <NumberInput value={f.builtYear} onChange={(v) => set("builtYear", v)} placeholder="例 2003" />
        </Field>
        <Field label="階数">
          <NumberInput value={f.floors} onChange={(v) => set("floors", v)} />
        </Field>
        <Field label="外壁材">
          <Select value={f.wallMaterial} onChange={(e) => set("wallMaterial", e.target.value)}>
            {WALLS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="屋根材">
          <Select value={f.roofMaterial} onChange={(e) => set("roofMaterial", e.target.value)}>
            {ROOFS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="反響媒体（どこで知ったか）" className="sm:col-span-2">
          <div className="flex flex-wrap gap-1.5">
            {INQUIRY_SOURCES.map((x) => (
              <button key={x} type="button" onClick={() => set("source", f.source === x ? "" : x)} className={cx("h-9 rounded-full border px-3 text-sm", f.source === x ? "border-accent bg-accent text-accent-fg" : "border-line")}>
                {x}
              </button>
            ))}
          </div>
        </Field>
        <Field label="メモ（お問合せ内容など）" className="sm:col-span-2">
          <Textarea value={f.note} onChange={(e) => set("note", e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

export { WALLS, ROOFS };
