import { z } from "zod";
import { assertSameOrigin, httpError, login } from "@/lib/server/auth";

const Input = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const p = Input.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "メールアドレスとパスワードを入力してください" }, { status: 400 });
    const member = await login(p.data.email, p.data.password);
    return Response.json({ member });
  } catch (e) {
    return httpError(e);
  }
}
