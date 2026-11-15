"use client";
/** ブラウザ → 自社サーバー（Route Handler）経由でAIを呼ぶ。APIキーはブラウザに渡らない */
import { logAiUsage } from "../store/actions";
import type { AiUsage } from "../domain/types";

export interface AiCallResult<T> {
  mode: "claude" | "demo";
  data: T;
}

export async function callAi<T>(path: string, body: unknown, feature: AiUsage["feature"]): Promise<AiCallResult<T>> {
  const res = await fetch(`/api/ai/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({ error: "サーバーに接続できませんでした" }))) as T & { error?: string; mode: "claude" | "demo"; usage?: { model: string; inputTokens: number; outputTokens: number; costUsd: number } };
  if (!res.ok || json.error) throw new Error(json.error ?? `エラー (${res.status})`);
  if (json.usage) logAiUsage({ feature, mode: json.mode, model: json.usage.model, inputTokens: json.usage.inputTokens, outputTokens: json.usage.outputTokens, costUsd: json.usage.costUsd });
  return { mode: json.mode, data: json };
}

export async function aiStatus(): Promise<{ mode: "claude" | "demo"; model: string | null; env: string }> {
  try {
    const r = await fetch("/api/ai/status");
    return await r.json();
  } catch {
    return { mode: "demo", model: null, env: "offline" };
  }
}
