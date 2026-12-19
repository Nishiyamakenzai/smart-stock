"use client";
/**
 * LINE の文面をつくって「送る手前」まで用意する。
 * 送信は、人が文面を確認してボタンを押したときだけ。
 */
import { useEffect, useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { logContact } from "@/lib/store/actions-sales";
import { patchCustomer } from "@/lib/store/actions";
import { defaultPurpose, LINE_MAX, LINE_PURPOSES, lineShareUrl, lineTemplate, OA_CHAT_URL, type LinePurpose } from "@/lib/domain/line";
import { linePost, useLineStatus, type LineFollower } from "@/lib/store/line";
import { addDays, todayIso } from "@/lib/util/id";
import { Button, Callout, Input, Modal, Select, Textarea, cx } from "@/components/ui";

const md = (d?: string) => (d ? `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日` : "");

export function LineComposer({ caseId }: { caseId: string }) {
  const s = useAppState()!;
  const c = s.cases.find((x) => x.id === caseId)!;
  const cu = s.customers.find((x) => x.id === c.customerId)!;
  const me = s.users.find((u) => u.id === s.currentUserId);
  const ct = s.contracts.find((x) => x.caseId === caseId && x.status === "締結済");
  const unpaid = ct?.payments.find((p) => !p.paidAt);
  const [st] = useLineStatus();
  const [purpose, setPurpose] = useState<LinePurpose>(defaultPurpose(c.status));
  const [date, setDate] = useState(purpose === "着工のご案内" && ct?.startDate ? md(ct.startDate) : c.surveyDate && purpose === "現地調査の日程" ? md(c.surveyDate) : "");
  const vars = useMemo(
    () => ({ customerName: cu.name, staffName: me?.name ?? "", brandName: s.company.brandName, companyPhone: s.company.tel, caseTitle: c.title.replace(/^.*?様邸\s*/, ""), date, amount: unpaid?.amount, dueDate: md(unpaid?.dueDate), reviewUrl: s.company.reviewUrl }),
    [cu.name, me?.name, s.company, c.title, date, unpaid],
  );
  const [text, setText] = useState(() => lineTemplate(purpose, vars));
  const [edited, setEdited] = useState(false);
  useEffect(() => {
    if (!edited) setText(lineTemplate(purpose, vars));
  }, [purpose, vars, edited]);
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const [retryKey, setRetryKey] = useState(() => crypto.randomUUID());

  const record = (how: string) => {
    logContact(caseId, { channel: "LINE", note: `【${how}】${text.slice(0, 120)}${text.length > 120 ? "…" : ""}`, nextActionDate: addDays(todayIso(), 7), nextAction: "LINEの返信を確認" });
    setMsg({ tone: "ok", text: `連絡履歴に記録しました（${how}）` });
    setOpened(false);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      return true;
    } catch {
      setMsg({ tone: "danger", text: "コピーできませんでした。文章を長押しして選択してください。" });
      return false;
    }
  };
  const push = async () => {
    if (!cu.lineUserId) return;
    setSending(true);
    try {
      await linePost("push", { to: cu.lineUserId, text, retryKey });
      setConfirm(false);
      setRetryKey(crypto.randomUUID());
      record("公式LINEで送信");
    } catch (e) {
      setMsg({ tone: "danger", text: (e as Error).message });
      setConfirm(false);
    } finally {
      setSending(false);
    }
  };

  const needsDate = ["現地調査の日程", "報告書・見積のご案内", "着工のご案内", "点検のご案内"].includes(purpose);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {LINE_PURPOSES.map((p) => (
          <button
            key={p}
            onClick={() => {
              setPurpose(p);
              setEdited(false);
              if (p === "着工のご案内" && ct?.startDate) setDate(md(ct.startDate));
            }}
            className={cx("h-9 rounded-full border px-3 text-sm", purpose === p ? "border-[#06C755] bg-[#06C755] text-white" : "border-line bg-surface")}
          >
            {p}
          </button>
        ))}
      </div>
      {needsDate && (
        <Input
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            setEdited(false);
          }}
          placeholder={purpose === "着工のご案内" ? "着工日（例：1月15日）" : "候補の日時（例：12月20日（土）10時〜）"}
        />
      )}
      <Textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setEdited(true);
        }}
        className="min-h-56 text-[15px] leading-relaxed"
      />
      <div className="flex justify-between text-xs text-muted">
        <span>文面は自由に直せます{edited && <button className="ml-2 text-accent" onClick={() => setEdited(false)}>ひな形に戻す</button>}</span>
        <span className={cx(text.length > LINE_MAX && "text-danger")}>{text.length}文字</span>
      </div>
      {msg && <Callout tone={msg.tone}>{msg.text}</Callout>}

      {/* 送る */}
      <div className="space-y-2 rounded-2xl border border-line bg-surface-2/60 p-3">
        <div className="text-sm font-semibold">送る（確認してから押してください）</div>
        {st?.connected && cu.lineUserId && (
          <Button className="w-full !bg-[#06C755] !text-white" size="lg" disabled={!text.trim() || text.length > LINE_MAX} onClick={() => setConfirm(true)}>
            公式LINEで送信（{cu.lineName ?? "紐付け済み"}）
          </Button>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <a
            href={lineShareUrl(text)}
            target="_blank"
            rel="noreferrer"
            onClick={() => setOpened(true)}
            className="inline-flex h-11 items-center justify-center rounded-xl border border-[#06C755] px-4 text-sm font-medium text-[#06C755]"
          >
            LINEアプリで送る（相手を選ぶだけ）
          </a>
          <button
            onClick={async () => {
              if (await copy()) {
                window.open(OA_CHAT_URL, "_blank", "noopener");
                setOpened(true);
              }
            }}
            className="inline-flex h-11 items-center justify-center rounded-xl border border-line bg-surface px-4 text-sm"
          >
            {copied ? "コピーしました ✓" : "コピーして公式LINEのチャットを開く"}
          </button>
        </div>
        {opened && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">LINEで送りましたか？</span>
            <Button size="sm" variant="primary" onClick={() => record("LINEで送信")}>
              送ったので記録する
            </Button>
          </div>
        )}
        {st?.connected && !cu.lineUserId && <LinkFollower customerId={cu.id} />}
        <p className="text-xs text-muted">PDF（見積書・請求書など）はLINEアプリで添付してください。このシステムが勝手に送ることはありません。</p>
      </div>

      {confirm && (
        <Modal
          open
          onClose={() => setConfirm(false)}
          title="この内容で送信しますか？"
          footer={
            <>
              <Button onClick={() => setConfirm(false)}>やめる</Button>
              <Button variant="primary" className="!bg-[#06C755]" disabled={sending} onClick={() => void push()}>
                {sending ? "送信中…" : "送信する"}
              </Button>
            </>
          }
        >
          <div className="mb-2 text-sm">
            宛先：<b>{cu.name}様</b>（公式LINE：{cu.lineName ?? "―"}）
          </div>
          <div className="max-h-[50dvh] overflow-y-auto whitespace-pre-wrap rounded-2xl bg-[#E8F8EE] p-3 text-[15px] leading-relaxed text-neutral-900">{text}</div>
        </Modal>
      )}
    </div>
  );
}

