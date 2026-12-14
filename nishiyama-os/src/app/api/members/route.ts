/**
 * 社員（アカウント）の一覧・承認・権限変更
 * 一覧：承認済みメンバーは全員が見られる（担当者の選択用）。承認待ち・メールアドレスは管理者のみ
 * 変更：管理者のみ
 */
import { z } from "zod";
import { q } from "@/lib/server/db";
import { assertSameOrigin, HttpError, httpError, requireMember, resetPassword } from "@/lib/server/auth";

export async function GET() {
  try {
    const m = await requireMember();
    const admin = m.role === "admin";
    const rows = await q<{ user_id: string; email: string; name: string; role: string; approved: boolean; created_at: string }>(
      `select user_id, email, name, role, approved, created_at from {S}.members where store_id = $1 ${admin ? "" : "and approved"} order by created_at`,
      [m.store_id],
    );
    return Response.json({ members: rows.map((r) => (admin ? r : { user_id: r.user_id, name: r.name, role: r.role, approved: r.approved })) });
  } catch (e) {
    return httpError(e);
  }
}

const Patch = z.object({
  userId: z.string().min(1),
  approved: z.boolean().optional(),
  role: z.enum(["admin", "manager", "sales", "construction"]).optional(),
  name: z.string().trim().min(1).max(50).optional(),
  newPassword: z.string().min(8).max(200).optional(),
  remove: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const m = await requireMember();
    if (m.role !== "admin") throw new HttpError(403, "社員の管理は管理者のみ可能です");
    const p = Patch.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "入力が不正です" }, { status: 400 });
    const { userId, approved, role, name, newPassword, remove } = p.data;
    const target = (await q<{ role: string; store_id: string }>(`select role, store_id from {S}.members where user_id = $1`, [userId]))[0];
    if (!target || target.store_id !== m.store_id) throw new HttpError(404, "社員が見つかりません");
    if (userId === m.user_id && (remove || approved === false || (role && role !== "admin"))) throw new HttpError(400, "自分自身の管理者権限は外せません");
    if (remove) {
      await q(`delete from {S}.members where user_id = $1`, [userId]);
      return Response.json({ ok: true });
    }
    if (newPassword) await resetPassword(userId, newPassword);
    await q(
      `update {S}.members set approved = coalesce($2, approved), role = coalesce($3, role), name = coalesce($4, name) where user_id = $1`,
      [userId, approved ?? null, role ?? null, name ?? null],
    );
    if (approved === false) await q(`delete from {S}.sessions where user_id = $1`, [userId]);
    return Response.json({ ok: true });
  } catch (e) {
    return httpError(e);
  }
}
