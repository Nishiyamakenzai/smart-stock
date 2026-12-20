/**
 * Googleカレンダーの「iCal形式の非公開URL」の中身（.ics）を読んで、期間内の予定にする。
 * 時刻はすべて日本時間で扱う。繰り返し（毎日・毎週・毎月・毎年、回数・終了日・曜日・除外日）にも対応。
 */
export interface CalEvent {
  id: string;
  title: string;
  /** 日本時間 "YYYY-MM-DD" */
  date: string;
  /** 日本時間 "HH:MM"（終日なら undefined） */
  start?: string;
  end?: string;
  /** 終日の予定の最終日（複数日にまたがるとき） */
  endDate?: string;
  allDay: boolean;
  location?: string;
}

const JST = 9 * 3600 * 1000;
interface Raw {
  uid: string;
  summary: string;
  location?: string;
  start: number; // UTCミリ秒
  end: number;
  allDay: boolean;
  rrule?: Record<string, string>;
  exdates: Set<number>;
  recurrenceId?: number;
  status?: string;
}

function unfold(text: string): string[] {
  return text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
}
const unescape = (s: string) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();

/** DTSTART;TZID=Asia/Tokyo:20261221T090000 などを UTCミリ秒に（TZIDは日本時間とみなす。UTCの"Z"はそのまま） */
function parseDate(params: string, v: string): { t: number; allDay: boolean } | null {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (!h || /VALUE=DATE(?!-)/.test(params)) return { t: Date.UTC(+y, +mo - 1, +d) - JST, allDay: true };
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s ?? 0));
  return { t: z ? utc : utc - JST, allDay: false };
}

export function parseIcs(text: string): Raw[] {
  const out: Raw[] = [];
  let cur: Partial<Raw> & { exdates?: Set<number> } | null = null;
  for (const line of unfold(text)) {
    if (line === "BEGIN:VEVENT") {
      cur = { exdates: new Set() };
      continue;
    }
    if (line === "END:VEVENT") {
      if (cur?.start !== undefined && cur.uid) out.push({ summary: "（無題）", end: cur.start, allDay: false, ...cur, exdates: cur.exdates ?? new Set() } as Raw);
      cur = null;
      continue;
    }
    if (!cur) continue;
    const i = line.indexOf(":");
    if (i < 0) continue;
    const head = line.slice(0, i);
    const value = line.slice(i + 1);
    const [name, ...ps] = head.split(";");
    const params = ps.join(";");
    switch (name) {
      case "UID":
        cur.uid = value;
        break;
      case "SUMMARY":
        cur.summary = unescape(value) || "（無題）";
        break;
      case "LOCATION":
        cur.location = unescape(value) || undefined;
        break;
      case "STATUS":
        cur.status = value;
        break;
      case "DTSTART": {
        const d = parseDate(params, value);
        if (d) {
          cur.start = d.t;
          cur.allDay = d.allDay;
        }
        break;
      }
      case "DTEND": {
        const d = parseDate(params, value);
        if (d) cur.end = d.t;
        break;
      }
      case "RRULE":
        cur.rrule = Object.fromEntries(value.split(";").map((kv) => kv.split("=") as [string, string]));
        break;
      case "EXDATE":
        for (const v of value.split(",")) {
          const d = parseDate(params, v);
          if (d) cur.exdates!.add(d.t);
        }
        break;
      case "RECURRENCE-ID": {
        const d = parseDate(params, value);
        if (d) cur.recurrenceId = d.t;
        break;
      }
    }
  }
  return out;
}

const DAY = 86400000;
const WD = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const jst = (t: number) => new Date(t + JST);
const ymd = (t: number) => jst(t).toISOString().slice(0, 10);
const hm = (t: number) => jst(t).toISOString().slice(11, 16);

