/**
 * スマートストック（在庫）と現場の必要缶数の突き合わせ。
 *
 * 例：パイオニア艶ありの在庫 1.5缶 のうち 0.7缶 は別の現場で使う予定
 *     → この現場で使えるのは 0.8缶。必要 1.2缶 なら、あと 1缶 注文。
 *
 * 「別の現場で使う予定」は、締結済みで完工していない現場の見積（契約プラン）から自動で数える。
 * 着工が早い現場から順に在庫を割り当てる。
 */
import type { Case, Contract, Estimate, EstimateSettings, Paint } from "./types";

/** スマートストックの品目（スマートストックの形をそのまま読む） */
export interface SsItem {
  id: string;
  colorCode: string;
  colorName: string;
  colorHex?: string;
  category: string;
  stock: number;
  unit: string;
  minStock?: number;
  /** メモ（置き場所など。例：ショールーム2） */
  note?: string;
  /** 塗料名（スマートストックの「塗料」。例：超低汚染プラチナリファイン2000MF-IR） */
  paintName?: string;
  /** 艶（艶有・7分艶・5分艶・3分艶・艶消） */
  gloss?: string;
  isCustom?: boolean;
  updatedAt?: string;
}
/** スマートストックの塗料カタログ（塗料名 → 区分・写真） */
export interface SsCatalog {
  products: { name: string; category?: string; image?: string }[];
  categories: string[];
}
export interface SsTransaction {
  id: string;
  itemId: string;
  colorCode: string;
  colorName: string;
  type: "in" | "out";
  amount: number;
  unit: string;
  reason: string;
  date: string;
}
export interface SsSnapshot {
  items: SsItem[];
  transactions: SsTransaction[];
  catalog?: SsCatalog;
  fetchedAt: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s・\-_/（）()]/g, "");

export function itemLabel(i: SsItem): string {
  return [i.paintName, i.gloss, i.category, i.colorCode, i.colorName, i.note].filter(Boolean).join(" ");
}

/** 品目に合いそうな塗料を推測（品目の文字に塗料名が含まれるもの） */
export function guessPaint(item: SsItem, paints: Paint[]): Paint | undefined {
  const t = norm(itemLabel(item));
  const key = (p: Paint) => norm(p.name).replace(norm(p.maker), "");
  const hits = paints.filter((p) => p.active && key(p).length >= 2 && t.includes(key(p)));
  return hits.sort((a, b) => key(b).length - key(a).length)[0];
}

/** 表示用の塗料名（半角カナを全角に、メーカー名の重複を省く） */
export function paintLabel(p: Pick<Paint, "maker" | "name">): string {
  const n = p.name.normalize("NFKC");
  const m = p.maker.normalize("NFKC");
  return n.startsWith(m) ? n : `${m} ${n}`;
}

const PART_OF: Record<Paint["target"], string[]> = { 外壁: ["外壁"], 屋根: ["屋根"], 付帯: ["付帯部", "付帯"] };

/** 契約の色（例「9111 カーボングレー」）と品目の色が合うか */
export function colorMatches(item: SsItem, colorText: string | undefined): boolean {
  if (!colorText?.trim()) return false;
  const c = norm(colorText);
  return (!!item.colorCode && c.includes(norm(item.colorCode))) || (!!item.colorName && c.includes(norm(item.colorName)));
}

export interface Need {
  caseId: string;
  contractId: string;
  paintId: string;
  paintName: string;
  color?: string;
  /** 必要缶数（ロス込み・切上げ前） */
  cans: number;
  startDate?: string;
}

/** 契約1件の塗料ごとの必要缶数 */
export function needsOf(c: Contract, est: Estimate | undefined, paints: Paint[]): Need[] {
  const plan = est?.plans.find((p) => p.id === c.planId);
  if (!plan) return [];
  const byId = new Map(paints.map((p) => [p.id, p]));
  const m = new Map<string, Need>();
  for (const l of plan.lines) {
    if (!l.paintId || l.qty === null || l.unit !== "缶") continue;
    const p = byId.get(l.paintId);
    if (!p) continue;
    // 下塗り（シーラー等）は色を問わない
    const color = p.role === "下塗" ? undefined : c.colors.find((x) => PART_OF[p.target].includes(x.part))?.color?.trim() || undefined;
    const key = `${p.id}|${color ?? ""}`;
    const prev = m.get(key);
    m.set(key, { caseId: c.caseId, contractId: c.id, paintId: p.id, paintName: paintLabel(p), color, cans: r2((prev?.cans ?? 0) + l.qty * (1 + p.lossRate)), startDate: c.startDate });
  }
  return [...m.values()];
}

/** その必要に使える在庫品目（塗料のひも付け＋色が合うもの。色の指定がなく品目が1つならそれ） */
export function itemsFor(need: Pick<Need, "paintId" | "color">, items: SsItem[], links: EstimateSettings["stockLinks"]): SsItem[] {
  const mine = items.filter((i) => links?.[i.id]?.paintId === need.paintId && !links?.[i.id]?.ignore);
  const byColor = mine.filter((i) => colorMatches(i, need.color));
  if (byColor.length) return byColor;
  if (!need.color) return mine;
  return [];
}

