/**
 * ログイン状態の確認
 * mode: "local" = この端末だけに保存（DB未接続） / "cloud" = 社員でデータを共有
 */
import { z } from "zod";
import { cloudEnabled } from "@/lib/server/db";
import { assertSameOrigin, changePassword, currentMember, httpError, requireMember, updateProfile } from "@/lib/server/auth";

export async function GET() {
  if (!cloudEnabled()) return Response.json({ mode: "local" });
  try {
    const member = await currentMember();
    return Response.json({ mode: "cloud", member });
  } catch (e) {
    return httpError(e);
  }
}

const Patch = z.object({
  current: z.string().max(200).optional(),
  next: z.string().min(8, "新しいパスワードは8文字以上にしてください").max(200).optional(),
  name: z.string().trim().min(1).max(50).optional(),
  loginId: z.string().trim().max(60).optional(),
  email: z.string().trim().email("メールアドレスの形が正しくありません").max(200).nullable().optional().or(z.literal("")),
});

/** 自分のアカウント：パスワード変更・名前・ログインID・メールアドレス */
export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const m = await requireMember();
    const p = Patch.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: p.error.issues[0]?.message ?? "入力が正しくありません" }, { status: 400 });
    const v = p.data;
    if (v.next) await changePassword(m.user_id, v.current ?? "", v.next);
    if (v.name !== undefined || v.loginId !== undefined || v.email !== undefined) await updateProfile(m, { name: v.name, loginId: v.loginId, email: v.email === undefined ? undefined : v.email || null });
    return Response.json({ ok: true, member: await currentMember() });
  } catch (e) {
    return httpError(e);
  }
}
