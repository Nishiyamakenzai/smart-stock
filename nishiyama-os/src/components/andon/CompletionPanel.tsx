"use client";
/**
 * 案件の工程の最後：「完工」ボタンと、集計に使う値（発生日・発生源・見積日・契約日・金額）
 * 完工日・完工金額（税抜）を確かめて確定 → ホームの実績（完工件数・完工金額）に入る。間違えたら取り消せる
 */
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { Button, Field, Input, Modal, NumberInput, Select } from "@/components/ui";
import { caseFacts, KPI_START } from "@/lib/domain/sales-kpi";
import { INQUIRY_SOURCES } from "@/lib/domain/types";
import { confirmCompletion, patchCaseKpi, undoCompletion } from "@/lib/store/actions-andon";
import { todayIso } from "@/lib/util/id";

const yen = (n?: number) => (n == null ? "未入力" : `¥${Math.round(n).toLocaleString()}`);
const SRC_LABEL: Record<string, string> = { NOS: "NOSから自動", ANDON: "ANDONから自動", 手入力: "手で入力", 完工ボタン: "完工ボタン" };

export function CompletionPanel({ caseId, meId, onDone }: { caseId: string; meId: string; onDone: (msg: string) => void }) {
  const s = useAppState()!;
  const c = s.cases.find((x) => x.id === caseId);
  const [open, setOpen] = useState<"confirm" | "undo" | "edit" | null>(null);
  if (!c) return null;
  const f = caseFacts(c, { cases: s.cases, contracts: s.contracts, estimates: s.estimates, andonTracks: s.andonTracks });
  const done = c.kpi?.completion;
  const lost = c.status === "失注";

  return (
    <section className="mt-5">
      <div className="rounded-2xl border-2 border-accent/40 bg-surface p-4">
        {done ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-base font-bold text-ok">🏁 完工しました</div>
              <div className="num text-sm">
                完工日 {done.date}　完工金額 {yen(done.amount)}（税抜）
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setOpen("undo")}>
              完工を取り消す
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1 text-sm">
              <div className="font-bold">工事が終わったら「完工」を押してください</div>
              <div className="text-xs text-muted">完工日と完工金額（税抜）を確かめて確定すると、ホームの実績に入ります</div>
            </div>
            <Button variant="primary" size="lg" disabled={lost} onClick={() => setOpen("confirm")}>
              🏁 完工
            </Button>
          </div>
        )}
      </div>

      {/* 集計に使う値 */}
      <div className="mt-3 rounded-2xl border border-line bg-surface p-3 text-sm">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-semibold">営業速報・実績に使う値</span>
          <Button size="sm" variant="ghost" onClick={() => setOpen("edit")}>
            直す・入れる
          </Button>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
          <Row label="案件発生日" v={f.inquiry ?? (f.inquirySuspect ? "要確認（取り込んだ日になっています）" : "未入力")} warn={!f.inquiry} />
          <Row label="発生源" v={f.source} warn={f.source === "未設定"} />
          <Row label="見積提出" v={f.estimate ? `${f.estimate.date}（${SRC_LABEL[f.estimate.src]}）` : "まだ"} />
          <Row label="契約日" v={f.contract ? `${f.contract.date ?? "未入力"}${f.contract.cancelled ? "（キャンセル）" : `（${SRC_LABEL[f.contract.src]}）`}` : "まだ"} warn={!!f.contract && !f.contract.date} />
          <Row label="契約金額（税抜）" v={f.contract ? yen(f.contract.amount) : "―"} warn={!!f.contract && f.contract.amount == null} />
          <Row label="完工" v={f.completion ? `${f.completion.date ?? "日付未入力"}・${yen(f.completion.amount)}（${SRC_LABEL[f.completion.src]}）` : "まだ"} />
        </dl>
      </div>

      {open === "confirm" && (
        <ConfirmModal
          init={{ date: todayIso(), amount: f.contract?.amount ?? null }}
          onClose={() => setOpen(null)}
          onSave={(v) => {
            confirmCompletion(caseId, v, meId);
            setOpen(null);
            onDone("🏁 完工しました");
          }}
        />
      )}
      {open === "undo" && done && (
        <Modal
          open
          onClose={() => setOpen(null)}
          title="完工を取り消しますか？"
          footer={
            <>
              <Button onClick={() => setOpen(null)}>やめる</Button>
              <Button
                variant="danger"
                onClick={() => {
                  undoCompletion(caseId, meId);
                  setOpen(null);
                  onDone("完工を取り消しました");
                }}
              >
                取り消す
              </Button>
            </>
          }
        >
          <p className="text-sm">
            完工日 {done.date}・完工金額 {yen(done.amount)}（税抜）の記録を消し、案件の状態を元（{done.prevStatus ?? "前の状態"}）に戻します。{done.closedProcess && "完工ボタンで完了にした「完工処理」の工程も未完了に戻します。"}
          </p>
        </Modal>
      )}
      {open === "edit" && (
        <EditKpiModal
          init={{ inquiry: f.inquiry ?? "", source: c.source ?? "", estimateDate: c.kpi?.estimateDate ?? "", contractDate: c.kpi?.contractDate ?? "", contractAmount: c.kpi?.contractAmount ?? null, auto: f }}
          onClose={() => setOpen(null)}
          onSave={(v) => {
            patchCaseKpi(caseId, { inquiryDate: v.inquiry || null, source: v.source || null, kpi: { estimateDate: v.estimateDate || undefined, contractDate: v.contractDate || undefined, contractAmount: v.contractAmount ?? undefined, outOfScope: undefined } });
            setOpen(null);
            onDone("保存しました");
          }}
        />
      )}
    </section>
  );
}

