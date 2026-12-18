import "server-only";
/**
 * COATEX・スマートストック・ANDON（同じアプリ）とやりとりするための共通処理。
 * あちらのプログラムには手を加えず、あちらの画面が使っているのと同じ入口（API）だけを使う。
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

/** ANDON（案件進捗）のログイン。COATEXとは別のID・パスワード。トークン（project-token）を返す */
export async function andonLogin(base: URL, id: string, pw: string): Promise<string> {
  const login = await coatexCall(new URL("/api/project-auth/login", base), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, pw }) });
  if (login.status === 401 || login.status === 404) throw new HttpError(400, "ANDONのIDまたはパスワードが違います");
  if (!login.ok) throw new HttpError(502, `ANDONにログインできませんでした（${login.status}）`);
  const token = (login.headers.getSetCookie?.() ?? [login.headers.get("set-cookie") ?? ""]).map((c) => c.match(/(?:^|\s)project-token=([^;]+)/)?.[1]).find(Boolean);
  if (!token) throw new HttpError(502, "ANDONのログインの返事が想定と違いました");
  return token;
}

/** JSONを送る（POST / PATCH / DELETE）。返事のJSONを返す */
export async function coatexSend(base: URL, path: string, method: "POST" | "PATCH" | "DELETE", cookie: string, body?: unknown): Promise<unknown> {
  const res = await coatexCall(new URL(path, base), { method, headers: { cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  if (res.status === 401 || res.status === 403) throw new HttpError(401, "ログインの期限が切れました。もう一度つないでください");
  const text = await res.text();
  let j: unknown = null;
  try {
    j = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const msg = j && typeof j === "object" && "error" in j ? String((j as { error: unknown }).error) : `${res.status}`;
    throw new HttpError(502, `書き込みできませんでした（${msg}）`);
  }
  return j;
}

/** cookie 付きでJSONを読む（ANDON用） */
export async function coatexGetWithCookie(base: URL, path: string, cookie: string): Promise<unknown> {
  const res = await coatexCall(new URL(path, base), { headers: { cookie } });
  if (res.status === 401 || res.status === 403) throw new HttpError(401, "ログインの期限が切れました。もう一度つないでください");
  if (!res.ok) throw new HttpError(502, `データを読めませんでした（${res.status}）`);
  const text = await res.text();
  if (text.length > 20_000_000) throw new HttpError(502, "データが大きすぎます");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(502, "データとして読めませんでした");
  }
}
