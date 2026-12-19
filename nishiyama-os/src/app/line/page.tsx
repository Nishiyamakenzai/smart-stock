"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAppState } from "@/lib/store/state";
import { visibleCases } from "@/lib/store/selectors";
import { patchCustomer } from "@/lib/store/actions";
import { linePost, useLineStatus, type LineFollower } from "@/lib/store/line";
import { LineComposer } from "@/components/line/LineComposer";
import { Badge, Button, Card, Field, Input, PageHeader, Select, cx } from "@/components/ui";

export default function LinePage() {
  return (
    <Suspense fallback={<div className="text-muted">読み込んでいます…</div>}>
      <Line />
    </Suspense>
  );
}

function Line() {
  const s = useAppState()!;
  const sp = useSearchParams();
  const router = useRouter();
  const caseId = sp.get("case") ?? "";
  const [q, setQ] = useState("");
  const [st, reload] = useLineStatus();
  const [setup, setSetup] = useState(false);
  const cases = visibleCases(s).filter((c) => c.status !== "失注");
  const cust = new Map(s.customers.map((c) => [c.id, c]));
  const hits = q.trim() ? cases.filter((c) => [c.title, cust.get(c.customerId)?.name, cust.get(c.customerId)?.phone].some((v) => v?.includes(q.trim()))).slice(0, 8) : [];
  const cs = s.cases.find((c) => c.id === caseId);
  const cu = cs ? cust.get(cs.customerId) : undefined;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="LINE送信"
        subtitle="用件を選ぶと文面ができます。確認して「送る」を押すだけ（自動では送りません）"
        actions={
          st?.admin ? (
            <Button size="sm" variant="ghost" onClick={() => setSetup(!setup)}>
              ⚙ 公式LINEの設定 {st.connected ? <Badge tone="ok">接続中</Badge> : <Badge>未設定</Badge>}
            </Button>
          ) : undefined
        }
      />
      {setup && st && <OaSetup st={st} reload={reload} />}

      <Card className="mb-4" title="① お客様（案件）">
        {cs ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-lg font-semibold">{cu?.name}様</div>
              <div className="text-sm text-muted">
                {cs.title} ・ {cs.status}
                {cu?.lineName ? ` ・ 公式LINE：${cu.lineName}` : ""}
              </div>
            </div>
            <Button size="sm" onClick={() => router.replace("/line")}>
              変える
            </Button>
          </div>
        ) : (
          <>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="お客様の名前・電話で探す" autoFocus />
            <div className="mt-2 space-y-1">
              {(hits.length ? hits : cases.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6)).map((c) => (
                <button key={c.id} onClick={() => router.replace(`/line?case=${c.id}`)} className="block w-full rounded-xl border border-line px-3 py-2 text-left hover:bg-surface-2">
                  <b>{cust.get(c.customerId)?.name}様</b> <span className="text-sm text-muted">{c.title} ・ {c.status}</span>
                  {cust.get(c.customerId)?.lineUserId && <span className="ml-2 text-xs text-[#06C755]">● 公式LINE</span>}
                </button>
              ))}
            </div>
          </>
        )}
      </Card>

      {cs && (
        <Card title="② 文面を確認して送る">
          <LineComposer key={cs.id} caseId={cs.id} />
        </Card>
      )}

      {st?.connected && <Followers />}
    </div>
  );
}

