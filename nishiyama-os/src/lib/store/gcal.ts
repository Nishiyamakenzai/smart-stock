"use client";
/**
 * Googleカレンダー（読むだけ・何本でも）。
 * クラウド運用ではURLはサーバーにだけ保存し、画面には名前・色・表示オン/オフだけが来る。
 * 端末だけのモードではこの端末に覚える。
 * 予定は5分ごと・画面に戻ったときに読み直し、最後に読んだ予定は端末に覚えておく（つながらないカレンダーはそれを出す）。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { isCloud, sessionReady } from "./cloud";
import { getState } from "./state";
import { mergeEvents, newCalId, nextColor, normalizeStore, sameUrl, type GcalCal, type GcalCalMeta, type GcalColor, type MergedEvent, type TaggedEvent } from "../domain/gcal-cals";

const LOCAL_OLD = "nos-gcal-url";
/** 社員ごとに分けて覚える（同じ端末で別の人がログインしても、前の人の予定は出さない） */
const who = () => {
  try {
    return getState().currentUserId || "";
  } catch {
    return "";
  }
};
const LOCAL_CALS_BASE = "nos-gcal-cals";
const CACHE_BASE = "nos-gcal-cache3";
const k = (base: string) => `${base}:${who()}`;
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
// 前の（全員共通の）予定の控えは使わない
if (typeof window !== "undefined") write("nos-gcal-cache2", null);

/** 端末だけのモードのカレンダー（前の1本だけの保存もそのまま1本目にする） */
const localCals = (): GcalCal[] => {
  const s = read<unknown>(k(LOCAL_CALS_BASE));
  if (s) return normalizeStore({ cals: s }).cals;
  // 前の「端末で1つ」の保存は、最初に開いた人のものとして引き継ぐ
  const prev = read<unknown>(LOCAL_CALS_BASE);
  if (prev) {
    write(LOCAL_CALS_BASE, null);
    write(k(LOCAL_CALS_BASE), prev);
    return normalizeStore({ cals: prev }).cals;
  }
  const old = read<string>(LOCAL_OLD);
  if (!old) return [];
  const cals = normalizeStore({ url: old, savedAt: "" }).cals;
  write(k(LOCAL_CALS_BASE), cals);
  write(LOCAL_OLD, null);
  return cals;
};
const toMeta = ({ url: _u, ...c }: GcalCal): GcalCalMeta => c;

