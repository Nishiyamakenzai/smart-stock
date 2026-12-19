/**
 * 公式LINE の Webhook（LINE のサーバーから届く）。
 * 署名（x-line-signature）を確かめてから、友だち追加・メッセージ・ブロックを記録する。
 * ここでは返信や送信はしない。
 */
import { cloudEnabled } from "@/lib/server/db";
import { lineApi, loadFollowers, loadOa, saveFollowers } from "@/lib/server/line";
import { verifyLineSignature } from "@/lib/domain/line";

export const dynamic = "force-dynamic";

interface Ev {
  type: string;
  timestamp?: number;
  source?: { type?: string; userId?: string };
  message?: { type?: string; text?: string };
}

export async function POST(req: Request) {
  const s = new URL(req.url).searchParams.get("s") ?? "";
  if (!/^[\w-]{1,60}$/.test(s)) return new Response("bad", { status: 400 });
  const store = cloudEnabled() ? s : null;
  const body = await req.text();
  const oa = await loadOa(store).catch(() => null);
  const sig = req.headers.get("x-line-signature") ?? "";
  if (!oa?.channelSecret || !sig || !(await verifyLineSignature(oa.channelSecret, body, sig))) return new Response("unauthorized", { status: 401 });
  let events: Ev[] = [];
  try {
    events = (JSON.parse(body) as { events?: Ev[] }).events ?? [];
  } catch {
    return new Response("bad", { status: 400 });
  }
  if (!events.length) return new Response("ok"); // 接続確認
  const list = await loadFollowers(store);
  for (const e of events) {
    const id = e.source?.type === "user" ? e.source.userId : undefined;
    if (!id || !/^U[0-9a-f]{32}$/.test(id)) continue;
    let f = list.find((x) => x.userId === id);
    if (!f) {
      f = { userId: id, at: new Date().toISOString() };
      list.push(f);
    }
    if (!f.name) {
      const pr = await lineApi<{ displayName?: string; pictureUrl?: string }>(oa.accessToken, `/v2/bot/profile/${id}`).catch(() => null);
      if (pr) {
        f.name = pr.displayName;
        f.picture = pr.pictureUrl;
      }
    }
    f.at = new Date(e.timestamp ?? Date.now()).toISOString();
    if (e.type === "unfollow") f.blocked = true;
    if (e.type === "follow") {
      f.blocked = false;
      f.lastText = "（友だち追加）";
    }
    if (e.type === "message") f.lastText = e.message?.type === "text" ? (e.message.text ?? "").slice(0, 100) : `（${e.message?.type ?? "メッセージ"}）`;
  }
  await saveFollowers(store, list);
  return new Response("ok");
}
