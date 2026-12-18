/**
 * COATEX からデータを読む（経営管理の「COATEXから写す」用）
 * COATEX の ID・パスワードでログインし、/api/data を読んで返すだけ。COATEX には何も書き込まない。
 * パスワードは保存しない（この1回の読み込みにだけ使う）。経営管理を見られる人（社長・管理者）だけが使える。
 */
import { z } from "zod";
import { cloudEnabled } from "@/lib/server/db";
import { assertSameOrigin, HttpError, httpError, requireMember } from "@/lib/server/auth";
import { coatexBase, coatexGetJson, coatexLogin } from "@/lib/server/coatex-client";
import { can } from "@/lib/domain/permissions";

export const dynamic = "force-dynamic";

const Body = z.object({ url: z.string().trim().min(4).max(300), id: z.string().min(1).max(200), pw: z.string().min(1).max(500) });

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    if (cloudEnabled()) {
      const m = await requireMember();
      if (!can(m.role, "mq.view")) throw new HttpError(403, "経営管理は社長・管理者のみ使えます");
    }
    const p = Body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "アドレス・ID・パスワードを入れてください" }, { status: 400 });
    const base = coatexBase(p.data.url);
    const token = await coatexLogin(base, p.data.id, p.data.pw);
    const data = await coatexGetJson(base, "/api/data", token);
    return Response.json({ data }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return httpError(e);
  }
}
