"use client";
/** 自分のアカウント：名前・ログインID・メール、パスワード変更、ログアウト */
import Link from "next/link";
import { useState } from "react";
import { refreshMe, signOut, useSession } from "@/lib/store/cloud";
import { ROLE_LABEL } from "@/lib/domain/types";
import { Button, Callout, Card, Field, Input, PageHeader } from "@/components/ui";

type Msg = { tone: "ok" | "danger"; text: string } | null;

async function patchMe(body: Record<string, unknown>) {
  const res = await fetch("/api/auth/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(j.error ?? "変更できませんでした");
}

export default function AccountPage() {
  const session = useSession();
  const me = session.mode === "cloud" ? session.member : null;
  if (session.mode === "local")
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="アカウント" />
        <Callout>この画面はクラウド（社員でデータを共有する運用）のときに使います。いまは「この端末だけに保存」で動いています。</Callout>
      </div>
    );
  if (!me) return null;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="アカウント" subtitle={`${me.company_name ?? ""}　${ROLE_LABEL[me.role]}`} />
      <Card title="会社">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-xs text-muted">会社名</dt>
            <dd className="font-semibold">{me.company_name || "―"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">会社ID（ログインのときに入れるもの）</dt>
            <dd className="num font-semibold">{me.company_code || "―"}</dd>
          </div>
        </dl>
        {me.role === "admin" && (
          <p className="mt-3 text-xs text-muted">
            社員の追加・承認は{" "}
            <Link href="/settings?tab=users" className="text-accent">
              設定 → ユーザー・権限
            </Link>{" "}
            から行えます。
          </p>
        )}
      </Card>
      <ProfileCard key={me.user_id + (me.login_id ?? "") + me.name} init={{ name: me.name, loginId: me.login_id ?? me.email ?? "", email: me.email ?? "" }} />
      <PasswordCard />
      <Card title="ログアウト">
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => void signOut()}>
            ログアウト
          </Button>
          <Button onClick={() => confirm("この端末を含め、ログインしているすべての端末からログアウトしますか？") && void signOut(true)}>すべての端末からログアウト</Button>
        </div>
        <p className="mt-2 text-xs text-muted">まだ送っていない入力があれば、ログアウトの前に送ってから終わります。スマホをなくしたときは、別の端末で「すべての端末からログアウト」を押してください。</p>
      </Card>
    </div>
  );
}

function ProfileCard({ init }: { init: { name: string; loginId: string; email: string } }) {
  const [v, setV] = useState(init);
  const [msg, setMsg] = useState<Msg>(null);
  const changed = v.name !== init.name || v.loginId !== init.loginId || v.email !== init.email;
  return (
    <Card title="自分の情報">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="お名前（画面や書類の担当者名に出ます）">
          <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} autoComplete="name" />
        </Field>
        <Field label="ログインID">
          <Input value={v.loginId} onChange={(e) => setV({ ...v, loginId: e.target.value })} autoComplete="username" autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="メールアドレス（任意）" className="sm:col-span-2">
          <Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} autoComplete="email" />
        </Field>
      </div>
      {msg && (
        <div className="mt-3">
          <Callout tone={msg.tone}>{msg.text}</Callout>
        </div>
      )}
      <div className="mt-3">
        <Button
          variant="primary"
          disabled={!changed || !v.name.trim() || v.loginId.trim().length < 3}
          onClick={async () => {
            try {
              await patchMe({ name: v.name, loginId: v.loginId, email: v.email });
              await refreshMe();
              setMsg({ tone: "ok", text: "保存しました" });
            } catch (e) {
              setMsg({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
            }
          }}
        >
          保存する
        </Button>
      </div>
    </Card>
  );
}

function PasswordCard() {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [next2, setNext2] = useState("");
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const t = show ? "text" : "password";
  const mismatch = next2.length > 0 && next !== next2;
  return (
    <Card title="パスワードを変える">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="今のパスワード">
          <Input type={t} value={cur} onChange={(e) => (setCur(e.target.value), setMsg(null))} autoComplete="current-password" />
        </Field>
        <Field label="新しいパスワード（8文字以上）">
          <Input type={t} value={next} onChange={(e) => (setNext(e.target.value), setMsg(null))} autoComplete="new-password" />
        </Field>
        <Field label="新しいパスワード（確認）">
          <Input type={t} value={next2} onChange={(e) => (setNext2(e.target.value), setMsg(null))} autoComplete="new-password" />
        </Field>
      </div>
      <label className="mt-2 flex items-center gap-2 text-xs text-muted">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> パスワードを表示する
      </label>
      {mismatch && <p className="mt-2 text-xs text-danger">確認用のパスワードが一致しません</p>}
      {msg && (
        <div className="mt-3">
          <Callout tone={msg.tone}>{msg.text}</Callout>
        </div>
      )}
      <div className="mt-3">
        <Button
          variant="primary"
          disabled={!cur || next.length < 8 || next !== next2}
          onClick={async () => {
            try {
              await patchMe({ current: cur, next });
              setCur("");
              setNext("");
              setNext2("");
              setMsg({ tone: "ok", text: "パスワードを変えました。ほかの端末は、新しいパスワードでもう一度ログインしてください" });
            } catch (e) {
              setMsg({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
            }
          }}
        >
          変更する
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted">パスワードを忘れたときは、会社の管理者に「設定 → ユーザー・権限」で再設定してもらってください。</p>
    </Card>
  );
}