function Row({ label, v, warn }: { label: string; v: string; warn?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted">{label}</dt>
      <dd className={warn ? "truncate font-medium text-warn" : "truncate font-medium"}>{v}</dd>
    </div>
  );
}

function ConfirmModal({ init, onClose, onSave }: { init: { date: string; amount: number | null }; onClose: () => void; onSave: (v: { date: string; amount: number }) => void }) {
  const [date, setDate] = useState(init.date);
  const [amount, setAmount] = useState<number | null>(init.amount);
  const ok = !!date && amount != null && amount >= 0;
  return (
    <Modal
      open
      onClose={onClose}
      title="🏁 完工を確定する"
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button variant="primary" disabled={!ok} onClick={() => ok && onSave({ date, amount: amount! })}>
            完工を確定する
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="完工日">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="完工金額（税抜）" hint={init.amount != null ? `契約金額（税抜）${yen(init.amount)} を入れています。追加工事などで変わった場合は直してください` : "契約金額が分からないため、金額を入れてください"}>
          <NumberInput value={amount} onChange={setAmount} placeholder="円（税抜）" />
        </Field>
        {date && date.slice(0, 7) < KPI_START && <p className="text-xs text-warn">この完工日は前期（2026年11月以前）なので、今期の実績には入りません</p>}
      </div>
    </Modal>
  );
}

type EditV = { inquiry: string; source: string; estimateDate: string; contractDate: string; contractAmount: number | null };
function EditKpiModal({ init, onClose, onSave }: { init: EditV & { auto: ReturnType<typeof caseFacts> }; onClose: () => void; onSave: (v: EditV) => void }) {
  const [v, setV] = useState<EditV>(init);
  const a = init.auto;
  const hint = (x?: string) => (x ? `空欄なら自動の値（${x}）を使います` : "空欄なら自動で取れた値を使います");
  return (
    <Modal
      open
      onClose={onClose}
      title="営業速報・実績に使う値"
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button variant="primary" onClick={() => onSave(v)}>
            保存する
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="案件発生日" hint="お問い合わせ・案件が発生した日（ANDONの発生日）">
          <Input type="date" value={v.inquiry} onChange={(e) => setV({ ...v, inquiry: e.target.value })} />
        </Field>
        <Field label="発生源">
          <Select value={v.source} onChange={(e) => setV({ ...v, source: e.target.value })}>
            <option value="">未設定</option>
            {v.source && !INQUIRY_SOURCES.includes(v.source) && <option value={v.source}>{v.source}（以前の分け方）</option>}
            {INQUIRY_SOURCES.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="見積提出日（手入力）" hint={hint(a.estimate && a.estimate.src !== "手入力" ? a.estimate.date : undefined)}>
          <Input type="date" value={v.estimateDate} onChange={(e) => setV({ ...v, estimateDate: e.target.value })} />
        </Field>
        <Field label="契約日（手入力）" hint={hint(a.contract?.src !== "手入力" ? a.contract?.date : undefined)}>
          <Input type="date" value={v.contractDate} onChange={(e) => setV({ ...v, contractDate: e.target.value })} />
        </Field>
        <Field label="契約金額（税抜・手入力）" hint={a.contract?.src !== "手入力" && a.contract?.amount != null ? `空欄なら自動の値（${yen(a.contract.amount)}）を使います` : "空欄なら自動で取れた値を使います"}>
          <NumberInput value={v.contractAmount} onChange={(x) => setV({ ...v, contractAmount: x })} placeholder="円（税抜）" />
        </Field>
      </div>
      <p className="mt-3 text-xs text-muted">完工日・完工金額は「🏁 完工」ボタンで確定します。</p>
    </Modal>
  );
}
