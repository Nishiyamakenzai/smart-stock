/**
 * ログイン状態の確認
 * mode: "local" = この端末だけに保存（DB未接続） / "cloud" = 社員でデータを共有
 */
import { z } from "zod";
import { cloudEnabled } from "@/lib/server/db";
import { assertSameOrigin, changePassword, currentMember, httpError, requireMember } from "@/lib/server/auth";

export async function GET() {
  if (!cloudEnabled()) return Response.json({ mode: "local" });
  try {
    const member = await currentMember();
    return Response.json({ mode: "cloud", member });
  } catch (e) {
    return httpError(e);
  }
}

const Pw = z.object({ current: z.string().min(1), next: z.string().min(8).max(200) });

/** パスワード変更 */
export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const m = await requireMember();
    const p = Pw.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "新しいパスワードは8文字以上にしてください" }, { status: 400 });
    await changePassword(m.user_id, p.data.current, p.data.next);
    return Response.json({ ok: true });
  } catch (e) {
    return httpError(e);
  }
}
