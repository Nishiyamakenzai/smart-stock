/**
 * 工程表の自動作成と、雨・低温の日の組み直し案（AIを使わない確定的な計算）
 *
 * - 現場シートの工程（除外していないもの）に、着工日から順に予定日を入れる
 * - 塗る工程は「降水確率50%以上」または「最高気温5℃以下」の日を避ける（塗料の一般的な施工条件）
 * - 足場・洗浄は「降水確率80%以上」の日を避ける
 * - 日曜（と指定した休み）は工事しない
 * - 段取り（うちの基本）：足場 → 洗浄 → 下地 → シーリング（基本3日）→ 養生（丸1日・他と重ねない）
 *   → 屋根 下塗り・中塗り → 付帯部 下塗り・中塗り → 外壁 下・中・上塗り（1日1工程。4回塗りなら上塗りをもう1日）
 *   → 屋根 上塗り → 付帯部 上塗り → 防水 → 検査・片付け → 足場解体
 * - 契約の工期に収まらないときは、別の場所の作業を同じ日に重ねて、収まるまで段階的に詰める（PACK_LABELS）
 *   同じ場所の塗り重ね（下→中→上）は乾燥が要るので、自動では同じ日にしない
 * 天気予報は気象庁の予報（出典：気象庁ホームページ）を使う。予報が無い先の日は天気を考えない。
 */
import { normalizeJa } from "./suborder";
import type { EstimateLine, Quantities, SiteStep } from "./types";

export type WeatherKind = "paint" | "outdoor" | "none";

export interface DayWeather {
  date: string;
  /** 降水確率（%） */
  pop?: number;
  weather?: string;
  tempMax?: number;
  tempMin?: number;
}


/** 段取り上の順番（小さいほど先）。工程表は現場シートの並び順ではなくこの順で組む */
const ORDER: [RegExp, number][] = [
  [/近隣挨拶/, 0],
  [/足場解体/, 130],
  [/足場/, 10],
  [/高圧洗浄|洗浄/, 20],
  [/ケレン|目荒/, 30],
  [/下地補修|下地処理/, 31],
  [/シーリング|コーキング/, 40],
  [/養生撤去/, 115],
  [/養生/, 50],
  [/屋根.*上塗/, 90],
  [/屋根.*(下塗|中塗)/, 60],
  [/付帯.*上塗/, 95],
  [/付帯/, 70],
  [/外壁.*下塗/, 80],
  [/外壁.*中塗/, 81],
  [/外壁.*上塗/, 82],
  [/防水/, 100],
  [/完了検査|手直し/, 110],
  [/光触媒/, 116],
  [/立会/, 120],
  [/清掃|完工写真/, 140],
];
export function rankOf(name: string): number | undefined {
  return ORDER.find(([re]) => re.test(name))?.[1];
}

interface Rule {
  re: RegExp;
  /** 日数（0.5 = 半日） */
  days: (q: Q, o: Pick<PlanOptions, "sealingDays" | "wallCoats" | "roofCoats">) => number;
  kind: WeatherKind;
  /** 丸1日とって、ほかの工程と同じ日にしない */
  exclusive?: boolean;
}
type Q = { wall: number; roof: number };

/** 3回塗りなら上塗り1日、4回塗りなら上塗り2日（1日1工程） */
const topDays = (coats: number | undefined) => Math.max(1, (coats ?? 3) - 2);
const RULES: Rule[] = [
  { re: /近隣挨拶/, days: () => 0, kind: "none" },
  { re: /足場解体/, days: () => 1, kind: "outdoor" },
  { re: /足場/, days: () => 1, kind: "outdoor" },
  { re: /高圧洗浄/, days: () => 1, kind: "outdoor" },
  { re: /ケレン|目荒/, days: () => 0.5, kind: "none" },
  { re: /下地補修/, days: () => 0.5, kind: "none" },
  { re: /シーリング|コーキング/, days: (_q, o) => o.sealingDays ?? 3, kind: "paint" },
  { re: /養生撤去/, days: () => 0.5, kind: "none" },
  { re: /^養生/, days: () => 1, kind: "none", exclusive: true },
  { re: /屋根.*上塗/, days: (_q, o) => topDays(o.roofCoats), kind: "paint" },
  { re: /屋根.*(下|中)塗/, days: () => 1, kind: "paint" },
  { re: /外壁.*上塗/, days: (_q, o) => topDays(o.wallCoats), kind: "paint" },
  { re: /外壁.*(下|中)塗/, days: () => 1, kind: "paint" },
  { re: /付帯/, days: () => 1, kind: "paint" },
  { re: /防水/, days: () => 1, kind: "paint" },
  { re: /光触媒/, days: () => 0.5, kind: "paint" },
  { re: /完了検査|手直し/, days: () => 1, kind: "none" },
  { re: /立会/, days: () => 0.5, kind: "none" },
  { re: /清掃|完工写真/, days: () => 0.5, kind: "none" },
];

