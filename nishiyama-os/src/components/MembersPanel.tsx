"use client";
/** 社員アカウントの管理（クラウド運用時）：会社ID・招待リンク・社員の追加・承認・権限・ログインID・パスワード再設定・利用停止 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { refreshMe, reloadMembers, useSession } from "@/lib/store/cloud";
import { can } from "@/lib/domain/permissions";
import { ROLE_DESC, ROLE_LABEL, type Role } from "@/lib/domain/types";
import { Badge, Button, Callout, Card, Field, Input, Modal, Select } from "./ui";
import { jpDate, jpDateTime } from "@/lib/util/id";

type Row = { user_id: string; name: string; role: Role; approved: boolean; email?: string | null; login_id?: string; created_at?: string; last_login_at?: string | null };
type Company = { code: string; name: string; plan: string; members: number; pending?: number };
const ROLES = Object.keys(ROLE_LABEL) as Role[];

async function send(url: string, method: string, body: Record<string, unknown>) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(j.error ?? "変更できませんでした");
}

export function MembersPanel() {
  const session = useSession();
  const me = session.mode === "cloud" ? session.member : null;
  const admin = me?.role === "admin";
  const [rows, setRows] = useState<Row[]>([]);
  const [co, setCo] = useState<Company | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pwFor, setPwFor] = useState<Row | null>(null);
  const load = async () => {
    await reloadMembers()
      .then((r) => setRows(r as Row[]))
      .catch((e) => setErr(e.message));
    const r = await fetch("/api/company", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    if (r?.company) setCo(r.company);
  };
  useEffect(() => {
    void load();
  }, []);
  const act = async (body: Record<string, unknown>, confirmText?: string, done?: string) => {
    if (confirmText && !confirm(confirmText)) return;
    setErr(null);
    setOk(null);
    try {
      await send("/api/members", "PATCH", body);
      await load();
      if (done) setOk(done);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  // 一度も使っていない承認待ち＝参加の申し込み／使ったことがあって止めている＝利用停止
  const pending = rows.filter((r) => !r.approved && !r.last_login_at);
  const approved = rows.filter((r) => r.approved);
  const stopped = rows.filter((r) => !r.approved && !pending.includes(r));
  const invite = co && typeof location !== "undefined" ? `${location.origin}/?join=${co.code}` : "";

  return (
    <div className="space-y-4">
      {err && <Callout tone="danger">{err}</Callout>}
      {ok && <Callout tone="ok">{ok}</Callout>}
      {co && <CompanyCard co={co} admin={can(me?.role, "settings.edit")} invite={invite} onSaved={() => void load().then(() => refreshMe())} />}

      {admin && pending.length > 0 && (
        <Card title={`参加の申し込み（${pending.length}人）`}>
          <p className="mb-2 text-sm text-muted">役職を選んでから「承認する」を押してください。役職でできること：</p>
          <ul className="mb-3 space-y-0.5 rounded-xl bg-surface-2 p-3 text-xs">
            {ROLES.map((x) => (
              <li key={x}>
                <b>{ROLE_LABEL[x]}</b>：{ROLE_DESC[x]}
              </li>
            ))}
          </ul>
          <ul className="divide-y divide-line">
            {pending.map((r) => (
              <li key={r.user_id} className="flex flex-wrap items-center gap-2 py-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{r.name}</div>
                  <div className="text-xs text-muted">
                    ログインID {r.login_id}
                    {r.email && ` ・ ${r.email}`} ・ {jpDate(r.created_at)}申し込み
                  </div>
                </div>
                <Select defaultValue="" id={`role-${r.user_id}`} className="h-10 w-44" aria-label="役職">
                  <option value="" disabled>
                    役職を選ぶ
                  </option>
                  {ROLES.map((x) => (
                    <option key={x} value={x}>
                      {ROLE_LABEL[x]}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="primary"
                  onClick={() => {
                    const role = (document.getElementById(`role-${r.user_id}`) as HTMLSelectElement).value as Role;
                    if (!role) return alert("役職を選んでください");
                    void act({ userId: r.user_id, approved: true, role }, `${r.name}さんを「${ROLE_LABEL[role]}」で承認しますか？`, `${r.name}さんを${ROLE_LABEL[role]}で承認しました`);
                  }}
                >
                  承認する
                </Button>
                <Button variant="ghost" className="text-danger" onClick={() => void act({ userId: r.user_id, remove: true }, `${r.name}さんの申し込みを削除しますか？`)}>
                  断る
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card
        title={`社員（${approved.length}人）`}
        action={
          admin && (
            <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
              ＋ 社員のアカウントを作る
            </Button>
          )
        }
      >
        <ul className="divide-y divide-line">
          {approved.map((r) => (
            <li key={r.user_id} className="flex flex-wrap items-center gap-2 py-3">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">
                  {r.name} {r.user_id === me?.user_id && <Badge tone="info">自分</Badge>}
                </div>
                {admin && (
                  <div className="text-xs text-muted">
                    ログインID {r.login_id ?? r.email}
                    {r.email && r.email !== r.login_id && ` ・ ${r.email}`}
                    {` ・ 最終ログイン ${r.last_login_at ? jpDateTime(r.last_login_at) : "まだ"}`}
                  </div>
                )}
              </div>
              {admin && r.user_id !== me?.user_id ? (
                <>
                  <Select value={r.role} onChange={(e) => void act({ userId: r.user_id, role: e.target.value }, undefined, "権限を変えました")} className="h-10 w-36">
                    {ROLES.map((x) => (
                      <option key={x} value={x}>
                        {ROLE_LABEL[x]}
                      </option>
                    ))}
                  </Select>
                  <Button size="sm" onClick={() => setPwFor(r)}>
                    ID・パスワード
                  </Button>
                  <Button size="sm" variant="ghost" className="text-danger" onClick={() => void act({ userId: r.user_id, approved: false }, `${r.name}さんの利用を止めますか？（すぐログアウトされます。入力したデータは残ります）`, "利用を止めました")}>
                    利用停止
                  </Button>
                </>
              ) : (
                <Badge>{ROLE_LABEL[r.role]}</Badge>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">
          自分のパスワード変更・ログアウトは{" "}
          <Link href="/account" className="text-accent">
            アカウント
          </Link>{" "}
          の画面でできます。
        </p>
      </Card>

      {admin && stopped.length > 0 && (
        <Card title={`利用を止めている社員（${stopped.length}人）`}>
          <ul className="divide-y divide-line">
            {stopped.map((r) => (
              <li key={r.user_id} className="flex items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  {r.name} <span className="text-xs text-muted">（{r.login_id}）</span>
                </span>
                <Button size="sm" onClick={() => void act({ userId: r.user_id, approved: true }, undefined, `${r.name}さんの利用を再開しました`)}>
                  再開する
                </Button>
                <Button size="sm" variant="ghost" className="text-danger" onClick={() => void act({ userId: r.user_id, remove: true }, `${r.name}さんのアカウントを削除しますか？（入力したデータは残ります）`)}>
                  削除
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {adding && (
        <AddModal
          onClose={() => setAdding(false)}
          onDone={async (name, loginId) => {
            setAdding(false);
            await load();
            setOk(`${name}さんのアカウントを作りました。会社ID「${co?.code}」・ログインID「${loginId}」・最初のパスワードを本人に伝えてください（ログイン後にアカウント画面で変えられます）`);
          }}
        />
      )}
      {pwFor && (
        <IdPwModal
          row={pwFor}
          onClose={() => setPwFor(null)}
          onSave={async (b) => {
            await act({ userId: pwFor.user_id, ...b }, undefined, b.newPassword ? `${pwFor.name}さんのパスワードを再設定しました（ほかの端末はログアウトされます）` : "ログインIDを変えました");
            setPwFor(null);
          }}
        />
      )}
    </div>
  );
}

function CompanyCard({ co, admin, invite, onSaved }: { co: Company; admin: boolean; invite: string; onSaved: () => void }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState({ name: co.name, code: co.code });
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <Card title="会社" action={admin && !edit && <Button size="sm" variant="ghost" onClick={() => setEdit(true)}>変更</Button>}>
      {edit ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="会社名">
            <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
          </Field>
          <Field label="会社ID" hint="変えると、社員はログインのときに新しい会社IDを入れることになります">
            <Input value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toLowerCase() })} autoCapitalize="none" spellCheck={false} />
          </Field>
          {err && (
            <div className="sm:col-span-2">
              <Callout tone="danger">{err}</Callout>
            </div>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  await send("/api/company", "PATCH", { name: v.name, code: v.code });
                  setEdit(false);
                  onSaved();
                } catch (e) {
                  setErr(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              保存する
            </Button>
            <Button onClick={() => setEdit(false)}>やめる</Button>
          </div>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted">会社名</dt>
              <dd className="font-semibold">{co.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">会社ID</dt>
              <dd className="num text-lg font-bold">{co.code}</dd>
            </div>
          </dl>
          {admin && (
            <div className="mt-3 rounded-xl bg-bg p-3 text-sm">
              <div className="font-semibold">社員の増やし方</div>
              <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs text-muted">
                <li>下の招待リンクを社員に送る（LINEなど）→ 社員が開いて、名前・ログインID・パスワードを入れて申し込む → この画面で「承認する」</li>
                <li>または「＋ 社員のアカウントを作る」で管理者が作り、会社ID・ログインID・最初のパスワードを本人に伝える</li>
              </ol>
              <div className="mt-2 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-surface px-2 py-1.5 text-xs">{invite}</code>
                <Button
                  size="sm"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(invite).catch(() => {});
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  {copied ? "コピーしました" : "リンクをコピー"}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function AddModal({ onClose, onDone }: { onClose: () => void; onDone: (name: string, loginId: string) => void }) {
  const [v, setV] = useState({ name: "", loginId: "", email: "", password: "", role: "sales" as Role });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title="社員のアカウントを作る"
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button
            variant="primary"
            disabled={busy || !v.name.trim() || v.loginId.trim().length < 3 || v.password.length < 8}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await send("/api/members", "POST", v);
                onDone(v.name, v.loginId);
              } catch (e) {
                setErr(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            作る
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="お名前">
          <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="例：山田 太郎" />
        </Field>
        <Field label="権限">
          <Select value={v.role} onChange={(e) => setV({ ...v, role: e.target.value as Role })}>
            {ROLES.map((x) => (
              <option key={x} value={x}>
                {ROLE_LABEL[x]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="ログインID" hint="英数字3文字以上（例：yamada）">
          <Input value={v.loginId} onChange={(e) => setV({ ...v, loginId: e.target.value })} autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="メールアドレス（任意）">
          <Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
        </Field>
        <Field label="最初のパスワード（8文字以上）" className="sm:col-span-2" hint="本人に伝え、ログインしたらアカウント画面で変えてもらってください">
          <Input value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} autoComplete="new-password" />
        </Field>
      </div>
      {err && (
        <div className="mt-3">
          <Callout tone="danger">{err}</Callout>
        </div>
      )}
    </Modal>
  );
}

function IdPwModal({ row, onClose, onSave }: { row: Row; onClose: () => void; onSave: (b: { loginId?: string; newPassword?: string }) => void }) {
  const [loginId, setLoginId] = useState(row.login_id ?? "");
  const [pw, setPw] = useState("");
  const idChanged = loginId.trim() !== (row.login_id ?? "") && loginId.trim().length >= 3;
  return (
    <Modal
      open
      onClose={onClose}
      title={`${row.name}さんのログインID・パスワード`}
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button variant="primary" disabled={!idChanged && pw.length < 8} onClick={() => onSave({ ...(idChanged ? { loginId: loginId.trim() } : {}), ...(pw.length >= 8 ? { newPassword: pw } : {}) })}>
            保存する
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="ログインID">
          <Input value={loginId} onChange={(e) => setLoginId(e.target.value)} autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="新しいパスワード（パスワードを忘れたとき・8文字以上）" hint="変えると、その人の端末はすべてログアウトされます。新しいパスワードを本人に伝えてください">
          <Input value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        </Field>
      </div>
    </Modal>
  );
}
