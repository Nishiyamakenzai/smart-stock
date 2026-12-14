/**
 * データ同期
 * GET  ?since=<rev>  … それ以降に変更されたデータを返す
 * POST {changes}     … 端末で変更したデータを保存する
 */
import { z } from "zod";
import { assertSameOrigin, httpError, requireMember } from "@/lib/server/auth";
import { pull, push } from "@/lib/server/sync";

export async function GET(req: Request) {
  try {
    const m = await requireMember();
    const since = Number(new URL(req.url).searchParams.get("since") ?? 0);
    return Response.json(await pull(m, Number.isFinite(since) && since > 0 ? Math.floor(since) : 0));
  } catch (e) {
    return httpError(e);
  }
}

const Body = z.object({ changes: z.array(z.object({ kind: z.string().max(40), id: z.string().max(200), data: z.unknown() })).max(500) });

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const m = await requireMember();
    const p = Body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "データ形式が不正です" }, { status: 400 });
    return Response.json(await push(m, p.data.changes.map((c) => ({ kind: c.kind, id: c.id, data: c.data ?? null }))));
  } catch (e) {
    return httpError(e);
  }
}