export function ruleOf(name: string): Rule {
  return RULES.find((r) => r.re.test(name)) ?? { re: /.*/, days: () => 1, kind: "none" };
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
  /** シーリングの日数（基本3日） */
  sealingDays?: number;
  /** 外壁・屋根の塗り回数（3回が基本。4回なら上塗りをもう1日） */
  wallCoats?: number;
  roofCoats?: number;
  /** 工期を詰める段階（0=詰めない。1〜4は PACK_LABELS の順に、上の段階も含む） */
  pack?: number;
}

/** 工期に収めるために重ねる作業（上から順に試す） */
export const PACK_LABELS = [
  "屋根の下塗り・中塗りをシーリングの日に並行",
  "付帯部を外壁を塗る日に並行",
  "屋根の上塗り・防水を外壁を塗る日に並行",
  "養生撤去・立会い検査・最終清掃を、直前の工程と同じ日に",
];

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

/** 段取りの順に並べ替える（順番の決まっていない工程は、現場シートで直前にある工程のすぐ後ろ） */
export function orderSteps<T extends { name: string }>(list: T[]): T[] {
  let last = -1;
  const keyed = list.map((x, i) => {
    const r = rankOf(x.name);
    const k = r ?? last + 0.5;
    if (r !== undefined) last = r;
    return { x, k, i };
  });
  return keyed.sort((p, q) => p.k - q.k || p.i - q.i).map((y) => y.x);
}

/**
 * 工程の予定日を決める。done（完了日）がある工程はそのまま。
 * 半日の工程は同じ日にまとめる（例：ケレン＋下地補修）。養生は丸1日・単独。
 */
