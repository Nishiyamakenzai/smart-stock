"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAppState } from "@/lib/store/state";
import { patchCase } from "@/lib/store/actions";
import { odReady, useOdStatus } from "@/lib/store/onedrive";
import { Button, Callout, Card, PageHeader } from "@/components/ui";
import { FileBrowser } from "@/components/files/FileBrowser";
import { OdSetup } from "@/components/files/OdSetup";

export default function FilesPage() {
  return (
    <Suspense fallback={<div className="text-muted">読み込んでいます…</div>}>
      <Files />
    </Suspense>
  );
}

function Files() {
  const sp = useSearchParams();
  const [st, loading, reload] = useOdStatus();
  const s = useAppState();
  const caseId = sp.get("case");
  const cs = caseId ? s?.cases.find((c) => c.id === caseId) : undefined;
  const customer = cs ? s?.customers.find((c) => c.id === cs.customerId) : undefined;
  const [showSetup, setShowSetup] = useState(false);
  const ms = sp.get("ms");

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="ファイル（OneDrive）"
        subtitle={st?.root ? `${st.root.name} の中を見たり、そのまま保存したりできます` : "会社の共有ドキュメントをNOSから見る・保存する"}
        back={cs ? { href: `/cases/${cs.id}`, label: cs.title } : undefined}
        actions={
          st?.admin && odReady(st) ? (
            <Button size="sm" variant="ghost" onClick={() => setShowSetup(!showSetup)}>
              ⚙ 連携の設定
            </Button>
          ) : undefined
        }
      />
      {ms === "connected" && <Callout tone="ok">Microsoftとつながりました。{st?.root ? "" : "次に「③ 使うライブラリ」を選んでください。"}</Callout>}
      {ms === "error" && <Callout tone="danger">{sp.get("msg") || "サインインに失敗しました"}</Callout>}
      {loading && <div className="text-muted">確認しています…</div>}
      {!loading && !st && <Callout tone="danger">状態を確認できませんでした。ログインし直してから開いてください。</Callout>}
      {st && (!odReady(st) || showSetup) && (
        <div className="my-4">
          <OdSetup st={st} reload={reload} />
        </div>
      )}
      {st && odReady(st) && (
        <Card className="mt-4">
          {cs && (
            <div className="mb-3 rounded-xl bg-surface-2 p-3 text-sm">
              <b>{customer?.name ?? ""}様 {cs.title}</b> のファイル
              {cs.driveFolder ? (
                <span className="text-muted">（この案件のフォルダ：{cs.driveFolder}）</span>
              ) : (
                <span className="text-muted">（この案件のフォルダはまだ決まっていません。開いたフォルダで「この案件のフォルダにする」を押すと次から直接開きます）</span>
              )}
            </div>
          )}
          <FileBrowser
            rootName={st.root!.name}
            startPath={cs?.driveFolder ?? ""}
            extraActions={(folder) =>
              cs && folder.path && folder.path !== cs.driveFolder ? (
                <Button size="sm" className="h-10" onClick={() => patchCase(cs.id, { driveFolder: folder.path }, "案件のOneDriveフォルダを設定")}>
                  📌 この案件のフォルダにする
                </Button>
              ) : null
            }
          />
          <p className="mt-3 text-xs text-muted">
            ※ NOSからは「見る」「保存する」「フォルダを作る」だけができます。削除・上書きはしません（同じ名前は自動で別名になります）。消したいときはOneDriveで行ってください。
          </p>
        </Card>
      )}
      {cs && (
        <div className="mt-3 text-sm">
          <Link href={`/cases/${cs.id}`} className="text-accent">
            ← 案件に戻る
          </Link>
        </div>
      )}
    </div>
  );
}
