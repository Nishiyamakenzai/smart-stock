"use client";
/**
 * 共有ドキュメント（OneDrive / SharePoint）のファイルを見る・保存する。
 * - mode="browse": 一覧・検索・プレビュー・アップロード・新しいフォルダ
 * - mode="pick":   保存先のフォルダを選ぶ（フォルダだけ表示）
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { crumbs, fmtSize, KIND_ICON, type FileEntry } from "@/lib/domain/onedrive";
import { odPost, uploadToOneDrive } from "@/lib/store/onedrive";
import { Button, Input, Modal, cx } from "@/components/ui";

interface Listing {
  folder: FileEntry;
  items: FileEntry[];
  more: boolean;
}

const dt = (s?: string) => (s ? new Date(s).toLocaleString("ja-JP", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

export function FileBrowser({
  mode = "browse",
  rootName,
  startPath = "",
  onPick,
  pickLabel = "このフォルダに保存",
  onNavigate,
  extraActions,
}: {
  mode?: "browse" | "pick";
  rootName: string;
  startPath?: string;
  onPick?: (folder: FileEntry) => void;
  pickLabel?: string;
  onNavigate?: (folder: FileEntry) => void;
  extraActions?: (folder: FileEntry) => React.ReactNode;
}) {
  const [path, setPath] = useState(startPath);
  const [data, setData] = useState<Listing | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<FileEntry[] | null>(null);
  const [preview, setPreview] = useState<FileEntry | null>(null);
  const [uploads, setUploads] = useState<{ name: string; ratio: number; error?: string; done?: boolean }[]>([]);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const navRef = useRef(onNavigate);
  navRef.current = onNavigate;

  const load = useCallback(async (p: string) => {
    setLoading(true);
    setErr("");
    try {
      const r = await odPost<Listing>("list", p ? { path: p } : {});
      setData(r);
      setPath(r.folder.path);
      navRef.current?.(r.folder);
    } catch (e) {
      setErr((e as Error).message);
      if (p) {
        // フォルダが見つからなければ一番上へ
        const r = await odPost<Listing>("list", {}).catch(() => null);
        if (r) {
          setData(r);
          setPath("");
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(startPath);
  }, [load, startPath]);

  const go = (p: string) => {
    setResults(null);
    setQ("");
    void load(p);
  };

  const search = async () => {
    if (!q.trim()) return setResults(null);
    setLoading(true);
    setErr("");
    try {
      const r = await odPost<{ items: FileEntry[] }>("search", { q });
      setResults(mode === "pick" ? r.items.filter((x) => x.isFolder) : r.items);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const mkdir = async () => {
    if (!data) return;
    const name = prompt("新しいフォルダの名前", "");
    if (!name?.trim()) return;
    try {
      const r = await odPost<{ item: FileEntry }>("mkdir", { parentId: data.folder.id, name });
      if (mode === "pick") go(r.item.path);
      else void load(path);
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const upload = async (files: File[]) => {
    if (!data || !files.length) return;
    const parentId = data.folder.id;
    const start = uploads.length;
    setUploads((u) => [...u, ...files.map((f) => ({ name: f.name, ratio: 0 }))]);
    for (let i = 0; i < files.length; i++) {
      const k = start + i;
      try {
        await uploadToOneDrive(files[i], files[i].name, parentId, (ratio) => setUploads((u) => u.map((x, j) => (j === k ? { ...x, ratio } : x))));
        setUploads((u) => u.map((x, j) => (j === k ? { ...x, ratio: 1, done: true } : x)));
      } catch (e) {
        setUploads((u) => u.map((x, j) => (j === k ? { ...x, error: (e as Error).message } : x)));
      }
    }
    void load(path);
  };

  const list = results ?? (data ? (mode === "pick" ? data.items.filter((x) => x.isFolder) : data.items) : []);
  const sorted = results ? list : [...list].sort((a, b) => (a.isFolder === b.isFolder ? a.name.localeCompare(b.name, "ja", { numeric: true }) : a.isFolder ? -1 : 1));

  return (
    <div
      className={cx("relative", drag && "rounded-2xl ring-2 ring-accent")}
      onDragOver={(e) => {
        if (mode !== "browse" || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        if (mode !== "browse") return;
        e.preventDefault();
        setDrag(false);
        void upload([...e.dataTransfer.files]);
      }}
    >
      {/* パンくず */}
      <div className="mb-2 flex min-w-0 flex-wrap items-center gap-1 text-sm">
        <button onClick={() => go("")} className={cx("rounded-lg px-2 py-1 hover:bg-surface-2", !path && !results && "font-semibold")}>
          📚 {rootName}
        </button>
        {crumbs(path).map((c, i, a) => (
          <span key={c.path} className="flex min-w-0 items-center gap-1">
            <span className="text-muted">›</span>
            <button onClick={() => go(c.path)} className={cx("max-w-[14rem] truncate rounded-lg px-2 py-1 hover:bg-surface-2", i === a.length - 1 && !results && "font-semibold")}>
              {c.name}
            </button>
          </span>
        ))}
      </div>

      {/* 操作 */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <form
          className="flex w-full min-w-0 gap-2 sm:w-auto sm:flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === "pick" ? "フォルダ名で探す" : "ファイル名・中身で探す"} className="h-10 min-w-0 flex-1" />
          <Button type="submit" size="sm" className="h-10">
            検索
          </Button>
          {results && (
            <Button size="sm" variant="ghost" className="h-10" onClick={() => go(path)}>
              戻る
            </Button>
          )}
        </form>
        <Button size="sm" className="h-10" onClick={() => void mkdir()} disabled={!data || !!results}>
          ＋フォルダ
        </Button>
        {mode === "browse" && (
          <>
            <Button size="sm" variant="primary" className="h-10" onClick={() => fileRef.current?.click()} disabled={!data || !!results}>
              ⇪ ここに保存
            </Button>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                void upload([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </>
        )}
        {data && extraActions?.(data.folder)}
        {data?.folder.webUrl && mode === "browse" && (
          <a href={data.folder.webUrl} target="_blank" rel="noreferrer" className="text-xs text-accent">
            OneDriveで開く ↗
          </a>
        )}
      </div>

      {uploads.length > 0 && (
        <div className="mb-3 space-y-1 rounded-xl border border-line bg-surface-2 p-2 text-xs">
          {uploads.map((u, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{u.name}</span>
              {u.error ? <span className="text-danger">{u.error}</span> : u.done ? <span className="text-ok">保存しました ✓</span> : <span className="num">{Math.round(u.ratio * 100)}%</span>}
            </div>
          ))}
          {uploads.every((u) => u.done || u.error) && (
            <button className="text-accent" onClick={() => setUploads([])}>
              閉じる
            </button>
          )}
        </div>
      )}

      {err && <div className="mb-3 rounded-xl bg-danger/10 p-3 text-sm text-danger">{err}</div>}

      {/* 一覧 */}
      <div className={cx("overflow-hidden rounded-2xl border border-line bg-surface", loading && "opacity-60")}>
        {results && <div className="border-b border-line bg-surface-2 px-3 py-2 text-xs text-muted">「{q}」の検索結果 {results.length}件</div>}
        {!sorted.length && !loading && <div className="p-6 text-center text-sm text-muted">{results ? "見つかりませんでした" : mode === "pick" ? "この中にフォルダはありません（ここに保存できます）" : "空のフォルダです。ファイルをここへドラッグするか「ここに保存」で追加できます"}</div>}
        {sorted.map((f) => (
          <button
            key={f.id}
            onClick={() => (f.isFolder ? go(f.path) : setPreview(f))}
            className="flex w-full items-center gap-3 border-b border-line px-3 py-2 text-left last:border-b-0 hover:bg-surface-2"
          >
            {f.thumb && f.kind === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={f.thumb} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" loading="lazy" />
            ) : (
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-xl">{KIND_ICON[f.kind]}</span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{f.name}</span>
              <span className="block truncate text-[11px] text-muted">
                {results && f.path ? `${f.path.split("/").slice(0, -1).join(" › ") || rootName} ・ ` : ""}
                {f.isFolder ? `${f.childCount ?? 0}件` : fmtSize(f.size)} ・ {dt(f.modifiedAt)}
                {f.modifiedBy ? ` ・ ${f.modifiedBy}` : ""}
              </span>
            </span>
            <span className="text-muted">{f.isFolder ? "›" : ""}</span>
          </button>
        ))}
        {data?.more && !results && <div className="p-2 text-center text-xs text-muted">1000件より多いため一部だけ表示しています（検索で探してください）</div>}
      </div>

      {mode === "pick" && data && (
        <div className="sticky bottom-0 mt-3 flex items-center justify-between gap-2 border-t border-line bg-surface pt-3">
          <span className="min-w-0 truncate text-sm">
            保存先：<b>{path ? path.split("/").join(" › ") : rootName}</b>
          </span>
          <Button variant="primary" onClick={() => onPick?.(data.folder)} disabled={!!results}>
            {pickLabel}
          </Button>
        </div>
      )}

      {drag && <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl bg-accent/10 text-lg font-semibold text-accent">ここに離すと保存します</div>}

      <PreviewModal file={preview} onClose={() => setPreview(null)} />
    </div>
  );
}

function PreviewModal({ file, onClose }: { file: FileEntry | null; onClose: () => void }) {
  const [p, setP] = useState<{ previewUrl?: string; imageUrl?: string; downloadUrl?: string; item: FileEntry } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setP(null);
    setErr("");
    if (!file) return;
    let alive = true;
    odPost<{ previewUrl?: string; imageUrl?: string; downloadUrl?: string; item: FileEntry }>("preview", { itemId: file.id })
      .then((r) => alive && setP(r))
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [file]);
  if (!file) return null;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={<span className="break-all">{file.name}</span>}
      footer={
        <>
          {p?.downloadUrl && (
            <a href={p.downloadUrl} className="inline-flex h-11 items-center rounded-xl border border-line px-4 text-sm">
              ⬇ ダウンロード
            </a>
          )}
          {file.webUrl && (
            <a href={file.webUrl} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center rounded-xl border border-line px-4 text-sm">
              OneDriveで開く ↗
            </a>
          )}
          <Button variant="primary" onClick={onClose}>
            閉じる
          </Button>
        </>
      }
    >
      <div className="text-xs text-muted">
        {fmtSize(file.size)} ・ {dt(file.modifiedAt)}
        {file.modifiedBy ? ` ・ ${file.modifiedBy}` : ""}
      </div>
      <div className="mt-3">
        {err && <div className="rounded-xl bg-danger/10 p-3 text-sm text-danger">{err}</div>}
        {!p && !err && <div className="p-10 text-center text-sm text-muted">読み込んでいます…</div>}
        {p?.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.imageUrl} alt={file.name} className="mx-auto max-h-[70dvh] rounded-xl object-contain" />
        )}
        {p && !p.imageUrl && p.previewUrl && <iframe src={p.previewUrl} title={file.name} className="h-[70dvh] w-full rounded-xl border border-line bg-white" />}
        {p && !p.imageUrl && !p.previewUrl && file.kind === "video" && p.downloadUrl && <video src={p.downloadUrl} controls className="mx-auto max-h-[70dvh] rounded-xl" />}
        {p && !p.imageUrl && !p.previewUrl && file.kind === "audio" && p.downloadUrl && <audio src={p.downloadUrl} controls className="w-full" />}
        {p && !p.imageUrl && !p.previewUrl && file.kind !== "video" && file.kind !== "audio" && <div className="p-10 text-center text-sm text-muted">この種類はここでは表示できません。「OneDriveで開く」か「ダウンロード」で見てください。</div>}
      </div>
    </Modal>
  );
}
