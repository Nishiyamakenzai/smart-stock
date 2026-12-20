/**
 * Googleカレンダーを何本でもつなぐための決まりごと（サーバーと画面の両方で使う）。
 * - 1本ごとに名前・色・表示オン/オフを持つ
 * - 前の「1人1本」の保存形式 {url, savedAt} は、そのまま1本目として読み替える
 * - 同じ予定が複数のカレンダーにあるときは1つにまとめる
 */
import type { CalEvent } from "./ical";

/** Googleカレンダーと同じ名前・色（見た目をそろえるため） */
export const GCAL_COLORS = [
  { id: "peacock", name: "ピーコック", hex: "#039BE5" },
  { id: "tomato", name: "トマト", hex: "#D50000" },
  { id: "basil", name: "バジル", hex: "#0B8043" },
  { id: "tangerine", name: "ミカン", hex: "#F4511E" },
  { id: "grape", name: "ブドウ", hex: "#8E24AA" },
  { id: "banana", name: "バナナ", hex: "#F6BF26" },
  { id: "blueberry", name: "ブルーベリー", hex: "#3F51B5" },
  { id: "flamingo", name: "フラミンゴ", hex: "#E67C73" },
  { id: "sage", name: "セージ", hex: "#33B679" },
  { id: "graphite", name: "グラファイト", hex: "#616161" },
] as const;
export type GcalColor = (typeof GCAL_COLORS)[number]["id"];
export const colorHex = (c?: string) => GCAL_COLORS.find((x) => x.id === c)?.hex ?? GCAL_COLORS[0].hex;
/** まだ使っていない色を順番に選ぶ（全部使ったら最初から） */
export const nextColor = (used: string[]): GcalColor => (GCAL_COLORS.find((c) => !used.includes(c.id)) ?? GCAL_COLORS[used.length % GCAL_COLORS.length]).id;

export const MAX_CALS = 20;

/** 保存するもの（url はサーバーにだけ置く） */
export interface GcalCal {
  id: string;
  name: string;
  color: GcalColor;
  visible: boolean;
  url: string;
  savedAt: string;
}
/** 画面に返すもの（url は返さない） */
export type GcalCalMeta = Omit<GcalCal, "url"> & { account?: string };

export interface GcalStore {
  cals: GcalCal[];
}

/** 保存されている中身を今の形にする（前の1本だけの形もそのまま残す） */
export function normalizeStore(v: unknown): GcalStore {
  if (!v || typeof v !== "object") return { cals: [] };
  const o = v as { cals?: unknown; url?: unknown; savedAt?: unknown };
  if (Array.isArray(o.cals)) {
    const cals: GcalCal[] = [];
    for (const c of o.cals as Partial<GcalCal>[]) {
      if (!c || typeof c.url !== "string" || typeof c.id !== "string") continue;
      cals.push({
        id: c.id,
        name: typeof c.name === "string" && c.name.trim() ? c.name : "カレンダー",
        color: GCAL_COLORS.some((x) => x.id === c.color) ? (c.color as GcalColor) : nextColor(cals.map((x) => x.color)),
        visible: c.visible !== false,
        url: c.url,
        savedAt: typeof c.savedAt === "string" ? c.savedAt : "",
      });
    }
    return { cals };
  }
  if (typeof o.url === "string" && o.url) return { cals: [{ id: "c1", name: "マイカレンダー", color: GCAL_COLORS[0].id, visible: true, url: o.url, savedAt: typeof o.savedAt === "string" ? o.savedAt : "" }] };
  return { cals: [] };
}

export const newCalId = (cals: { id: string }[]) => {
  let n = cals.length + 1;
  while (cals.some((c) => c.id === `c${n}`)) n++;
  return `c${n}`;
};

/** URLの同じものは同じカレンダー（前後の空白・クエリは無視） */
export const sameUrl = (a: string, b: string) => {
  const k = (u: string) => u.trim().split("?")[0]!.replace(/\/+$/, "");
  return k(a) === k(b);
};

export type TaggedEvent = CalEvent & { calId: string };
export type MergedEvent = CalEvent & { calIds: string[] };

const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
/**
 * 同じ予定を1つにまとめる。
 * - 招待された予定などは、どのカレンダーでも同じID（UID＋開始時刻）
 * - コピーした予定はIDが違うので、日付・時刻・件名が同じなら同じ予定とみなす
 * まとめた予定には、入っていたカレンダーを順番どおりに全部残す。
 */
export function mergeEvents(events: TaggedEvent[], calOrder: string[] = []): MergedEvent[] {
  const rank = (id: string) => {
    const i = calOrder.indexOf(id);
    return i < 0 ? calOrder.length : i;
  };
  const byId = new Map<string, MergedEvent>();
  const byKey = new Map<string, MergedEvent>();
  const out: MergedEvent[] = [];
  const sorted = [...events].sort((a, b) => rank(a.calId) - rank(b.calId));
  for (const e of sorted) {
    const key = [e.date, e.allDay ? "終日" : `${e.start}-${e.end}`, e.allDay ? (e.endDate ?? "") : "", norm(e.title)].join("|");
    const hit = byId.get(e.id) ?? byKey.get(key);
    if (hit) {
      if (!hit.calIds.includes(e.calId)) hit.calIds.push(e.calId);
      if (!hit.location && e.location) hit.location = e.location;
      byId.set(e.id, hit);
      continue;
    }
    const { calId, ...rest } = e;
    const m: MergedEvent = { ...rest, calIds: [calId] };
    byId.set(e.id, m);
    byKey.set(key, m);
    out.push(m);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.allDay === b.allDay ? (a.start ?? "").localeCompare(b.start ?? "") : a.allDay ? -1 : 1));
}
