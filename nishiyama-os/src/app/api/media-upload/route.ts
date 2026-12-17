/**
 * 大きいファイル（4MB超のPDF・動画など）の保存
 * Vercel の関数は 4.5MB までしか受け取れないため、ブラウザから Blob ストアへ直接送る。
 * ここでは「ログインした社員が、自分の店舗の場所へ、許可した種類のファイルを送る」ための
 * 一時的な許可（トークン）だけを発行する。
 */
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { assertSameOrigin, HttpError, httpError, requireMember } from "@/lib/server/auth";
import { SCHEMA } from "@/lib/server/db";

const MAX = 25 * 1024 * 1024;
const TYPES = ["image/*", "video/*", "audio/*", "application/pdf", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"];

/** 保存先の頭の部分（店舗ごと） */
export async function GET() {
  try {
    const m = await requireMember();
    return Response.json({ prefix: `${SCHEMA}/${m.store_id}/` });
  } catch (e) {
    return httpError(e);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const m = await requireMember();
    const body = (await req.json()) as HandleUploadBody;
    if (body.type !== "blob.generate-client-token") throw new HttpError(400, "不正な要求です");
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        const prefix = `${SCHEMA}/${m.store_id}/`;
        const key = pathname.slice(prefix.length);
        if (!pathname.startsWith(prefix) || !/^[\w.-]{1,120}$/.test(key)) throw new HttpError(400, "ファイル名が不正です");
        return { allowedContentTypes: TYPES, maximumSizeInBytes: MAX, addRandomSuffix: false, allowOverwrite: true };
      },
    });
    return Response.json(result);
  } catch (e) {
    return httpError(e);
  }
}
