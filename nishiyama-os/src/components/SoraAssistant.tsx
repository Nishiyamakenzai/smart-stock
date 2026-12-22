"use client";
/**
 * ソラ：話しかけるだけで記録・登録・画面移動ができるアシスタント（どの画面にもある）
 * - 🎤 を押すとすぐに聞き始め、話し終わると自動で読み取って提案を出す
 * - 追客の記録・新規問合せ・状況の変更・日報（終わった工程）・在庫の入出庫・画面を開く
 * 解析結果は「提案」として表示し、人が「実行」を押すまでデータは変わらない。
 */
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { visibleCases } from "@/lib/store/selectors";
import { runAssistantAction } from "@/lib/store/actions-sales";
import { callAi } from "@/lib/ai/client";
import type { AssistantAction, AssistantResult } from "@/lib/domain/assistant";
import { Badge, Button, Callout, Modal, Textarea, cx } from "./ui";
import { VoiceInput } from "./VoiceInput";
import { jpDate, todayIso } from "@/lib/util/id";
import { readDailyFor, saveDaily } from "@/lib/store/actions-daily";
import { peekSnapshot } from "@/lib/store/smartstock";
import { stockMove } from "@/lib/store/extsync";
import { findPage, findStockMove } from "@/lib/domain/sora-extra";
import { getState } from "@/lib/store/state";
import { pageProposals, type PageProposal } from "@/lib/sora/page-handlers";
import { checkDuplicates } from "./cases/DupCheck";
import { importAndonCase } from "@/lib/store/extsync";
import { aiStatus } from "@/lib/ai/client";
import { SoraChat } from "./sora/SoraChat";

/** ソラが画面側で読み取る追加の操作（日報・在庫・画面を開く） */
type Extra =
  | { kind: "siteDone"; caseId: string; label: string; steps: { no: string; name: string }[]; text: string }
  | { kind: "stockMove"; itemId: string; type: "in" | "out"; amount: number; label: string; reason: string }
  | { kind: "open"; href: string; label: string }
  | { kind: "page"; p: PageProposal }
  | { kind: "useAndon"; extId: string; label: string };

function extrasOf(text: string): Extra[] {
  const s = getState();
  const out: Extra[] = [];
  const d = readDailyFor(s, text, todayIso());
  if (d && d.read.doneSteps.length) out.push({ kind: "siteDone", caseId: d.site.c.id, label: d.site.label, steps: d.read.doneSteps.map((x) => ({ no: x.no, name: x.name })), text });
  const snap = peekSnapshot();
  const mv = snap ? findStockMove(text, snap.items) : null;
  if (mv) out.push({ kind: "stockMove", ...mv, reason: d ? `${d.site.label}で使用` : text.slice(0, 60) });
  const pg = findPage(text);
  if (pg) out.push({ kind: "open", ...pg });
  return out;
}

const EXAMPLES = [
  "森様邸、外壁の中塗りが終わりました",
  "カーボングレーを半缶使った",
  "在庫を見せて",
  "山田様に電話した。家族と相談するとのこと。来週金曜にもう一度連絡",
  "新規で田中様から問合せ。チラシを見て。富士吉田市松山、電話090-1234-5678、屋根の塗装",
  "富士見ハイツ、LINEで見積を送った",
  "池田様、契約になった！",
  "追客が必要なのは誰？",
  "佐藤様の見積を開いて",
  "（発注書の画面で）屋根の高圧洗浄の分も足して",
];

