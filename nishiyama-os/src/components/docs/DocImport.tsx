"use client";
/** 発注書・請求書・領収書：外部のファイルを取り込む・見る、「不要」にする（共通の部品） */
import { useState, type ReactNode } from "react";
import { useAppState } from "@/lib/store/state";
import { useBlobUrl } from "@/lib/store/useBlobUrl";
import { DOC_LABEL, setDocSkip } from "@/lib/store/actions-docs";
import type { DocKind, ImportedFile } from "@/lib/domain/types";
import { Button, Callout, Field, Input, Modal } from "@/components/ui";
import { jpDateTime } from "@/lib/util/id";

/** 取り込んだファイルを表示（PDFはそのまま、画像は画像で） */
export function ImportedFileView({ file, title, onBack }: { file: ImportedFile; title: string; onBack: () => void }) {
  const url = useBlobUrl(file.blobKey);
  return (
    <div>
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <Button onClick={onBack}>← 戻る</Button>
        <b className="text-sm">{title}</b>
        <span className="text-xs text-muted">{file.fileName}（取り込んだファイル）</span>
        {url && (
          <a href={url} download={file.fileName} className="ml-auto inline-flex h-9 items-center rounded-xl border border-line px-3 text-sm">
            ⬇ ダウンロード
          </a>
        )}
      </div>
      {!url && <div className="p-10 text-center text-muted">読み込んでいます…</div>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && file.mimeType.startsWith("image/") && <img src={url} alt={title} className="mx-auto max-h-[85dvh] rounded-xl" />}
      {url && !file.mimeType.startsWith("image/") && <iframe src={url} title={title} className="h-[85dvh] w-full rounded-xl border border-line bg-white" />}
    </div>
  );
}

/** ファイルを選ぶ欄（PDF・写真） */
export function FilePick({ file, onFile }: { file: File | null; onFile: (f: File | null) => void }) {
  return (
    <Field label="ファイル（PDF・写真）">
      <input type="file" accept="application/pdf,image/*" onChange={(e) => onFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:h-10 file:rounded-xl file:border file:border-line file:bg-surface file:px-3" />
      {file && <span className="mt-1 block text-xs text-muted">{file.name}</span>}
    </Field>
  );
}

/** 「不要にする」ボタンと、不要にしているときの表示 */
export function DocSkipBar({ caseId, kind, children }: { caseId: string; kind: DocKind; children?: ReactNode }) {
  const s = useAppState()!;
  const cs = s.cases.find((c) => c.id === caseId);
  const sk = cs?.docSkip?.[kind];
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const label = DOC_LABEL[kind];
  if (sk)
    return (
      <Callout tone="info" title={`この案件では${label}を「不要」にしています`}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            理由：{sk.reason}（{s.users.find((u) => u.id === sk.by)?.name ?? ""} {jpDateTime(sk.at)}）。ANDONの「{kind === "order" ? "発注書作成" : kind === "invoice" ? "着手金請求書・完工金請求書" : "領収書"}」も不要になります。
          </span>
          <Button size="sm" onClick={() => setDocSkip(caseId, kind, null)}>
            不要をやめる（作る）
          </Button>
        </div>
        {children}
      </Callout>
    );
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {label}は不要
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`この案件では${label}を作らない（不要）`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              やめる
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setDocSkip(caseId, kind, reason || "不要");
                setOpen(false);
              }}
            >
              不要にする
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-muted">ANDONの工程も「不要」として進みます。あとで「不要をやめる」で戻せます。</p>
        <Field label="理由（任意）">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={kind === "order" ? "例：自社施工のため" : kind === "invoice" ? "例：現金一括でいただいた" : "例：お客様が不要とのこと"} />
        </Field>
        <div className="mt-2 flex flex-wrap gap-2">
          {(kind === "order" ? ["自社施工のため", "業者側の書式でやりとり"] : kind === "invoice" ? ["現金でいただいた", "他の書式で請求済み"] : ["お客様が不要とのこと", "振込明細で代用"]).map((r) => (
            <button key={r} type="button" className="rounded-full border border-line px-3 py-1 text-xs" onClick={() => setReason(r)}>
              {r}
            </button>
          ))}
        </div>
      </Modal>
    </>
  );
}
