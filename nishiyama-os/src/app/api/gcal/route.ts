/**
 * Googleカレンダーの予定を読む（読むだけ。書き込みはしない）。
 * 社員ごとに、Googleカレンダーの設定にある「iCal形式の非公開URL」を何本でも登録できる。
 * - URLは秘密の合言葉と同じなので、クラウド運用ではサーバーの secrets にだけ保存し、画面には返さない
 * - 取りに行くのは calendar.google.com だけ
 * - 前の「1人1本」の保存（{url, savedAt}）はそのまま1本目として使う
 */
import { z } from "zod";
import { cloudEnabled, getSecret, setSecret } from "@/lib/server/db";
import { assertSameOrigin, HttpError, httpError, requireMember } from "@/lib/server/auth";
import { eventsBetween, isGoogleIcalUrl } from "@/lib/domain/ical";
import { GCAL_COLORS, MAX_CALS, newCalId, nextColor, normalizeStore, sameUrl, type GcalCal, type GcalCalMeta, type GcalStore, type TaggedEvent } from "@/lib/domain/gcal-cals";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const Url = z.string().trim().max(1000);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Id = z.string().regex(/^c\d{1,4}$/);
const Name = z.string().trim().min(1).max(40);
const Color = z.enum(GCAL_COLORS.map((c) => c.id) as [string, ...string[]]);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("add"), url: Url, name: Name.optional(), color: Color.optional() }),
  z.object({ action: z.literal("update"), id: Id, name: Name.optional(), color: Color.optional(), visible: z.boolean().optional() }),
  z.object({ action: z.literal("remove"), id: Id }),
  /** 前の画面との互換：1本だけ保存（＝追加） */
  z.object({ action: z.literal("save"), url: Url }),
  z.object({ action: z.literal("clear") }),
  z.object({
    action: z.literal("events"),
    from: Day,
    to: Day,
    /** 端末だけのモードのときだけ、画面からURLを送る */
    cals: z.array(z.object({ id: Id, url: Url })).max(MAX_CALS).optional(),
    url: Url.optional(),
  }),
]);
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
const meta = (c: GcalCal): GcalCalMeta => ({ id: c.id, name: c.name, color: c.color, visible: c.visible, savedAt: c.savedAt, account: label(c.url) });
const badUrl = "Googleカレンダーの「iCal形式の非公開URL」（https://calendar.google.com/calendar/ical/…/basic.ics）を貼ってください";

async function fetchIcs(url: string): Promise<string> {
  const r = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
  if (r.status === 404 || r.status === 403) throw new HttpError(400, "カレンダーが見つかりません。非公開URLが正しいか、リセットされていないか確認してください");
  if (!r.ok) throw new HttpError(502, `Googleカレンダーから読み込めませんでした（${r.status}）`);
  const text = await r.text();
  if (text.length > 8_000_000) throw new HttpError(413, "カレンダーが大きすぎます");
  if (!text.includes("BEGIN:VCALENDAR")) throw new HttpError(400, "iCal形式のURLではありません");
  return text;
}
/** カレンダーの中の名前（X-WR-CALNAME）。名前を入れなかったときに使う */
const calName = (ics: string) => /^X-WR-CALNAME:(.*)$/m.exec(ics)?.[1]?.trim().replace(/\\,/g, ",").slice(0, 40) || "";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const p = Body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "送られた内容が正しくありません" }, { status: 400 });
    const b = p.data;
    const cloud = cloudEnabled();
    const m = cloud ? await requireMember() : null;
    const key = m ? `gcal:${m.user_id}` : "";
    const store: GcalStore = m ? normalizeStore(await getSecret<unknown>(m.store_id, key)) : { cals: [] };
    const save = async (s: GcalStore) => {
      if (m) await setSecret(m.store_id, key, s.cals.length ? s : null);
    };
    const status = () => Response.json({ connected: store.cals.length > 0, cals: store.cals.map(meta), local: !cloud }, noStore);

    if (b.action === "status") return status();

    if (b.action === "add" || b.action === "save") {
      if (!allowed(b.url)) throw new HttpError(400, badUrl);
      if (store.cals.some((c) => sameUrl(c.url, b.url))) throw new HttpError(400, "このカレンダーはもうつながっています");
      if (store.cals.length >= MAX_CALS) throw new HttpError(400, `つなげるのは${MAX_CALS}本までです`);
      const ics = await fetchIcs(b.url); // 読めるか確かめてから保存
      const name = (b.action === "add" ? b.name : undefined) || calName(ics) || `カレンダー${store.cals.length + 1}`;
      const color = (b.action === "add" ? b.color : undefined) ?? nextColor(store.cals.map((c) => c.color));
      const cal: GcalCal = { id: newCalId(store.cals), name, color: color as GcalCal["color"], visible: true, url: b.url, savedAt: new Date().toISOString() };
      store.cals.push(cal);
      await save(store);
      return Response.json({ connected: true, cal: meta(cal), cals: store.cals.map(meta) }, noStore);
    }

    if (b.action === "update") {
      if (!m) return Response.json({ ok: true }, noStore); // 端末だけのモードは画面側で覚える
      const c = store.cals.find((x) => x.id === b.id);
      if (!c) throw new HttpError(404, "そのカレンダーは見つかりません");
      if (b.name !== undefined) c.name = b.name;
      if (b.color !== undefined) c.color = b.color as GcalCal["color"];
      if (b.visible !== undefined) c.visible = b.visible;
      await save(store);
      return status();
    }

    if (b.action === "remove") {
      store.cals = store.cals.filter((x) => x.id !== b.id);
      await save(store);
      return status();
    }

    if (b.action === "clear") {
      store.cals = [];
      await save(store);
      return status();
    }

    // events：表示オンのカレンダーだけ、同時に読みに行く
    if (b.to < b.from) throw new HttpError(400, "期間が正しくありません");
    const targets: { id: string; url: string; name: string }[] = m
      ? store.cals.filter((c) => c.visible).map((c) => ({ id: c.id, url: c.url, name: c.name }))
      : (b.cals ?? (b.url ? [{ id: "c1", url: b.url }] : [])).map((c) => ({ ...c, name: c.id }));
    if (!targets.length) return Response.json({ connected: m ? store.cals.length > 0 : false, events: [], errors: [], cals: store.cals.map(meta) }, noStore);
    const results = await Promise.allSettled(
      targets.map(async (t) => {
        if (!allowed(t.url)) throw new HttpError(400, "GoogleカレンダーのURLではありません");
        return eventsBetween(await fetchIcs(t.url), b.from, b.to)
          .slice(0, 300)
          .map((e): TaggedEvent => ({ ...e, calId: t.id }));
      }),
    );
    const events: TaggedEvent[] = [];
    const errors: { id: string; name: string; error: string }[] = [];
    results.forEach((r, i) => {
      const t = targets[i]!;
      if (r.status === "fulfilled") events.push(...r.value);
      else errors.push({ id: t.id, name: t.name, error: r.reason instanceof HttpError ? r.reason.message : "読み込めませんでした" });
    });
    return Response.json({ connected: true, events, errors, okIds: targets.filter((_, i) => results[i]!.status === "fulfilled").map((t) => t.id), cals: store.cals.map(meta), fetchedAt: new Date().toISOString() }, noStore);
  } catch (e) {
    return httpError(e);
  }
}
