"use client";
import { useEffect, useState } from "react";
import { idb } from "./idb";
import { fetchRemoteBlob } from "./cloud";

/** 端末にあればそれを、なければクラウドから取り寄せる */
export async function getBlob(key: string): Promise<Blob | null> {
  return (await idb.getBlob(key)) ?? (await fetchRemoteBlob(key));
}

const cache = new Map<string, string>();

export async function blobUrl(key: string): Promise<string | null> {
  const hit = cache.get(key);
  if (hit) return hit;
  const blob = await getBlob(key);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  cache.set(key, url);
  return url;
}

export function useBlobUrl(key: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(key ? cache.get(key) ?? null : null);
  useEffect(() => {
    let alive = true;
    if (!key) {
      setUrl(null);
      return;
    }
    void blobUrl(key).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [key]);
  return url;
}

/** Blob を base64 に変換（AI API 送信用） */
export async function blobToBase64(key: string): Promise<{ data: string; mediaType: string } | null> {
  const blob = await getBlob(key);
  if (!blob) return null;
  let b = blob;
  // SVG・HEIC などは JPEG に変換して送る
  if (!/^image\/(jpeg|png|webp|gif)$/.test(blob.type)) {
    const url = await blobUrl(key);
    if (!url) return null;
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement("canvas");
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth || 800, img.naturalHeight || 600));
    c.width = Math.round((img.naturalWidth || 800) * scale);
    c.height = Math.round((img.naturalHeight || 600) * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    b = await new Promise<Blob>((res) => c.toBlob((x) => res(x!), "image/jpeg", 0.85));
  }
  const buf = new Uint8Array(await b.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { data: btoa(bin), mediaType: b.type };
}
