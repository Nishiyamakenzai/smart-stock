/**
 * アップロードの中継（1回 3.1MB まで）。ブラウザ → このサーバー → Microsoft が発行した一時アップロードURL。
 * 宛先は Microsoft（SharePoint / OneDrive）のURLだけに限る。
 */
import { cloudEnabled } from "@/lib/server/db";
import { assertSameOrigin, HttpError, httpError, requireMember } from "@/lib/server/auth";
import { isUploadUrl } from "@/lib/server/msgraph";
import { CHUNK, mapItem, type OdItem } from "@/lib/domain/onedrive";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function PUT(req: Request) {
  try {
    assertSameOrigin(req);
    if (cloudEnabled()) await requireMember();
    const target = req.headers.get("x-upload-url") ?? "";
    const range = req.headers.get("x-content-range") ?? "";
    if (!isUploadUrl(target)) throw new HttpError(400, "アップロード先が正しくありません");
    const m = range.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
    if (!m) throw new HttpError(400, "範囲の指定が正しくありません");
    const body = new Uint8Array(await req.arrayBuffer());
    const len = Number(m[2]) - Number(m[1]) + 1;
    if (body.byteLength !== len || len > CHUNK) throw new HttpError(400, "送られたデータの大きさが合いません");
    const res = await fetch(target, { method: "PUT", headers: { "content-range": range, "content-length": String(len) }, body, cache: "no-store" });
    const j = (await res.json().catch(() => ({}))) as OdItem & { nextExpectedRanges?: string[]; error?: { code?: string } };
    if (!res.ok) throw new HttpError(502, `OneDriveへの保存に失敗しました（${j.error?.code ?? res.status}）`);
    if (res.status === 202) return Response.json({ next: j.nextExpectedRanges ?? [] });
    return Response.json({ done: true, item: mapItem(j) });
  } catch (e) {
    return httpError(e);
  }
}
