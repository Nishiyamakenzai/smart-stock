"use client";
import { lineShareUrl } from "@/lib/domain/line";
/**
 * 連絡履歴・次回アクション・LINE文面づくり（案件画面と追客ボードで共通）
 */
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { deleteContact, logContact, setNextAction } from "@/lib/store/actions-sales";
import { patchCase } from "@/lib/store/actions";
import { callAi } from "@/lib/ai/client";
import { CONTACT_CHANNELS, INQUIRY_SOURCES, type ContactChannel, type ContactLog, type InquirySource } from "@/lib/domain/types";
import type { FollowPurpose } from "@/lib/domain/sales";
import { Badge, Button, Callout, Field, Input, Select, Textarea, cx } from "@/components/ui";
import { VoiceInput } from "@/components/VoiceInput";
import { addDays, jpDate, jpDateTime, todayIso } from "@/lib/util/id";

const REACTIONS = ["前向き", "検討中", "保留", "断り"] as const;
const REACTION_TONE = { 前向き: "ok", 検討中: "info", 保留: "warn", 断り: "danger" } as const;
const CH_ICON: Record<ContactChannel, string> = { 電話: "☎", LINE: "💬", 訪問: "🏠", メール: "✉", 来店: "🏢", その他: "・" };

export function SalesInfo({ caseId }: { caseId: string }) {
  const s = useAppState()!;
  const c = s.cases.find((x) => x.id === caseId)!;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label="発生源">
        <Select value={c.source ?? ""} onChange={(e) => patchCase(caseId, { source: (e.target.value || undefined) as InquirySource | undefined }, "発生源を変更")}>
          <option value="">未設定</option>
          {c.source && !INQUIRY_SOURCES.includes(c.source) && <option value={c.source}>{c.source}（以前の分け方）</option>}
          {INQUIRY_SOURCES.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </Select>
      </Field>
      <Field label="案件の種類" hint="下請けだと目標粗利30%">
        <label className="flex h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={!!c.subcontract} onChange={(e) => patchCase(caseId, { subcontract: e.target.checked || undefined }, e.target.checked ? "下請け案件にする" : "下請けを外す")} />
          下請け案件（元請けから請けた工事）
        </label>
      </Field>
      <Field label="見込み度">
        <div className="flex overflow-hidden rounded-xl border border-line">
          {(["A", "B", "C"] as const).map((h) => (
            <button key={h} onClick={() => patchCase(caseId, { heat: c.heat === h ? undefined : h }, "見込み度を変更")} className={cx("h-11 flex-1 text-sm font-semibold", c.heat === h ? (h === "A" ? "bg-danger text-white" : h === "B" ? "bg-warn text-white" : "bg-info text-white") : "bg-surface text-muted")}>
              {h}
            </button>
          ))}
        </div>
      </Field>
      <Field label="見込み金額（税込）" hint="見積前の目安">
        <Input inputMode="numeric" value={c.expectedAmount ?? ""} onChange={(e) => patchCase(caseId, { expectedAmount: Number(e.target.value.replace(/\D/g, "")) || undefined })} placeholder="例 2000000" />
      </Field>
    </div>
  );
}

