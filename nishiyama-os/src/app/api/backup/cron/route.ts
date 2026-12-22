/**
 * 毎日の自動バックアップ（Vercel の定期実行から呼ばれる。日本時間の午前3時ごろ）
 * CRON_SECRET を知っている呼び出しだけ受け付ける
 */
import { cloudEnabled, q } from "@/lib/server/db";
import { changedSinceLast, makeBackup, prune } from "@/lib/server/backup";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "forbidden" }, { status: 403 });
  if (!cloudEnabled()) return Response.json({ ok: true, skipped: "local" });
  const companies = await q<{ id: string }>(`select id from {S}.companies where status = 'active' order by created_at`);
  const out: { id: string; backup?: string; skipped?: boolean; pruned?: number; error?: string }[] = [];
  for (const c of companies) {
    try {
      if (await changedSinceLast(c.id)) out.push({ id: c.id, backup: (await makeBackup(c.id, "毎日（自動）", null)).id, pruned: await prune(c.id) });
      else out.push({ id: c.id, skipped: true, pruned: await prune(c.id) });
    } catch (e) {
      console.error("backup failed", c.id, e);
      out.push({ id: c.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return Response.json({ ok: out.every((x) => !x.error), companies: out.length, failed: out.filter((x) => x.error).length });
}
