"use client";
/**
 * アプリ状態ストア（プロトタイプ用ローカルファースト実装）
 *
 * - 変更は即座にメモリに反映し、300ms後に IndexedDB へ自動保存（下書き自動保存）
 * - 本番では Repository 層を Supabase 実装に差し替える（docs/DESIGN.md 参照）
 */
import type { Task } from "../domain/tasks";
import type { PromoEvent } from "../domain/promo";
import { useSyncExternalStore } from "react";
import type {
  AiUsage,
  AuditLog,
  Case,
  CompanyProfile,
  ContactLog,
  Contract,
  Goals,
  PurchaseOrderDraft,
  SiteSheet,
  Subcontractor,
  SubOrder,
  Customer,
  Estimate,
  EstimateSettings,
  Finding,
  Media,
  Paint,
  PlanTemplate,
  PriceHistory,
  Property,
  Report,
  Store,
  Survey,
  User,
  WorkItem,
} from "../domain/types";
import type { MqBook, MqProject } from "../domain/mq";
import type { AndonConfig, AndonTrack } from "../domain/andon";
import { idb } from "./idb";
import { nowIso, uid } from "../util/id";

export const SCHEMA_VERSION = 7;

export interface AppState {
  schemaVersion: number;
  env: "demo" | "staging" | "production";
  company: CompanyProfile;
  stores: Store[];
  users: User[];
  currentUserId: string;
  customers: Customer[];
  properties: Property[];
  cases: Case[];
  surveys: Survey[];
  media: Media[];
  findings: Finding[];
  reports: Report[];
  estimates: Estimate[];
  workItems: WorkItem[];
  paints: Paint[];
  plans: PlanTemplate[];
  settings: EstimateSettings;
  priceHistory: PriceHistory[];
  audit: AuditLog[];
  aiUsage: AiUsage[];
  // ── v2：営業・契約 ──
  contacts: ContactLog[];
  contracts: Contract[];
  orders: PurchaseOrderDraft[];
  goals: Goals;
  /** 塗料の在庫缶数（手入力。将来スマートストック連携で自動取得） */
  stock: Record<string, number>;
  // ── v3：外注発注・現場管理 ──
  subcontractors: Subcontractor[];
  subOrders: SubOrder[];
  siteSheets: SiteSheet[];
  // ── v4：経営管理（MQ会計） ──
  mqProjects: MqProject[];
  mqBooks: MqBook[];
  // ── v5：案件進捗（ANDON方式） ──
  andonTracks: AndonTrack[];
  andonConfig: AndonConfig;
  // ── v6：タスク管理 ──
  tasks: Task[];
  /** 販促計画カレンダー（チラシの折込・ポスティング） */
  promos: PromoEvent[];
}

/** 古い形式の保存データを最新形式に移行する（入力済みのデータは消さない） */
async function migrate(s: AppState): Promise<AppState> {
  if (s.schemaVersion === 1) {
    const { addSalesSamples } = await import("./seed-sales");
    if (s.env === "demo") addSalesSamples(s);
    else {
      const { DEFAULT_GOALS } = await import("../domain/sales");
      s.contacts ??= [];
      s.contracts ??= [];
      s.orders ??= [];
      s.goals ??= { ...DEFAULT_GOALS };
      s.stock ??= {};
    }
    s.schemaVersion = 2;
  }
  if (s.schemaVersion === 2) {
    s.subcontractors ??= [];
    s.subOrders ??= [];
    s.siteSheets ??= [];
    if (s.env === "demo" && !s.subcontractors.length) {
      const { SAMPLE_SUBCONTRACTORS } = await import("./seed-orders");
      s.subcontractors = structuredClone(SAMPLE_SUBCONTRACTORS);
    }
    s.schemaVersion = 3;
  }
  if (s.schemaVersion === 3) {
    s.mqProjects ??= [];
    s.mqBooks ??= [];
    if (s.env === "demo" && !s.mqProjects.length) {
      const { addMqSamples } = await import("./seed-mq");
      addMqSamples(s);
    }
    s.schemaVersion = 4;
  }
  if (s.schemaVersion === 4) {
    const { DEFAULT_ANDON_CONFIG } = await import("../domain/andon");
    s.andonTracks ??= [];
    s.andonConfig ??= structuredClone(DEFAULT_ANDON_CONFIG);
    s.schemaVersion = 5;
  }
  if (s.schemaVersion === 5) {
    s.tasks ??= [];
    s.schemaVersion = 6;
  }
  if (s.schemaVersion === 6) {
    s.promos ??= [];
    s.schemaVersion = 7;
  }
  return s;
}

type Listener = () => void;
export type SaveStatus = { state: "idle" | "saving" | "saved" | "error"; at?: string; error?: string };

