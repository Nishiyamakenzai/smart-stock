"use client";
/**
 * ソラ：話しかけるだけで記録・登録・画面移動ができるアシスタント
 * 解析結果は「提案」として表示し、人が「実行」を押すまでデータは変わらない。
 */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { visibleCases } from "@/lib/store/selectors";
import { runAssistantAction } from "@/lib/store/actions-sales";
import { callAi } from "@/lib/ai/client";
import type { AssistantAction, AssistantResult } from "@/lib/domain/assistant";
import { Badge, Button, Callout, Modal, Textarea, cx } from "./ui";
import { VoiceInput } from "./VoiceInput";
import { jpDate, todayIso } from "@/lib/util/id";

const EXAMPLES = [
  "山田様に電話した。家族と相談するとのこと。来週金曜にもう一度連絡",
  "新規で田中様から問合せ。チラシを見て。富士吉田市松山、電話090-1234-5678、屋根の塗装",
  "富士見ハイツ、LINEで見積を送った",
  "池田様、契約になった！",
  "追客が必要なのは誰？",
  "佐藤様の見積を開いて",
];

export function SoraAssistant() {
  const s = useAppState();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(AssistantResult & { mode: string }) | null>(null);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [done, setDone] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (!s) return null;
  const cases = visibleCases(s);
  const ids = new Set(cases.map((c) => c.customerId));
  const customers = s.customers.filter((c) => ids.has(c.id));

  const reset = () => {
    setResult(null);
    setDone([]);
    setErr(null);
  };

  const analyze = async (input = text) => {
    if (!input.trim()) return;
    setBusy(true);
    reset();
    try {
      const r = await callAi<{ result: AssistantResult }>(
        "assistant",
        { text: input, today: todayIso(), cases: cases.map((c) => ({ id: c.id, customerId: c.customerId, title: c.title, status: c.status })), customers: customers.map((c) => ({ id: c.id, name: c.name })) },
        "assistant",
      );
      setResult({ ...r.data.result, mode: r.mode });
      setPicked(r.data.result.actions.map(() => true));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const execute = () => {
    if (!result) return;
    const msgs: string[] = [];
    let href: string | undefined;
    result.actions.forEach((a, i) => {
      if (!picked[i]) return;
      try {
        const r = runAssistantAction(a);
        msgs.push(r.message);
        if (r.href && (a.kind === "navigate" || !href)) href = r.href;
      } catch (e) {
        msgs.push(`失敗：${e instanceof Error ? e.message : String(e)}`);
      }
    });
    setDone(msgs);
    setText("");
    if (href) {
      setTimeout(() => {
        setOpen(false);
        reset();
        router.push(href!);
      }, result.actions.every((a) => a.kind === "navigate") ? 0 : 900);
    }
  };

  const describe = (a: AssistantAction) => {
    const caseName = "caseId" in a ? s.cases.find((c) => c.id === a.caseId)?.title : undefined;
    switch (a.kind) {
      case "createInquiry":
        return { icon: "＋", title: `新規問合せを登録：${a.customerName} 様`, lines: [a.title, a.source && `反響：${a.source}`, a.phone && `電話：${a.phone}`, a.address && `住所：${a.address}`].filter(Boolean) as string[] };
      case "setStatus":
        return { icon: "◆", title: `ステータスを「${a.status}」に変更`, lines: [caseName, a.lostReason && `理由：${a.lostReason}`].filter(Boolean) as string[] };
      case "logContact":
        return { icon: "☎", title: `連絡を記録（${a.channel}${a.reaction ? `・${a.reaction}` : ""}）`, lines: [caseName, a.note, a.nextActionDate && `次回：${jpDate(a.nextActionDate)} ${a.nextAction ?? ""}`].filter(Boolean) as string[] };
      case "setNextAction":
        return { icon: "◷", title: `次回予定：${jpDate(a.date)}`, lines: [caseName, a.text].filter(Boolean) as string[] };
      case "setHeat":
        return { icon: "★", title: `見込み度を ${a.heat} に`, lines: [caseName].filter(Boolean) as string[] };
      case "navigate":
        return { icon: "→", title: a.label, lines: [] };
    }
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="no-print fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex h-14 items-center gap-2 rounded-full bg-ai px-5 text-white shadow-xl shadow-ai/30 transition active:scale-95 lg:right-8 lg:bottom-8"
        aria-label="ソラに話しかける"
      >
        <span className="text-xl">✦</span>
        <span className="font-semibold">ソラ</span>
      </button>
      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        title={
          <span className="flex items-center gap-2">
            <span className="text-ai">✦</span> ソラに話しかける
          </span>
        }
        wide
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">話したこと・書いたことから、記録や登録の操作を提案します。内容を確認して「実行」を押すまで、データは変わりません。</p>
          <Textarea
            value={text}
            autoFocus
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void analyze();
            }}
            placeholder="例：山田様に電話した。来週月曜にもう一度連絡"
            className="min-h-24 text-base"
          />
          <div className="flex flex-wrap items-center gap-2">
            <VoiceInput label="話す" onText={(t) => setText((x) => (x ? `${x} ${t}` : t))} />
            <Button variant="ai" onClick={() => void analyze()} disabled={busy || !text.trim()} className="ml-auto">
              {busy ? "考えています…" : "提案を見る"}
            </Button>
          </div>
          {!result && !done.length && (
            <div>
              <div className="mb-2 text-xs text-muted">こんなふうに話しかけられます</div>
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    onClick={() => {
                      setText(ex);
                      void analyze(ex);
                    }}
                    className="rounded-full border border-line bg-surface-2 px-3 py-1.5 text-left text-xs"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          )}
          {err && <Callout tone="danger">{err}</Callout>}
          {result && !done.length && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-semibold">ソラの提案</span>
                <Badge tone="ai">{result.mode === "claude" ? "AI" : "簡易解析"}</Badge>
              </div>
              {result.answer && <Callout tone="info">{result.answer}</Callout>}
              {result.actions.map((a, i) => {
                const d = describe(a);
                return (
                  <label key={i} className={cx("flex cursor-pointer gap-3 rounded-2xl border p-3", picked[i] ? "border-ai bg-ai/5" : "border-line opacity-60")}>
                    <input type="checkbox" checked={!!picked[i]} onChange={(e) => setPicked((p) => p.map((x, k) => (k === i ? e.target.checked : x)))} className="mt-1 h-5 w-5 accent-[var(--color-ai)]" />
                    <div className="min-w-0">
                      <div className="font-semibold">
                        <span className="mr-1.5 text-ai">{d.icon}</span>
                        {d.title}
                      </div>
                      {d.lines.map((l) => (
                        <div key={l} className="truncate text-sm text-muted">
                          {l}
                        </div>
                      ))}
                    </div>
                  </label>
                );
              })}
              {result.notes.map((n) => (
                <Callout key={n} tone="warn">
                  {n}
                </Callout>
              ))}
              {result.actions.length > 0 && (
                <Button variant="primary" size="lg" className="w-full" onClick={execute} disabled={!picked.some(Boolean)}>
                  チェックした内容を実行
                </Button>
              )}
            </div>
          )}
          {done.length > 0 && (
            <Callout tone="ok" title="実行しました">
              <ul className="list-disc pl-5">
                {done.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </Callout>
          )}
        </div>
      </Modal>
    </>
  );
}
