/** 公式LINE の設定・友だち一覧・「確認して送信」 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { cloudEnabled } from "@/lib/server/db";
import { assertSameOrigin, HttpError, httpError, requireMember } from "@/lib/server/auth";
import { saveSecret } from "@/lib/server/msgraph";
import { lineApi, loadFollowers, loadOa, saveFollowers, type LineOa } from "@/lib/server/line";
import { can } from "@/lib/domain/permissions";
import { LINE_MAX } from "@/lib/domain/line";

export const dynamic = "force-dynamic";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("save"), channelSecret: z.string().trim().max(200).optional(), accessToken: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal("clear") }),
  z.object({ action: z.literal("followers") }),
  z.object({ action: z.literal("push"), to: z.string().regex(/^U[0-9a-f]{32}$/), text: z.string().trim().min(1).max(LINE_MAX), retryKey: z.string().uuid().optional() }),
]);

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const p = Body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "送られた内容が正しくありません" }, { status: 400 });
    const b = p.data;
    const m = cloudEnabled() ? await requireMember() : null;
    const store = m?.store_id ?? null;
    const admin = !m || can(m.role, "settings.edit");
    const u = new URL(req.url);
    const host = req.headers.get("x-forwarded-host") ?? u.host;
    const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
    const webhookUrl = `${proto}://${host}/api/line/webhook?s=${encodeURIComponent(store ?? "local")}`;

    if (b.action === "status") {
      const oa = await loadOa(store);
      return Response.json({ admin, webhookUrl, connected: !!oa?.accessToken, botName: oa?.botName, basicId: oa?.basicId, savedAt: oa?.savedAt, savedBy: oa?.savedBy, hasSecret: !!oa?.channelSecret });
    }
    if (b.action === "save") {
      if (!admin) throw new HttpError(403, "公式LINEの設定は管理者だけができます");
      const cur = await loadOa(store);
      const accessToken = b.accessToken || cur?.accessToken || "";
      const channelSecret = b.channelSecret || cur?.channelSecret || "";
      if (!accessToken || !channelSecret) throw new HttpError(400, "チャネルシークレットとチャネルアクセストークンの両方を入れてください");
      const info = await lineApi<{ displayName?: string; basicId?: string }>(accessToken, "/v2/bot/info");
      const oa: LineOa = { accessToken, channelSecret, botName: info.displayName, basicId: info.basicId, savedAt: new Date().toISOString(), savedBy: m?.name ?? "この端末" };
      await saveSecret(store, "line-oa", oa);
      return Response.json({ ok: true, botName: oa.botName, basicId: oa.basicId });
    }
    if (b.action === "clear") {
      if (!admin) throw new HttpError(403, "公式LINEの設定は管理者だけができます");
      await saveSecret(store, "line-oa", null);
      return Response.json({ ok: true });
    }
    if (b.action === "followers") {
      return Response.json({ followers: await loadFollowers(store) }, { headers: { "cache-control": "no-store" } });
    }
    if (b.action === "push") {
      const oa = await loadOa(store);
      if (!oa?.accessToken) throw new HttpError(409, "公式LINEがまだ設定されていません");
      const fl = await loadFollowers(store);
      const f = fl.find((x) => x.userId === b.to);
      if (f?.blocked) throw new HttpError(409, "このお客様は公式LINEをブロックしているため送れません");
      await lineApi(oa.accessToken, "/v2/bot/message/push", { method: "POST", body: { to: b.to, messages: [{ type: "text", text: b.text }] }, retryKey: b.retryKey ?? randomUUID() });
      if (f) {
        f.lastText = `（送信）${b.text.slice(0, 60)}`;
        f.at = new Date().toISOString();
        await saveFollowers(store, fl);
      }
      return Response.json({ ok: true, sentAt: new Date().toISOString(), by: m?.name });
    }
    throw new HttpError(400, "不明な操作です");
  } catch (e) {
    return httpError(e);
  }
}
