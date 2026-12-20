"use client";
/**
 * ソラ：いま開いている画面ならではの操作（発注書の数量を直す など）を、画面側から登録するしくみ
 * 画面が useSoraHandler で「この文ならこう直せます」を返す関数を登録し、ソラが話しかけられたときに呼ぶ。
 * ここでも提案をつくるだけ。人が「実行」を押したときに run() が呼ばれる。
 */
import { useEffect, useRef } from "react";

export interface PageProposal {
  icon: string;
  title: string;
  lines: string[];
  /** 最初からチェックを入れておくか（既定：入れる） */
  checked?: boolean;
  /** 実行して、結果のひとことを返す */
  run: () => string;
}
export type PageReply = { proposals: PageProposal[]; notes: string[] };
type Handler = (text: string) => PageReply | null;

const handlers = new Map<string, { current: Handler }>();
let seq = 0;

/** 画面のコンポーネントから登録する（表示中だけ有効） */
export function useSoraHandler(fn: Handler) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const id = `h${++seq}`;
    handlers.set(id, ref);
    return () => void handlers.delete(id);
  }, []);
}

/** ソラから呼ぶ：表示中の画面すべてに聞いて、提案をまとめる */
export function pageProposals(text: string): PageReply {
  const out: PageReply = { proposals: [], notes: [] };
  for (const h of handlers.values()) {
    try {
      const r = h.current(text);
      if (!r) continue;
      out.proposals.push(...r.proposals);
      out.notes.push(...r.notes);
    } catch {
      /* 画面側の失敗はソラ全体を止めない */
    }
  }
  // 同じ注意は1回だけ。提案があるなら「分からなかった」系の注意は出さない
  out.notes = [...new Set(out.notes)];
  if (out.proposals.length) out.notes = out.notes.filter((n) => !/分かりませんでした/.test(n));
  return out;
}

/** 明細の直し方（LineEdit）を、ソラの提案に変える */
export function lineEditProposals(
  r: { edits: import("@/lib/domain/line-voice").LineEdit[]; notes: string[] } | null,
  doc: string,
  apply: (e: import("@/lib/domain/line-voice").LineEdit) => void,
  checked = true,
): PageReply | null {
  if (!r) return null;
  const fmt = (n: number | null, unit: string) => (n === null ? "空" : `${n.toLocaleString("ja-JP")}${unit}`);
  return {
    notes: r.notes,
    proposals: r.edits.map((e, i) => ({
      icon: "✎",
      title: `${doc}${e.group ? `（${e.group}）` : ""}：${e.name} の${e.field === "qty" ? "数量" : "単価"}を ${fmt(e.from, e.unit)} → ${fmt(e.to, e.unit)}`,
      lines: [e.reason],
      checked: checked && i === 0,
      run: () => {
        apply(e);
        return `${e.name} の${e.field === "qty" ? "数量" : "単価"}を ${fmt(e.to, e.unit)} にしました（${doc}）`;
      },
    })),
  };
}
