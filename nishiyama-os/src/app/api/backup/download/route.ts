/** バックアップをファイルで受け取る（管理者のみ・JSON） */
import { can } from "@/lib/domain/permissions";
import { HttpError, httpError, requireStaff } from "@/lib/server/auth";
import { readBackup } from "@/lib/server/backup";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const m = await requireStaff();
    if (!can(m.role, "settings.edit")) throw new HttpError(403, "バックアップは管理者のみ使えます");
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const snap = await readBackup(m.store_id, id);
    return new Response(JSON.stringify(snap), {
      headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="nos-backup-${snap.company?.code ?? "company"}-${id}.json"`, "cache-control": "no-store" },
    });
  } catch (e) {
    if (e instanceof Error && /見つかりません|ではありません/.test(e.message)) return Response.json({ error: e.message }, { status: 404 });
    return httpError(e);
  }
}