export function NextActionEditor({ caseId }: { caseId: string }) {
  const s = useAppState()!;
  const c = s.cases.find((x) => x.id === caseId)!;
  const today = todayIso();
  const overdue = c.nextActionDate && c.nextActionDate < today;
  return (
    <div className={cx("rounded-2xl border p-3", overdue ? "border-danger/40 bg-danger/5" : "border-line bg-surface-2/50")}>
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="font-semibold">次回アクション</span>
        {c.nextActionDate && (
          <button className="text-xs text-muted underline" onClick={() => setNextAction(caseId, undefined)}>
            完了にする
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Input type="date" value={c.nextActionDate ?? ""} onChange={(e) => setNextAction(caseId, e.target.value || undefined, c.nextAction)} className="h-11 w-40" />
        <Input value={c.nextAction ?? ""} placeholder="例：プランのご説明に再訪問" onChange={(e) => patchCase(caseId, { nextAction: e.target.value })} className="h-11 min-w-0 flex-1" />
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {[
          ["明日", 1],
          ["3日後", 3],
          ["1週間後", 7],
          ["2週間後", 14],
          ["1か月後", 30],
        ].map(([l, n]) => (
          <button key={l} className="rounded-full border border-line bg-surface px-3 py-1 text-xs" onClick={() => setNextAction(caseId, addDays(today, n as number), c.nextAction || "再連絡")}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ContactLogForm({ caseId, onDone }: { caseId: string; onDone?: () => void }) {
  const [channel, setChannel] = useState<ContactChannel>("電話");
  const [note, setNote] = useState("");
  const [reaction, setReaction] = useState<ContactLog["reaction"]>();
  const [next, setNext] = useState("");
  const [nextText, setNextText] = useState("");
  const today = todayIso();
  const save = () => {
    if (!note.trim()) return;
    logContact(caseId, { channel, note: note.trim(), reaction, nextActionDate: next || undefined, nextAction: nextText || undefined });
    setNote("");
    setReaction(undefined);
    setNext("");
    setNextText("");
    onDone?.();
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {CONTACT_CHANNELS.map((ch) => (
          <button key={ch} onClick={() => setChannel(ch)} className={cx("h-10 rounded-xl border px-3 text-sm", channel === ch ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface")}>
            {CH_ICON[ch]} {ch}
          </button>
        ))}
      </div>
      <div className="flex items-start gap-2">
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="話した内容・お客様の反応（例：ご主人と相談して週末に返事をもらう）" className="min-h-20 flex-1" />
      </div>
      <VoiceInput label="話して入力" onText={(t) => setNote((n) => (n ? `${n} ${t}` : t))} />
      <div className="flex flex-wrap gap-1.5">
        {REACTIONS.map((r) => (
          <button key={r} onClick={() => setReaction(reaction === r ? undefined : r)} className={cx("h-9 rounded-full border px-3 text-sm", reaction === r ? "border-transparent bg-fg text-bg" : "border-line bg-surface text-muted")}>
            {r}
          </button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
        <Input type="date" min={today} value={next} onChange={(e) => setNext(e.target.value)} className="h-11" aria-label="次回予定日" />
        <Input value={nextText} onChange={(e) => setNextText(e.target.value)} placeholder="次にやること（空欄なら「再連絡」）" className="h-11" />
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs">
        {[
          ["3日後", 3],
          ["1週間後", 7],
          ["2週間後", 14],
        ].map(([l, n]) => (
          <button key={l} className="rounded-full border border-line px-3 py-1" onClick={() => setNext(addDays(today, n as number))}>
            次回 {l}
          </button>
        ))}
      </div>
      <Button variant="primary" className="w-full" onClick={save} disabled={!note.trim()}>
        連絡を記録する
      </Button>
    </div>
  );
}

export function ContactHistory({ caseId, limit }: { caseId: string; limit?: number }) {
  const s = useAppState()!;
  const logs = s.contacts.filter((l) => l.caseId === caseId).sort((a, b) => b.at.localeCompare(a.at));
  if (!logs.length) return <div className="text-sm text-muted">まだ連絡の記録がありません</div>;
  return (
    <ol className="relative space-y-3 border-l border-line pl-4">
      {logs.slice(0, limit).map((l) => (
        <li key={l.id} className="group relative">
          <span className="absolute top-1 -left-[23px] flex h-4 w-4 items-center justify-center rounded-full bg-surface text-[10px] ring-1 ring-line">{CH_ICON[l.channel]}</span>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{jpDateTime(l.at)}</span>
            <span>{l.channel}</span>
            <span>{s.users.find((u) => u.id === l.userId)?.name}</span>
            {l.reaction && <Badge tone={REACTION_TONE[l.reaction]}>{l.reaction}</Badge>}
            <button className="ml-auto hidden text-danger group-hover:inline" onClick={() => confirm("この記録を削除しますか？") && deleteContact(l.id)}>
              削除
            </button>
          </div>
          <div className="mt-0.5 text-sm whitespace-pre-wrap">{l.note}</div>
        </li>
      ))}
    </ol>
  );
}

const PURPOSES: FollowPurpose[] = ["お礼", "見積フォロー", "日程調整", "季節のご案内", "契約後のご挨拶"];

export function FollowMessage({ caseId }: { caseId: string }) {
  const s = useAppState()!;
  const c = s.cases.find((x) => x.id === caseId)!;
  const cu = s.customers.find((x) => x.id === c.customerId)!;
  const me = s.users.find((u) => u.id === s.currentUserId);
  const defaultPurpose: FollowPurpose = c.status === "契約" || c.status === "施工中" ? "契約後のご挨拶" : c.status === "提出済" || c.status === "商談中" ? "見積フォロー" : c.status === "現地調査" || c.status === "診断書作成" ? "お礼" : "日程調整";
  const [purpose, setPurpose] = useState<FollowPurpose>(defaultPurpose);
  const [dates, setDates] = useState("");
  const [msg, setMsg] = useState("");
  const [points, setPoints] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const gen = async () => {
    setBusy(true);
    setErr(null);
    try {
      const history = s.contacts
        .filter((l) => l.caseId === caseId)
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 6)
        .map((l) => `${jpDate(l.at)} ${l.channel} ${l.reaction ?? ""} ${l.note}`);
      const r = await callAi<{ message: string; points: string[] }>(
        "follow-message",
        {
          purpose,
          customerName: cu.name,
          staffName: me?.name ?? "",
          brandName: s.company.brandName,
          caseTitle: c.title,
          status: c.status,
          history,
          candidateDates: dates
            .split(/[\n、,]/)
            .map((x) => x.trim())
            .filter(Boolean),
        },
        "follow-message",
      );
      setMsg(r.data.message);
      setPoints(r.data.points ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(msg);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setErr("コピーできませんでした。文章を長押しして選択してください。");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {PURPOSES.map((p) => (
          <button key={p} onClick={() => setPurpose(p)} className={cx("h-9 rounded-full border px-3 text-sm", purpose === p ? "border-ai bg-ai text-white" : "border-line bg-surface")}>
            {p}
          </button>
        ))}
      </div>
      {purpose === "日程調整" && <Textarea value={dates} onChange={(e) => setDates(e.target.value)} placeholder={"候補日（1行に1つ）\n12月20日（土）10:00〜\n12月21日（日）14:00〜"} className="min-h-20" />}
      <Button variant="ai" onClick={gen} disabled={busy} className="w-full">
        {busy ? "作成中…" : "✦ LINEの文面をつくる"}
      </Button>
      {err && <Callout tone="danger">{err}</Callout>}
      {msg && (
        <>
          <Textarea value={msg} onChange={(e) => setMsg(e.target.value)} className="min-h-48 text-[15px] leading-relaxed" />
          {points.length > 0 && <ul className="list-disc pl-5 text-xs text-muted">{points.map((p) => <li key={p}>{p}</li>)}</ul>}
          <div className="flex gap-2">
            <Button variant="primary" className="flex-1" onClick={copy}>
              {copied ? "コピーしました ✓" : "コピーする"}
            </Button>
            <a href={lineShareUrl(msg)} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center rounded-xl border border-[#06C755] px-4 text-sm text-[#06C755]">
              LINEで送る
            </a>
            <Button
              onClick={() => {
                logContact(caseId, { channel: "LINE", note: `【送信】${msg.slice(0, 120)}${msg.length > 120 ? "…" : ""}`, nextActionDate: addDays(todayIso(), 7), nextAction: "返信の確認" });
                setMsg("");
              }}
            >
              送ったので記録
            </Button>
          </div>
          <p className="text-xs text-muted">送信はLINEアプリから行ってください（このシステムからは自動送信しません）。公式LINEで送るときは「LINE送信」画面へ。</p>
        </>
      )}
    </div>
  );
}
