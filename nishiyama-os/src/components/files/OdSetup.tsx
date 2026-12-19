"use client";
/** OneDrive 連携の設定（管理者だけ）：アプリ登録 → Microsoftでサインイン → ライブラリを選ぶ */
import { useState } from "react";
import { odPost, type OdStatus } from "@/lib/store/onedrive";
import { Badge, Button, Card, Field, Input } from "@/components/ui";

export function OdSetup({ st, reload }: { st: OdStatus; reload: () => Promise<unknown> }) {
  const [editApp, setEditApp] = useState(!st.app.configured);
  const [form, setForm] = useState({ clientId: st.app.clientId ?? "", tenant: st.app.tenant && st.app.tenant !== "organizations" ? st.app.tenant : "", secret: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("西山建材工業_共有");
  const [sites, setSites] = useState<{ id: string; name: string; webUrl?: string }[] | null>(null);
  const [drives, setDrives] = useState<{ site: string; list: { id: string; name: string; webUrl?: string }[] } | null>(null);

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setMsg("");
    try {
      await f();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!st.admin) {
    return (
      <Card title="OneDrive（共有ドキュメント）">
        <p className="text-sm text-muted">まだ準備ができていません。管理者がこの画面で設定すると使えるようになります。</p>
      </Card>
    );
  }

  return (
    <Card title="OneDrive 連携の設定（管理者だけに表示）">
      <div className="space-y-5 text-sm">
        {/* ① アプリ登録 */}
        <section>
          <div className="mb-2 flex items-center gap-2 font-semibold">
            ① アプリの登録情報 {st.app.configured ? <Badge tone="ok">登録済み</Badge> : <Badge tone="warn">未登録</Badge>}
          </div>
          {st.app.configured && !editApp && (
            <div className="flex flex-wrap items-center gap-3 text-muted">
              <span>クライアントID：{st.app.clientId?.slice(0, 8)}…</span>
              <span>テナント：{st.app.tenant}</span>
              {st.app.source === "settings" ? (
                <Button size="sm" variant="ghost" onClick={() => setEditApp(true)}>
                  変更
                </Button>
              ) : (
                <span>（サーバーの環境変数で設定されています）</span>
              )}
            </div>
          )}
          {editApp && (
            <div className="space-y-3">
              <ol className="list-decimal space-y-1 pl-5 text-muted">
                <li>Microsoft Entra 管理センター（entra.microsoft.com）→「アプリの登録」→「新規登録」</li>
                <li>
                  「リダイレクト URI」は種類「Web」で次を貼り付け：
                  <div className="mt-1 flex items-center gap-2">
                    <code className="min-w-0 flex-1 break-all rounded-lg bg-surface-2 px-2 py-1 text-fg">{st.redirectUri}</code>
                    <Button size="sm" onClick={() => void navigator.clipboard?.writeText(st.redirectUri)}>
                      コピー
                    </Button>
                  </div>
                </li>
                <li>「証明書とシークレット」で新しいクライアントシークレットを作り、その「値」を下に入れる</li>
                <li>「APIのアクセス許可」は、このあとサインインしたときの確認画面で「組織の代理として同意」すればOK（Files.ReadWrite.All / Sites.ReadWrite.All）</li>
              </ol>
              <div className="grid gap-3 md:grid-cols-3">
                <Field label="アプリケーション（クライアント）ID">
                  <Input value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
                </Field>
                <Field label="ディレクトリ（テナント）ID" hint="「概要」に表示されるID、または xxx.onmicrosoft.com">
                  <Input value={form.tenant} onChange={(e) => setForm({ ...form, tenant: e.target.value })} placeholder="テナントID" />
                </Field>
                <Field label="クライアントシークレットの値" hint={st.app.configured ? "空のままなら今の値を使います" : "画面には二度と表示しません"}>
                  <Input type="password" autoComplete="off" value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} />
                </Field>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="primary"
                  disabled={busy || !form.clientId || !form.tenant}
                  onClick={() =>
                    run(async () => {
                      await odPost("app.save", { clientId: form.clientId.trim(), tenant: form.tenant.trim(), secret: form.secret || undefined });
                      setForm({ ...form, secret: "" });
                      setEditApp(false);
                      await reload();
                    })
                  }
                >
                  保存
                </Button>
                {st.app.configured && (
                  <Button variant="ghost" onClick={() => setEditApp(false)}>
                    やめる
                  </Button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* ② サインイン */}
        <section>
          <div className="mb-2 flex items-center gap-2 font-semibold">
            ② Microsoftでサインインして許可 {st.connected ? <Badge tone="ok">接続中</Badge> : <Badge tone="warn">未接続</Badge>}
          </div>
          {st.connected && (
            <p className="mb-2 text-muted">
              {st.account} で接続中（{st.connectedBy}・{st.connectedAt ? new Date(st.connectedAt).toLocaleDateString("ja-JP") : ""}）。社員はこの接続を通して、選んだライブラリだけを見たり保存したりできます。
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant={st.connected ? "secondary" : "primary"} disabled={!st.app.configured} onClick={() => (window.location.href = "/api/onedrive/connect")}>
              {st.connected ? "サインインし直す" : "Microsoftでサインイン"}
            </Button>
            {st.connected && (
              <Button
                variant="ghost"
                onClick={() =>
                  confirm("OneDriveとの接続を切りますか？（OneDrive上のファイルは消えません）") &&
                  run(async () => {
                    await odPost("disconnect");
                    await reload();
                  })
                }
              >
                接続を切る
              </Button>
            )}
          </div>
        </section>

        {/* ③ ライブラリ */}
        {st.connected && (
          <section>
            <div className="mb-2 flex items-center gap-2 font-semibold">
              ③ 使うライブラリ {st.root ? <Badge tone="ok">{st.root.name}</Badge> : <Badge tone="warn">未選択</Badge>}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  setDrives(null);
                  setSites((await odPost<{ sites: { id: string; name: string; webUrl?: string }[] }>("sites", { q })).sites);
                });
              }}
            >
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="サイト名で探す" className="h-10" />
              <Button type="submit" size="sm" className="h-10" disabled={busy}>
                サイトを探す
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-10"
                disabled={busy}
                onClick={() => run(async () => setDrives({ site: "", list: (await odPost<{ drives: { id: string; name: string }[] }>("drives", { siteId: "me" })).drives }))}
              >
                自分のOneDrive
              </Button>
            </form>
            {sites && !drives && (
              <div className="mt-2 overflow-hidden rounded-xl border border-line">
                {!sites.length && <div className="p-3 text-muted">見つかりませんでした。別の言葉で探してください。</div>}
                {sites.map((s) => (
                  <button
                    key={s.id}
                    className="block w-full border-b border-line px-3 py-2 text-left last:border-b-0 hover:bg-surface-2"
                    onClick={() => run(async () => setDrives({ site: s.name, list: (await odPost<{ drives: { id: string; name: string }[] }>("drives", { siteId: s.id })).drives }))}
                  >
                    <div className="font-medium">{s.name}</div>
                    <div className="truncate text-xs text-muted">{s.webUrl}</div>
                  </button>
                ))}
              </div>
            )}
            {drives && (
              <div className="mt-2 overflow-hidden rounded-xl border border-line">
                <div className="bg-surface-2 px-3 py-2 text-xs text-muted">{drives.site || "自分のOneDrive"} のライブラリ</div>
                {drives.list.map((d) => (
                  <button
                    key={d.id}
                    className="block w-full border-b border-line px-3 py-2 text-left last:border-b-0 hover:bg-surface-2"
                    onClick={() =>
                      run(async () => {
                        await odPost("setRoot", { driveId: d.id, siteName: drives.site || undefined });
                        setSites(null);
                        setDrives(null);
                        await reload();
                      })
                    }
                  >
                    {d.name} を使う
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
        {msg && <div className="rounded-xl bg-danger/10 p-3 text-danger">{msg}</div>}
      </div>
    </Card>
  );
}
