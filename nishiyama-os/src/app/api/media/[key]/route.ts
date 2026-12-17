/**
 * 写真・動画・音声ファイル（Vercel Blob の非公開ストア）
 * ログインした社員だけが読み書きできる。ファイルの場所は店舗ごとに分ける。
 */
import { get, put } from "@vercel/blob";
import { assertSameOrigin, HttpError, httpError, requireMember } from "@/lib/server/auth";
import { SCHEMA } from "@/lib/server/db";

const MAX = 25 * 1024 * 1024;
const ALLOWED = /^(image|video|audio)\/|^application\/pdf$|^application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet$/;

function pathOf(store: string, key: string) {
  if (!/^[\w.-]{1,120}$/.test(key)) throw new HttpError(400, "ファイル名が不正です");
  return `${SCHEMA}/${store}/${key}`;
}

export async function GET(_req: Request, ctx: { params: Promise<{ key: string }> }) {
  try {
    const m = await requireMember();
    const { key } = await ctx.params;
    const r = await get(pathOf(m.store_id, key), { access: "private" });
    if (!r || !r.stream) return Response.json({ error: "ファイルが見つかりません" }, { status: 404 });
    return new Response(r.stream, {
      headers: {
        "Content-Type": r.headers.get("content-type") ?? "application/octet-stream",
        "Cache-Control": "private, max-age=86400",
      },
    });
  } catch (e) {
    return httpError(e);
  }
}

export async function PUT(req: Request, ctx: { params: Promise<{ key: string }> }) {
  try {
    assertSameOrigin(req);
    const m = await requireMember();
    const { key } = await ctx.params;
    const type = req.headers.get("content-type") ?? "";
    if (!ALLOWED.test(type)) throw new HttpError(415, "写真・動画・音声・PDF・Excelのみ保存できます");
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > MAX) throw new HttpError(413, "ファイルが大きすぎます（25MBまで）");
    const body = await req.arrayBuffer();
    if (body.byteLength > MAX) throw new HttpError(413, "ファイルが大きすぎます（25MBまで）");
    await put(pathOf(m.store_id, key), body, { access: "private", contentType: type, addRandomSuffix: false, allowOverwrite: true });
    return Response.json({ ok: true });
  } catch (e) {
    return httpError(e);
  }
}
