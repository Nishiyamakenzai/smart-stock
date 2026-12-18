"use client";
/** スマートストック・COATEX（同じアプリ）とつなぐ欄（在庫・連携の画面で使う） */
import { useState } from "react";
import { connectSmartStock, disconnectSmartStock, refreshSmartStock, useSmartStock } from "@/lib/store/smartstock";
import { loadLinkStatus } from "@/lib/store/extsync";
import { Badge, Button, Card, Field, Input, cx } from "@/components/ui";
import { jpDate, jpDateTime } from "@/lib/util/id";

export function ConnectCard({ admin }: { admin: boolean }) {
  const ss = useSmartStock();
  const [url, setUrl] = useState(() => {
    try {
      return localStorage.getItem("nos-coatex-url") ?? "";
    } catch {
      return "";
    }
  });
  const [id, setId] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const st = ss.status;
  const connect = async () => {
    setErr("");
    try {
      await connectSmartStock(url, id, pw);
      void loadLinkStatus();
      try {
        localStorage.setItem("nos-coatex-url", url);
      } catch {}
      setPw("");
      setOpen(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const soon = st?.expiresAt && new Date(st.expiresAt).getTime() - Date.now() < 5 * 86400000;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        {st?.connected ? <Badge tone="ok">● つながっています</Badge> : <Badge tone="neutral">未接続</Badge>}
        {ss.snap && <span className="text-sm text-muted">最終読み込み {jpDateTime(ss.snap.fetchedAt)}（1分ごと・画面を開いたときに自動で読み直し）</span>}
        <div className="ml-auto flex gap-2">
          {st?.connected && (
            <Button size="sm" disabled={ss.loading} onClick={() => void refreshSmartStock()}>
              {ss.loading ? "読み込み中…" : "今すぐ読み直す"}
            </Button>
          )}
          {admin && (
            <Button size="sm" variant={st?.connected ? "ghost" : "primary"} onClick={() => setOpen(!open)}>
              {st?.connected ? "つなぎ直す" : "スマートストックとつなぐ"}
            </Button>
          )}
        </div>
      </div>
      {st?.connected && (
        <p className={cx("mt-1 text-xs", soon ? "text-warn" : "text-muted")}>
          {st.url}
          {st.expiresAt && ` ・ ログインの有効期限 ${jpDate(st.expiresAt)}${soon ? "（もうすぐ切れます。つなぎ直してください）" : ""}`}
        </p>
      )}
      {open && admin && (
        <div className="mt-3 rounded-xl border border-line p-3">
          <p className="mb-2 text-sm text-muted">スマートストックは COATEX と同じアプリです。COATEX のアドレスと ID・パスワードを入れてください。パスワードは保存しません（ログインで受け取る約30日有効の合言葉だけをサーバーに保存し、期限が来たらもう一度つなぎます）。</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="アドレス">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://〜" />
            </Field>
            <Field label="ID">
              <Input value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" />
            </Field>
            <Field label="パスワード">
              <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
            </Field>
          </div>
          {err && <p className="mt-2 text-sm text-danger">{err}</p>}
          <div className="mt-3 flex gap-2">
            <Button variant="primary" disabled={!url || !id || !pw || ss.loading} onClick={connect}>
              {ss.loading ? "つないでいます…" : "つないで在庫を読む"}
            </Button>
            {st?.connected && (
              <Button variant="ghost" className="text-danger" onClick={() => void disconnectSmartStock()}>
                連携を切る
              </Button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
