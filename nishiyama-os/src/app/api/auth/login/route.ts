import { z } from "zod";
import { assertSameOrigin, httpError, login } from "@/lib/server/auth";

// 会社ID＋ログインID（以前のメールアドレスだけのログインも使える）
const Input = z.object({ companyCode: z.string().max(20).optional(), loginId: z.string().max(200).optional(), email: z.string().max(200).optional(), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const p = Input.safeParse(await req.json().catch(() => null));
    const id = p.success ? (p.data.loginId || p.data.email || "").trim() : "";
    if (!p.success || !id) return Response.json({ error: "ログインIDとパスワードを入れてください" }, { status: 400 });
    const member = await login(p.data.companyCode?.trim() || undefined, id, p.data.password);
    return Response.json({ member });
  } catch (e) {
    return httpError(e);
  }
}
