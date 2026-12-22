"use client";
/** ログイン・新規登録・承認待ちの画面 */
import { useState } from "react";
import { lastCompanyCode, refreshMe, signIn, signOut, type Member } from "@/lib/store/cloud";
import { Button, Callout, Field, Input } from "./ui";

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="text-[12px] font-semibold tracking-[.25em] text-brand">NISHIYAMA OS</div>
          <div className="mt-1 text-sm text-muted">外装リフォーム会社の業務システム</div>
        </div>
        <div className="rounded-3xl border border-line bg-surface p-6 shadow-sm">{children}</div>
      </div>
    </div>
  );
}

type Mode = "login" | "join" | "company";
const TABS: { v: Mode; label: string }[] = [
  { v: "login", label: "ログイン" },
  { v: "join", label: "会社に参加" },
  { v: "company", label: "会社を新しく登録" },
];

/** 招待リンク（?join=会社ID）で開いたときの会社ID */
function inviteCode(): string {
  if (typeof location === "undefined") return "";
  return new URLSearchParams(location.search).get("join") ?? "";
}

export function LoginScreen() {
  const invite = inviteCode();
  const [mode, setMode] = useState<Mode>(invite ? "join" : "login");
  const [f, setF] = useState({ companyCode: invite || lastCompanyCode(), companyName: "", name: "", loginId: "", email: "", password: "", password2: "" });
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const isNew = mode !== "login";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (isNew && f.password !== f.password2) return setErr("確認用のパスワードが一致しません");
    setBusy(true);
    try {
      if (mode === "login") await signIn({ kind: "login", companyCode: f.companyCode, loginId: f.loginId, password: f.password });
      else if (mode === "join") await signIn({ kind: "join", companyCode: f.companyCode, name: f.name, loginId: f.loginId, email: f.email || undefined, password: f.password });
      else await signIn({ kind: "company", companyName: f.companyName, companyCode: f.companyCode, name: f.name, loginId: f.loginId, email: f.email || undefined, password: f.password });
      if (invite) history.replaceState(null, "", location.pathname);
    } catch (er) {
      setErr(er instanceof Error ? er.message : String(er));
    } finally {
      setBusy(false);
    }
  };
  const pwType = showPw ? "text" : "password";
  return (
    <Frame>
      <div className="mb-5 grid grid-cols-3 gap-1 rounded-2xl bg-bg p-1 text-sm" role="tablist">
        {TABS.map((t) => (
          <button key={t.v} type="button" role="tab" aria-selected={mode === t.v} onClick={() => (setMode(t.v), setErr(null))} className={mode === t.v ? "rounded-xl bg-surface py-2 font-semibold shadow-sm" : "rounded-xl py-2 text-muted"}>
            {t.label}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-3">
        {mode === "company" && (
          <Field label="会社名">
            <Input value={f.companyName} onChange={(e) => set("companyName", e.target.value)} autoComplete="organization" placeholder="例：株式会社〇〇塗装" required />
          </Field>
        )}
        <Field label="会社ID" hint={mode === "company" ? "ログインのときに使います。英小文字・数字・ハイフン3〜20文字（例：maruyama-tosou）" : mode === "join" ? "会社の管理者から聞いた会社IDを入れてください" : undefined}>
          <Input value={f.companyCode} onChange={(e) => set("companyCode", e.target.value.toLowerCase())} autoComplete="organization" autoCapitalize="none" spellCheck={false} placeholder="例：nishiyama" required={mode !== "login"} />
        </Field>
        {isNew && (
          <Field label="お名前">
            <Input value={f.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" placeholder="例：山田 太郎" required />
          </Field>
        )}
        <Field label={mode === "login" ? "ログインID（またはメールアドレス）" : "ログインID"} hint={isNew ? "英数字3文字以上（例：yamada）。メールアドレスでもかまいません" : undefined}>
          <Input value={f.loginId} onChange={(e) => set("loginId", e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required />
        </Field>
        {isNew && (
          <Field label="メールアドレス（任意）">
            <Input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" inputMode="email" />
          </Field>
        )}
        <Field label={isNew ? "パスワード（8文字以上）" : "パスワード"}>
          <Input type={pwType} value={f.password} onChange={(e) => set("password", e.target.value)} autoComplete={isNew ? "new-password" : "current-password"} minLength={isNew ? 8 : 1} required />
        </Field>
        {isNew && (
          <Field label="パスワード（確認のためもう一度）">
            <Input type={pwType} value={f.password2} onChange={(e) => set("password2", e.target.value)} autoComplete="new-password" minLength={8} required />
          </Field>
        )}
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} /> パスワードを表示する
        </label>
        {err && <Callout tone="danger">{err}</Callout>}
        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
          {busy ? "確認しています…" : mode === "login" ? "ログイン" : mode === "join" ? "参加を申し込む" : "会社を登録してはじめる"}
        </Button>
      </form>
      <p className="mt-4 text-xs text-muted">
        {mode === "login" && "パスワードを忘れた場合は、会社の管理者に再設定を頼んでください。以前からメールアドレスでログインしている方は、会社IDが空欄でもログインできます。"}
        {mode === "join" && "申し込むと、会社の管理者が承認したあとに使えるようになります。"}
        {mode === "company" && "登録した方がこの会社の管理者になります。社員の方には、会社IDを伝えて「会社に参加」から申し込んでもらうか、管理者が設定画面でアカウントを作ってください。会社ごとにデータは完全に分かれます。"}
      </p>
    </Frame>
  );
}

export function PendingScreen({ member }: { member: Member }) {
  const [busy, setBusy] = useState(false);
  return (
    <Frame>
      <h1 className="mb-2 text-xl font-bold">管理者の承認待ちです</h1>
      <p className="text-sm text-muted">
        {member.company_name && `${member.company_name}への`}
        {member.name}さん（ログインID：{member.login_id ?? member.email}）の参加の申し込みを受け付けました。会社の管理者が「設定 → ユーザー・権限」で承認すると使えるようになります。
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
