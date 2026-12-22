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
  abort?: () => void;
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
  silenceMs = 1600,
  big = false,
  onStop,
}: {
  onText: (text: string) => void;
  onAudio?: (blob: Blob) => void;
  label?: string;
  /** 表示されたらすぐに聞き始める */
  autoStart?: boolean;
  /** 話し終わって少し黙ったら自動で止めて文字にする */
  stopOnSilence?: boolean;
  /** 黙ってから止めるまで（ミリ秒） */
  silenceMs?: number;
  /** 丸い大きなマイクボタンで出す */
  big?: boolean;
  /** 聞き終わった（文字があってもなくても） */
  onStop?: () => void;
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

  const silence = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wantRef = useRef(false);
  const lastHeard = useRef(0);
  const restarts = useRef(0);
  const clearSilence = () => {
    if (silence.current) clearTimeout(silence.current);
    silence.current = null;
  };
  /** 話し終わって黙ったら止める（途中の短い間では止めない） */
  const armSilence = () => {
    if (!stopOnSilence) return;
    clearSilence();
    const hasText = !!(finalText.current || interimRef.current).trim();
    silence.current = setTimeout(() => stop(), hasText ? silenceMs : 9000);
  };

  const startSR = () => {
    const Ctor = getSR();
    if (!Ctor) return;
    const sr = new Ctor();
    sr.lang = "ja-JP";
    // 1回の間で止まらないよう、ずっと聞く。止めるのはこちらで決める
    sr.continuous = true;
    sr.interimResults = true;
    const base = finalText.current;
    let fin = "";
    sr.onresult = (e) => {
      let it = "";
      fin = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) fin += r[0].transcript;
        else it += r[0].transcript;
      }
      finalText.current = base + fin;
      interimRef.current = finalText.current + it;
      setInterim(interimRef.current);
      lastHeard.current = Date.now();
      armSilence();
    };
    sr.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      wantRef.current = false;
      setErr(
        e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "マイクの使用が許可されていません（ブラウザの設定でこのサイトのマイクを「許可」にしてください）"
          : e.error === "audio-capture"
            ? "マイクが見つかりません（ほかのアプリが使っていないか確認してください）"
            : e.error === "network"
              ? "音声の文字起こしに接続できませんでした（電波を確認してください）"
              : `音声認識エラー: ${e.error}`,
      );
    };
    sr.onend = () => {
      srRef.current = null;
      // ブラウザが勝手に止めたとき（数十秒たった・少し黙った など）は、続けて聞き直す
      if (wantRef.current && restarts.current < 20) {
        restarts.current++;
        try {
          startSR();
          return;
        } catch {
          /* 下で終わらせる */
        }
      }
      finish();
    };
    try {
      sr.start();
      srRef.current = sr;
    } catch {
      setErr("音声認識を開始できませんでした");
    }
  };

  const finish = () => {
    clearSilence();
    wantRef.current = false;
    if (mrRef.current && mrRef.current.state !== "inactive") mrRef.current.stop();
    mrRef.current = null;
    setRec(false);
    deliver();
    onStop?.();
  };

  const start = async () => {
    setErr(null);
    finalText.current = "";
    interimRef.current = "";
    done.current = false;
    restarts.current = 0;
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
    wantRef.current = true;
    lastHeard.current = Date.now();
    startSR();
    armSilence();
    setRec(true);
  };

  const stop = () => {
    wantRef.current = false;
    clearSilence();
    const sr = srRef.current;
    srRef.current = null;
    try {
      sr?.stop();
    } catch {}
    finish();
  };
  useEffect(() => () => {
    wantRef.current = false;
    clearSilence();
    try {
      srRef.current?.abort?.();
    } catch {}
  }, []);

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
      {big ? (
        <button
          type="button"
          onClick={rec ? stop : start}
          aria-label={rec ? "話し終わった" : label}
          className={cx("flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl text-white shadow-lg transition active:scale-95", rec ? "animate-pulse bg-danger" : "bg-ai")}
        >
          {rec ? "■" : "🎤"}
        </button>
      ) : (
      <Button variant={rec ? "danger" : "secondary"} onClick={rec ? stop : start} className="min-w-40">
        <span className={cx("h-2.5 w-2.5 rounded-full", rec ? "animate-pulse bg-white" : "bg-danger")} />
        {rec ? "停止して保存" : label}
      </Button>
      )}
      {rec && !big && <div className="mt-2 min-h-6 rounded-lg bg-surface-2 px-3 py-2 text-sm">{interim || <span className="text-muted">話してください…</span>}</div>}
      {supported === false && !rec && <div className="mt-1 text-xs text-muted">このブラウザは文字起こしに非対応です（録音のみ保存されます）</div>}
      {err && <div className="mt-1 text-xs text-danger">{err}</div>}
    </div>
  );
}
