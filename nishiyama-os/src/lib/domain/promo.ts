/**
 * 販促計画カレンダー
 * いつ・どのエリアに・何のチラシを・折込かポスティングかで配るか、費用はいくらかを先に決めておく。
 * チラシ業者へ依頼したかどうかもチェックで残す（依頼していないものは期限が近づくと知らせる）。
 */
import { addDays } from "../util/id";

export const PROMO_METHODS = ["折込", "ポスティング"] as const;
export type PromoMethod = (typeof PROMO_METHODS)[number];

export interface PromoEvent {
  id: string;
  /** 配る日（YYYY-MM-DD） */
  date: string;
  /** エリア（表示用。複数のときは「・」でつないだもの） */
  area: string;
  /** 配布エリア（複数） */
  areas?: string[];
  /** チラシの名前（例：冬の外壁塗装キャンペーン） */
  flyer: string;
  method: PromoMethod;
  /** 枚数 */
  qty?: number;
  /** 費用（円・税込でも税抜でも社内で決めた方で） */
  cost: number;
  /** 頼むチラシ業者 */
  vendor?: string;
  /** 業者へ依頼する期限（YYYY-MM-DD） */
  orderBy?: string;
  /** 業者へ依頼した */
  ordered?: boolean;
  orderedAt?: string;
  orderedBy?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

/** 依頼期限の目安：配る日の10日前 */
export const DEFAULT_LEAD_DAYS = 10;
export const defaultOrderBy = (date: string) => addDays(date, -DEFAULT_LEAD_DAYS);
export const orderByOf = (e: PromoEvent) => e.orderBy || defaultOrderBy(e.date);

export const AREA_SEP = "・";
/** 配布エリアの一覧（前の形式の1エリアだけのものにも対応） */
export const areasOf = (e: Pick<PromoEvent, "area" | "areas">): string[] => (e.areas?.length ? e.areas : e.area ? [e.area] : []);
export const joinAreas = (xs: string[]) => xs.join(AREA_SEP);

/** よく使うエリア（新しく入れたエリアも候補に出る） */
export const DEFAULT_AREAS = ["富士吉田市", "富士河口湖町", "都留市", "大月市", "西桂町", "忍野村", "山中湖村", "鳴沢村"];

export type PromoAlert = "overdue" | "soon";
/** 依頼がまだで、期限切れ（overdue）または期限まで7日以内（soon） */
export function promoAlert(e: PromoEvent, today: string): PromoAlert | null {
  if (e.ordered || e.date < today) return null;
  const by = orderByOf(e);
  if (by < today) return "overdue";
  if (by <= addDays(today, 7)) return "soon";
  return null;
}

/** 依頼がまだの予定（今日以降に配るもの・依頼期限の近い順） */
export function pendingOrders(list: PromoEvent[], today: string): PromoEvent[] {
  return list.filter((e) => !e.ordered && e.date >= today).sort((a, b) => orderByOf(a).localeCompare(orderByOf(b)) || a.date.localeCompare(b.date));
}

/** 月（YYYY-MM）のカレンダー（日曜はじまり・前後の月の日も含めて週単位） */
export function monthGrid(ym: string): { iso: string; inMonth: boolean }[] {
  const [y, m] = ym.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const start = new Date(y, m - 1, 1 - first.getDay());
  const last = new Date(y, m, 0);
  const days = Math.ceil((first.getDay() + last.getDate()) / 7) * 7;
  const out: { iso: string; inMonth: boolean }[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    out.push({ iso, inMonth: d.getMonth() === m - 1 });
  }
  return out;
}

export function shiftMonth(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function monthSummary(list: PromoEvent[], ym: string) {
  const xs = list.filter((e) => e.date.startsWith(ym));
  const by = (m: PromoMethod) => xs.filter((e) => e.method === m);
  return {
    count: xs.length,
    cost: xs.reduce((n, e) => n + (e.cost || 0), 0),
    qty: xs.reduce((n, e) => n + (e.qty || 0), 0),
    insert: by("折込").reduce((n, e) => n + (e.cost || 0), 0),
    posting: by("ポスティング").reduce((n, e) => n + (e.cost || 0), 0),
    notOrdered: xs.filter((e) => !e.ordered).length,
  };
}
