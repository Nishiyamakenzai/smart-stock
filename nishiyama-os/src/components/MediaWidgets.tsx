"use client";
import { useRef, useState } from "react";
import type { DeteriorationType, Direction, Media, PartKey } from "@/lib/domain/types";
import { DETERIORATION_TYPES, PARTS } from "@/lib/domain/diagnosis";
import { addMediaFiles, deleteMedia, patchMedia } from "@/lib/store/actions";
import { Button, Field, Input, Modal, Select, Textarea, Toggle, cx } from "./ui";
import { MediaThumb } from "./MediaThumb";
import { AnnotationEditor } from "./AnnotationEditor";
import { jpDateTime } from "@/lib/util/id";
import { SaveToOneDriveModal, type SaveItem } from "./files/SaveToOneDrive";
import { getBlob } from "@/lib/store/useBlobUrl";
import { getState } from "@/lib/store/state";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "video/mp4": "mp4", "video/quicktime": "mov", "audio/webm": "webm", "audio/mp4": "m4a", "application/pdf": "pdf", "image/svg+xml": "svg" };

/** メディアを OneDrive に保存するときの中身（書き込みがあれば「_書き込み」も一緒に） */
export function mediaSaveItems(list: Media[], withAnnotated = true): SaveItem[] {
  const out: SaveItem[] = [];
  for (const m of list) {
    const ext = EXT[m.mimeType] ?? m.mimeType.split("/")[1]?.replace(/[^a-z0-9]/gi, "") ?? "bin";
    const base = (m.fileName?.replace(/\.[^.]+$/, "") || `${m.kind}_${m.takenAt.slice(0, 10)}_${m.id.slice(-6)}`).slice(0, 120);
    out.push({ name: `${base}.${ext}`, get: () => getBlob(m.blobKey) });
    if (withAnnotated && m.annotatedBlobKey) out.push({ name: `${base}_書き込み.png`, get: () => getBlob(m.annotatedBlobKey!) });
  }
  return out;
}
export const caseDriveFolder = (caseId: string) => getState()?.cases.find((c) => c.id === caseId)?.driveFolder;

const DIRECTIONS: Direction[] = ["-", "北", "北東", "東", "南東", "南", "南西", "西", "北西", "全景", "上空"];

export function MediaDropZone({ caseId, part, compact }: { caseId: string; part?: PartKey; compact?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const handle = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      await addMediaFiles(caseId, Array.from(list).filter((f) => /^(image|video|audio)\//.test(f.type)), { part });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void handle(e.dataTransfer.files);
      }}
      className={cx("rounded-2xl border-2 border-dashed transition", over ? "border-accent bg-accent/5" : "border-line", compact ? "p-3" : "p-5")}
    >
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="primary" onClick={() => camRef.current?.click()} disabled={busy}>
          📷 撮影
        </Button>
        <Button onClick={() => inputRef.current?.click()} disabled={busy}>
          ＋ 写真・動画を選択
        </Button>
        <span className="text-sm text-muted">{busy ? "保存中…" : "またはここにドラッグ＆ドロップ"}</span>
      </div>
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handle(e.target.files).then(() => (e.target.value = ""))} />
      <input ref={inputRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => void handle(e.target.files).then(() => (e.target.value = ""))} />
    </div>
  );
}

export function MediaGrid({ media, onOpen, selectedId }: { media: Media[]; onOpen: (m: Media) => void; selectedId?: string }) {
  if (!media.length) return null;
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-5">
      {media.map((m) => (
        <button key={m.id} onClick={() => onOpen(m)} className={cx("group text-left", selectedId === m.id && "ring-2 ring-accent rounded-xl")}>
          <MediaThumb media={m} className="aspect-[4/3] w-full" />
          <div className="mt-1 line-clamp-1 text-xs text-muted">
            {m.direction && m.direction !== "-" ? `${m.direction}・` : ""}
            {m.deteriorationTypes.join("・") || m.caption || "未分類"}
          </div>
        </button>
      ))}
    </div>
  );
}

export function MediaDetailModal({ media, onClose }: { media: Media | null; onClose: () => void }) {
  const [annotate, setAnnotate] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [toDrive, setToDrive] = useState(false);
  if (!media) return null;
  if (annotate) return <AnnotationEditor media={media} onClose={() => setAnnotate(false)} />;
  const set = (p: Partial<Media>) => patchMedia(media.id, p);
  const toggleType = (t: DeteriorationType) => set({ deteriorationTypes: media.deteriorationTypes.includes(t) ? media.deteriorationTypes.filter((x) => x !== t) : [...media.deteriorationTypes, t] });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="写真の情報"
      footer={
        <>
          <Button
            variant="danger"
            onClick={() => {
              if (confirm("このメディアを削除しますか？（元に戻せません）")) {
                void deleteMedia(media.id);
                onClose();
              }
            }}
          >
            削除
          </Button>
          <Button onClick={() => setToDrive(true)}>🗂 OneDriveに保存</Button>
          <Button variant="primary" onClick={onClose}>
            完了
          </Button>
        </>
      }
    >
      <SaveToOneDriveModal open={toDrive} onClose={() => setToDrive(false)} items={mediaSaveItems([media])} startPath={caseDriveFolder(media.caseId)} />
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <MediaThumb media={media} annotated={!showOriginal} className="aspect-[4/3] w-full" />
          {media.kind === "photo" && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => setAnnotate(true)}>
                ✎ 書き込み（Apple Pencil）
              </Button>
              {media.annotatedBlobKey && (
                <>
                  <Button size="sm" onClick={() => setShowOriginal(!showOriginal)}>
                    {showOriginal ? "書き込みを表示" : "原本を表示"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => set({ annotatedBlobKey: undefined })}>
                    書き込みを外す
                  </Button>
                </>
              )}
            </div>
          )}
          <div className="mt-2 text-xs text-muted">
            撮影 {jpDateTime(media.takenAt)} ・ 登録 {jpDateTime(media.uploadedAt)} ・ {media.fileName}
          </div>
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="部位">
              <Select value={media.part ?? ""} onChange={(e) => set({ part: (e.target.value || undefined) as PartKey })}>
                <option value="">未分類</option>
                {PARTS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="方角">
              <Select value={media.direction ?? "-"} onChange={(e) => set({ direction: e.target.value as Direction })}>
                {DIRECTIONS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="撮影日時">
            <Input type="datetime-local" value={media.takenAt.slice(0, 16)} onChange={(e) => set({ takenAt: new Date(e.target.value).toISOString() })} />
          </Field>
          <div>
            <div className="mb-1 text-[13px] font-medium text-muted">劣化種別（担当者の判断）</div>
            <div className="flex flex-wrap gap-1.5">
              {DETERIORATION_TYPES.map((t) => (
                <button key={t} onClick={() => toggleType(t)} className={cx("h-9 rounded-full border px-3 text-sm", media.deteriorationTypes.includes(t) ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface-2")}>
                  {t}
                </button>
              ))}
            </div>
          </div>
          <Field label="解説・コメント（報告書に掲載）">
            <Textarea value={media.caption} onChange={(e) => set({ caption: e.target.value })} />
          </Field>
          <Toggle checked={media.useInReport} onChange={(v) => set({ useInReport: v })} label="診断報告書に掲載する" />
        </div>
      </div>
    </Modal>
  );
}
