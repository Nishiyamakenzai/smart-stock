/**
 * 工程表の自動作成と、雨・低温の日の組み直し案（AIを使わない確定的な計算）
 *
 * - 現場シートの工程（除外していないもの）に、着工日から順に予定日を入れる
 * - 塗る工程は「降水確率50%以上」または「最高気温5℃以下」の日を避ける（塗料の一般的な施工条件）
 * - 足場・洗浄は「降水確率80%以上」の日を避ける
 * - 日曜（と指定した休み）は工事しない
 * 天気予報は気象庁の予報（出典：気象庁ホームページ）を使う。予報が無い先の日は天気を考えない。
 */
import type { Quantities, SiteStep } from "./types";

export type WeatherKind = "paint" | "outdoor" | "none";

export interface DayWeather {
  date: string;
  /** 降水確率（%） */
  pop?: number;
  weather?: string;
  tempMax?: number;
  tempMin?: number;
}

interface Rule {
  re: RegExp;
  /** 日数（0.5 = 半日） */
  days: (q: Q) => number;
  kind: WeatherKind;
}
type Q = { wall: number; roof: number };

const coat = (area: number) => (area <= 0 ? 0.5 : Math.max(0.5, Math.ceil(area / 180) / 2 + 0.5));
const RULES: Rule[] = [
  { re: /近隣挨拶/, days: () => 0, kind: "none" },
  { re: /足場解体/, days: () => 1, kind: "outdoor" },
  { re: /足場/, days: () => 1, kind: "outdoor" },
  { re: /高圧洗浄/, days: () => 1, kind: "outdoor" },
  { re: /ケレン|目荒/, days: () => 0.5, kind: "none" },
  { re: /下地補修/, days: () => 0.5, kind: "none" },
  { re: /シーリング/, days: (q) => (q.wall > 200 ? 2 : 1), kind: "paint" },
  { re: /養生撤去/, days: () => 0.5, kind: "none" },
  { re: /^養生$/, days: () => 0.5, kind: "none" },
  { re: /屋根.*(下|中|上)塗/, days: (q) => coat(q.roof), kind: "paint" },
  { re: /外壁.*(下|中|上)塗/, days: (q) => coat(q.wall), kind: "paint" },
  { re: /付帯/, days: () => 1.5, kind: "paint" },
  { re: /防水/, days: () => 1, kind: "paint" },
  { re: /光触媒/, days: () => 0.5, kind: "paint" },
  { re: /完了検査|手直し/, days: () => 1, kind: "none" },
  { re: /立会/, days: () => 0.5, kind: "none" },
  { re: /清掃|完工写真/, days: () => 0.5, kind: "none" },
];

export function ruleOf(name: string): { days: (q: Q) => number; kind: WeatherKind } {
  return RULES.find((r) => r.re.test(name)) ?? { days: () => 1, kind: "none" };
}

export function quantitiesOf(q: Quantities | undefined): Q {
  const v = (k: string) => {
    const x = (q as Record<string, { value?: number | null } | undefined> | undefined)?.[k]?.value;
    return typeof x === "number" ? x : 0;
  };
  return { wall: v("wallArea") || v("wall") || 0, roof: v("roofArea") || v("roof") || 0 };
}

