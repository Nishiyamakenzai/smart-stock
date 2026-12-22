import { assertSameOrigin, currentMember, httpError, logout, logoutAll } from "@/lib/server/auth";

/** ログアウト（?all=1 ですべての端末から） */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const all = new URL(req.url).searchParams.get("all") === "1";
    const m = all ? await currentMember() : null;
    if (m) await logoutAll(m.user_id);
    else await logout();
    return Response.json({ ok: true });
  } catch (e) {
    return httpError(e);
  }
}
