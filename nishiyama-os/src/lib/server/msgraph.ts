import "server-only";
/**
 * Microsoft 365（OneDrive / SharePoint）との連携 — Microsoft Graph の公式APIだけを使う。
 *
 * - 管理者が一度だけ「Microsoftでサインイン」して許可する（OAuth 2.0 認可コード + PKCE）。
 * - パスワードは扱わない。受け取った期限つきトークン（更新用トークン含む）はサーバーだけに保存し、端末には渡さない。
 * - アプリの登録情報（クライアントID・シークレット）は環境変数か、管理者が設定画面で入れた値（サーバー保存）を使う。
 *   シークレットは画面にも返さない。
 * - 読み書きできるのは管理者が選んだ1つのドキュメントライブラリの中だけ（ライブラリのIDは端末から受け取らない）。
 */
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloudEnabled, getSecret, setSecret } from "./db";
import { HttpError } from "./auth";

export const GRAPH = (process.env.MS_GRAPH_BASE || "https://graph.microsoft.com/v1.0").replace(/\/$/, "");
export const LOGIN = (process.env.MS_LOGIN_BASE || "https://login.microsoftonline.com").replace(/\/$/, "");
export const SCOPES = "offline_access User.Read Files.ReadWrite.All Sites.ReadWrite.All";

export interface MsApp {
  clientId: string;
  tenant: string;
  secret: string;
  source: "env" | "settings";
}
export interface MsRoot {
  driveId: string;
  name: string; // 例: 西山建材工業_共有 - ドキュメント
  siteName?: string;
  webUrl?: string;
}
export interface MsSaved {
  refresh: string;
  access?: string;
  exp?: number; // ミリ秒
  account?: string;
  connectedAt: string;
  connectedBy: string;
  root?: MsRoot;
}

// ---- 保存先（クラウド運用ならDBのsecrets、端末だけのモードではこのサーバーの一時ファイル） ----
const LOCAL_FILE = join(tmpdir(), "nos-local-secrets.json");
async function localAll(): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await readFile(LOCAL_FILE, "utf8"));
  } catch {
    return {};
  }
}
export async function loadSecret<T>(storeId: string | null, key: string): Promise<T | null> {
  if (cloudEnabled() && storeId) return getSecret<T>(storeId, key);
  return ((await localAll())[key] as T) ?? null;
}
export async function saveSecret(storeId: string | null, key: string, value: unknown | null) {
  if (cloudEnabled() && storeId) return setSecret(storeId, key, value);
  const all = await localAll();
  if (value === null) delete all[key];
  else all[key] = value;
  await writeFile(LOCAL_FILE, JSON.stringify(all), { mode: 0o600 });
}

export async function msApp(storeId: string | null): Promise<MsApp | null> {
  if (process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET) {
    return { clientId: process.env.MS_CLIENT_ID, secret: process.env.MS_CLIENT_SECRET, tenant: process.env.MS_TENANT_ID || "organizations", source: "env" };
  }
  const s = await loadSecret<Omit<MsApp, "source">>(storeId, "ms-app");
  return s?.clientId && s.secret ? { ...s, tenant: s.tenant || "organizations", source: "settings" } : null;
}

export function callbackUrl(req: Request): string {
  const u = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? u.host;
  const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  return `${proto}://${host}/api/onedrive/callback`;
}

async function tokenRequest(app: MsApp, params: Record<string, string>) {
  const res = await fetch(`${LOGIN}/${encodeURIComponent(app.tenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: app.clientId, client_secret: app.secret, scope: SCOPES, ...params }),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) {
    const code = j.error ?? String(res.status);
    if (code === "invalid_grant") throw new HttpError(409, "Microsoftの許可が切れました。管理者が「ファイル」画面からもう一度サインインしてください");
    if (code === "invalid_client") throw new HttpError(400, "アプリの登録情報（クライアントID・シークレット）が正しくありません");
    throw new HttpError(502, `Microsoftからトークンを受け取れませんでした（${code}）`);
  }
  return { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
}

export async function exchangeCode(app: MsApp, code: string, verifier: string, redirectUri: string) {
  return tokenRequest(app, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri });
}

/** 有効なアクセストークン（期限が近ければ更新して保存し直す） */
export async function accessToken(storeId: string | null): Promise<{ token: string; saved: MsSaved }> {
  const saved = await loadSecret<MsSaved>(storeId, "onedrive");
  if (!saved?.refresh) throw new HttpError(409, "OneDriveとまだつながっていません（管理者が「ファイル」画面でつなぎます）");
  if (saved.access && saved.exp && saved.exp - Date.now() > 120_000) return { token: saved.access, saved };
  const app = await msApp(storeId);
  if (!app) throw new HttpError(409, "アプリの登録情報がありません（設定が必要です）");
  const t = await tokenRequest(app, { grant_type: "refresh_token", refresh_token: saved.refresh });
  const next: MsSaved = { ...saved, access: t.access, exp: t.exp, refresh: t.refresh ?? saved.refresh };
  await saveSecret(storeId, "onedrive", next);
  return { token: t.access, saved: next };
}

/** Graph を呼ぶ（path は /drives/... のような相対パス、または Graph の nextLink） */
export async function graph<T = Record<string, unknown>>(token: string, path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const url = path.startsWith(GRAPH + "/") ? path : `${GRAPH}${path}`;
  if (!url.startsWith(GRAPH + "/")) throw new HttpError(400, "不正な宛先です");
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${token}`, ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...init.headers },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  if (res.status === 204) return {} as T;
  const j = (await res.json().catch(() => ({}))) as T & { error?: { code?: string; message?: string } };
  if (!res.ok) {
    const code = j.error?.code ?? String(res.status);
    if (res.status === 404) throw new HttpError(404, "ファイルやフォルダが見つかりません（移動・削除された可能性があります）");
    if (res.status === 403) throw new HttpError(403, "このファイル・フォルダを扱う権限がありません");
    if (res.status === 401) throw new HttpError(409, "Microsoftの許可が切れました。もう一度サインインしてください");
    if (code === "nameAlreadyExists") throw new HttpError(409, "同じ名前がすでにあります");
    throw new HttpError(502, `OneDriveでエラーが発生しました（${code}）`);
  }
  return j;
}

/** アップロード用URL（Graph が発行した一時URL）として安全か */
export function isUploadUrl(u: string): boolean {
  try {
    const url = new URL(u);
    if (process.env.MS_GRAPH_BASE) return url.origin === new URL(GRAPH).origin;
    return url.protocol === "https:" && (/\.sharepoint\.com$/i.test(url.hostname) || /(^|\.)graph\.microsoft\.com$/i.test(url.hostname) || /\.files\.1drv\.com$/i.test(url.hostname));
  } catch {
    return false;
  }
}
