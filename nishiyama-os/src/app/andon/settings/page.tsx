"use client";
/** 案件進捗：工程マスター・失注理由・停滞アラート日数（変更は新しく作る工程表から使われる） */
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { updateAndonConfig } from "@/lib/store/actions-andon";
import { DEFAULT_ANDON_CONFIG, PHASES } from "@/lib/domain/andon";
import { uid } from "@/lib/util/id";
import { Button, Callout, Card, Field, Input, NumberInput, PageHeader, Toggle, cx } from "@/components/ui";

export default function AndonSettingsPage() {
  const s = useAppState();
  const { can } = useMe();
  const [name, setName] = useState("");
  const [cat, setCat] = useState(PHASES[0]);
  const [reason, setReason] = useState("");
  if (!s) return null;
  const cfg = s.andonConfig;
  const editable = can("masters.edit");
  const tps = [...cfg.templates].sort((a, b) => a.sortOrder - b.sortOrder);
  const cats = Array.from(new Set([...PHASES, ...cfg.templates.map((t) => t.category)]));
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="⚙ 工程マスター" subtitle="案件進捗の工程・失注理由・停滞アラート" back={{ href: "/andon", label: "案件進捗" }} />
      {!editable && <Callout tone="warn">工程マスターの変更はマスター編集の権限がある人だけができます。</Callout>}
      <div className="mt-4 space-y-5">
        <Card title="工程" action={<span className="text-xs text-muted">変更は、これから作る工程表に使われます</span>}>
          <div className="divide-y divide-line">
            {tps.map((t) => (
              <div key={t.id} className={cx("flex flex-wrap items-center gap-2 py-2", !t.active && "opacity-50")}>
                <NumberInput className="w-16" value={t.sortOrder} disabled={!editable} onChange={(n) => updateAndonConfig((c) => void (c.templates.find((x) => x.id === t.id)!.sortOrder = n ?? 0))} aria-label="並び順" />
                <Input className="min-w-40 flex-1" value={t.name} disabled={!editable} onChange={(e) => updateAndonConfig((c) => void (c.templates.find((x) => x.id === t.id)!.name = e.target.value))} aria-label="工程名" />
                <Input className="w-36" list="andon-cats" value={t.category} disabled={!editable} onChange={(e) => updateAndonConfig((c) => void (c.templates.find((x) => x.id === t.id)!.category = e.target.value))} aria-label="区分" />
                <Toggle checked={t.active} onChange={(v) => editable && updateAndonConfig((c) => void (c.templates.find((x) => x.id === t.id)!.active = v))} label="使う" />
              </div>
            ))}
          </div>
          <datalist id="andon-cats">
            {cats.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          {editable && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
              <Input className="min-w-40 flex-1" placeholder="新しい工程名" value={name} onChange={(e) => setName(e.target.value)} />
              <Input className="w-36" list="andon-cats" value={cat} onChange={(e) => setCat(e.target.value)} />
              <Button
                variant="primary"
                disabled={!name.trim()}
                onClick={() => {
                  const max = Math.max(0, ...cfg.templates.filter((t) => t.category === cat).map((t) => t.sortOrder), ...(cfg.templates.some((t) => t.category === cat) ? [] : cfg.templates.map((t) => t.sortOrder)));
                  updateAndonConfig((c) => void c.templates.push({ id: uid("tp"), name: name.trim(), category: cat || PHASES[0], sortOrder: max + 0.5, active: true }));
                  setName("");
                }}
              >
                ＋ 追加
              </Button>
            </div>
          )}
        </Card>

        <Card title="失注理由">
          <div className="flex flex-wrap gap-2">
            {cfg.lostReasons.map((r) => (
              <span key={r} className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-surface-2 px-3 text-sm">
                {r}
                {editable && (
                  <button onClick={() => updateAndonConfig((c) => void (c.lostReasons = c.lostReasons.filter((x) => x !== r)))} className="text-muted" aria-label={`${r}を削除`}>
                    ✕
                  </button>
                )}
              </span>
            ))}
          </div>
          {editable && (
            <div className="mt-3 flex gap-2">
              <Input placeholder="失注理由を追加" value={reason} onChange={(e) => setReason(e.target.value)} />
              <Button
                disabled={!reason.trim() || cfg.lostReasons.includes(reason.trim())}
                onClick={() => {
                  updateAndonConfig((c) => void c.lostReasons.push(reason.trim()));
                  setReason("");
                }}
              >
                追加
              </Button>
            </div>
          )}
        </Card>

        <Card title="停滞アラート">
          <Field label="何日動きが無いと「要確認（停滞）」にするか">
            <NumberInput className="w-32" value={cfg.alertDays} disabled={!editable} onChange={(n) => updateAndonConfig((c) => void (c.alertDays = Math.max(1, n ?? 3)))} />
          </Field>
        </Card>

        {editable && (
          <div className="text-right">
            <Button variant="ghost" onClick={() => confirm("工程マスターを初期状態に戻しますか？") && updateAndonConfig((c) => Object.assign(c, structuredClone(DEFAULT_ANDON_CONFIG)))}>
              初期状態に戻す
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
