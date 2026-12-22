"use client";
/**
 * スマートストックの在庫を、このシステムの画面で使うための読み込み係。
 * - アプリを開いたとき・画面に戻ったとき・1分ごとに読み直す（スマートストック側の更新がそのまま反映される）
 * - 最後に読んだ在庫は端末に覚えておき、つながらないときはそれを表示する
 * - こちらからの入庫・出庫・品目の追加/変更は lib/store/extsync.ts からスマートストックへ書き込む
 */
import { useEffect, useSyncExternalStore } from "react";
import { isCloud, sessionReady } from "./cloud";
import type { SsSnapshot } from "../domain/stock";

const SNAP_KEY = "nos-smartstock-snap";
const LOCAL_KEY = "nos-smartstock-local"; // 端末だけのモードのときの接続情報（URLとトークン）
const REFRESH_MS = 60 * 1000;

export interface SsStatus {
  connected: boolean;
  url?: string;
  expiresAt?: string;
  connectedAt?: string;
  connectedBy?: string;
}
interface Store {
  snap: SsSnapshot | null;
  status: SsStatus | null;
  loading: boolean;
  error: string;
}

let store: Store = { snap: null, status: null, loading: false, error: "" };
const listeners = new Set<() => void>();
const set = (p: Partial<Store>) => {
  store = { ...store, ...p };
  for (const l of listeners) l();
};

function read<T>(k: string): T | null {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function write(k: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {}
}

let booted = false;
function boot() {
  if (booted || typeof window === "undefined") return;
  booted = true;
  store = { ...store, snap: read<SsSnapshot>(SNAP_KEY) };
}

async function post(body: object) {
  const r = await fetch("/api/smartstock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? `読み込みに失敗しました（${r.status}）`), { status: r.status });
  return j;
}

const snapListeners = new Set<(s: SsSnapshot) => void>();
/** 在庫を読み直すたびに呼ばれる（書き込みが消えていないかの確認に使う） */
export function onSnapshot(cb: (s: SsSnapshot) => void) {
  snapListeners.add(cb);
  return () => snapListeners.delete(cb);
}
/** 書き込みの返事などで受け取った最新の在庫に入れ替える */
export function saveSnapshot(data: { items: SsSnapshot["items"]; transactions: SsSnapshot["transactions"]; catalog?: SsSnapshot["catalog"] }, fetchedAt = new Date().toISOString()) {
  // 書き込みの返事には塗料カタログが無いので、前に読んだものを使い続ける
  const snap: SsSnapshot = { items: data.items, transactions: data.transactions, catalog: data.catalog ?? store.snap?.catalog, fetchedAt };
  write(SNAP_KEY, snap);
  set({ snap, error: "" });
  for (const l of snapListeners) l(snap);
}
const save = saveSnapshot;
/** 端末だけのモードでの接続情報（URL・トークン） */
export function localConn(): { url: string; token: string } | null {
  return isCloud() ? null : read<{ url: string; token: string }>(LOCAL_KEY);
}

let inflight: Promise<void> | null = null;
export function refreshSmartStock(): Promise<void> {
  boot();
  inflight ??= (async () => {
    set({ loading: true });
    try {
      await sessionReady();
      const local = isCloud() ? null : read<{ url: string; token: string }>(LOCAL_KEY);
      if (!isCloud() && !local) {
        set({ status: { connected: false } });
        return;
      }
      const j = await post({ action: "fetch", ...(local ?? {}) });
      save(j.data, j.fetchedAt);
      if (!store.status?.connected) set({ status: { connected: true, ...(local ? { url: local.url } : {}) } });
    } catch (e) {
      const st = (e as { status?: number }).status;
      if (st === 409) set({ status: { connected: false }, error: "" });
      else set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      set({ loading: false });
      inflight = null;
    }
  })();
  return inflight;
}

export async function loadSmartStockStatus() {
  boot();
  await sessionReady();
  if (!isCloud()) {
    const local = read<{ url: string; token: string; expiresAt?: string }>(LOCAL_KEY);
    set({ status: local ? { connected: true, url: local.url, expiresAt: local.expiresAt, connectedBy: "この端末" } : { connected: false } });
    return;
  }
  try {
    const j = await post({ action: "status" });
    set({ status: j.status });
  } catch (e) {
    set({ error: e instanceof Error ? e.message : String(e) });
  }
}

export async function connectSmartStock(url: string, id: string, pw: string) {
  boot();
  set({ loading: true, error: "" });
  try {
    const j = await post({ action: "connect", url, id, pw });
    if (j.token) write(LOCAL_KEY, { url: j.status.url, token: j.token, expiresAt: j.status.expiresAt });
    set({ status: j.status });
    save(j.data);
  } finally {
    set({ loading: false });
  }
}

export async function disconnectSmartStock() {
  await post({ action: "disconnect" }).catch(() => {});
  write(LOCAL_KEY, null);
  set({ status: { connected: false } });
}

function subscribe(l: () => void) {
  boot();
  listeners.add(l);
  return () => listeners.delete(l);
}
const server: Store = { snap: null, status: null, loading: false, error: "" };

/** 在庫を使う画面で呼ぶ。古ければ自動で読み直し、画面に戻ったときと1分ごとにも読み直す */
export function useSmartStock(): Store {
  const s = useSyncExternalStore(
    subscribe,
    () => store,
    () => server,
  );
  useEffect(() => {
    if (!store.status) void loadSmartStockStatus();
    const stale = () => !store.snap || Date.now() - new Date(store.snap.fetchedAt).getTime() > 60_000;
    if (stale()) void refreshSmartStock();
    const onFocus = () => document.visibilityState === "visible" && stale() && void refreshSmartStock();
    document.addEventListener("visibilitychange", onFocus);
    const t = setInterval(() => document.visibilityState === "visible" && void refreshSmartStock(), REFRESH_MS);
    return () => {
      document.removeEventListener("visibilitychange", onFocus);
      clearInterval(t);
    };
  }, []);
  return s;
}

/** いま持っている在庫（読み直しはしない。ソラなどで使う） */
export function peekSnapshot(): SsSnapshot | null {
  boot();
  return store.snap;
}
