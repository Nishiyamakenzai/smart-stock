"use client";
import type { Media } from "@/lib/domain/types";
import { useBlobUrl } from "@/lib/store/useBlobUrl";
import { cx } from "./ui";

export function MediaThumb({ media, className, annotated = true, onClick }: { media: Media; className?: string; annotated?: boolean; onClick?: () => void }) {
  const url = useBlobUrl(annotated && media.annotatedBlobKey ? media.annotatedBlobKey : media.blobKey);
  const cls = cx("relative overflow-hidden rounded-xl bg-surface-2", className);
  if (media.kind === "audio")
    return (
      <div className={cx(cls, "flex items-center justify-center p-2")} onClick={onClick}>
        {url ? <audio src={url} controls className="w-full" /> : "♪"}
      </div>
    );
  if (media.kind === "video")
    return <div className={cls} onClick={onClick}>{url && <video src={url} className="h-full w-full object-cover" controls playsInline />}</div>;
  return (
    <div className={cls} onClick={onClick}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={media.caption || media.fileName || "写真"} className="h-full w-full object-cover" draggable={false} />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-muted">…</div>
      )}
      {media.annotatedBlobKey && annotated && <span className="absolute right-1.5 top-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] text-white">書込あり</span>}
    </div>
  );
}