export interface Allocation {
  itemId: string;
  caseId: string;
  cans: number;
}

/** 進行中の現場（締結済・未完工）の必要缶数を、着工の早い順に在庫へ割り当てる */
export function allocate(input: { items: SsItem[]; links: EstimateSettings["stockLinks"]; contracts: Contract[]; estimates: Estimate[]; cases: Case[]; paints: Paint[] }): { needs: Need[]; allocations: Allocation[] } {
  const live = input.contracts.filter((c) => c.status === "締結済" && !["完工", "失注"].includes(input.cases.find((x) => x.id === c.caseId)?.status ?? ""));
  const needs = live.flatMap((c) => needsOf(c, input.estimates.find((e) => e.id === c.estimateId), input.paints)).sort((a, b) => (a.startDate ?? "9999").localeCompare(b.startDate ?? "9999"));
  const left = new Map(input.items.map((i) => [i.id, Math.max(0, i.stock)]));
  const allocations: Allocation[] = [];
  for (const n of needs) {
    let rest = n.cans;
    for (const it of itemsFor(n, input.items, input.links)) {
      const have = left.get(it.id) ?? 0;
      const take = r2(Math.min(have, rest));
      if (take <= 0) continue;
      left.set(it.id, r2(have - take));
      rest = r2(rest - take);
      allocations.push({ itemId: it.id, caseId: n.caseId, cans: take });
      if (rest <= 0) break;
    }
  }
  return { needs, allocations };
}

export interface StockAdvice {
  paintId: string;
  paintName: string;
  color?: string;
  need: number;
  /** 在庫（ひも付く品目の合計） */
  stock: number;
  /** ほかの現場で使う予定 */
  reservedOther: { caseId: string; cans: number }[];
  usable: number;
  /** 注文が必要な缶数（切上げ） */
  toOrder: number;
  items: SsItem[];
  linked: boolean;
}

/** ある現場について、塗料ごとに「在庫からいくつ使えて、いくつ注文が要るか」 */
export function adviceForCase(caseId: string, needs: Need[], items: SsItem[], links: EstimateSettings["stockLinks"], allocations: Allocation[]): StockAdvice[] {
  return needs
    .filter((n) => n.caseId === caseId)
    .map((n) => {
      const its = itemsFor(n, items, links);
      const ids = new Set(its.map((i) => i.id));
      const stock = r2(its.reduce((s, i) => s + Math.max(0, i.stock), 0));
      const other = new Map<string, number>();
      for (const a of allocations) if (ids.has(a.itemId) && a.caseId !== caseId) other.set(a.caseId, r2((other.get(a.caseId) ?? 0) + a.cans));
      const reservedOther = [...other.entries()].map(([c, cans]) => ({ caseId: c, cans }));
      const usable = Math.max(0, r2(stock - reservedOther.reduce((s, x) => s + x.cans, 0)));
      const toOrder = Math.max(0, Math.ceil(n.cans - usable - 1e-9));
      return { paintId: n.paintId, paintName: n.paintName, color: n.color, need: n.cans, stock, reservedOther, usable, toOrder, items: its, linked: Object.values(links ?? {}).some((l) => l.paintId === n.paintId) };
    });
}

/** 報告文（例：在庫1.5缶のうち0.7缶は〇〇様邸で使う予定なので、残り0.8缶使えます） */
export function adviceText(a: StockAdvice, caseName: (id: string) => string): string {
  const name = `${a.paintName}${a.color ? `（${a.color}）` : ""}`;
  if (!a.linked) return `${name}：必要${a.need}缶。スマートストックにこの塗料の在庫が見つかりません → ${Math.ceil(a.need - 1e-9)}缶 注文（在庫があるのに出ない場合は、在庫画面で品目と塗料をひも付けてください）`;
  if (!a.items.length) return `${name}：必要${a.need}缶。この色の在庫はありません → ${Math.ceil(a.need - 1e-9)}缶 注文`;
  const res = a.reservedOther.length ? `のうち${a.reservedOther.map((r) => `${r.cans}缶は${caseName(r.caseId)}`).join("、")}で使う予定なので、残り${a.usable}缶使えます` : `をそのまま使えます`;
  const tail = a.toOrder > 0 ? `。必要${a.need}缶なので、あと${a.toOrder}缶 注文してください` : `。必要${a.need}缶は在庫でまかなえます（注文不要）`;
  return `${name}：在庫${a.stock}缶${res}${tail}`;
}

/** 進行中の全現場で注文が必要なもの（AP ONLINE などへの注文リスト用） */
export function orderList(caseIds: string[], needs: Need[], items: SsItem[], links: EstimateSettings["stockLinks"], allocations: Allocation[]) {
  const out = new Map<string, { paintName: string; color?: string; cans: number; cases: string[] }>();
  for (const cid of caseIds)
    for (const a of adviceForCase(cid, needs, items, links, allocations)) {
      if (a.toOrder <= 0) continue;
      const k = `${a.paintName}|${a.color ?? ""}`;
      const prev = out.get(k);
      out.set(k, { paintName: a.paintName, color: a.color, cans: (prev?.cans ?? 0) + a.toOrder, cases: [...(prev?.cases ?? []), cid] });
    }
  return [...out.values()];
}