export function planSteps(steps: Pick<SiteStep, "no" | "name" | "excluded" | "done" | "days">[], q: Q, o: PlanOptions): PlannedStep[] {
  const out: PlannedStep[] = [];
  let day = o.notBefore && o.notBefore > o.start ? o.notBefore : o.start;
  let used = 0; // その日に使った日数（0〜1）
  const nextWork = (d: string) => {
    let x = d;
    for (let i = 0; i < 60 && isOff(x, o); i++) x = addDaysIso(x, 1);
    return x;
  };
  day = nextWork(day);
  const pack = o.pack ?? 0;
  let list = orderSteps(steps.filter((s) => !s.excluded && s.name.trim()));
  // 付帯部を外壁の日に重ねるときは、外壁の日を先に決める
  const isLowTrim = (n: string) => /付帯/.test(n) && !/上塗/.test(n);
  if (pack >= 2 && list.some((s) => /外壁.*塗/.test(s.name))) {
    const low = list.filter((s) => isLowTrim(s.name));
    const rest = list.filter((s) => !isLowTrim(s.name));
    const at = rest.reduce((m, s, i) => (/外壁.*塗/.test(s.name) ? i : m), -1);
    list = [...rest.slice(0, at + 1), ...low, ...rest.slice(at + 1)];
  }
  const wallDays: string[] = []; // 外壁を塗る日
  const lastOf = (re: RegExp) => out.filter((x) => re.test(x.name)).map((x) => x.endDate).sort().at(-1) ?? "";
  /** 詰めるとき、ほかの作業と同じ日に重ねる日（重ねられなければ undefined） */
  const sharedDay = (name: string, kind: WeatherKind): string | undefined => {
    const ok = (d: string) => !badDay(kind, o.weather?.get(d));
    if (pack >= 2 && /付帯/.test(name)) {
      const c = wallDays.filter((d) => ok(d) && d > lastOf(/付帯/));
      return /上塗/.test(name) ? c.at(-1) : c[0];
    }
    if (pack >= 3 && /屋根.*上塗/.test(name)) return wallDays.find((d) => ok(d) && d > lastOf(/屋根.*塗/));
    if (pack >= 3 && /防水/.test(name)) return wallDays.filter(ok).at(-1);
    if (pack >= 4 && /養生撤去|立会|清掃|完工写真/.test(name)) return lastOf(/./) || undefined;
    return undefined;
  };
  const sealingDays: string[] = []; // 並行に使えるシーリングの日
  for (const s of list) {
    const r = ruleOf(s.name);
    const days = s.days ?? r.days(q, o);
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
    // 屋根の下塗り・中塗りをシーリングの2日目以降に並行（工期を詰めるとき）
    if (pack >= 1 && /屋根.*(下|中)塗/.test(s.name) && !/上塗/.test(s.name)) {
      const i = sealingDays.findIndex((d) => !badDay(r.kind, o.weather?.get(d)));
      if (i >= 0) {
        const d = sealingDays.splice(0, i + 1)[i];
        out.push({ no: s.no, name: s.name, date: d, endDate: d, days, kind: r.kind });
        continue;
      }
    }
    const shared = days <= 1 ? sharedDay(s.name, r.kind) : undefined;
    if (shared) {
      out.push({ no: s.no, name: s.name, date: shared, endDate: shared, days, kind: r.kind });
      continue;
    }
    if (used > 0 && (used + days > 1 || r.exclusive)) {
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
    const span: string[] = [];
    while (left > 0) {
      const take = Math.min(left, 1 - used);
      left -= take;
      used += take;
      end = day;
      if (!span.includes(day)) span.push(day);
      if (used >= 1 - 1e-9 || (r.exclusive && left <= 0)) {
        day = nextWork(addDaysIso(day, 1));
        used = 0;
        // 複数日の塗装も、途中の悪天候の日は飛ばす
        for (let i = 0; i < 30 && left > 0 && badDay(r.kind, o.weather?.get(day)); i++) day = nextWork(addDaysIso(day, 1));
      }
    }
    if (/シーリング|コーキング/.test(s.name)) sealingDays.push(...span.slice(1));
    if (/外壁.*塗/.test(s.name)) wallDays.push(...span);
    out.push({ no: s.no, name: s.name, date: start, endDate: end, days, kind: r.kind, moved });
  }
  return out;
}

/** 休みの日か（日曜・指定の休み・臨時の休み） */
export function isOffDay(d: string, o: Pick<PlanOptions, "offDays" | "holidays">): boolean {
  return isOff(d, o as PlanOptions);
}

/** 稼働日で n 日ずらす（休みは数えない。n<0 で前へ） */
export function shiftWorkDays(date: string, n: number, o: Pick<PlanOptions, "offDays" | "holidays">): string {
  let d = date;
  const step = n < 0 ? -1 : 1;
  for (let left = Math.abs(n), i = 0; left > 0 && i < 400; i++) {
    d = addDaysIso(d, step);
    if (!isOffDay(d, o)) left--;
  }
  return d;
}

/** 休みの日なら、次の稼働日へ */
export function nextWorkDay(date: string, o: Pick<PlanOptions, "offDays" | "holidays">): string {
  let d = date;
  for (let i = 0; i < 60 && isOffDay(d, o); i++) d = addDaysIso(d, 1);
  return d;
}

/** 開始日から days 日（稼働日で数える。半日は1日に切り上げ）かかるときの終わりの日 */
export function spanEnd(start: string, days: number, o: Pick<PlanOptions, "offDays" | "holidays">): string {
  const n = Math.max(1, Math.ceil(days - 1e-9));
  let d = start;
  for (let left = n - (isOffDay(start, o) ? 0 : 1), i = 0; left > 0 && i < 400; i++) {
    d = addDaysIso(d, 1);
    if (!isOffDay(d, o)) left--;
  }
  return d;
}

/** 稼働日の数（from〜to、両端を含む） */
export function workDaysBetween(from: string, to: string, o: Pick<PlanOptions, "offDays" | "holidays">): number {
  let n = 0;
  for (let d = from, i = 0; d <= to && i < 400; d = addDaysIso(d, 1), i++) if (!isOff(d, o as PlanOptions)) n++;
  return n;
}

export interface AutoPlan {
  steps: PlannedStep[];
  end?: string;
  /** 契約の完工日 */
  endBy?: string;
  /** 工期からはみ出す稼働日数（0なら収まる） */
  overBy: number;
  /** 工期の余り（稼働日） */
  spare: number;
  /** 詰めるためにしたこと */
  compressed: string[];
}

/** 契約の工期（endBy）に収まるように組む。はみ出すときは、収まるまで段階的に作業を重ねて詰める */
export function autoPlan(steps: Pick<SiteStep, "no" | "name" | "excluded" | "done" | "days">[], q: Q, o: PlanOptions & { endBy?: string }): AutoPlan {
  const lastEnd = (p: PlannedStep[]) => p.map((x) => x.endDate).sort().at(-1);
  const measure = (p: PlannedStep[]) => {
    const end = lastEnd(p);
    if (!o.endBy || !end) return { end, overBy: 0, spare: 0 };
    if (end > o.endBy) return { end, overBy: workDaysBetween(addDaysIso(o.endBy, 1), end, o), spare: 0 };
    return { end, overBy: 0, spare: end < o.endBy ? workDaysBetween(addDaysIso(end, 1), o.endBy, o) : 0 };
  };
  const base = planSteps(steps, q, o);
  const m = measure(base);
  if (!m.overBy) return { steps: base, ...m, endBy: o.endBy, compressed: [] };
  // 収まった段階で止める。最後まで収まらなければ、いちばん早く終わる案を出す
  const key = (p: PlannedStep[]) => p.map((x) => `${x.no}:${x.date}`).sort().join();
  let best: AutoPlan = { steps: base, ...m, endBy: o.endBy, compressed: [] };
  let prev = key(base);
  const used: string[] = [];
  for (let pack = 1; pack <= PACK_LABELS.length; pack++) {
    const p = planSteps(steps, q, { ...o, pack });
    if (key(p) !== prev) used.push(PACK_LABELS[pack - 1]);
    prev = key(p);
    const mp = measure(p);
    if (mp.end && best.end && mp.end < best.end) best = { steps: p, ...mp, endBy: o.endBy, compressed: [...used] };
    if (!mp.overBy) break;
  }
  return best;
}

/** 現場シートの工程を、いまの段取りに合わせる（付帯部を「下塗り・中塗り」と「上塗り」に分ける） */
export function upgradeSteps<T extends Pick<SiteStep, "no" | "name" | "excluded">>(steps: T[], make: (no: string, name: string, excluded: boolean) => T): T[] {
  const out: T[] = [];
  const hasTop = steps.some((x) => /付帯.*上塗/.test(x.name));
  for (const st of steps) {
    if (!hasTop && /^付帯部塗装/.test(st.name)) {
      out.push({ ...st, name: st.name.replace(/^付帯部塗装/, "付帯部 下塗り・中塗り") });
      if (!steps.some((x) => x.no === `${st.no}-2`)) out.push(make(`${st.no}-2`, "付帯部 上塗り", st.excluded));
      continue;
    }
    out.push(st);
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

/** 見積から読んだ塗り回数 */
export interface CoatsRead {
  total: number;
  /** 下塗りの回数（塗料の行から。分からなければ undefined） */
  under?: number;
  /** 施工費の行に書いてある回数（塗料の行と食い違うときだけ） */
  laborSays?: number;
}

/**
 * 見積の明細から塗り回数を読む。
 * 塗料の行（下塗り1回・上塗り2回 など）の合計を優先し、無ければ施工費の行（ローラー3回塗り など）、それも無ければ3回。
 */
export function readCoats(lines: Pick<EstimateLine, "category" | "name" | "spec" | "unit">[], category: string): CoatsRead {
  const text = (l: (typeof lines)[number]) => normalizeJa(`${l.name} ${l.spec.join(" ")}`).replace(/一回/g, "1回").replace(/二回/g, "2回").replace(/三回/g, "3回").replace(/四回/g, "4回");
  const mine = lines.filter((l) => l.category === category);
  const num = (t: string, re: RegExp) => Number(t.match(re)?.[1] ?? 0);
  let under = 0;
  let top = 0;
  for (const t of mine.filter((l) => l.unit === "缶").map(text)) {
    const u = num(t, /下塗り?\s*(\d)\s*回/);
    const m = num(t, /中塗り?\s*(\d)\s*回/);
    const up = num(t, /上塗り?\s*(\d)\s*回/);
    // 同じ場所に塗料が2種類あっても（色分けなど）足さない
    under = Math.max(under, u || (!up && /下塗|シーラー|プライマー|フィラー|サーフェーサー/.test(t) ? 1 : 0));
    top = Math.max(top, m + up);
  }
  const labor = mine
    .filter((l) => l.unit !== "缶")
    .map(text)
    .filter((t) => /塗|施工費/.test(t))
    .map((t) => num(t, /(\d)\s*回\s*塗/))
    .find((n) => n > 0);
  if (!top) return { total: labor ?? 3 };
  const total = under + top;
  return { total, under, laborSays: labor && labor !== total ? labor : undefined };
}

type CoatPart = "屋根" | "外壁";
const coatSteps = <T extends Pick<SiteStep, "name">>(steps: T[], part: CoatPart) => (["下塗", "中塗", "上塗"] as const).map((k) => steps.find((x) => new RegExp(`^${part}.*${k}`).test(x.name)));

/** 下・中・上のうち一部だけ不要にしてある（＝人が回数を決めた）ときの回数 */
export function liveCoats(steps: Pick<SiteStep, "name" | "excluded">[], part: CoatPart): number | undefined {
  const all = coatSteps(steps, part);
  const live = all.filter((x) => x && !x.excluded).length;
  return live > 0 && live < 3 && all.every(Boolean) ? live : undefined;
}

/**
 * 塗り回数に合わせて、下・中・上塗りの行の要・不要をそろえる（steps を書きかえる）。
 * 2回塗り：下塗り材が無ければ 中＋上、あれば 下＋上。その場所を塗らない現場・もう回数が合っている現場は触らない。
 */
export function applyCoats(steps: Pick<SiteStep, "name" | "excluded" | "done">[], part: CoatPart, coats: number, under?: number): void {
  const [lo, mid, top] = coatSteps(steps, part);
  if (!lo || !mid || !top) return;
  const live = [lo, mid, top].filter((x) => !x.excluded).length;
  if (!live || live === Math.min(3, coats)) return;
  const drop = coats >= 3 ? [] : coats === 1 ? [lo, mid] : [under === 0 ? lo : mid];
  for (const x of [lo, mid, top]) if (!x.done) x.excluded = drop.includes(x);
}

/** 工程表の行の並び。手で決めた並びがあればそれ、無ければ日付順。並びに無い行（あとで足した工程）は日付の合う所へ */
export function sortRows<T extends { no: string; date?: string }>(rows: T[], order?: string[]): T[] {
  const byDate = [...rows].sort((a, z) => (a.date ?? "9").localeCompare(z.date ?? "9"));
  if (!order?.length) return byDate;
  const at = new Map(order.map((no, i) => [no, i]));
  const out = byDate.filter((x) => at.has(x.no)).sort((a, z) => at.get(a.no)! - at.get(z.no)!);
  for (const x of byDate.filter((y) => !at.has(y.no))) {
    const i = out.findIndex((y) => (y.date ?? "9") > (x.date ?? "9"));
    out.splice(i < 0 ? out.length : i, 0, x);
  }
  return out;
}

/** 行を上下に動かしたあとの並び（to は動かす先の行番号） */
export function moveRow(order: string[], no: string, to: number): string[] {
  const rest = order.filter((x) => x !== no);
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, no);
  return rest;
}
