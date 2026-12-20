/**
 * Googleカレンダーの予定を読む（読むだけ。書き込みはしない）。
 * 社員ごとに、Googleカレンダーの設定にある「iCal形式の非公開URL」を登録してもらう。
 * - URLは秘密の合言葉と同じなので、クラウド運用ではサーバーの secrets にだけ保存し、画面には返さない
 * - 取りに行くのは calendar.google.com だけ
 */
import { z } from "zod";
import { cloudEnabled, getSecret, setSecret } from "@/lib/server/db";
import { assertSameOrigin, HttpError, httpError, requireMember } from "@/lib/server/auth";
import { eventsBetween, isGoogleIcalUrl } from "@/lib/domain/ical";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const Url = z.string().trim().max(1000);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("save"), url: Url }),
  z.object({ action: z.literal("clear") }),
  z.object({ action: z.literal("events"), from: Day, to: Day, url: Url.optional() }),
]);
interface Saved {
  url: string;
  savedAt: string;
}
const noStore = { headers: { "cache-control": "no-store" } };

/** テスト用（本番には GCAL_TEST_BASE を設定しない）：GCAL_TEST_BASE で始まるURLも許す */
const allowed = (u: string) => isGoogleIcalUrl(u) || (!!process.env.GCAL_TEST_BASE && u.startsWith(process.env.GCAL_TEST_BASE));
const label = (u: string) => {
  try {
    return decodeURIComponent(new URL(u).pathname.split("/")[3] ?? "").replace(/^(.{2}).*(@.*)$/, "$1…$2");
  } catch {
    return "";
  }
};

async function fetchIcs(url: string): Promise<string> {
  const r = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
  if (r.status === 404 || r.status === 403) throw new HttpError(400, "カレンダーが見つかりません。非公開URLが正しいか、リセットされていないか確認してください");
  if (!r.ok) throw new HttpError(502, `Googleカレンダーから読み込めませんでした（${r.status}）`);
  const text = await r.text();
  if (text.length > 8_000_000) throw new HttpError(413, "カレンダーが大きすぎます");
  if (!text.includes("BEGIN:VCALENDAR")) throw new HttpError(400, "iCal形式のURLではありません");
  return text;
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const p = Body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "送られた内容が正しくありません" }, { status: 400 });
    const b = p.data;
    const cloud = cloudEnabled();
    const m = cloud ? await requireMember() : null;
    const key = m ? `gcal:${m.user_id}` : "";
    const saved = m ? await getSecret<Saved>(m.store_id, key) : null;

    if (b.action === "status") return Response.json({ connected: !!saved, account: saved ? label(saved.url) : undefined, savedAt: saved?.savedAt, local: !cloud }, noStore);
    if (b.action === "save") {
      if (!allowed(b.url)) throw new HttpError(400, "Googleカレンダーの「iCal形式の非公開URL」（https://calendar.google.com/calendar/ical/…/basic.ics）を貼ってください");
      await fetchIcs(b.url); // 読めるか確かめてから保存
      if (m) await setSecret(m.store_id, key, { url: b.url, savedAt: new Date().toISOString() } satisfies Saved);
      return Response.json({ connected: true, account: label(b.url) }, noStore);
    }
    if (b.action === "clear") {
      if (m) await setSecret(m.store_id, key, null);
      return Response.json({ connected: false }, noStore);
    }
    // events
    const url = m ? saved?.url : b.url;
    if (!url) return Response.json({ connected: false, events: [] }, noStore);
    if (!allowed(url)) throw new HttpError(400, "GoogleカレンダーのURLではありません");
    if (b.to < b.from) throw new HttpError(400, "期間が正しくありません");
    const events = eventsBetween(await fetchIcs(url), b.from, b.to).slice(0, 300);
    return Response.json({ connected: true, events, fetchedAt: new Date().toISOString() }, noStore);
  } catch (e) {
    return httpError(e);
  }
}
