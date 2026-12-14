"use client";
/** ログイン・新規登録・承認待ちの画面 */
import { useState } from "react";
import { refreshMe, signIn, signOut, type Member } from "@/lib/store/cloud";
import { Button, Callout, Field, Input } from "./ui";

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="text-[12px] font-semibold tracking-[.25em] text-brand">NISHIYAMA OS</div>
          <div className="mt-1 text-lg font-semibold">プロタイムズ富士吉田店</div>
        </div>
        <div className="rounded-3xl border border-line bg-surface p-6 shadow-sm">{children}</div>
      </div>
    </div>
  );
}

export function LoginScreen() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await signIn(mode, { email, password, name: mode === "signup" ? name : undefined });
    } catch (er) {
      setErr(er instanceof Error ? er.message : String(er));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Frame>
      <h1 className="mb-4 text-xl font-bold">{mode === "login" ? "ログイン" : "はじめての方の登録"}</h1>
      <form onSubmit={submit} className="space-y-3">
        {mode === "signup" && (
          <Field label="お名前">
            <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="例：西山 太郎" required />
          </Field>
        )}
        <Field label="メールアドレス">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" required />
        </Field>
        <Field label={mode === "signup" ? "パスワード（8文字以上）" : "パスワード"}>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "signup" ? 8 : 1} required />
        </Field>
        {err && <Callout tone="danger">{err}</Callout>}
        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
          {busy ? "確認しています…" : mode === "login" ? "ログイン" : "登録する"}
        </Button>
      </form>
      <div className="mt-5 border-t border-line pt-4 text-center text-sm">
        {mode === "login" ? (
          <button className="text-accent" onClick={() => (setMode("signup"), setErr(null))}>
            はじめての方はこちら（社員登録）
          </button>
        ) : (
          <button className="text-accent" onClick={() => (setMode("login"), setErr(null))}>
            登録済みの方はログイン
          </button>
        )}
      </div>
      {mode === "signup" && <p className="mt-3 text-xs text-muted">最初に登録した方が管理者になります。2人目以降の方は、管理者が承認すると使えるようになります。</p>}
      {mode === "login" && <p className="mt-3 text-xs text-muted">パスワードを忘れた場合は、管理者に再設定を依頼してください。</p>}
    </Frame>
  );
}

export function PendingScreen({ member }: { member: Member }) {
  const [busy, setBusy] = useState(false);
  return (
    <Frame>
      <h1 className="mb-2 text-xl font-bold">管理者の承認待ちです</h1>
      <p className="text-sm text-muted">
        {member.name}さん（{member.email}）の登録を受け付けました。管理者が「設定 → ユーザー・権限」で承認すると使えるようになります。
      </p>
      <div className="mt-5 flex gap-2">
        <Button
          variant="primary"
          className="flex-1"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await refreshMe().catch(() => {});
            setBusy(false);
          }}
        >
          {busy ? "確認中…" : "承認されたか確認"}
        </Button>
        <Button onClick={() => void signOut()}>ログアウト</Button>
      </div>
    </Frame>
  );
}

export function BootError({ message }: { message: string }) {
  return (
    <Frame>
      <h1 className="mb-2 text-xl font-bold">サーバーに接続できません</h1>
      <p className="text-sm text-muted">通信状態を確認して、もう一度開いてください。</p>
      <p className="mt-2 text-xs text-muted">{message}</p>
      <Button variant="primary" className="mt-4 w-full" onClick={() => location.reload()}>
        再読み込み
      </Button>
    </Frame>
  );
}
