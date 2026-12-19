/** OneDrive / SharePoint のファイル情報（Graph の driveItem を画面で使う形にしたもの） */

export interface OdItem {
  id: string;
  name: string;
  size?: number;
  folder?: { childCount?: number };
  file?: { mimeType?: string };
  lastModifiedDateTime?: string;
  lastModifiedBy?: { user?: { displayName?: string } };
  webUrl?: string;
  parentReference?: { id?: string; path?: string; driveId?: string };
  thumbnails?: { medium?: { url?: string } }[];
}

export type FileKind = "folder" | "image" | "pdf" | "word" | "excel" | "powerpoint" | "video" | "audio" | "text" | "other";

export interface FileEntry {
  id: string;
  name: string;
  isFolder: boolean;
  kind: FileKind;
  size: number;
  childCount?: number;
  modifiedAt?: string;
  modifiedBy?: string;
  webUrl?: string;
  thumb?: string;
  parentId?: string;
  /** ライブラリの一番上からの場所（例: "7_営業/営業資料"）。一番上は "" */
  path: string;
}

const EXT: [RegExp, FileKind][] = [
  [/\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?)$/i, "image"],
  [/\.pdf$/i, "pdf"],
  [/\.(docx?|rtf)$/i, "word"],
  [/\.(xlsx?|xlsm|csv)$/i, "excel"],
  [/\.(pptx?)$/i, "powerpoint"],
  [/\.(mp4|mov|m4v|avi|webm)$/i, "video"],
  [/\.(mp3|m4a|wav|aac|ogg)$/i, "audio"],
  [/\.(txt|md|json|xml)$/i, "text"],
];

export function kindOf(name: string, mime?: string, isFolder?: boolean): FileKind {
  if (isFolder) return "folder";
  for (const [re, k] of EXT) if (re.test(name)) return k;
  if (mime?.startsWith("image/")) return "image";
  if (mime?.startsWith("video/")) return "video";
  if (mime?.startsWith("audio/")) return "audio";
  if (mime === "application/pdf") return "pdf";
  return "other";
}

export const KIND_ICON: Record<FileKind, string> = { folder: "📁", image: "🖼", pdf: "📕", word: "📘", excel: "📗", powerpoint: "📙", video: "🎬", audio: "🎵", text: "📄", other: "📄" };

/** "/drives/xxx/root:/7_営業/営業資料" → "7_営業/営業資料" */
export function pathOfParent(ref?: { path?: string }): string | null {
  const p = ref?.path;
  if (!p) return null;
  const i = p.indexOf("root:");
  if (i < 0) return null;
  return decodeURIComponent(p.slice(i + 5)).replace(/^\/+|\/+$/g, "");
}

export function mapItem(x: OdItem, _driveId?: string): FileEntry {
  const isFolder = !!x.folder;
  const parent = pathOfParent(x.parentReference);
  const isRoot = !x.parentReference?.path && isFolder && (x.name === "root" || !x.parentReference?.id);
  return {
    id: x.id,
    name: x.name,
    isFolder,
    kind: kindOf(x.name, x.file?.mimeType, isFolder),
    size: x.size ?? 0,
    childCount: x.folder?.childCount,
    modifiedAt: x.lastModifiedDateTime,
    modifiedBy: x.lastModifiedBy?.user?.displayName,
    webUrl: x.webUrl,
    thumb: x.thumbnails?.[0]?.medium?.url,
    parentId: x.parentReference?.id,
    path: isRoot || parent === null ? "" : parent ? `${parent}/${x.name}` : x.name,
  };
}

/** OneDrive で使えない文字を除いたファイル名（空なら ""） */
export function cleanFileName(name: string): string {
  let s = name.normalize("NFC").replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, "_").replace(/\s+/g, " ").trim();
  s = s.replace(/^[.\s]+|[.\s]+$/g, "");
  if (/^(con|prn|aux|nul|com\d|lpt\d|desktop\.ini)(\..*)?$/i.test(s) || s.startsWith("~$")) s = `_${s}`;
  if (s.length > 200) {
    const m = s.match(/(\.[A-Za-z0-9]{1,8})$/);
    const ext = m ? m[1] : "";
    s = s.slice(0, 200 - ext.length) + ext;
  }
  return s;
}

export function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** パンくず（"a/b/c" → [{name:"a",path:"a"},{name:"b",path:"a/b"},...]） */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split("/").filter(Boolean);
  return parts.map((name, i) => ({ name, path: parts.slice(0, i + 1).join("/") }));
}

/** アップロードの分割サイズ（320KiB の倍数、サーバーの受け取り上限 4.5MB 未満） */
export const CHUNK = 320 * 1024 * 10;
export function chunkRanges(size: number, chunk = CHUNK): [number, number][] {
  const out: [number, number][] = [];
  for (let s = 0; s < size; s += chunk) out.push([s, Math.min(size, s + chunk) - 1]);
  if (size === 0) out.push([0, -1]);
  return out;
}