async function post<T>(body: object): Promise<T> {
  const r = await fetch("/api/gcal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `読み込みに失敗しました（${r.status}）`);
  return j as T;
}

interface Cache {
  from: string;
  to: string;
  events: TaggedEvent[];
  fetchedAt: string;
  cals?: GcalCalMeta[];
}
interface EventsRes {
  connected: boolean;
  events?: TaggedEvent[];
  errors?: { id: string; name: string; error: string }[];
  okIds?: string[];
  cals?: GcalCalMeta[];
  fetchedAt?: string;
}

export interface GcalState {
  connected: boolean | null;
  cals: GcalCalMeta[];
  raw: TaggedEvent[];
  fetchedAt?: string;
  /** 読めなかったカレンダー */
  errors: { id: string; name: string; error: string }[];
  error: string;
  loading: boolean;
}
export type CalPatch = { name?: string; color?: GcalColor; visible?: boolean };

export function useGcal(from: string, to: string) {
  const [st, setSt] = useState<GcalState>(() => {
    const c = typeof window === "undefined" ? null : read<Cache>(k(CACHE_BASE));
    return { connected: null, cals: c?.cals ?? [], raw: c?.events ?? [], fetchedAt: c?.fetchedAt, errors: [], error: "", loading: false };
  });

  const load = useCallback(async () => {
    await sessionReady();
    const local = isCloud() ? null : localCals();
    setSt((x) => ({ ...x, loading: true }));
    try {
      if (local && !local.length) {
        setSt((x) => ({ ...x, connected: false, cals: [], raw: [], errors: [], loading: false }));
        return;
      }
      const body = { action: "events", from, to, ...(local ? { cals: local.filter((c) => c.visible).map((c) => ({ id: c.id, url: c.url })) } : {}) };
      const j = await post<EventsRes>(body);
      const cals = local ? local.map(toMeta) : (j.cals ?? []);
      if (!cals.length) {
        write(k(CACHE_BASE), null);
        setSt((x) => ({ ...x, connected: false, cals: [], raw: [], errors: [], error: "", loading: false }));
        return;
      }
      const errs = j.errors ?? [];
      // 読めなかったカレンダーは、前に読んだ予定を残す
      const prev = read<Cache>(k(CACHE_BASE));
      const keep = prev && prev.from === from ? prev.events.filter((e) => errs.some((x) => x.id === e.calId)) : [];
      const raw = [...(j.events ?? []), ...keep];
      write(k(CACHE_BASE), { from, to, events: raw, fetchedAt: j.fetchedAt ?? new Date().toISOString(), cals });
      setSt((x) => ({ ...x, connected: true, cals, raw, fetchedAt: j.fetchedAt, errors: errs.map((e) => ({ ...e, name: cals.find((c) => c.id === e.id)?.name ?? e.name })), error: "", loading: false }));
    } catch (e) {
      setSt((x) => ({ ...x, connected: x.connected ?? (x.cals.length > 0 || null), error: e instanceof Error ? e.message : String(e), loading: false }));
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

  const setCals = (cals: GcalCalMeta[]) => setSt((x) => ({ ...x, cals, connected: cals.length > 0 }));

  const add = async (url: string, name?: string, color?: GcalColor) => {
    await sessionReady();
    const n = name?.trim() || undefined;
    if (isCloud()) {
      const j = await post<{ cals: GcalCalMeta[] }>({ action: "add", url, name: n, color });
      setCals(j.cals);
    } else {
      const cur = localCals();
      if (cur.some((c) => sameUrl(c.url, url))) throw new Error("このカレンダーはもうつながっています");
      const j = await post<{ cal: GcalCalMeta }>({ action: "add", url, name: n, color }); // URLが読めるかの確認
      const cal: GcalCal = { ...j.cal, id: newCalId(cur), color: color ?? nextColor(cur.map((c) => c.color)), url: url.trim() };
      const next = [...cur, cal];
      write(k(LOCAL_CALS_BASE), next);
      setCals(next.map(toMeta));
    }
    await load();
  };

  const update = async (id: string, patch: CalPatch) => {
    setSt((x) => ({ ...x, cals: x.cals.map((c) => (c.id === id ? { ...c, ...patch } : c)) })); // すぐ見た目に出す
    await sessionReady();
    if (isCloud()) {
      const j = await post<{ cals: GcalCalMeta[] }>({ action: "update", id, ...patch }).catch((e) => {
        void load();
        throw e;
      });
      setCals(j.cals);
    } else {
      const next = localCals().map((c) => (c.id === id ? { ...c, ...patch } : c));
      write(k(LOCAL_CALS_BASE), next);
      setCals(next.map(toMeta));
    }
    // オンにしたときは、まだ読んでいない予定を読みに行く
    if (patch.visible) await load();
  };

  const remove = async (id: string) => {
    await sessionReady();
    if (isCloud()) {
      const j = await post<{ cals: GcalCalMeta[] }>({ action: "remove", id });
      setCals(j.cals);
    } else {
      const next = localCals().filter((c) => c.id !== id);
      write(k(LOCAL_CALS_BASE), next.length ? next : null);
      setCals(next.map(toMeta));
    }
    setSt((x) => ({ ...x, raw: x.raw.filter((e) => e.calId !== id), errors: x.errors.filter((e) => e.id !== id) }));
    const c = read<Cache>(k(CACHE_BASE));
    if (c) write(k(CACHE_BASE), { ...c, events: c.events.filter((e) => e.calId !== id) });
  };

  /** 表示オンのカレンダーの予定を、同じ予定は1つにまとめて */
  const events: MergedEvent[] = useMemo(() => {
    const on = st.cals.filter((c) => c.visible).map((c) => c.id);
    return mergeEvents(
      st.raw.filter((e) => on.includes(e.calId)),
      on,
    );
  }, [st.raw, st.cals]);

  return { ...st, events, reload: load, add, update, remove };
}
