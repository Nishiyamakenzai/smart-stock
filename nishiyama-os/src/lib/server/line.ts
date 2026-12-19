import "server-only";
/**
 * 公式LINE（LINE Messaging API）— LINE公式の仕組みだけを使う。
 * - チャネルシークレット・アクセストークンはサーバーの secrets にだけ保存し、画面には返さない。
 * - 送信は社員が画面で文面を確認して「送信」を押したときだけ（自動送信はしない）。
 */
import { HttpError } from "./auth";
import { loadSecret, saveSecret } from "./msgraph";

export const LINE_API = (process.env.LINE_API_BASE || "https://api.line.me").replace(/\/$/, "");

export interface LineOa {
  channelSecret: string;
  accessToken: string;
  botName?: string;
  basicId?: string;
  savedAt: string;
  savedBy: string;
}
export interface LineFollower {
  userId: string;
  name?: string;
  picture?: string;
  lastText?: string;
  at: string;
  blocked?: boolean;
}

export async function lineApi<T>(token: string, path: string, init: { method?: string; body?: unknown; retryKey?: string } = {}): Promise<T> {
  const res = await fetch(`${LINE_API}${path}`, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${token}`, ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.retryKey ? { "X-Line-Retry-Key": init.retryKey } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (res.status === 409 && init.retryKey) return j; // 同じ送信の重複（すでに送信済み）
  if (!res.ok) {
    if (res.status === 401) throw new HttpError(400, "公式LINEのアクセストークンが正しくないか、期限が切れています");
    if (res.status === 429) throw new HttpError(429, "公式LINEの送信上限（今月の無料メッセージ数など）に達しました");
    if (res.status === 400) throw new HttpError(400, `公式LINEに送れませんでした（${j.message ?? "内容の不備"}）`);
    throw new HttpError(502, `公式LINEでエラーが発生しました（${res.status}）`);
  }
  return j;
}

export async function loadOa(store: string | null) {
  return loadSecret<LineOa>(store, "line-oa");
}
export async function loadFollowers(store: string | null): Promise<LineFollower[]> {
  return (await loadSecret<LineFollower[]>(store, "line-followers")) ?? [];
}
export async function saveFollowers(store: string | null, list: LineFollower[]) {
  await saveSecret(store, "line-followers", list.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 1000));
}