/** 公式LINEの友だちとお客様を紐付ける */
export function LinkFollower({ customerId }: { customerId: string }) {
  const [list, setList] = useState<LineFollower[] | null>(null);
  const [sel, setSel] = useState("");
  const [err, setErr] = useState("");
  const load = async () => {
    try {
      setList((await linePost<{ followers: LineFollower[] }>("followers")).followers);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  if (!list)
    return (
      <button className="text-sm text-accent" onClick={() => void load()}>
        ＋ 公式LINEの友だちとこのお客様を紐付ける（紐付けるとここから送信できます）
      </button>
    );
  const f = list.find((x) => x.userId === sel);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={sel} onChange={(e) => setSel(e.target.value)} className="h-10 w-auto min-w-0 flex-1">
        <option value="">友だちを選ぶ（新しい順）</option>
        {list
          .filter((x) => !x.blocked)
          .map((x) => (
            <option key={x.userId} value={x.userId}>
              {x.name ?? "（名前なし）"} ・ {x.lastText ?? ""}
            </option>
          ))}
      </Select>
      <Button size="sm" disabled={!f} onClick={() => f && patchCustomer(customerId, { lineUserId: f.userId, lineName: f.name })}>
        紐付ける
      </Button>
      {!list.length && <span className="text-xs text-muted">まだ友だちの記録がありません（お客様からメッセージが届くと出てきます）</span>}
      {err && <span className="text-xs text-danger">{err}</span>}
    </div>
  );
}
