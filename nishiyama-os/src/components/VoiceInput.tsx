"use client";
/**
 * 音声入力
 * - Web Speech API（iPad Safari / Chrome）でリアルタイム文字起こし
 * - 非対応ブラウザでは録音のみ（MediaRecorder）。音声ファイルは保存され、将来サーバー側の文字起こしAPIで処理する
 */
import { useEffect, useRef, useState } from "react";
import { Button, cx } from "./ui";

type SR = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

function getSR(): (new () => SR) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceInput({
  onText,
  onAudio,
  label = "音声で記録",
  autoStart = false,
  stopOnSilence = false,
}: {
  onText: (text: string) => void;
  onAudio?: (blob: Blob) => void;
  label?: string;
  /** 表示されたらすぐに聞き始める */
  autoStart?: boolean;
  /** 話し終わって少し黙ったら自動で止めて文字にする */
  stopOnSilence?: boolean;
}) {
  const [rec, setRec] = useState(false);
  const [interim, setInterim] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const srRef = useRef<SR | null>(null);
  const mrRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const finalText = useRef("");
  const interimRef = useRef("");
  const done = useRef(true);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  /** 文字にしたものを1回だけ渡す（止めたとき・ブラウザが自動で止めたとき） */
  const deliver = () => {
    if (done.current) return;
    done.current = true;
    const text = (finalText.current || interimRef.current).trim();
    if (text) onTextRef.current(text);
    interimRef.current = "";
    setInterim("");
  };

  useEffect(() => setSupported(!!getSR()), []);

  const start = async () => {
    setErr(null);
    finalText.current = "";
    interimRef.current = "";
    done.current = false;
    setInterim("");
    // 録音（音声ファイルとして保存）
    if (onAudio && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mr = new MediaRecorder(stream);
        chunks.current = [];
        mr.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
        mr.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          if (chunks.current.length) onAudio(new Blob(chunks.current, { type: mr.mimeType || "audio/webm" }));
        };
        mr.start();
        mrRef.current = mr;
      } catch {
        setErr("マイクを使用できません（ブラウザの許可設定をご確認ください）");
      }
    }
    const Ctor = getSR();
    if (Ctor) {
      const sr = new Ctor();
      sr.lang = "ja-JP";
      sr.continuous = !stopOnSilence;
      sr.interimResults = true;
      sr.onresult = (e) => {
        let it = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText.current += r[0].transcript;
          else it += r[0].transcript;
        }
        interimRef.current = finalText.current + it;
        setInterim(interimRef.current);
      };
      sr.onerror = (e) => setErr(e.error === "not-allowed" ? "マイクの使用が許可されていません" : `音声認識エラー: ${e.error}`);
      sr.onend = () => {
        if (mrRef.current && mrRef.current.state !== "inactive") mrRef.current.stop();
        mrRef.current = null;
        srRef.current = null;
        setRec(false);
        deliver();
      };
      try {
        sr.start();
        srRef.current = sr;
      } catch {
        setErr("音声認識を開始できませんでした");
      }
    }
    setRec(true);
  };

  const stop = () => {
    srRef.current?.stop();
    srRef.current = null;
    if (mrRef.current && mrRef.current.state !== "inactive") mrRef.current.stop();
    mrRef.current = null;
    setRec(false);
    deliver();
  };

  // 表示されたらすぐに聞き始める（ソラのマイクボタンから開いたとき）
  const started = useRef(false);
  useEffect(() => {
    if (autoStart && !started.current) {
      started.current = true;
      void start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  return (
    <div>
      <Button variant={rec ? "danger" : "secondary"} onClick={rec ? stop : start} className="min-w-40">
        <span className={cx("h-2.5 w-2.5 rounded-full", rec ? "animate-pulse bg-white" : "bg-danger")} />
        {rec ? "停止して保存" : label}
      </Button>
      {rec && <div className="mt-2 min-h-6 rounded-lg bg-surface-2 px-3 py-2 text-sm">{interim || <span className="text-muted">話してください…</span>}</div>}
      {supported === false && !rec && <div className="mt-1 text-xs text-muted">このブラウザは文字起こしに非対応です（録音のみ保存されます）</div>}
      {err && <div className="mt-1 text-xs text-danger">{err}</div>}
    </div>
  );
}
