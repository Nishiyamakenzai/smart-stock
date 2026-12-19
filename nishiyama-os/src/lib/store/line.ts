"use client";
import { useCallback, useEffect, useState } from "react";

export interface LineStatus {
  admin: boolean;
  webhookUrl: string;
  connected: boolean;
  botName?: string;
  basicId?: string;
  savedAt?: string;
  savedBy?: string;
  hasSecret?: boolean;
}
export interface LineFollower {
  userId: string;
  name?: string;
  picture?: string;
  lastText?: string;
  at: string;
  blocked?: boolean;
}

export async function linePost<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch("/api/line", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...body }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `エラー（${res.status}）`);
  return j as T;
}

let cached: LineStatus | null = null;
export function useLineStatus(): [LineStatus | null, () => Promise<void>] {
  const [s, setS] = useState<LineStatus | null>(cached);
  const reload = useCallback(async () => {
    try {
      cached = await linePost<LineStatus>("status");
    } catch {
      cached = null;
    }
    setS(cached);
  }, []);
  useEffect(() => {
    if (!cached) void reload();
  }, [reload]);
  return [s, reload];
}
