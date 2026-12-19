"use client";
/** OneDrive（共有ドキュメント）を画面から使うための小さな道具 */
import { useCallback, useEffect, useState } from "react";
import { chunkRanges, type FileEntry } from "@/lib/domain/onedrive";

export interface OdStatus {
  admin: boolean;
  redirectUri: string;
  app: { configured: boolean; source?: "env" | "settings"; clientId?: string; tenant?: string };
  connected: boolean;
  account?: string;
  connectedBy?: string;
  connectedAt?: string;
  root: { driveId: string; name: string; siteName?: string; webUrl?: string } | null;
}

export async function odPost<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch("/api/onedrive", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...body }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `エラー（${res.status}）`);
  return j as T;
}

let cached: OdStatus | null = null;
const subs = new Set<(s: OdStatus | null) => void>();
export async function loadOdStatus(): Promise<OdStatus | null> {
  try {
    cached = await odPost<OdStatus>("status");
  } catch {
    cached = null;
  }
  subs.forEach((f) => f(cached));
  return cached;
}
export function useOdStatus(): [OdStatus | null, boolean, () => Promise<OdStatus | null>] {
  const [s, setS] = useState<OdStatus | null>(cached);
  const [loading, setLoading] = useState(!cached);
  useEffect(() => {
    subs.add(setS);
    if (!cached) void loadOdStatus().finally(() => setLoading(false));
    else setLoading(false);
    return () => void subs.delete(setS);
  }, []);
  return [s, loading, useCallback(() => loadOdStatus(), [])];
}

export const odReady = (s: OdStatus | null) => !!s?.connected && !!s.root;

/** ファイルを指定フォルダへ保存（同じ名前があれば OneDrive が自動で別名にする） */
export async function uploadToOneDrive(file: Blob, name: string, parentId: string, onProgress?: (ratio: number) => void): Promise<FileEntry> {
  if (file.size === 0) throw new Error("空のファイルは保存できません");
  const { uploadUrl } = await odPost<{ uploadUrl: string; name: string }>("uploadStart", { parentId, name, size: file.size });
  let last: FileEntry | null = null;
  const ranges = chunkRanges(file.size);
  for (const [s, e] of ranges) {
    let tries = 0;
    for (;;) {
      const res = await fetch("/api/onedrive/upload", { method: "PUT", headers: { "x-upload-url": uploadUrl, "x-content-range": `bytes ${s}-${e}/${file.size}`, "content-type": "application/octet-stream" }, body: file.slice(s, e + 1) });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        if (j.item) last = j.item as FileEntry;
        break;
      }
      if (++tries >= 3 || res.status < 500) throw new Error(j.error || `保存に失敗しました（${res.status}）`);
      await new Promise((r) => setTimeout(r, 800 * tries));
    }
    onProgress?.((e + 1) / file.size);
  }
  if (!last) throw new Error("保存の完了を確認できませんでした");
  return last;
}

/**
 * 案件の OneDrive フォルダの中の「sub」フォルダ（無ければ作る）に保存する。
 * OneDriveが未設定・案件のフォルダが未設定なら保存せず、理由を返す。
 */
export async function saveToCaseFolder(caseFolder: string | undefined, sub: string, file: Blob, name: string): Promise<{ ok: true; path: string } | { ok: false; reason: string }> {
  const st = await loadOdStatus().catch(() => null);
  if (!odReady(st)) return { ok: false, reason: "OneDriveがまだつながっていません（ファイル画面で設定）" };
  if (!caseFolder) return { ok: false, reason: "この案件のOneDriveフォルダが決まっていません（案件の「🗂 ファイル」でフォルダを選ぶと、次から自動で保存します）" };
  const parent = await odPost<{ folder: FileEntry; items: FileEntry[] }>("list", { path: caseFolder });
  let target = parent.items.find((x) => x.isFolder && x.name === sub);
  if (!target) target = (await odPost<{ item: FileEntry }>("mkdir", { parentId: parent.folder.id, name: sub })).item;
  await uploadToOneDrive(file, name, target.id);
  return { ok: true, path: `${caseFolder}/${sub}` };
}
