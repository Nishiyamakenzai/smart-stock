"use client";
/** 社員アカウントの管理（クラウド運用時）：承認・権限・パスワード再設定・削除 */
import { useEffect, useState } from "react";
import { reloadMembers, signOut, useSession } from "@/lib/store/cloud";
import { ROLE_LABEL, type Role } from "@/lib/domain/types";
import { Badge, Button, Callout, Card, Field, Input, Select } from "./ui";
import { jpDate } from "@/lib/util/id";

type Row = { user_id: string; name: string; role: Role; approved: boolean; email?: string; created_at?: string };

async function patch(body: Record<string, unknown>) {
  const res = await fetch("/api/members", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(j.error ?? "変更できませんでした");
}

export function MembersPanel() {
  const session = useSession();
  const me = session.mode === "cloud" ? session.member : null;
  const admin = me?.role === "admin";
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const load = () =>
    reloadMembers()
      .then((r) => setRows(r as Row[]))
      .catch((e) => setErr(e.message));
  useEffect(() => {
    void load();
  }, []);
  const act = async (body: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return;
    setErr(null);
    try {
      await patch(body);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const pending = rows.filter((r) => !r.approved);
  const approved = rows.filter((r) => r.approved);

  return (
    <div className="space-y-4">
      {err && <Callout tone="danger">{err}</Callout>}
      {admin && pending.length > 0 && (
        <Card title={`承認待ち（${pending.length}人）`}>
          <ul className="divide-y divide-line">
            {pending.map((r) => (
              <li key={r.user_id} className="flex flex-wrap items-center gap-2 py-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{r.name}</div>
                  <div className="text-xs text-muted">
                    {r.email} ・ {jpDate(r.created_at)}登録
                  </div>
                </div>
                <Select defaultValue="sales" id={`role-${r.user_id}`} className="h-10 w-40">
                  {(Object.keys(ROLE_LABEL) as Role[]).map((x) => (
                    <option key={x} value={x}>
                      {ROLE_LABEL[x]}
                    </option>
                  ))}
                </Select>
                <Button variant="primary" onClick={() => void act({ userId: r.user_id, approved: true, role: (document.getElementById(`role-${r.user_id}`) as HTMLSelectElement).value })}>
                  承認する
                </Button>
                <Button variant="ghost" className="text-danger" onClick={() => void act({ userId: r.user_id, remove: true }, `${r.name}さんの登録を削除しますか？`)}>
                  削除
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="社員">
        <ul className="divide-y divide-line">
          {approved.map((r) => (
            <li key={r.user_id} className="flex flex-wrap items-center gap-2 py-3">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">
                  {r.name} {r.user_id === me?.user_id && <Badge tone="info">自分</Badge>}
                </div>
                {r.email && <div className="text-xs text-muted">{r.email}</div>}
              </div>
              {admin && r.user_id !== me?.user_id ? (
                <>
                  <Select value={r.role} onChange={(e) => void act({ userId: r.user_id, role: e.target.value })} className="h-10 w-40">
                    {(Object.keys(ROLE_LABEL) as Role[]).map((x) => (
                      <option key={x} value={x}>
                        {ROLE_LABEL[x]}
                      </option>
                    ))}
                  </Select>
                  <Button
                    size="sm"
                    onClick={() => {
                      const pw = prompt(`${r.name}さんの新しいパスワード（8文字以上）`);
                      if (pw) void act({ userId: r.user_id, newPassword: pw });
                    }}
                  >
                    パスワード再設定
                  </Button>
                  <Button size="sm" variant="ghost" className="text-danger" onClick={() => void act({ userId: r.user_id, approved: false }, `${r.name}さんの利用を停止しますか？（データは残ります）`)}>
                    利用停止
                  </Button>
                </>
              ) : (
                <Badge>{ROLE_LABEL[r.role]}</Badge>
              )}
            </li>
          ))}
        </ul>
        {admin && <p className="mt-3 text-xs text-muted">新しい社員には、このシステムのURLを伝えて「はじめての方はこちら」から登録してもらい、ここで承認してください。</p>}
      </Card>
      <PasswordCard />
    </div>
  );
}

function PasswordCard() {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  return (
    <Card title="自分のパスワード変更・ログアウト">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="現在のパスワード">
          <Input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
        </Field>
        <Field label="新しいパスワード（8文字以上）">
          <Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        </Field>
      </div>
      {msg && (
        <div className="mt-3">
          <Callout tone={msg.tone}>{msg.text}</Callout>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={!cur || next.length < 8}
          onClick={async () => {
            const res = await fetch("/api/auth/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current: cur, next }) });
            const j = (await res.json().catch(() => ({}))) as { error?: string };
            setMsg(res.ok ? { tone: "ok", text: "パスワードを変更しました" } : { tone: "danger", text: j.error ?? "変更できませんでした" });
            if (res.ok) (setCur(""), setNext(""));
          }}
        >
          変更する
        </Button>
        <Button onClick={() => void signOut()}>ログアウト</Button>
      </div>
    </Card>
  );
}