let state: AppState | null = null;
const listeners = new Set<Listener>();
let saveStatus: SaveStatus = { state: "idle" };
const saveListeners = new Set<Listener>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let hydrating: Promise<void> | null = null;
/** IndexedDB の保存先キー（デモ＝"app"、クラウド＝ユーザーごと） */
let storageKey = "app";

function emit() {
  for (const l of listeners) l();
}
function setSaveStatus(s: SaveStatus) {
  saveStatus = s;
  for (const l of saveListeners) l();
}

let suspended = false;
/** 初期化時など、以降の自動保存を止める */
export function suspendPersistence() {
  suspended = true;
  if (saveTimer) clearTimeout(saveTimer);
}

async function persistNow() {
  if (!state || suspended) return;
  try {
    setSaveStatus({ state: "saving" });
    await idb.setState(storageKey, state);
    setSaveStatus({ state: "saved", at: nowIso() });
  } catch (e) {
    setSaveStatus({ state: "error", error: e instanceof Error ? e.message : String(e) });
  }
}

function schedulePersist() {
  if (saveTimer) clearTimeout(saveTimer);
  setSaveStatus({ state: "saving" });
  saveTimer = setTimeout(persistNow, 300);
}

if (typeof window !== "undefined") {
  // タブを閉じる・アプリを切り替える前に保存
  window.addEventListener("pagehide", () => void persistNow());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void persistNow();
  });
}

export function hydrate(): Promise<void> {
  if (state) return Promise.resolve();
  hydrating ??= (async () => {
    let loaded: AppState | undefined;
    try {
      loaded = await idb.getState<AppState>("app");
    } catch {
      loaded = undefined;
    }
    if (loaded && loaded.schemaVersion < SCHEMA_VERSION) {
      loaded = await migrate(loaded);
      await idb.setState("app", loaded);
    }
    if (!loaded || loaded.schemaVersion !== SCHEMA_VERSION) {
      const { createSeedState } = await import("./seed");
      loaded = await createSeedState();
      await idb.setState("app", loaded);
    }
    state = loaded;
    setSaveStatus({ state: "saved", at: nowIso() });
    emit();
  })();
  return hydrating;
}

/**
 * クラウド運用：ユーザーごとのキャッシュを読み込み、make で最新形にして使う
 */
export async function hydrateWith(key: string, make: (cached: AppState | undefined) => Promise<AppState>): Promise<void> {
  storageKey = key;
  suspended = false;
  let cached: AppState | undefined;
  try {
    cached = await idb.getState<AppState>(key);
  } catch {
    cached = undefined;
  }
  // 古い形式のキャッシュも捨てずに移行する（捨てると同期の記録と食い違うため）
  if (cached && cached.schemaVersion < SCHEMA_VERSION) cached = await migrate(cached);
  if (cached && cached.schemaVersion !== SCHEMA_VERSION) cached = undefined;
  state = await make(cached);
  hydrating = Promise.resolve();
  await idb.setState(key, state);
  setSaveStatus({ state: "saved", at: nowIso() });
  emit();
}

/** ログアウト時：メモリ上のデータを破棄 */
export async function resetMemory() {
  if (saveTimer) clearTimeout(saveTimer);
  await persistNow();
  state = null;
  hydrating = null;
  storageKey = "app";
  emit();
}

export function subscribeState(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function getState(): AppState {
  if (!state) throw new Error("state not hydrated");
  return state;
}

export function peekState(): AppState | null {
  return state;
}

/**
 * 状態を更新する。audit を渡すと監査ログに記録する。
 */
export function update(mutator: (draft: AppState) => void, audit?: { action: string; entity: string; entityId?: string; detail?: string }) {
  if (!state) return;
  const draft = structuredClone(state);
  mutator(draft);
  if (audit) {
    draft.audit.unshift({ id: uid("log"), at: nowIso(), userId: draft.currentUserId, ...audit });
    if (draft.audit.length > 2000) draft.audit.length = 2000;
  }
  state = draft;
  emit();
  schedulePersist();
}

export function replaceState(next: AppState) {
  state = next;
  emit();
  void persistNow();
}

function subscribe(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useApp<T>(selector: (s: AppState) => T): T | undefined {
  return useSyncExternalStore(
    subscribe,
    () => (state ? selector(state) : undefined),
    () => undefined,
  );
}

/** 状態全体（hydrate済みでなければ null） */
export function useAppState(): AppState | null {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => null,
  );
}

export function useSaveStatus(): SaveStatus {
  return useSyncExternalStore(
    (l) => {
      saveListeners.add(l);
      return () => saveListeners.delete(l);
    },
    () => saveStatus,
    () => saveStatus,
  );
}
