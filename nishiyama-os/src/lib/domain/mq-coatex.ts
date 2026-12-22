/**
 * COATEX（MQ会計）のデータを、NISHIYAMA OS の経営管理にそのまま写す。
 * COATEX には手を触れず、COATEX にログインした状態で取り出したデータ（/api/data の中身や
 * バックアップのスナップショット）を、この端末で読み取るだけ。
 */
import {
  defaultFixedCosts,
  defaultPromoItem,
  emptyPrev,
  MQ_STATUSES,
  newV,
  VK,
  workTypeOf,
  YAMANASHI,
  type FixedCosts,
  type MqProject,
  type MqStatus,
  type PrevPeriod,
  type PromoPlan,
  type Targets,
  type BSData,
  type VBreak,
  type WorkType,
} from "./mq";

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const n = (x: unknown) => {
  const v = typeof x === "string" ? Number(x.replace(/,/g, "")) : Number(x);
  return Number.isFinite(v) ? v : 0;
};

export interface CoatexData {
  projects: Obj[];
  mf?: unknown;
  ab?: unknown;
  targets?: unknown;
  bs?: unknown;
  prev?: unknown;
  prev2?: unknown;
  promo?: unknown;
  favorites?: string[];
  /** スナップショットの日時（ある場合） */
  ts?: number;
}

/** 読み込んだJSONが COATEX のデータか判定し、形をそろえる */
export function readCoatex(json: unknown): CoatexData {
  let x: unknown = json;
  // localStorage の mq-snapshots（スナップショットの配列）→ いちばん新しいもの
  if (Array.isArray(x) && x.length && isObj(x[0]) && "ts" in x[0] && "data" in x[0]) x = [...x].sort((a, b) => n((b as Obj).ts) - n((a as Obj).ts))[0];
  if (isObj(x) && "data" in x && isObj(x.data) && "projects" in x.data) {
    const d = x.data as Obj;
    return { projects: arr(d.projects), mf: d.mf, ab: d.ab, targets: d.targets, bs: d.bs, prev: d.prev, prev2: d.prev2, promo: d.promoPlan, ts: n(x.ts) || undefined };
  }
  if (isObj(x) && "mq-projects" in x) {
    const share = x["mq-share"];
    return {
      projects: arr(x["mq-projects"]),
      mf: x["mq-mf"],
      ab: x["mq-ab"],
      targets: x["mq-targets"],
      bs: x["mq-bs"],
      prev: x["mq-prev"],
      prev2: x["mq-prev2"],
      promo: x["mq-promo"],
      favorites: isObj(share) && Array.isArray(share.favorites) ? share.favorites.filter((f): f is string => typeof f === "string") : undefined,
    };
  }
  if (Array.isArray(x) && x.every((p) => isObj(p) && "name" in p && "month" in p && "p" in p)) return { projects: x as Obj[] };
  throw new Error("旧COATEXのデータとして読めませんでした。旧COATEXにログインした状態で開いた「/api/data」の中身をそのまま貼り付けてください。");
}
const arr = (x: unknown): Obj[] => (Array.isArray(x) ? x.filter(isObj) : []);

function fixed(raw: unknown): FixedCosts {
  const base = defaultFixedCosts();
  if (!isObj(raw)) return base;
  // 古いCOATEX（f1〜f5 が数字だけ）の形にも対応（COATEXの migrateAB と同じ置き方）
  if (typeof raw.f1 !== "object") {
    base.f1.exec = n(raw.f1);
    base.f2.rent = n(raw.f2);
    base.f4.interest = n(raw.f3);
    base.f3.other = n(raw.f4);
    base.f5.insurance = n(raw.f5);
    return base;
  }
  for (const g of ["f1", "f2", "f3", "f4", "f5"] as const) {
    const src = raw[g];
    if (!isObj(src)) continue;
    const dst = base[g] as unknown as Record<string, number>;
    for (const k of Object.keys(dst)) dst[k] = n(src[k]);
  }
  return base;
}

function monthly(raw: unknown): Record<number, FixedCosts> {
  const out: Record<number, FixedCosts> = {};
  for (let i = 0; i < 12; i++) out[i] = fixed(isObj(raw) ? raw[String(i)] : undefined);
  return out;
}

function pick<T extends object>(raw: unknown, base: T): T {
  const out = { ...base } as Record<string, unknown>;
  if (isObj(raw)) for (const k of Object.keys(out)) if (k in raw) out[k] = n(raw[k]);
  return out as T;
}

function promo(raw: unknown): PromoPlan {
  const monthlyOut: PromoPlan["monthly"] = {};
  const m = isObj(raw) && isObj(raw.monthly) ? raw.monthly : {};
  for (let i = 0; i < 12; i++) monthlyOut[i] = pick(m[String(i)], defaultPromoItem());
  return { monthly: monthlyOut, annualTarget: isObj(raw) ? n(raw.annualTarget) : 0 };
}

/** 案件名から工事種別が分かるときだけ入れる（分からなければ空のまま） */
function guessWorkType(name: string): WorkType | undefined {
  const w = workTypeOf(undefined, name);
  return w === "その他（外装以外）" ? undefined : w;
}

