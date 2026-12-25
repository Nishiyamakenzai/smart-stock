/**
 * 社員（アカウント）の一覧・承認・権限変更
 * 一覧：承認済みメンバーは全員が見られる（担当者の選択用）。承認待ち・メールアドレスは管理者のみ
 * 変更：管理者のみ
 */
import { z } from "zod";
import { ROLES, type Role } from "@/lib/domain/types";
const ROLE_KEYS = ROLES as unknown as [Role, ...Role[]];
import { q } from "@/lib/server/db";
import { assertSameOrigin, createMemberByAdmin, HttpError, httpError, LOGIN_RE, requireMember, resetPassword } from "@/lib/server/auth";

export async function GET() {
  try {
    const m = await requireMember();
    const admin = m.role === "admin";
    const rows = await q<{ user_id: string; email: string | null; login_id: string; name: string; role: string; approved: boolean; created_at: string; last_login_at: string | null }>(
      `select user_id, email, coalesce(login_id, email) as login_id, name, role, approved, created_at, last_login_at from {S}.members where store_id = $1 ${admin ? "" : "and approved"} order by created_at`,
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
  role: z.enum(ROLE_KEYS).optional(),
  name: z.string().trim().min(1).max(50).optional(),
  newPassword: z.string().min(8).max(200).optional(),
  loginId: z.string().trim().max(60).optional(),
  remove: z.boolean().optional(),
});

const Create = z.object({
  name: z.string().trim().min(1, "お名前を入れてください").max(50),
  loginId: z.string().trim().min(3, "ログインIDは3文字以上にしてください").max(60),
  email: z.string().trim().email("メールアドレスの形が正しくありません").max(200).optional().or(z.literal("")),
  password: z.string().min(8, "最初のパスワードは8文字以上にしてください").max(200),
  role: z.enum(ROLE_KEYS),
});

/** 管理者が社員のアカウントを作る（作ったらすぐ使える） */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const m = await requireMember();
    if (m.role !== "admin") throw new HttpError(403, "社員の追加は管理者のみ可能です");
    const p = Create.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: p.error.issues[0]?.message ?? "入力が正しくありません" }, { status: 400 });
    const userId = await createMemberByAdmin(m.store_id, { ...p.data, email: p.data.email || undefined });
    return Response.json({ ok: true, userId });
  } catch (e) {
    return httpError(e);
  }
}

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const m = await requireMember();
    if (m.role !== "admin") throw new HttpError(403, "社員の管理は管理者のみ可能です");
    const p = Patch.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "入力が不正です" }, { status: 400 });
    const { userId, approved, role, name, newPassword, remove, loginId } = p.data;
    const target = (await q<{ role: string; store_id: string }>(`select role, store_id from {S}.members where user_id = $1`, [userId]))[0];
    if (!target || target.store_id !== m.store_id) throw new HttpError(404, "社員が見つかりません");
    if (userId === m.user_id && (remove || approved === false || (role && role !== "admin"))) throw new HttpError(400, "自分自身の管理者権限は外せません");
    if (remove) {
      await q(`delete from {S}.members where user_id = $1`, [userId]);
      return Response.json({ ok: true });
    }
    if (newPassword) await resetPassword(userId, newPassword);
    if (loginId !== undefined) {
      if (!LOGIN_RE.test(loginId)) throw new HttpError(400, "ログインIDは英数字（. _ - @ も可）3〜60文字にしてください");
      if ((await q(`select 1 from {S}.members where store_id = $1 and lower(login_id) = lower($2) and user_id <> $3`, [m.store_id, loginId, userId])).length) throw new HttpError(400, "このログインIDはすでに使われています");
      await q(`update {S}.members set login_id = $2 where user_id = $1`, [userId, loginId]);
    }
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