const pad = (n: number) => String(n).padStart(2, "0");
export function addDaysIso(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
export function weekday(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** その日に作業できないなら理由（作業できるなら undefined） */
export function badDay(kind: WeatherKind, w: DayWeather | undefined): string | undefined {
  if (!w || kind === "none") return undefined;
  if (kind === "paint") {
    if (w.pop !== undefined && w.pop >= 50) return `降水確率${w.pop}%`;
    if (w.tempMax !== undefined && w.tempMax <= 5) return `最高気温${w.tempMax}℃（5℃以下は塗装不可）`;
  }
  if (kind === "outdoor" && w.pop !== undefined && w.pop >= 80) return `降水確率${w.pop}%`;
  return undefined;
}

export interface PlanOptions {
  start: string;
  /** 休み（0=日曜 … 6=土曜） */
  offDays: number[];
  /** 臨時の休み */
  holidays?: string[];
  weather?: Map<string, DayWeather>;
  /** この日より前には予定を入れない（組み直しのとき今日） */
  notBefore?: string;
}

export interface PlannedStep {
  no: string;
  name: string;
  date: string;
  endDate: string;
  days: number;
  kind: WeatherKind;
  /** 天気でずらした理由 */
  moved?: string;
}

const isOff = (d: string, o: PlanOptions) => o.offDays.includes(weekday(d)) || !!o.holidays?.includes(d);

/**
 * 工程の予定日を決める。done（完了日）がある工程はそのまま。
 * 半日の工程は同じ日にまとめる（例：ケレン＋下地補修）。
 */
export function planSteps(steps: Pick<SiteStep, "no" | "name" | "excluded" | "done">[], q: Q, o: PlanOptions): PlannedStep[] {
  const out: PlannedStep[] = [];
  let day = o.notBefore && o.notBefore > o.start ? o.notBefore : o.start;
  let used = 0; // その日に使った日数（0〜1）
  const nextWork = (d: string) => {
    let x = d;
    for (let i = 0; i < 60 && isOff(x, o); i++) x = addDaysIso(x, 1);
    return x;
  };
  day = nextWork(day);
  const list = steps.filter((s) => !s.excluded && s.name.trim());
  for (const s of list) {
    const r = ruleOf(s.name);
    const days = r.days(q);
    if (s.done) {
      out.push({ no: s.no, name: s.name, date: s.done, endDate: s.done, days, kind: r.kind });
      if (s.done >= day) {
        day = nextWork(addDaysIso(s.done, 1));
        used = 0;
      }
      continue;
    }
    if (days === 0) {
      // 近隣挨拶など：着工の前の稼働日
      let d = addDaysIso(day, -1);
      for (let i = 0; i < 10 && isOff(d, o); i++) d = addDaysIso(d, -1);
      out.push({ no: s.no, name: s.name, date: d, endDate: d, days, kind: r.kind });
      continue;
    }
    if (used > 0 && used + days > 1) {
      day = nextWork(addDaysIso(day, 1));
      used = 0;
    }
    let moved: string | undefined;
    for (let i = 0; i < 30; i++) {
      const why = badDay(r.kind, o.weather?.get(day));
      if (!why) break;
      moved ??= `${day.slice(5).replace("-", "/")} は${why}のため`;
      day = nextWork(addDaysIso(day, 1));
      used = 0;
    }
    const start = day;
    let left = days;
    let end = day;
    while (left > 0) {
      const take = Math.min(left, 1 - used);
      left -= take;
      used += take;
      end = day;
      if (used >= 1 - 1e-9) {
        day = nextWork(addDaysIso(day, 1));
        used = 0;
        // 複数日の塗装も、途中の悪天候の日は飛ばす
        for (let i = 0; i < 30 && left > 0 && badDay(r.kind, o.weather?.get(day)); i++) day = nextWork(addDaysIso(day, 1));
      }
    }
    out.push({ no: s.no, name: s.name, date: start, endDate: end, days, kind: r.kind, moved });
  }
  return out;
}

export interface WeatherConflict {
  no: string;
  name: string;
  date: string;
  reason: string;
}

/** いま入っている予定日のうち、予報で作業できなさそうな工程 */
export function conflicts(steps: Pick<SiteStep, "no" | "name" | "excluded" | "done" | "planned">[], weather: Map<string, DayWeather>): WeatherConflict[] {
  const out: WeatherConflict[] = [];
  for (const s of steps) {
    if (s.excluded || s.done || !s.planned) continue;
    const why = badDay(ruleOf(s.name).kind, weather.get(s.planned));
    if (why) out.push({ no: s.no, name: s.name, date: s.planned, reason: why });
  }
  return out;
}

/** 気象庁の予報JSON（府県予報）から日ごとの天気をつくる。地域は「東部・富士五湖」を優先 */
export function parseJma(json: unknown, areaName = "東部・富士五湖", tempPoint = "河口湖"): DayWeather[] {
  const days = new Map<string, DayWeather>();
  const get = (d: string) => {
    let x = days.get(d);
    if (!x) days.set(d, (x = { date: d }));
    return x;
  };
  const arr = Array.isArray(json) ? json : [];
  type TS = { timeDefines: string[]; areas: { area: { name: string }; [k: string]: unknown }[] };
  const ts = (i: number): TS[] => ((arr[i] as { timeSeries?: TS[] } | undefined)?.timeSeries ?? []) as TS[];
  // 週間予報（県全体の降水確率・甲府の気温）
  for (const t of ts(1)) {
    const a = t.areas[0] as { pops?: string[]; weatherCodes?: string[]; tempsMax?: string[]; tempsMin?: string[] } | undefined;
    t.timeDefines.forEach((td, i) => {
      const d = get(td.slice(0, 10));
      if (a?.pops?.[i]) d.pop = Number(a.pops[i]);
      // 甲府の気温。富士五湖は概ね3℃ほど低いので目安として差し引く
      if (a?.tempsMax?.[i]) d.tempMax = Number(a.tempsMax[i]) - 3;
      if (a?.tempsMin?.[i]) d.tempMin = Number(a.tempsMin[i]) - 3;
    });
  }
  // 短期予報（地域の天気・6時間ごとの降水確率・河口湖の気温）で上書き
  for (const t of ts(0)) {
    const a = t.areas.find((x) => x.area.name === areaName || x.area.name === tempPoint) as { weathers?: string[]; pops?: string[]; temps?: string[] } | undefined;
    if (!a) continue;
    if (a.weathers) t.timeDefines.forEach((td, i) => a.weathers?.[i] && (get(td.slice(0, 10)).weather = a.weathers[i].replace(/\s+/g, " ")));
    if (a.pops) {
      const max = new Map<string, number>();
      t.timeDefines.forEach((td, i) => {
        const v = Number(a.pops?.[i]);
        const k = td.slice(0, 10);
        if (!Number.isNaN(v) && a.pops?.[i] !== "") max.set(k, Math.max(max.get(k) ?? 0, v));
      });
      for (const [k, v] of max) get(k).pop = v;
    }
    if (a.temps) {
      // [朝の最低, 日中の最高] の順に並ぶ
      t.timeDefines.forEach((td, i) => {
        const v = Number(a.temps?.[i]);
        if (Number.isNaN(v)) return;
        const d = get(td.slice(0, 10));
        if (td.slice(11, 13) === "00") d.tempMin = v;
        else d.tempMax = v;
      });
    }
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}