export interface CoatexPlan {
  fy: number;
  projects: MqProject[];
  /** 来期施工のフラグが付いていた件数（次の期に入れる） */
  nextYear: number;
  book: { mf: Record<number, FixedCosts>; ab: FixedCosts; targets: Targets; bs: BSData; prev: PrevPeriod; prev2: PrevPeriod; promo: PromoPlan; favorites?: string[] };
  has: { mf: boolean; ab: boolean; targets: boolean; bs: boolean; prev: boolean; prev2: boolean; promo: boolean };
}

/**
 * COATEX の「今期」を、NISHIYAMA OS の fy 期として写す。
 * 金額・原価（ロイヤリティを含む）は COATEX の値そのまま。来期施工の案件は fy+1 期へ。
 * 案件IDは COATEX のIDから決まるので、もう一度取り込んでも二重にならない（上書き）。
 */
export function planCoatexImport(d: CoatexData, fy: number, targetsBase: Targets, now: string): CoatexPlan {
  let nextYear = 0;
  const projects: MqProject[] = d.projects.map((p, i) => {
    const vRaw = isObj(p.v) ? p.v : {};
    const v: VBreak = newV();
    for (const k of VK) v[k] = n(vRaw[k]);
    const st = String(p.status ?? "");
    const status: MqStatus = (MQ_STATUSES as readonly string[]).includes(st) ? (st as MqStatus) : "見積中";
    const ny = p.nextYear === true;
    if (ny) nextYear++;
    const name = String(p.name ?? "").trim() || "（名前なし）";
    const area = typeof p.area === "string" && YAMANASHI.some((a) => a.id === p.area) ? p.area : undefined;
    const contractDate = typeof p.contractDate === "string" && /^\d{4}-\d{2}$/.test(p.contractDate) ? p.contractDate : undefined;
    const month = Math.min(11, Math.max(0, Math.round(n(p.month))));
    return {
      id: `coatex-${fy}-${p.id ?? i}`,
      fy: ny ? fy + 1 : fy,
      name,
      month,
      p: n(p.p),
      v,
      status,
      area,
      contractDate,
      workType: guessWorkType(name),
      memo: "COATEXから取り込み",
      // ロイヤリティ等はCOATEXの値のまま残す（自動で計算し直さない）
      manual: { varRoy: true, fixRoy: true, fee: true },
      createdAt: now,
      updatedAt: now,
    };
  });
  return {
    fy,
    projects,
    nextYear,
    book: {
      mf: monthly(d.mf),
      ab: fixed(d.ab),
      targets: pick(d.targets, targetsBase),
      bs: pick(d.bs, { cash: 0, receivable: 0, inventory: 0, fixedAsset: 0, otherAsset: 0, payable: 0, shortLoan: 0, longLoan: 0, otherDebt: 0 }),
      prev: pick(d.prev, emptyPrev()),
      prev2: pick(d.prev2, emptyPrev()),
      promo: promo(d.promo),
      favorites: d.favorites,
    },
    has: { mf: d.mf != null, ab: d.ab != null, targets: d.targets != null, bs: d.bs != null, prev: d.prev != null, prev2: d.prev2 != null, promo: d.promo != null },
  };
}

/** 名前が似ている（同じお客様の）案件か：「〇〇邸」「〇〇様」の名字部分で比べる */
export function sameCustomer(a: string, b: string): boolean {
  const key = (s: string) => s.replace(/\s/g, "").match(/^(.+?)(様邸|邸|様)/)?.[1];
  const ka = key(a);
  const kb = key(b);
  return !!ka && !!kb && (ka === kb || ka.endsWith(kb) || kb.endsWith(ka));
}

/** 今期の経過を見て、COATEXの「今期」がどの期かの見当をつける */
export function guessCoatexFy(d: CoatexData, curFy: number, curMonth: number): number {
  // 12月（期首）なのに、1月以降に「完了」の案件が多い → まだ前の期のデータ
  const ahead = d.projects.filter((p) => n(p.month) > curMonth && p.status === "完了" && p.nextYear !== true).length;
  return ahead >= 3 ? curFy - 1 : curFy;
}

/** 固定費・目標などの項目を、COATEX・こちらのどちらの値でも同じ形にそろえる（比べる・写すため） */
export const BOOK_KEYS = { mf: "mq-mf", ab: "mq-ab", targets: "mq-targets", bs: "mq-bs", prev: "mq-prev", prev2: "mq-prev2", promo: "mq-promo" } as const;
export type BookKey = keyof typeof BOOK_KEYS;
export function bookValue(key: BookKey, raw: unknown, targetsBase: Targets): unknown {
  switch (key) {
    case "mf":
      return monthly(raw);
    case "ab":
      return fixed(raw);
    case "targets":
      return pick(raw, targetsBase);
    case "bs":
      return pick(raw, { cash: 0, receivable: 0, inventory: 0, fixedAsset: 0, otherAsset: 0, payable: 0, shortLoan: 0, longLoan: 0, otherDebt: 0 });
    case "prev":
    case "prev2":
      return pick(raw, emptyPrev());
    case "promo":
      return promo(raw);
  }
}
/** COATEXの案件から分かる工事種別（名前から） */
export const coatexWorkType = guessWorkType;