/** 繰り返しの開始時刻を from〜to の範囲で並べる（最大500回） */
function occurrences(e: Raw, from: number, to: number): number[] {
  if (!e.rrule) return e.start < to && Math.max(e.end, e.start + 1) > from ? [e.start] : [];
  const r = e.rrule;
  const freq = r.FREQ;
  const interval = Math.max(1, Number(r.INTERVAL ?? 1));
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  const until = r.UNTIL ? (parseDate("", r.UNTIL)?.t ?? Infinity) : Infinity;
  const byday = r.BYDAY ? r.BYDAY.split(",").map((x) => WD.indexOf(x.replace(/^[+-]?\d+/, ""))).filter((x) => x >= 0) : [];
  const dur = e.end - e.start;
  const out: number[] = [];
  let n = 0;
  const push = (t: number) => {
    n++;
    if (t > until || n > count) return false;
    if (!e.exdates.has(t) && t < to && t + Math.max(dur, 1) > from) out.push(t);
    return true;
  };
  const s = jst(e.start);
  for (let k = 0; k < 2000 && out.length < 500; k++) {
    if (freq === "DAILY") {
      if (!push(e.start + k * interval * DAY)) break;
    } else if (freq === "WEEKLY") {
      const weekStart = e.start - s.getUTCDay() * DAY + k * interval * 7 * DAY;
      const days = byday.length ? byday : [s.getUTCDay()];
      let stop = false;
      for (const d of [...days].sort()) {
        const t = weekStart + d * DAY;
        if (t < e.start) continue;
        if (!push(t)) {
          stop = true;
          break;
        }
      }
      if (stop) break;
    } else if (freq === "MONTHLY" || freq === "YEARLY") {
      const months = freq === "MONTHLY" ? k * interval : k * interval * 12;
      const y = s.getUTCFullYear() + Math.floor((s.getUTCMonth() + months) / 12);
      const mo = (s.getUTCMonth() + months) % 12;
      const t = Date.UTC(y, mo, s.getUTCDate(), s.getUTCHours(), s.getUTCMinutes()) - JST;
      if (new Date(t + JST).getUTCDate() !== s.getUTCDate()) continue; // 31日などがない月
      if (!push(t)) break;
    } else break;
    if (e.start + k * interval * DAY > to + 400 * DAY) break;
    if (out.length && out[out.length - 1] > to) break;
  }
  return out;
}

/** 期間（日本時間の from〜to、両端の日を含む）の予定 */
export function eventsBetween(text: string, fromDate: string, toDate: string): CalEvent[] {
  const from = Date.parse(`${fromDate}T00:00:00+09:00`);
  const to = Date.parse(`${toDate}T00:00:00+09:00`) + DAY;
  const raws = parseIcs(text).filter((e) => e.status !== "CANCELLED");
  // 繰り返しの一部だけ変えた予定（RECURRENCE-ID）は、元の繰り返しからその回を外す
  const moved = new Map<string, Set<number>>();
  for (const e of raws) if (e.recurrenceId !== undefined) (moved.get(e.uid) ?? moved.set(e.uid, new Set()).get(e.uid)!).add(e.recurrenceId);
  const out: CalEvent[] = [];
  for (const e of raws) {
    const skip = e.recurrenceId === undefined ? moved.get(e.uid) : undefined;
    for (const t of occurrences(e, from, to)) {
      if (skip?.has(t)) continue;
      const end = t + (e.end - e.start);
      const lastDay = e.allDay ? ymd(end - 1) : undefined;
      out.push({
        id: `${e.uid}@${t}`,
        title: e.summary,
        date: ymd(t),
        start: e.allDay ? undefined : hm(t),
        end: e.allDay ? undefined : hm(end),
        endDate: lastDay && lastDay !== ymd(t) ? lastDay : undefined,
        allDay: e.allDay,
        location: e.location,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.allDay === b.allDay ? (a.start ?? "").localeCompare(b.start ?? "") : a.allDay ? -1 : 1));
}

/** Googleカレンダーの非公開iCal URLか（他のサイトには取りに行かない） */
export function isGoogleIcalUrl(u: string): boolean {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && x.hostname === "calendar.google.com" && /^\/calendar\/ical\/[^/]+\/(private-[0-9a-f]+|public)\/basic\.ics$/.test(x.pathname);
  } catch {
    return false;
  }
}
