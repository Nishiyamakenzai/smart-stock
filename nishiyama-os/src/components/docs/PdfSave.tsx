"use client";
/**
 * 「PDFを保存・共有」ボタン。iPad・スマホでも使える（印刷ボタンが動かない端末のため）。
 * PDFを作ったら、もう一度タップして共有メニュー（ファイルに保存・プリント・LINE・メール）を開く。
 */
import { useEffect, useState } from "react";
import { Button, Modal } from "@/components/ui";
import { findPages, pagesToPdf, prefersShare, safeName, shareOrDownload } from "@/lib/util/save-pdf";

export function PdfSaveButton({ name, size, variant = "secondary", scope, prepare }: { name: string; size?: "sm" | "md" | "lg"; variant?: "primary" | "secondary" | "ghost"; scope?: string; prepare?: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [ready, setReady] = useState<{ blob: Blob; url: string; fileName: string } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => () => void (ready && URL.revokeObjectURL(ready.url)), [ready]);
  const make = async () => {
    setErr("");
    setBusy("PDFを作っています…");
    try {
      if (prepare) {
        prepare();
        await new Promise((r) => setTimeout(r, 700));
      }
      const root = scope ? document.querySelector(scope) ?? document : document;
      const blob = await pagesToPdf(findPages(root), (d, t) => setBusy(`PDFを作っています…（${d}/${t}ページ）`));
      const d = new Date();
      const fileName = `${safeName(name)}_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.pdf`;
      setReady({ blob, url: URL.createObjectURL(blob), fileName });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const share = prefersShare();
  return (
    <>
      <Button size={size} variant={variant} disabled={!!busy} onClick={make}>
        {busy ?? (share ? "📤 PDFを保存・共有" : "⬇ PDFをダウンロード")}
      </Button>
      {err && <span className="text-sm text-danger">{err}</span>}
      {ready && (
        <Modal
          open
          onClose={() => setReady(null)}
          title="PDFができました"
          footer={
            <Button variant="ghost" onClick={() => setReady(null)}>
              閉じる
            </Button>
          }
        >
          <p className="mb-3 text-sm">
            {ready.fileName}（{Math.max(1, Math.round(ready.blob.size / 1024))}KB）
          </p>
          <div className="flex flex-col gap-2">
            <Button variant="primary" size="lg" onClick={async () => (await shareOrDownload(ready.blob, ready.fileName)) !== "cancelled" && setReady(null)}>
              {share ? "📤 保存・共有する（ファイルに保存・プリント・LINE など）" : "⬇ ダウンロードする"}
            </Button>
            <a href={ready.url} target="_blank" rel="noopener" className="inline-flex h-11 items-center justify-center rounded-xl border border-line text-sm">
              PDFを開いて見る
            </a>
          </div>
          {share && <p className="mt-3 text-xs text-muted">iPad・iPhoneでは、共有メニューの「&quot;ファイル&quot;に保存」で保存、「プリント」で印刷できます。</p>}
        </Modal>
      )}
    </>
  );
}

/** 取り込んだファイルの「ダウンロード」：iPad・スマホでは共有メニュー（ファイルに保存など）で渡す */
export function BlobSaveButton({ url, fileName, className, label = "⬇ ダウンロード" }: { url: string; fileName: string; className?: string; label?: string }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch(url)
      .then((r) => r.blob())
      .then((b) => alive && setBlob(b))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [url]);
  const share = prefersShare();
  return (
    <button
      type="button"
      disabled={!blob}
      onClick={() => blob && void shareOrDownload(blob, fileName)}
      className={className ?? "inline-flex h-9 items-center rounded-xl border border-line px-3 text-sm disabled:opacity-50"}
    >
      {share ? label.replace("⬇ ダウンロード", "📤 保存・共有") : label}
    </button>
  );
}
