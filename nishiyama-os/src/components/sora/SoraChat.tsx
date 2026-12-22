"use client";
/**
 * ソラ（AIエージェント）：話しかけると、意味を考えて、調べて、実行して、声で答える。
 * - 画面の右下に開く会話パネル（後ろの画面はそのまま見える・移動しても会話は続く）
 * - データを変える操作は、確認カードで「実行」を押すか「はい」と言ってから行う（設定で確認なしにもできる）
 * - 🎤から始めたときは会話モード：答えを読み上げたら、また聞き始める
 */
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { VoiceInput } from "../VoiceInput";
import { Button, cx } from "../ui";
import { SORA_TOOLS, SORA_WRITE } from "@/lib/sora/agent-defs";
import { agentContext, describeCall, parseInput, runTool, type ToolOut } from "@/lib/sora/agent-run";
import { logAiUsage } from "@/lib/store/actions";

type Block = Record<string, unknown> & { type: string };
type Msg = { role: "user" | "assistant"; content: string | Block[] };
type Line = { kind: "me" | "sora" | "done" | "tool" | "error"; text: string };
type Pending = { items: { id: string; title: string; lines: string[] }[]; picked: boolean[] };

const LABEL: Record<string, string> = Object.fromEntries(
  [
    ["search_cases", "案件を探しています"],
    ["get_case", "案件を確認しています"],
    ["list_tasks", "タスクを確認しています"],
    ["list_followups", "追客の予定を確認しています"],
    ["sales_summary", "営業速報を集計しています"],
    ["list_staff", "社員を確認しています"],
    ["search_stock", "在庫を確認しています"],
  ].map(([k, v]) => [k, v]),
);
const YES = /^(はい|ok|オッケー|おっけー|お願い|おねがい|実行|じっこう|うん|いいよ|いいです|大丈夫|だいじょうぶ|やって|それで|そう|了解|頼む|たのむ)/i;
const NO = /^(いいえ|いや|やめ|キャンセル|ちがう|違う|だめ|ダメ|ストップ|待って|まって)/;
const MAX_MSGS = 70;
const LS_AUTO = "sora-auto-run";
const LS_VOICE = "sora-speak";

