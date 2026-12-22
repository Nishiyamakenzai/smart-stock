"use client";
/** バックアップ（管理者）：毎日の自動バックアップの一覧・今すぐバックアップ・ダウンロード・復元・消したものを戻す */
import { useEffect, useState } from "react";
import { syncNow } from "@/lib/store/cloud";
import { Badge, Button, Callout, Card } from "./ui";
import { jpDateTime } from "@/lib/util/id";

type B = { id: string; at: string; reason: string; records: number; bytes: number };
type D = { kind: string; id: string; deleted_at: string; data: Record<string, unknown> | null };
const KIND_LABEL: Record<string, string> = {
  customers: "お客様",
  properties: "物件",
  cases: "案件",
  estimates: "見積",
  contracts: "契約",
  reports: "報告書",
  media: "写真",
  tasks: "タスク",
  contacts: "連絡記録",
  subOrders: "発注書",
  andonTracks: "案件進捗",
  mqProjects: "経営管理の案件",
  surveys: "現地調査",
  findings: "劣化所見",
};
const labelOf = (d: D) => {
  const x = d.data ?? {};
  return String(x.title ?? x.name ?? x.number ?? x.caption ?? x.fileName ?? d.id);
};
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

async function call(body: Record<string, unknown>) {
  const res = await fetch("/api/backup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as { error?: string } & Record<string, unknown>;
  if (!res.ok) throw new Error(j.error ?? "できませんでした");
  return j;
}

export function BackupPanel() {
  const [data, setData] = useState<{ backups: B[]; history: { count: number; oldest: string | null }; deleted: D[] } | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const res = await fetch("/api/backup", { cache: "no-store" });
    const j = await res.json().catch(() => ({}));
    if (res.ok) setData(j);
    else setMsg({ tone: "danger", text: j.error ?? "読み込めませんでした" });
  };
  useEffect(() => {
    void load();
  }, []);
  const run = async (body: Record<string, unknown>, ok: (j: Record<string, unknown>) => string) => {
    setBusy(true);
    setMsg(null);
    try {
      const j = await call(body);
      setMsg({ tone: "ok", text: ok(j) });
      await load();
      syncNow();
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  const last = data?.backups[0];
  return (
    <div className="space-y-4">
      <Card title="データを守る仕組み">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>入力したデータはクラウドのデータベースに保存され、社員の端末にも同じものが入っています。</li>
          <li>
            直したり消したりするたびに、<b>その前の内容を変更履歴に残します</b>（400日分）。消したものも中身は残っていて、下の「消したもの」から戻せます。
          </li>
          <li>
            毎日午前3時ごろ、<b>会社の全データを丸ごとバックアップ</b>し、データベースとは別の場所に保存します。直近60日分は毎日、それより前は毎月1つをずっと残します。
          </li>
          <li>一度にたくさんのデータが消されそうになったときは、消さずに止めます。</li>
          <li>写真・PDFなどのファイルは消さずに残します。</li>
        </ul>
        <div className="mt-3 text-sm">
          最後のバックアップ：{last ? <b>{jpDateTime(last.at)}</b> : <span className="text-warn">まだありません</span>}
          {data && <span className="ml-2 text-xs text-muted">変更履歴 {data.history.count.toLocaleString()}件</span>}
        </div>
        {msg && (
          <div className="mt-3">
            <Callout tone={msg.tone}>{msg.text}</Callout>
          </div>
        )}
        <div className="mt-3">
          <Button variant="primary" disabled={busy} onClick={() => void run({ action: "now" }, () => "バックアップを取りました")}>
            {busy ? "処理しています…" : "今すぐバックアップ"}
          </Button>
        </div>
      </Card>

      <Card title={`消したもの（${data?.deleted.length ?? 0}件）`}>
        {data?.deleted.length ? (
          <ul className="divide-y divide-line">
            {data.deleted.slice(0, 50).map((d) => (
              <li key={d.kind + d.id} className="flex items-center gap-2 py-2 text-sm">
                <Badge>{KIND_LABEL[d.kind] ?? d.kind}</Badge>
                <span className="min-w-0 flex-1 truncate">{labelOf(d)}</span>
                <span className="shrink-0 text-xs text-muted">{jpDateTime(d.deleted_at)}</span>
                <Button size="sm" disabled={busy || !d.data} onClick={() => void run({ action: "undelete", kind: d.kind, id: d.id }, () => `「${labelOf(d)}」を元に戻しました`)}>
                  元に戻す
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">消したものはありません</p>
        )}
      </Card>

      <Card title="バックアップの一覧">
        {data?.backups.length ? (
          <ul className="divide-y divide-line">
            {data.backups.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="num font-medium">{jpDateTime(b.at)}</span>
                <Badge tone={b.reason.startsWith("毎日") ? "info" : "neutral"}>{b.reason}</Badge>
                <span className="text-xs text-muted">
                  {b.records.toLocaleString()}件・{kb(b.bytes)}
                </span>
                <span className="ml-auto flex gap-2">
                  <a className="inline-flex h-9 items-center rounded-xl border border-line px-3 text-sm hover:bg-surface-2" href={`/api/backup/download?id=${encodeURIComponent(b.id)}`}>
                    ダウンロード
                  </a>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      confirm(`${jpDateTime(b.at)} の内容に戻しますか？\n\n・その後に直したものは、この時点の内容に戻ります\n・その後に追加したものは消さずに残します\n・戻す前に、今の内容も自動でバックアップします`) &&
                      void run({ action: "restore", id: b.id }, (j) => `${jpDateTime(b.at)} の内容に戻しました（${Number(j.changed ?? 0)}件を戻しました）。戻す前の内容もバックアップしてあります`)
                    }
                  >
                    この時点に戻す
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">まだバックアップがありません。「今すぐバックアップ」で取れます（毎日も自動で取ります）。</p>
        )}
      </Card>
    </div>
  );
}
