/**
 * 画面の書類（.a4-page / .a4-landscape）をPDFにする。
 * iPad・スマホ（ホーム画面に追加したアプリ）では印刷ボタン（window.print）が動かないことがあるので、
 * 自分でPDFを作って「共有」（ファイルに保存・プリント・LINE・メール）かダウンロードで渡す。
 */
import { jpegsToPdf } from "../domain/sheet-edit";

const MM = 72 / 25.4;
function pageSize(el: Element): { w: number; h: number } {
  if (el.classList.contains("site-sheet-a3")) return { w: 420 * MM, h: 297 * MM };
  if (el.classList.contains("a4-landscape")) return { w: 297 * MM, h: 210 * MM };
  return { w: 210 * MM, h: 297 * MM };
}

const isSafari = () => typeof navigator !== "undefined" && /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

/** 画面に出ている書類のページを集める */
export function findPages(root: ParentNode = document): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(".a4-page, .a4-landscape")].filter((el) => el.getClientRects().length > 0 && !el.closest(".no-print"));
}

export async function pagesToPdf(pages: HTMLElement[], onProgress?: (done: number, total: number) => void): Promise<Blob> {
  if (!pages.length) throw new Error("PDFにする書類が見つかりません");
  const { toJpeg } = await import("html-to-image");
  const html = document.documentElement;
  html.classList.add("pdf-mode");
  const active = document.activeElement as HTMLElement | null;
  active?.blur?.();
  try {
    const out = [];
    for (let i = 0; i < pages.length; i++) {
      const el = pages[i];
      const size = pageSize(el);
      const ratio = Math.min(3, Math.max(1.5, 2000 / Math.max(el.offsetWidth, 1)));
      const opts = { pixelRatio: ratio, backgroundColor: "#ffffff", quality: 0.92, skipFonts: true, cacheBust: false, style: { margin: "0", boxShadow: "none" } };
      // Safari は1回目に画像（印鑑・ロゴ）が抜けることがあるので、2回描く
      if (isSafari()) await toJpeg(el, opts).catch(() => "");
      const dataUrl = await toJpeg(el, opts);
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = () => rej(new Error("書類を画像にできませんでした"));
        im.src = dataUrl;
      });
      const bin = atob(dataUrl.split(",")[1]);
      const jpeg = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) jpeg[k] = bin.charCodeAt(k);
      // 縦が長い書類（A4より長い）は、ページの高さを合わせる
      const h = Math.max(size.h, (size.w * img.naturalHeight) / img.naturalWidth);
      out.push({ jpeg, pxW: img.naturalWidth, pxH: img.naturalHeight, w: size.w, h: el.classList.contains("site-sheet-a3") ? size.h : h });
      onProgress?.(i + 1, pages.length);
    }
    return new Blob([jpegsToPdf(out) as BlobPart], { type: "application/pdf" });
  } finally {
    html.classList.remove("pdf-mode");
  }
}

/** スマホ・iPad か（共有メニューを使う） */
export const prefersShare = () => typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches || /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

/** ファイル名に使えない文字を外す */
export const safeName = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "") || "書類";

/**
 * 共有メニュー（ファイルに保存・プリント・LINEなど）で渡す。使えなければダウンロード。
 * 共有はタップした直後でないと動かないので、ファイルは先に作っておいてから呼ぶ。
 */
export async function shareOrDownload(blob: Blob, fileName: string): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = new File([blob], fileName, { type: blob.type || "application/pdf" });
  if (prefersShare() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return "shared";
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return "cancelled";
      // 共有できなければダウンロードへ
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "downloaded";
}
