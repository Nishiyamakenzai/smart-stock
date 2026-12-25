/**
 * バックアップの一覧・今すぐバックアップ・復元・消したものを戻す（管理者のみ）
 */
import { can } from "@/lib/domain/permissions";
import { z } from "zod";
import { assertSameOrigin, HttpError, httpError, requireStaff } from "@/lib/server/auth";
import { historyStats, listBackups, makeBackup, recentlyDeleted, restoreBackup, undelete } from "@/lib/server/backup";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function admin() {
  const m = await requireStaff();
  if (!can(m.role, "settings.edit")) throw new HttpError(403, "バックアップは管理者のみ使えます");
  return m;
}

export async function GET() {
  try {
    const m = await admin();
    const [backups, stats, deleted] = await Promise.all([listBackups(m.store_id), historyStats(m.store_id), recentlyDeleted(m.store_id)]);
    return Response.json({ backups, history: { count: Number(stats?.n ?? 0), oldest: stats?.oldest ?? null }, deleted }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return httpError(e);
  }
}

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("now") }),
  z.object({ action: z.literal("restore"), id: z.string().min(1).max(80) }),
  z.object({ action: z.literal("undelete"), kind: z.string().min(1).max(40), id: z.string().min(1).max(200) }),
]);

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const m = await admin();
    const p = Body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "入力が正しくありません" }, { status: 400 });
    const b = p.data;
    if (b.action === "now") return Response.json({ backup: await makeBackup(m.store_id, "手動", m.user_id) });
    if (b.action === "restore") return Response.json(await restoreBackup(m.store_id, b.id, m.user_id));
    return Response.json({ changed: await undelete(m.store_id, b.kind, b.id, m.user_id) });
  } catch (e) {
    if (e instanceof Error && /見つかりません|ではありません/.test(e.message)) return Response.json({ error: e.message }, { status: 404 });
    return httpError(e);
  }
}
