import "server-only";
/**
 * COATEX・スマートストック（同じアプリ）を「読むだけ」で使うための共通処理。
 * あちらのシステムには何も書き込まない。
 */
import { cloudEnabled } from "./db";
import { HttpError } from "./auth";

export function coatexBase(raw: string): URL {
  let s = raw.trim();
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new HttpError(400, "アドレスが正しくありません");
  }
  const h = u.hostname.toLowerCase();
  const local = h === "localhost" || h === "127.0.0.1";
  // 社内ネットワーク等へ向けた不正な使い方を防ぐ（公開されているHTTPSのサイトだけ）
  if (cloudEnabled()) {
    if (u.protocol !== "https:" || local || /^[\d.]+$/.test(h) || h.includes(":") || !h.includes(".") || /\.(local|internal|lan)$/.test(h)) throw new HttpError(400, "アドレス（https://〜）を入れてください");
  } else if (u.protocol !== "https:" && !local) throw new HttpError(400, "アドレス（https://〜）を入れてください");
  return new URL(u.origin);
}

export async function coatexCall(url: URL, init: RequestInit) {
  try {
    return await fetch(url, { ...init, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(15000) });
  } catch {
    throw new HttpError(502, "つながりませんでした。アドレスを確かめてください");
  }
}

/** ログインしてトークン（mq-token）を受け取る。パスワードは保存しない */
export async function coatexLogin(base: URL, id: string, pw: string): Promise<string> {
  const login = await coatexCall(new URL("/api/auth/login", base), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, pw }) });
  if (login.status === 401 || login.status === 404) throw new HttpError(400, "IDまたはパスワードが違います");
  if (!login.ok) throw new HttpError(502, `ログインできませんでした（${login.status}）。アドレスを確かめてください`);
  const token = (login.headers.getSetCookie?.() ?? [login.headers.get("set-cookie") ?? ""]).map((c) => c.match(/(?:^|\s)mq-token=([^;]+)/)?.[1]).find(Boolean);
  if (!token) throw new HttpError(502, "ログインの返事が想定と違いました。アドレスを確かめてください");
  return token;
}

/** トークンでJSONを読む。期限切れなら 401 */
export async function coatexGetJson(base: URL, path: string, token: string, maxBytes = 10_000_000): Promise<unknown> {
  const res = await coatexCall(new URL(path, base), { headers: { cookie: `mq-token=${token}` } });
  if (res.status === 401 || res.status === 403) throw new HttpError(401, "ログインの期限が切れました。もう一度ログインしてください");
  if (!res.ok) throw new HttpError(502, `データを読めませんでした（${res.status}）`);
  const text = await res.text();
  if (text.length > maxBytes) throw new HttpError(502, "データが大きすぎます");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(502, "データとして読めませんでした。アドレスを確かめてください");
  }
}

/** JWT の有効期限（読めなければ undefined） */
export function tokenExpiry(token: string): string | undefined {
  try {
    const p = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return typeof p.exp === "number" ? new Date(p.exp * 1000).toISOString() : undefined;
  } catch {
    return undefined;
  }
}
