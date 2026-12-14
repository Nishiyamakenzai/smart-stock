import { z } from "zod";
import { assertSameOrigin, httpError, signup } from "@/lib/server/auth";

const Input = z.object({
  email: z.string().email().max(200),
  password: z.string().min(8).max(200),
  name: z.string().trim().min(1).max(50),
});

/** 新規登録（最初の1人は管理者。2人目以降は管理者の承認後に使える） */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const p = Input.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "お名前・メールアドレス・8文字以上のパスワードを入力してください" }, { status: 400 });
    const member = await signup(p.data.email, p.data.password, p.data.name);
    return Response.json({ member });
  } catch (e) {
    return httpError(e);
  }
}
