"use client";
import { useEffect, useRef, useState } from "react";
import { replaceState, suspendPersistence, update, useAppState, type AppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { idb } from "@/lib/store/idb";
import { aiStatus } from "@/lib/ai/client";
import { ROLE_LABEL, type CompanyProfile, type Role } from "@/lib/domain/types";
import { PERMISSION_LABEL, ROLE_PERMISSION_MATRIX, type Permission } from "@/lib/domain/permissions";
import { INTEGRATIONS } from "@/lib/integrations/adapters";
import { Badge, Button, Callout, Card, Field, Input, PageHeader, Select, Tabs, Textarea, cx } from "@/components/ui";
import { jpDateTime } from "@/lib/util/id";
import { useSession } from "@/lib/store/cloud";
import { MembersPanel } from "@/components/MembersPanel";
import { StaffNamesPanel } from "@/components/StaffNamesPanel";
import { BackupPanel } from "@/components/BackupPanel";

type Tab = "company" | "users" | "ai" | "integrations" | "audit" | "data";

export default function SettingsPage() {
  const s = useAppState()!;
  const { can } = useMe();
  const [tab, setTab] = useState<Tab>(() => {
    const t = typeof location !== "undefined" ? new URLSearchParams(location.search).get("tab") : null;
    return (["company", "users", "ai", "integrations", "audit", "data"] as const).find((x) => x === t) ?? "company";
  });
  const cloud = useSession().mode === "cloud";
  const [ai, setAi] = useState<{ mode: string; model: string | null; env: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void aiStatus().then(setAi);
  }, []);
  const editable = can("settings.edit");
  const setCompany = (p: Partial<CompanyProfile>) => editable && update((d) => void Object.assign(d.company, p), { action: "会社情報を変更", entity: "company", detail: Object.keys(p).join(",") });

  const aiTotal = s.aiUsage.reduce((a, u) => ({ calls: a.calls + 1, cost: a.cost + u.costUsd, inTok: a.inTok + u.inputTokens, outTok: a.outTok + u.outputTokens }), { calls: 0, cost: 0, inTok: 0, outTok: 0 });

  async function exportBackup() {
    const blobs: Record<string, string> = {};
    for (const m of s.media) {
      for (const key of [m.blobKey, m.annotatedBlobKey].filter(Boolean) as string[]) {
        const b = await idb.getBlob(key);
        if (b) blobs[key] = await new Promise<string>((res) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result));
          r.readAsDataURL(b);
        });
      }
    }
    const json = JSON.stringify({ exportedAt: new Date().toISOString(), state: s, blobs });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    a.download = `nishiyama-os-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  }

  async function importBackup(f: File) {
    const data = JSON.parse(await f.text()) as { state: AppState; blobs: Record<string, string> };
    if (!data.state?.schemaVersion) throw new Error("バックアップ形式が不正です");
    for (const [k, v] of Object.entries(data.blobs ?? {})) await idb.putBlob(k, await (await fetch(v)).blob());
    replaceState(data.state);
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="設定" subtitle="会社情報・ユーザーと権限・AI利用状況・外部連携・監査ログ・データ管理" />
      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-4"
        items={[
          { value: "company", label: "会社情報" },
          { value: "users", label: "ユーザー・権限" },
          { value: "ai", label: "AI利用状況" },
          { value: "integrations", label: "外部連携" },
          { value: "audit", label: "監査ログ" },
          { value: "data", label: cloud ? "バックアップ" : "データ管理" },
        ]}
      />

      {tab === "company" && (
        <Card title="会社情報（報告書・見積書に表示）">
          {!editable && <p className="mb-3 text-sm text-muted">変更は管理者のみ可能です。</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="会社名"><Input value={s.company.companyName} disabled={!editable} onChange={(e) => setCompany({ companyName: e.target.value })} /></Field>
            <Field label="屋号"><Input value={s.company.brandName} disabled={!editable} onChange={(e) => setCompany({ brandName: e.target.value })} /></Field>
            <Field label="郵便番号"><Input value={s.company.postalCode} disabled={!editable} onChange={(e) => setCompany({ postalCode: e.target.value })} /></Field>
            <Field label="住所"><Input value={s.company.address} disabled={!editable} onChange={(e) => setCompany({ address: e.target.value })} /></Field>
            <Field label="電話"><Input value={s.company.tel} disabled={!editable} onChange={(e) => setCompany({ tel: e.target.value })} /></Field>
            <Field label="FAX"><Input value={s.company.fax} disabled={!editable} onChange={(e) => setCompany({ fax: e.target.value })} /></Field>
            <Field label="適格請求書 登録番号"><Input value={s.company.invoiceNumber} disabled={!editable} onChange={(e) => setCompany({ invoiceNumber: e.target.value })} /></Field>
            <Field label="本社 郵便番号（発注書用・空なら上と同じ）"><Input value={s.company.hqPostalCode ?? ""} disabled={!editable} onChange={(e) => setCompany({ hqPostalCode: e.target.value })} /></Field>
            <Field label="本社 住所（発注書用・空なら上と同じ）"><Input value={s.company.hqAddress ?? ""} disabled={!editable} onChange={(e) => setCompany({ hqAddress: e.target.value })} /></Field>
            <Field label="代表者（例：代表取締役 〇〇 〇〇）"><Input value={s.company.representative ?? ""} disabled={!editable} onChange={(e) => setCompany({ representative: e.target.value })} /></Field>
            <Field label="現場管理シートの現場責任者（いつも入れる名前）"><Input value={s.company.siteManager ?? ""} disabled={!editable} onChange={(e) => setCompany({ siteManager: e.target.value })} placeholder="空なら案件の施工担当" /></Field>
            <Field label="Googleの口コミ投稿ページのURL（口コミ依頼の文面に入ります）"><Input value={s.company.reviewUrl ?? ""} disabled={!editable} onChange={(e) => setCompany({ reviewUrl: e.target.value })} placeholder="https://g.page/r/〜/review" /></Field>
            <Field label="振込先 銀行名（請求書用）"><Input value={s.company.bankName ?? ""} disabled={!editable} onChange={(e) => setCompany({ bankName: e.target.value })} placeholder="例 〇〇銀行" /></Field>
            <Field label="振込先 支店名"><Input value={s.company.bankBranch ?? ""} disabled={!editable} onChange={(e) => setCompany({ bankBranch: e.target.value })} placeholder="例 〇〇支店" /></Field>
            <Field label="口座種別"><Input value={s.company.bankAccountType ?? ""} disabled={!editable} onChange={(e) => setCompany({ bankAccountType: e.target.value })} placeholder="普通" /></Field>
            <Field label="口座番号"><Input value={s.company.bankAccountNumber ?? ""} disabled={!editable} onChange={(e) => setCompany({ bankAccountNumber: e.target.value })} inputMode="numeric" /></Field>
            <Field label="口座名義（空なら会社名と代表者）"><Input value={s.company.bankAccountHolder ?? ""} disabled={!editable} onChange={(e) => setCompany({ bankAccountHolder: e.target.value })} /></Field>
            <SealPicker label="社印（発注書に押す角印）" value={s.company.sealDataUrl} disabled={!editable} onChange={(v) => setCompany({ sealDataUrl: v })} />
            <SealPicker label="代表印（発注書を承認すると「代表」欄に押します）" value={s.company.repSealDataUrl} disabled={!editable} onChange={(v) => setCompany({ repSealDataUrl: v })} />
            <Field label="ロゴ画像">
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {s.company.logoDataUrl && <img src={s.company.logoDataUrl} alt="ロゴ" className="h-12 rounded bg-white p-1" />}
                <Button disabled={!editable} onClick={() => logoRef.current?.click()}>画像を選択</Button>
                {s.company.logoDataUrl && <Button variant="ghost" disabled={!editable} onClick={() => setCompany({ logoDataUrl: undefined })}>削除</Button>}
                <input
                  ref={logoRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const r = new FileReader();
                    r.onload = () => setCompany({ logoDataUrl: String(r.result) });
                    r.readAsDataURL(f);
                  }}
                />
              </div>
            </Field>
            <Field label="報告書の注記" className="sm:col-span-2"><Textarea value={s.company.reportFooterNote} disabled={!editable} onChange={(e) => setCompany({ reportFooterNote: e.target.value })} /></Field>
            <Field label="見積書の備考" className="sm:col-span-2"><Textarea value={s.company.estimateNote} disabled={!editable} onChange={(e) => setCompany({ estimateNote: e.target.value })} /></Field>
          </div>
        </Card>
      )}

      {tab === "users" && cloud && <MembersPanel />}
      {tab === "users" && <StaffNamesPanel editable={editable} />}
      {tab === "users" && !cloud && (
        <div className="space-y-4">
          <Card title="ユーザー">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                {s.users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2">
                      <Input value={u.name} disabled={!editable} onChange={(e) => update((d) => void (d.users.find((x) => x.id === u.id)!.name = e.target.value))} className="h-10" />
                    </td>
                    <td className="py-2 pl-2">
                      <Select value={u.role} disabled={!editable} onChange={(e) => update((d) => void (d.users.find((x) => x.id === u.id)!.role = e.target.value as Role), { action: "ロール変更", entity: "user", entityId: u.id, detail: e.target.value })} className="h-10">
                        {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                          <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                        ))}
                      </Select>
                    </td>
                    <td className="py-2 pl-2 text-xs text-muted">{s.stores.find((x) => x.id === u.storeId)?.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-xs text-muted">プロトタイプでは画面左下でユーザーを切り替えて権限の違いを確認できます。本番ではメール＋パスワード／Googleログイン（Supabase Auth）と多要素認証を使用します。</p>
          </Card>
          <Card title="ロール別権限">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-2">権限</th>
                    {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                      <th key={r} className="py-2 text-center">{ROLE_LABEL[r]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(Object.keys(PERMISSION_LABEL) as Permission[]).map((p) => (
                    <tr key={p}>
                      <td className="py-2">{PERMISSION_LABEL[p]}</td>
                      {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                        <td key={r} className="text-center">{ROLE_PERMISSION_MATRIX[r].includes(p) ? <span className="text-ok">●</span> : <span className="text-muted">—</span>}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-muted">「全案件の閲覧」がないユーザーは、自分が担当する案件の顧客・物件のみ表示されます（本番ではデータベースの行レベルセキュリティで強制）。</p>
          </Card>
        </div>
      )}

      {tab === "ai" && (
        <div className="space-y-4">
          <Card title="AI接続状態">
            {ai && (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <Badge tone={ai.mode === "claude" ? "ai" : "warn"}>{ai.mode === "claude" ? `Claude 有効（${ai.model}）` : "デモモード（APIキー未設定）"}</Badge>
                <span className="text-muted">環境：{ai.env}</span>
              </div>
            )}
            <p className="mt-3 text-sm text-muted">APIキーはサーバーの環境変数（ANTHROPIC_API_KEY）にのみ保存され、iPad・ブラウザには送られません。</p>
          </Card>
          <div className="grid gap-3 sm:grid-cols-4">
            <Card><div className="text-xs text-muted">呼び出し回数</div><div className="text-2xl font-bold">{aiTotal.calls}</div></Card>
            <Card><div className="text-xs text-muted">入力トークン</div><div className="num text-2xl font-bold">{aiTotal.inTok.toLocaleString()}</div></Card>
            <Card><div className="text-xs text-muted">出力トークン</div><div className="num text-2xl font-bold">{aiTotal.outTok.toLocaleString()}</div></Card>
            <Card><div className="text-xs text-muted">概算費用（USD）</div><div className="num text-2xl font-bold">${aiTotal.cost.toFixed(3)}</div></Card>
          </div>
          <Card title="利用履歴">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                {s.aiUsage.slice(0, 100).map((u) => (
                  <tr key={u.id}>
                    <td className="py-1.5 text-xs text-muted">{jpDateTime(u.at)}</td>
                    <td>{{ "photo-analysis": "画像解析", "report-draft": "報告書下書き", "estimate-parse": "見積指示解析", assistant: "ソラ（話しかけ）", "follow-message": "追客メッセージ", "estimate-import": "見積書の読み取り" }[u.feature]}</td>
                    <td><Badge tone={u.mode === "claude" ? "ai" : "neutral"}>{u.mode}</Badge></td>
                    <td className="text-xs">{u.model}</td>
                    <td className="num text-right text-xs">{u.inputTokens.toLocaleString()} / {u.outputTokens.toLocaleString()}</td>
                    <td className="num text-right">${u.costUsd.toFixed(4)}</td>
                    <td className="text-xs text-muted">{s.users.find((x) => x.id === u.userId)?.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!s.aiUsage.length && <p className="text-sm text-muted">まだ利用はありません</p>}
          </Card>
        </div>
      )}

      {tab === "integrations" && (
        <div className="space-y-3">
          <Callout tone="info">連携方式は未確定のため、アダプター方式で設計しています。各システムの利用規約・API仕様を確認後、方式を確定して接続します。規約で認められない自動操作は行いません。</Callout>
          {INTEGRATIONS.map((x) => (
            <Card key={x.key} title={<span className="flex items-center gap-2">{x.name}<Badge>{x.owner}システム</Badge><Badge tone={x.status === "接続済" ? "ok" : x.status === "未確認" ? "warn" : "info"}>{x.status}</Badge></span>}>
              <div className="text-sm">{x.purpose}</div>
              <div className="mt-2 flex flex-wrap gap-1">
                {x.candidateMethods.map((m) => <Badge key={m} tone="accent">{m}</Badge>)}
              </div>
              <ul className="mt-2 list-disc pl-5 text-sm text-muted">
                {x.openQuestions.map((q) => <li key={q}>{q}</li>)}
              </ul>
            </Card>
          ))}
        </div>
      )}

      {tab === "audit" && (
        <Card title="監査ログ（誰が・いつ・何をしたか）">
          {!can("audit.view") ? (
            <p className="text-sm text-muted">閲覧権限がありません</p>
          ) : (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                {s.audit.slice(0, 300).map((l) => (
                  <tr key={l.id}>
                    <td className="py-1.5 text-xs whitespace-nowrap text-muted">{jpDateTime(l.at)}</td>
                    <td className="px-2 text-xs whitespace-nowrap">{s.users.find((u) => u.id === l.userId)?.name}</td>
                    <td>{l.action}</td>
                    <td className="max-w-xs truncate text-xs text-muted">{l.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {tab === "data" && cloud && can("settings.edit") && <BackupPanel />}
      {tab === "data" && (
        <div className="space-y-4">
          <Card title={cloud ? "この端末のデータを書き出す" : "バックアップ"}>
            <p className="mb-3 text-sm text-muted">
              {cloud
                ? "データはクラウドのデータベースに保存され、社員の間で共有されています。念のため、この端末にあるデータを書き出しておくこともできます。"
                : "データはこの端末（ブラウザ）内に保存されています。写真を含めて書き出し・復元できます。"}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => void exportBackup()}>バックアップを書き出す</Button>
              {!cloud && <Button onClick={() => fileRef.current?.click()}>バックアップから復元</Button>}
              <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && void importBackup(e.target.files[0]).catch((er) => alert(er.message))} />
            </div>
          </Card>
          {!cloud && <Card title="デモデータの初期化">
            <p className="mb-3 text-sm text-muted">すべてのデータを消去し、架空のサンプルデータに戻します。</p>
            <Button
              variant="danger"
              disabled={!editable}
              onClick={async () => {
                if (!confirm("この端末のデータをすべて消去してサンプルデータに戻します。よろしいですか？")) return;
                suspendPersistence();
                await idb.clearAll();
                location.href = "/";
              }}
            >
              初期化する
            </Button>
          </Card>}
        </div>
      )}
    </div>
  );
}

function SealPicker({ label, value, disabled, onChange }: { label: string; value?: string; disabled: boolean; onChange: (v: string | undefined) => void }) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {value && <img src={value} alt={label} className="h-12 w-12 rounded bg-white object-contain p-0.5" />}
        <label className={cx("inline-flex h-10 cursor-pointer items-center rounded-xl border border-line px-3 text-sm hover:bg-surface-2", disabled && "pointer-events-none opacity-50")}>
          画像を選択
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={disabled}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const r = new FileReader();
              r.onload = () => onChange(String(r.result));
              r.readAsDataURL(f);
            }}
          />
        </label>
        {value && <Button variant="ghost" disabled={disabled} onClick={() => onChange(undefined)}>削除</Button>}
      </div>
    </Field>
  );
}