export function SoraAssistant() {
  const s = useAppState();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(AssistantResult & { mode: string }) | null>(null);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [done, setDone] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [listen, setListen] = useState(false);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [pickedX, setPickedX] = useState<boolean[]>([]);
  const [openKey, setOpenKey] = useState(0);
  /** AIのキーがあるときは、考えて実行する会話型のソラを使う */
  const [agent, setAgent] = useState(false);
  const [chat, setChat] = useState({ open: false, voice: false, key: 0 });
  useEffect(() => {
    void aiStatus().then((r) => setAgent(r.mode === "claude"));
  }, []);

  const agentRef = useRef(false);
  agentRef.current = agent;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (agentRef.current) setChat((c) => ({ open: true, voice: false, key: c.key + 1 }));
        else setOpen(true);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (!s) return null;
  const cases = visibleCases(s);
  const currentCaseId = pathname?.match(/^\/cases\/([^/?#]+)/)?.[1];
  const ids = new Set(cases.map((c) => c.customerId));
  const customers = s.customers.filter((c) => ids.has(c.id));

  const reset = () => {
    setResult(null);
    setExtras([]);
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
        { text: input, today: todayIso(), cases: cases.map((c) => ({ id: c.id, customerId: c.customerId, title: c.title, status: c.status })), customers: customers.map((c) => ({ id: c.id, name: c.name })), currentCaseId: currentCaseId && cases.some((c) => c.id === currentCaseId) ? currentCaseId : undefined },
        "assistant",
      );
      // いま開いている画面ならではの操作（発注書の数量を直す など）
      const pg = pageProposals(input);
      const ex: Extra[] = [...pg.proposals.map((p) => ({ kind: "page" as const, p })), ...extrasOf(input)];
      const fallbackOnly = r.data.result.notes.some((n) => /読み取れなかった|分かりませんでした/.test(n));
      // 日報・在庫・画面を開く・画面の操作が読み取れたときは、それとかぶる「案件を開く」だけの提案は外す
      const actions = ex.length && fallbackOnly ? r.data.result.actions.filter((a) => a.kind !== "navigate") : r.data.result.actions;
      const notes = ex.length ? r.data.result.notes.filter((n) => !/読み取れなかった|分かりませんでした/.test(n)) : [...r.data.result.notes.filter((n) => !(pg.notes.length && /読み取れなかった|分かりませんでした/.test(n))), ...pg.notes];
      // 新規問合せ：ANDON・COATEX・このシステムに同じ案件があれば知らせ、登録はチェックを外しておく（既存のものを使う提案を出す）
      const dupOff = new Set<number>();
      const dupX: number[] = [];
      for (const [i, a] of actions.entries()) {
        if (a.kind !== "createInquiry") continue;
        const hits = await checkDuplicates({ name: a.customerName, phone: a.phone, address: a.address }).catch(() => []);
        if (!hits.length) continue;
        dupOff.add(i);
        for (const h of hits) {
          if (h.kind !== "coatex") dupX.push(ex.length);
          if (h.kind === "nos") ex.push({ kind: "open", href: `/cases/${h.caseId}`, label: `すでにある案件を使う：${h.label}（${h.fromAndon ? "ANDONから取込済み" : "このシステム"}）` });
          else if (h.kind === "andon") ex.push({ kind: "useAndon", extId: h.extId, label: `ANDONにある案件を使う：${h.label}` });
        }
        notes.push(`${a.customerName}様と同じ案件が すでにあります（${[...new Set(hits.map((h) => (h.kind === "coatex" ? "旧COATEX" : h.kind === "andon" || (h.kind === "nos" && h.fromAndon) ? "ANDON" : "このシステム")))].join("・")}）。新しく登録すると ANDON・旧COATEX でダブります。同じ案件なら下の「すでにある案件を使う」を、それでも登録するなら「新規問合せを登録」にチェックを入れて実行してください。${hits.some((h) => h.kind === "coatex") ? "旧COATEXの案件とつなげたいときは「案件登録」の画面から登録してください。" : ""}`);
      }
      setResult({ ...r.data.result, actions, notes, mode: r.mode });
      // 画面の操作があるときは、追客の記録などはチェックを外しておく（必要なら人が入れる）
      setPicked(actions.map((_, i) => !pg.proposals.length && !dupOff.has(i)));
      setExtras(ex);
      // すでにある案件を使う提案は、いちばん上だけチェックしておく
      setPickedX(ex.map((x, i) => (x.kind === "page" ? x.p.checked !== false : dupX.includes(i) ? i === dupX[0] : true)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const execute = async () => {
    if (!result) return;
    const msgs: string[] = [];
    let href: string | undefined;
    const me = s.users.find((u) => u.id === s.currentUserId);
    for (const [i, x] of extras.entries()) {
      if (!pickedX[i]) continue;
      try {
        if (x.kind === "siteDone") {
          const names = saveDaily(x.caseId, x.steps.map((y) => y.no), todayIso(), x.text, me?.name ?? "");
          msgs.push(names.length ? `${x.label}：${names.join("・")} を今日の日付で完了にしました（工程表・案件進捗も進みます）` : `${x.label} の日報を保存しました`);
        } else if (x.kind === "stockMove") {
          await stockMove(x.itemId, x.type, x.amount, x.reason);
          msgs.push(`${x.label} を ${x.amount} ${x.type === "in" ? "入庫" : "出庫"}しました（スマートストックにも入りました）`);
        } else if (x.kind === "page") msgs.push(x.p.run());
        else if (x.kind === "useAndon") {
          const id = await importAndonCase(x.extId);
          msgs.push(`${x.label.replace(/^ANDONにある案件を使う：/, "")} をANDONから取り込みました（新しくは作っていません）`);
          href ??= `/cases/${id}`;
        }
        else href ??= x.href;
      } catch (e) {
        msgs.push(`失敗：${e instanceof Error ? e.message : String(e)}`);
      }
    }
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
      }, result.actions.every((a) => a.kind === "navigate") && extras.every((x) => x.kind === "open") ? 0 : 900);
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
      <div className="no-print fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex items-center gap-2 lg:right-8 lg:bottom-8">
        <button
          onClick={() => {
            if (agent) return setChat((c) => ({ open: true, voice: true, key: c.key + 1 }));
            reset();
            setText("");
            setListen(true);
            setOpenKey((k) => k + 1);
            setOpen(true);
          }}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-ai text-2xl text-white shadow-xl shadow-ai/30 transition active:scale-95"
          aria-label="声で話しかける（押すとすぐ聞き始めます）"
          title="押すとすぐ聞き始めます"
        >
          🎤
        </button>
        <button
          onClick={() => {
            if (agent) return setChat((c) => ({ open: !c.open, voice: false, key: c.key + 1 }));
            setListen(false);
            setOpenKey((k) => k + 1);
            setOpen(true);
          }}
          className="flex h-14 items-center gap-2 rounded-full bg-ai px-5 text-white shadow-xl shadow-ai/30 transition active:scale-95"
          aria-label="ソラに話しかける"
        >
          <span className="text-xl">✦</span>
          <span className="font-semibold">ソラ</span>
        </button>
      </div>
      <SoraChat open={chat.open} startVoice={chat.voice} voiceKey={chat.key} onClose={() => setChat((c) => ({ ...c, open: false }))} />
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
          <p className="text-sm text-muted">話したこと・書いたことから、追客の記録・新規問合せ・日報（終わった工程）・在庫の入出庫・画面を開く・いま開いている発注書や見積の数量直し などの操作を提案します。案件の画面で話すと、名前を言わなくても「この案件」のこととして受け取ります。内容を確認して「実行」を押すまで、データは変わりません。</p>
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
            <VoiceInput
              key={openKey}
              label="話す"
              autoStart={listen}
              stopOnSilence={listen}
              onText={(t) => {
                if (listen) {
                  // 🎤から開いたとき：話し終わったらそのまま読み取る
                  setListen(false);
                  setText(t);
                  void analyze(t);
                } else setText((x) => (x ? `${x} ${t}` : t));
              }}
            />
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
              {extras.map((x, i) => (
                <label key={`x${i}`} className={cx("flex cursor-pointer gap-3 rounded-2xl border p-3", pickedX[i] ? "border-ai bg-ai/5" : "border-line opacity-60")}>
                  <input type="checkbox" checked={!!pickedX[i]} onChange={(e) => setPickedX((p) => p.map((v, k) => (k === i ? e.target.checked : v)))} className="mt-1 h-5 w-5 accent-[var(--color-ai)]" />
                  <div className="min-w-0">
                    <div className="font-semibold">
                      <span className="mr-1.5 text-ai">{x.kind === "siteDone" ? "✔" : x.kind === "stockMove" ? "▦" : x.kind === "page" ? x.p.icon : x.kind === "useAndon" ? "⇄" : "→"}</span>
                      {x.kind === "siteDone" ? `日報：${x.label} の工程を完了に` : x.kind === "stockMove" ? `在庫を${x.type === "in" ? "入庫" : "出庫"}：${x.amount}` : x.kind === "page" ? x.p.title : x.label}
                    </div>
                    <div className="text-sm text-muted">{x.kind === "siteDone" ? x.steps.map((y) => y.name).join("・") : x.kind === "stockMove" ? `${x.label}（スマートストックにも入ります）` : x.kind === "page" ? x.p.lines.join(" / ") : ""}</div>
                  </div>
                </label>
              ))}
              {result.notes.map((n) => (
                <Callout key={n} tone="warn">
                  {n}
                </Callout>
              ))}
              {(result.actions.length > 0 || extras.length > 0) && (
                <Button variant="primary" size="lg" className="w-full" onClick={() => void execute()} disabled={!picked.some(Boolean) && !pickedX.some(Boolean)}>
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
