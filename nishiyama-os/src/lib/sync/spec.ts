/**
 * クラウド同期の対象データの定義（ブラウザとサーバーで共通）
 * AppState の各一覧を「種類(kind) + ID」の単位でクラウドに保存する。
 */
import type { AppState } from "../store/state";

/** 配列で持つデータ */
export const COLLECTIONS = [
  "customers",
  "properties",
  "cases",
  "surveys",
  "media",
  "findings",
  "reports",
  "estimates",
  "workItems",
  "paints",
  "plans",
  "priceHistory",
  "audit",
  "aiUsage",
  "contacts",
  "contracts",
  "orders",
  "subcontractors",
  "subOrders",
  "siteSheets",
  "mqProjects",
  "mqBooks",
  "andonTracks",
  "tasks",
  "promos",
] as const satisfies readonly (keyof AppState)[];
export type CollectionKey = (typeof COLLECTIONS)[number];

/** 1件だけ持つデータ（kind = "singleton", id = キー名） */
export const SINGLETONS = ["company", "settings", "goals", "stock", "andonConfig"] as const satisfies readonly (keyof AppState)[];
export type SingletonKey = (typeof SINGLETONS)[number];

export const KINDS = new Set<string>([...COLLECTIONS, "singleton"]);

/** 管理者だけが変更できるデータ */
export function adminOnly(kind: string, id: string): boolean {
  if (kind === "workItems" || kind === "paints" || kind === "plans" || kind === "priceHistory") return true;
  if (kind === "singleton" && (id === "company" || id === "settings" || id === "goals")) return true;
  return false;
}

/** 外注の金額を含むため、発注権限（order.view）がある人だけに送るデータ */
export const ORDER_KINDS = new Set<string>(["subcontractors", "subOrders"]);

/** 経営数値（売上・原価・固定費・B/S）を含むため、経営管理の権限（mq.view）がある人だけに送るデータ */
export const MQ_KINDS = new Set<string>(["mqProjects", "mqBooks"]);

/** 追記のみのデータ（端末側で古いものを間引いても、クラウドからは削除しない） */
export const APPEND_ONLY = new Set<string>(["audit", "aiUsage", "priceHistory"]);

export interface Change {
  kind: string;
  id: string;
  /** null = 削除 */
  data: unknown | null;
}

export interface RemoteRow {
  kind: string;
  id: string;
  data: unknown;
  deleted: boolean;
  rev: number;
}

export function entityKey(kind: string, id: string) {
  return `${kind}\u0000${id}`;
}

/** 状態から同期対象の一覧を取り出す */
export function* entitiesOf(s: AppState): Generator<{ kind: string; id: string; data: unknown }> {
  for (const c of COLLECTIONS) {
    for (const e of s[c] as { id: string }[]) yield { kind: c, id: e.id, data: e };
  }
  for (const k of SINGLETONS) yield { kind: "singleton", id: k, data: s[k] };
}

/** クラウドの1件を状態に反映する */
export function applyRow(s: AppState, row: Pick<RemoteRow, "kind" | "id" | "data" | "deleted">) {
  if (row.kind === "singleton") {
    if (!row.deleted && (SINGLETONS as readonly string[]).includes(row.id)) (s as unknown as Record<string, unknown>)[row.id] = row.data;
    return;
  }
  if (!(COLLECTIONS as readonly string[]).includes(row.kind)) return;
  const list = s[row.kind as CollectionKey] as { id: string }[];
  const i = list.findIndex((x) => x.id === row.id);
  if (row.deleted) {
    if (i >= 0) list.splice(i, 1);
  } else if (i >= 0) list[i] = row.data as { id: string };
  else list.unshift(row.data as { id: string });
}

/** 変更検出用の軽いハッシュ（FNV-1a 52bit） */
export function hashJson(v: unknown): string {
  const s = JSON.stringify(v) ?? "";
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
}

/** キーの順番に左右されないJSON（クラウドのjsonbはキー順が変わるため） */
export function stableHash(v: unknown): string {
  return hashJson(sortKeys(v));
}
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v as object).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) o[k] = sortKeys(x);
    }
    return o;
  }
  return v;
}