function speak(text: string, onEnd?: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return onEnd?.();
  const t = text.replace(/[#*_`>|]/g, "").replace(/https?:\S+/g, "").slice(0, 400);
  if (!t.trim()) return onEnd?.();
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(t);
  u.lang = "ja-JP";
  u.rate = 1.15;
  const v = window.speechSynthesis.getVoices().find((x) => x.lang.startsWith("ja"));
  if (v) u.voice = v;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  window.speechSynthesis.speak(u);
}

export function SoraChat({ open, onClose, startVoice, voiceKey }: { open: boolean; onClose: () => void; startVoice: boolean; voiceKey: number }) {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const msgsRef = useRef<Msg[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const resolver = useRef<((r: { ok: boolean[]; words?: string }) => void) | null>(null);
  const [autoRun, setAutoRun] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  /** 会話モード（🎤から始めた）：答えたらまた聞く */
  const [talk, setTalk] = useState(false);
  const [listenKey, setListenKey] = useState(0);
  const [listening, setListening] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAutoRun(localStorage.getItem(LS_AUTO) === "1");
    setVoiceOn(localStorage.getItem(LS_VOICE) !== "0");
  }, []);
  // 🎤から開いた：すぐ聞き始める
  useEffect(() => {
    if (!open || !voiceKey) return;
    setTalk(startVoice);
    if (startVoice) {
      setListening(true);
      setListenKey((k) => k + 1);
    }
  }, [open, startVoice, voiceKey]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [lines, pending, busy]);
  useEffect(() => {
    if (!open && typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, [open]);

  const add = (l: Line) => setLines((x) => [...x, l]);
  const setM = (m: Msg[]) => {
    msgsRef.current = m;
    setMsgs(m);
  };
  const listenAgain = () => {
    setListening(true);
    setListenKey((k) => k + 1);
  };
  const say = (t: string, thenListen: boolean) => {
    if (voiceOn) speak(t, () => thenListen && talk && listenAgain());
    else if (thenListen && talk) listenAgain();
  };

  const callAi = async (m: Msg[]) => {
    const res = await fetch("/api/ai/sora", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: m, context: agentContext(pathRef.current) }) });
    const j = (await res.json().catch(() => ({ error: "サーバーに接続できませんでした" }))) as { error?: string; content?: Block[]; stopReason?: string; usage?: { model: string; inputTokens: number; outputTokens: number; costUsd: number } };
    if (!res.ok || j.error) throw new Error(j.error ?? `エラー (${res.status})`);
    if (j.usage) logAiUsage({ feature: "assistant", mode: "claude", ...j.usage });
    return { content: j.content ?? [], stopReason: j.stopReason ?? "end_turn" };
  };

  const confirm = (items: Pending["items"]) =>
    new Promise<{ ok: boolean[]; words?: string }>((resolve) => {
      resolver.current = resolve;
      setPending({ items, picked: items.map(() => true) });
    });
  const answer = (r: { ok: boolean[]; words?: string }) => {
    const f = resolver.current;
    resolver.current = null;
    setPending(null);
    f?.(r);
  };

  /** 1回の話しかけ：AIが「終わり」と言うまで、道具を実行して結果を返すのを繰り返す */
  const run = async (first: Msg) => {
    let m = [...msgsRef.current, first];
    setM(m);
    setBusy(true);
    let lastText = "";
    try {
      for (let step = 0; step < 12; step++) {
        const r = await callAi(m);
        m = [...m, { role: "assistant", content: r.content }];
        setM(m);
        const said = r.content.filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join("\n").trim();
        if (said) {
          add({ kind: "sora", text: said });
          lastText = said;
        }
        if (r.stopReason === "refusal") {
          add({ kind: "error", text: "この内容には答えられませんでした。言い方を変えてもう一度どうぞ" });
          break;
        }
        if (r.stopReason !== "tool_use") {
          if (r.stopReason === "max_tokens") add({ kind: "error", text: "答えが長くなりすぎました。用件を分けて話してください" });
          break;
        }
        const calls = r.content.filter((b) => b.type === "tool_use") as (Block & { id: string; name: string; input: unknown })[];
        const out = new Map<string, ToolOut>();
        const waits: { id: string; name: string; v: Record<string, unknown> }[] = [];
        for (const c of calls) {
          const p = parseInput(c.name, c.input);
          if (!p.ok) {
            out.set(c.id, { result: p.error, isError: true });
            continue;
          }
          if (SORA_WRITE.has(c.name) && !autoRun) waits.push({ id: c.id, name: c.name, v: p.v });
          else {
            if (LABEL[c.name]) add({ kind: "tool", text: LABEL[c.name] });
            out.set(c.id, await runTool(c.name, p.v, { currentPath: pathRef.current }));
          }
        }
        let words: string | undefined;
        if (waits.length) {
          const items = waits.map((w) => ({ id: w.id, ...describeCall(w.name, w.v) }));
          setBusy(false);
          say(waits.length > 1 ? `${waits.length}つの操作をします。これでいいですか？` : `${items[0].title}。これでいいですか？`, true);
          const ans = await confirm(items);
          setBusy(true);
          words = ans.words;
          for (const [i, w] of waits.entries()) {
            if (ans.ok[i]) out.set(w.id, await runTool(w.name, w.v, { currentPath: pathRef.current }));
            else out.set(w.id, { result: "人が取りやめました。実行していません。" });
          }
          if (!ans.ok.some(Boolean)) add({ kind: "done", text: "取りやめました" });
        }
        let href: string | undefined;
        for (const c of calls) {
          const o = out.get(c.id)!;
          if (o.done) add({ kind: "done", text: o.done });
          if (o.href) href = o.href;
        }
        if (href) router.push(href);
        const results: Block[] = calls.map((c) => {
          const o = out.get(c.id)!;
          return { type: "tool_result", tool_use_id: c.id, content: o.result.slice(0, 12000), ...(o.isError ? { is_error: true } : {}) };
        });
        if (words) results.push({ type: "text", text: words });
        m = [...m, { role: "user", content: results }];
        setM(m);
      }
      if (lastText) say(lastText, true);
    } catch (e) {
      add({ kind: "error", text: e instanceof Error ? e.message : String(e) });
      // 返事のない道具の呼び出しが残ると次が送れないので、会話を最後の正常な所まで戻す
      const ok = msgsRef.current;
      const last = ok[ok.length - 1];
      if (last && last.role === "assistant" && Array.isArray(last.content) && last.content.some((b) => b.type === "tool_use")) setM(ok.slice(0, -1));
      if (msgsRef.current[msgsRef.current.length - 1]?.role === "user") setM(msgsRef.current.slice(0, -1));
    } finally {
      setBusy(false);
    }
  };

  const send = (t: string) => {
    const v = t.trim();
    if (!v) return;
    setText("");
    // 確認待ちのとき：「はい」なら実行、「いいえ」なら取りやめ、それ以外はその言葉を添えて取りやめ
    if (pending) {
      add({ kind: "me", text: v });
      if (YES.test(v.normalize("NFKC"))) return answer({ ok: pending.picked });
      if (NO.test(v)) return answer({ ok: pending.items.map(() => false) });
      return answer({ ok: pending.items.map(() => false), words: v });
    }
    if (busy) return;
    if (msgsRef.current.length > MAX_MSGS) {
      setM([]);
      add({ kind: "tool", text: "会話が長くなったので、新しい会話にしました" });
    }
    add({ kind: "me", text: v });
    void run({ role: "user", content: v });
  };

  const reset = () => {
    if (pending) answer({ ok: pending.items.map(() => false) });
    window.speechSynthesis?.cancel();
    setM([]);
    setLines([]);
  };

  if (!open) return null;
  return (
    <div className="no-print fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-3xl border border-line bg-surface shadow-2xl sm:inset-x-auto sm:right-4 sm:bottom-4 sm:h-[640px] sm:max-h-[calc(100dvh-2rem)] sm:w-[440px] sm:rounded-3xl" role="dialog" aria-label="ソラ">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="text-lg text-ai">✦</span>
        <span className="font-semibold">ソラ</span>
        <span className="text-xs text-muted">{busy ? "考えています…" : listening ? "聞いています…" : pending ? "確認を待っています" : ""}</span>
        <div className="ml-auto flex items-center gap-1">
          <button
            className={cx("rounded-full px-2 py-1 text-xs", voiceOn ? "bg-ai/10 text-ai" : "text-muted")}
            onClick={() => {
              const v = !voiceOn;
              setVoiceOn(v);
              localStorage.setItem(LS_VOICE, v ? "1" : "0");
              if (!v) window.speechSynthesis?.cancel();
            }}
            title="答えを声で読み上げる"
          >
            {voiceOn ? "🔊 読み上げ" : "🔇 読み上げなし"}
          </button>
          <button className="rounded-full px-2 py-1 text-xs text-muted" onClick={reset} title="新しい会話">
            ↺ 新しく
          </button>
          <button className="rounded-full px-2 py-1 text-lg leading-none text-muted" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        </div>
      </div>

      <div ref={scroller} className="min-h-40 flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {!lines.length && (
          <div className="space-y-2 text-sm text-muted">
            <p>話しかけてください。意味を考えて、調べて、実行します。</p>
            <ul className="list-disc space-y-0.5 pl-5 text-xs">
              <li>「山田様に電話した。家族と相談するって。来週の金曜にもう一回電話する」</li>
              <li>「追客が必要なのは誰？」「今月の契約率は？」</li>
              <li>「森様邸、外壁の中塗りが終わった」「カーボングレーを半缶使った」</li>
              <li>「田中さんに、明日までに佐藤様の見積を作ってってタスクを頼んで」</li>
              <li>「この案件の見積を開いて」</li>
            </ul>
          </div>
        )}
        {lines.map((l, i) =>
          l.kind === "me" ? (
            <div key={i} className="ml-10 rounded-2xl rounded-br-md bg-ai px-3 py-2 text-sm whitespace-pre-wrap text-white">
              {l.text}
            </div>
          ) : l.kind === "sora" ? (
            <div key={i} className="mr-6 rounded-2xl rounded-bl-md bg-surface-2 px-3 py-2 text-sm whitespace-pre-wrap">
              {l.text}
            </div>
          ) : l.kind === "done" ? (
            <div key={i} className="mr-6 text-xs font-medium text-ok">
              ✓ {l.text}
            </div>
          ) : l.kind === "error" ? (
            <div key={i} className="mr-6 rounded-xl bg-danger/10 px-3 py-2 text-xs text-danger">
              {l.text}
            </div>
          ) : (
            <div key={i} className="text-xs text-muted">
              … {l.text}
            </div>
          ),
        )}
        {busy && <div className="animate-pulse text-xs text-ai">✦ 考えています…</div>}
        {pending && (
          <div className="rounded-2xl border border-ai bg-ai/5 p-3">
            <div className="mb-2 text-sm font-semibold">これを実行していいですか？</div>
            {pending.items.map((it, i) => (
              <label key={it.id} className="mb-1.5 flex cursor-pointer gap-2">
                <input type="checkbox" checked={pending.picked[i]} onChange={(e) => setPending({ ...pending, picked: pending.picked.map((x, k) => (k === i ? e.target.checked : x)) })} className="mt-1 h-5 w-5 accent-[var(--color-ai)]" />
                <div className="min-w-0 text-sm">
                  <div className="font-medium">{it.title}</div>
                  {it.lines.map((x) => (
                    <div key={x} className="text-xs text-muted">
                      {x}
                    </div>
                  ))}
                </div>
              </label>
            ))}
            <div className="mt-2 flex gap-2">
              <Button variant="primary" className="flex-1" onClick={() => answer({ ok: pending.picked })} disabled={!pending.picked.some(Boolean)}>
                実行（「はい」でもOK）
              </Button>
              <Button onClick={() => answer({ ok: pending.items.map(() => false) })}>やめる</Button>
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-line px-3 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div className="flex items-end gap-2">
          <VoiceInput
            key={listenKey}
            big
            label="話す"
            autoStart={listening}
            stopOnSilence
            onStop={() => setListening(false)}
            onText={(t) => {
              setListening(false);
              send(t);
            }}
          />
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(text);
              }
            }}
            rows={1}
            placeholder={pending ? "「はい」で実行・ちがう内容なら書き直し" : "話しかける・書く（Enterで送る）"}
            className="max-h-32 min-h-12 flex-1 resize-none rounded-2xl border border-line bg-surface-2 px-3 py-3 text-base outline-none [field-sizing:content] focus:border-ai"
          />
          <Button variant="ai" onClick={() => send(text)} disabled={!text.trim() || (busy && !pending)} className="h-12">
            送る
          </Button>
        </div>
        <label className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
          <input
            type="checkbox"
            checked={autoRun}
            onChange={(e) => {
              setAutoRun(e.target.checked);
              localStorage.setItem(LS_AUTO, e.target.checked ? "1" : "0");
            }}
          />
          確認なしで実行する（記録・タスク・日報など。金額や承認はソラは行いません）
        </label>
      </div>
      {/* 道具の数を画面に出さない（テスト用に保持） */}
      <span hidden data-tools={SORA_TOOLS.length} data-msgs={msgs.length} />
    </div>
  );
}
