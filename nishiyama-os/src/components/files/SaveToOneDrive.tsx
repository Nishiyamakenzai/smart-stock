"use client";
/** NOSの中のファイル（写真など）を共有ドキュメントのフォルダへそのまま保存する */
import { useState } from "react";
import type { FileEntry } from "@/lib/domain/onedrive";
import { odReady, uploadToOneDrive, useOdStatus } from "@/lib/store/onedrive";
import { Button, Modal } from "@/components/ui";
import { FileBrowser } from "./FileBrowser";

export interface SaveItem {
  name: string;
  get: () => Promise<Blob | null>;
}

const LAST = "nos-od-last";
const readLast = () => {
  try {
    return localStorage.getItem(LAST) ?? "";
  } catch {
    return "";
  }
};

export function SaveToOneDriveModal({ open, onClose, items, startPath, onSaved, title = "OneDriveに保存" }: { open: boolean; onClose: () => void; items: SaveItem[]; startPath?: string; onSaved?: (folder: FileEntry) => void; title?: string }) {
  const [st, loading] = useOdStatus();
  const [state, setState] = useState<{ done: number; errors: string[]; folder?: FileEntry; running: boolean } | null>(null);
  if (!open) return null;
  const close = () => {
    setState(null);
    onClose();
  };
  const save = async (folder: FileEntry) => {
    try {
      localStorage.setItem(LAST, folder.path);
    } catch {}
    setState({ done: 0, errors: [], folder, running: true });
    const errors: string[] = [];
    let done = 0;
    for (const it of items) {
      try {
        const blob = await it.get();
        if (!blob) throw new Error("ファイルを読み込めませんでした");
        await uploadToOneDrive(blob, it.name, folder.id);
        done++;
      } catch (e) {
        errors.push(`${it.name}：${(e as Error).message}`);
      }
      setState({ done, errors: [...errors], folder, running: true });
    }
    setState({ done, errors, folder, running: false });
    if (done) onSaved?.(folder);
  };
  return (
    <Modal open wide onClose={close} title={title}>
      {loading && <div className="p-6 text-center text-sm text-muted">確認しています…</div>}
      {!loading && !odReady(st) && (
        <div className="space-y-3 text-sm">
          <p>まだOneDrive（共有ドキュメント）とつながっていません。</p>
          <a href="/files" className="text-accent">
            「ファイル」画面で設定する →
          </a>
        </div>
      )}
      {!loading && odReady(st) && !state && (
        <>
          <p className="mb-3 text-sm text-muted">
            保存するもの：{items.length === 1 ? items[0].name : `${items.length}件`}（同じ名前があるときは自動で別の名前にします。上書きはしません）
          </p>
          <FileBrowser mode="pick" rootName={st!.root!.name} startPath={startPath ?? readLast()} onPick={(f) => void save(f)} />
        </>
      )}
      {state && (
        <div className="space-y-3 text-sm">
          <div>
            保存先：<b>{state.folder?.path || st?.root?.name}</b>
          </div>
          <div className="num text-lg">
            {state.done} / {items.length} 件 保存{state.running ? "中…" : "しました"}
          </div>
          {state.errors.map((e, i) => (
            <div key={i} className="text-danger">
              {e}
            </div>
          ))}
          {!state.running && (
            <div className="flex flex-wrap gap-2">
              {state.folder?.webUrl && (
                <a href={state.folder.webUrl} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center rounded-xl border border-line px-4">
                  OneDriveで開く ↗
                </a>
              )}
              <Button variant="primary" onClick={close}>
                閉じる
              </Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
