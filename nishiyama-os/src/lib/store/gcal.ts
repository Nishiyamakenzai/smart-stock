"use client";
/**
 * Googleカレンダー（読むだけ）。クラウド運用ではURLはサーバーにだけ保存。端末だけのモードではこの端末に覚える。
 * 予定は5分ごと・画面に戻ったときに読み直し、最後に読んだ予定は端末に覚えておく（つながらないときに出す）。
 */
import { useCallback, useEffect, useState } from "react";
import { isCloud, sessionReady } from "./cloud";
import type { CalEvent } from "../domain/ical";

const LOCAL_URL = "nos-gcal-url";
const CACHE = "nos-gcal-cache";
const read = <T,>(k: string): T | null => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
};
const write = (k: string, v: unknown) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {}
};

async function post<T>(body: object): Promise<T> {
  const r = await fetch("/api/gcal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `読み込みに失敗しました（${r.status}）`);
  return j as T;
}

export interface GcalState {
  connected: boolean | null;
  account?: string;
  events: CalEvent[];
  fetchedAt?: string;
  error: string;
  loading: boolean;
}

export function useGcal(from: string, to: string) {
  const [st, setSt] = useState<GcalState>(() => {
    const c = typeof window === "undefined" ? null : read<{ from: string; to: string; events: CalEvent[]; fetchedAt: string }>(CACHE);
    return { connected: null, events: c?.events ?? [], fetchedAt: c?.fetchedAt, error: "", loading: false };
  });
  const load = useCallback(async () => {
    await sessionReady();
    const local = isCloud() ? null : read<string>(LOCAL_URL);
    setSt((x) => ({ ...x, loading: true }));
    try {
      if (!isCloud() && !local) {
        setSt((x) => ({ ...x, connected: false, events: [], loading: false }));
        return;
      }
      const j = await post<{ connected: boolean; events?: CalEvent[]; fetchedAt?: string }>({ action: "events", from, to, ...(local ? { url: local } : {}) });
      if (!j.connected) {
        setSt((x) => ({ ...x, connected: false, events: [], loading: false, error: "" }));
        return;
      }
      write(CACHE, { from, to, events: j.events, fetchedAt: j.fetchedAt });
      setSt((x) => ({ ...x, connected: true, events: j.events ?? [], fetchedAt: j.fetchedAt, error: "", loading: false }));
    } catch (e) {
      setSt((x) => ({ ...x, connected: x.connected ?? true, error: e instanceof Error ? e.message : String(e), loading: false }));
    }
  }, [from, to]);
  useEffect(() => {
    void load();
    const onFocus = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onFocus);
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 5 * 60 * 1000);
    return () => {
      document.removeEventListener("visibilitychange", onFocus);
      clearInterval(t);
    };
  }, [load]);
  useEffect(() => {
    void (async () => {
      await sessionReady();
      if (!isCloud()) return;
      const j = await post<{ connected: boolean; account?: string }>({ action: "status" }).catch(() => null);
      if (j) setSt((x) => ({ ...x, account: j.account }));
    })();
  }, []);
  const connect = async (url: string) => {
    const j = await post<{ connected: boolean; account?: string }>({ action: "save", url });
    if (!isCloud()) write(LOCAL_URL, url.trim());
    setSt((x) => ({ ...x, connected: true, account: j.account }));
    await load();
  };
  const disconnect = async () => {
    await post({ action: "clear" }).catch(() => {});
    write(LOCAL_URL, null);
    write(CACHE, null);
    setSt({ connected: false, events: [], error: "", loading: false });
  };
  return { ...st, reload: load, connect, disconnect };
}
