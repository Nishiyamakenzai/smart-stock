/**
 * 自分の会社（会社ID・会社名・ご契約）
 * GET：社員なら誰でも（会社IDを社員に伝えるため）／PATCH：管理者のみ
 */
import { can } from "@/lib/domain/permissions";
import { z } from "zod";
import { q } from "@/lib/server/db";
import { assertSameOrigin, CODE_RE, HttpError, httpError, normCode, requireStaff } from "@/lib/server/auth";

export async function GET() {
  try {
    const m = await requireStaff();
    const c = (await q<{ code: string; name: string; plan: string; created_at: string }>(`select code, name, plan, created_at from {S}.companies where id = $1`, [m.store_id]))[0];
    const n = (await q<{ n: string; pending: string }>(`select count(*) filter (where approved) as n, count(*) filter (where not approved) as pending from {S}.members where store_id = $1`, [m.store_id]))[0];
    return Response.json({ company: c ? { ...c, members: Number(n.n), pending: m.role === "admin" ? Number(n.pending) : undefined } : null });
  } catch (e) {
    return httpError(e);
  }
}

const Patch = z.object({ name: z.string().trim().min(1).max(80).optional(), code: z.string().trim().max(20).optional() });

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const m = await requireStaff();
    if (!can(m.role, "settings.edit")) throw new HttpError(403, "会社の設定は管理者のみ変更できます");
    const p = Patch.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "入力が正しくありません" }, { status: 400 });
    if (p.data.code !== undefined) {
      const code = normCode(p.data.code);
      if (!CODE_RE.test(code)) throw new HttpError(400, "会社IDは英小文字・数字・ハイフンで3〜20文字にしてください");
      if ((await q(`select 1 from {S}.companies where code = $1 and id <> $2`, [code, m.store_id])).length) throw new HttpError(400, "この会社IDはすでに使われています");
      await q(`update {S}.companies set code = $2 where id = $1`, [m.store_id, code]);
    }
    if (p.data.name) await q(`update {S}.companies set name = $2 where id = $1`, [m.store_id, p.data.name]);
    return Response.json({ ok: true });
  } catch (e) {
    return httpError(e);
  }
}