function OaSetup({ st, reload }: { st: NonNullable<ReturnType<typeof useLineStatus>[0]>; reload: () => Promise<void> }) {
  const [f, setF] = useState({ channelSecret: "", accessToken: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <Card className="mb-4" title="公式LINEの設定（管理者だけ・最初に1回）">
      <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm text-muted">
        <li>LINE Official Account Manager →「設定」→「Messaging API」で Messaging API を有効にする</li>
        <li>LINE Developers（developers.line.biz）でそのチャネルを開き、「チャネルシークレット」と「チャネルアクセストークン（長期）」を下に入れる</li>
        <li>
          同じ画面の「Webhook URL」に次を貼り付けて「Webhookの利用」をオン：
          <div className="mt-1 flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-surface-2 px-2 py-1 text-fg">{st.webhookUrl}</code>
            <Button size="sm" onClick={() => void navigator.clipboard?.writeText(st.webhookUrl)}>
              コピー
            </Button>
          </div>
        </li>
        <li>お客様が友だち追加・メッセージを送ると、下の「公式LINEの友だち」に出てきます。お客様と紐付けると、ここから送信できます</li>
      </ol>
      {st.connected && (
        <p className="mb-2 text-sm">
          接続中：<b>{st.botName}</b> {st.basicId} （{st.savedBy}・{st.savedAt ? new Date(st.savedAt).toLocaleDateString("ja-JP") : ""}）
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="チャネルシークレット" hint={st.connected ? "空なら今の値のまま" : undefined}>
          <Input type="password" autoComplete="off" value={f.channelSecret} onChange={(e) => setF({ ...f, channelSecret: e.target.value })} />
        </Field>
        <Field label="チャネルアクセストークン（長期）" hint={st.connected ? "空なら今の値のまま" : "画面には二度と表示しません"}>
          <Input type="password" autoComplete="off" value={f.accessToken} onChange={(e) => setF({ ...f, accessToken: e.target.value })} />
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={busy || (!st.connected && (!f.channelSecret || !f.accessToken))}
          onClick={async () => {
            setBusy(true);
            setMsg(null);
            try {
              const r = await linePost<{ botName?: string }>("save", { channelSecret: f.channelSecret || undefined, accessToken: f.accessToken || undefined });
              setF({ channelSecret: "", accessToken: "" });
              setMsg({ ok: true, text: `つながりました（${r.botName ?? "公式LINE"}）` });
              await reload();
            } catch (e) {
              setMsg({ ok: false, text: (e as Error).message });
            } finally {
              setBusy(false);
            }
          }}
        >
          保存して接続を確認
        </Button>
        {st.connected && (
          <Button
            variant="ghost"
            onClick={async () => {
              if (!confirm("公式LINEとの接続を外しますか？")) return;
              await linePost("clear");
              await reload();
            }}
          >
            接続を外す
          </Button>
        )}
      </div>
      {msg && <p className={cx("mt-2 text-sm", msg.ok ? "text-ok" : "text-danger")}>{msg.text}</p>}
    </Card>
  );
}

function Followers() {
  const s = useAppState()!;
  const [list, setList] = useState<LineFollower[] | null>(null);
  const [err, setErr] = useState("");
  const linked = new Map(s.customers.filter((c) => c.lineUserId).map((c) => [c.lineUserId!, c]));
  return (
    <Card className="mt-4" title="公式LINEの友だち" action={<Button size="sm" onClick={() => linePost<{ followers: LineFollower[] }>("followers").then((r) => setList(r.followers)).catch((e) => setErr((e as Error).message))}>{list ? "更新" : "見る"}</Button>}>
      {err && <p className="text-sm text-danger">{err}</p>}
      {!list && <p className="text-sm text-muted">メッセージをくれた・友だち追加したお客様が並びます。お客様と紐付けると、案件からそのまま送信できます。</p>}
      {list && !list.length && <p className="text-sm text-muted">まだいません。</p>}
      {list && (
        <ul className="divide-y divide-line">
          {list.map((f) => {
            const cu = linked.get(f.userId);
            return (
              <li key={f.userId} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="font-medium">{f.name ?? "（名前なし）"}</span>
                {f.blocked && <Badge tone="danger">ブロック中</Badge>}
                <span className="min-w-0 flex-1 truncate text-xs text-muted">{f.lastText}</span>
                {cu ? (
                  <span className="text-xs text-ok">✓ {cu.name}様</span>
                ) : (
                  <Select className="h-9 w-48" value="" onChange={(e) => e.target.value && patchCustomer(e.target.value, { lineUserId: f.userId, lineName: f.name })}>
                    <option value="">お客様と紐付ける</option>
                    {s.customers
                      .filter((c) => !c.lineUserId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}様
                        </option>
                      ))}
                  </Select>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
