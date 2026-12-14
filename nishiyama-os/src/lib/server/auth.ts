import "server-only";
/**
 * ログイン（メールアドレス＋パスワード）
 * - パスワードは scrypt でハッシュ化して保存
 * - セッションはランダムなトークンを httpOnly Cookie に保存（DBにはハッシュのみ）
 * - 最初に登録した人が管理者。2人目以降は管理者の承認が必要
 * - 10回続けて失敗すると15分ロック
 */
import { cookies } from "next/headers";
import { createHash, randomBytes, randomUUID, scrypt as _scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { q } from "./db";
import type { Role } from "@/lib/domain/types";

const scrypt = promisify(_scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const COOKIE = "nos_session";
const SESSION_DAYS = 30;

export interface Member {
  user_id: string;
  email: string;
  name: string;
  role: Role;
  store_id: string;
  approved: boolean;
}

export class AuthError extends Error {}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("base64")}$${h.toString("base64")}`;
}

async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const h = await scrypt(pw, Buffer.from(salt, "base64"), 64);
  const want = Buffer.from(hash, "base64");
  return h.length === want.length && timingSafeEqual(h, want);
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const MEMBER_COLS = "user_id, email, name, role, store_id, approved";

async function startSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await q(`insert into {S}.sessions (token_hash, user_id, expires_at) values ($1, $2, $3)`, [sha(token), userId, expires.toISOString()]);
  const jar = await cookies();
  jar.set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires });
}

export async function signup(email: string, password: string, name: string): Promise<Member> {
  const e = email.trim().toLowerCase();
  const exists = await q(`select 1 from {S}.members where email = $1`, [e]);
  if (exists.length) throw new AuthError("このメールアドレスはすでに登録されています");
  const userId = randomUUID();
  const hash = await hashPassword(password);
  // 最初の1人は管理者として自動承認
  const rows = await q<Member>(
    `insert into {S}.members (user_id, email, name, password_hash, role, approved)
     select $1, $2, $3, $4,
       case when exists (select 1 from {S}.members) then 'sales' else 'admin' end,
       not exists (select 1 from {S}.members)
     returning ${MEMBER_COLS}`,
    [userId, e, name.trim(), hash],
  );
  await startSession(userId);
  return rows[0];
}

export async function login(email: string, password: string): Promise<Member> {
  const e = email.trim().toLowerCase();
  const rows = await q<Member & { password_hash: string; locked_until: string | null }>(`select ${MEMBER_COLS}, password_hash, locked_until from {S}.members where email = $1`, [e]);
  const m = rows[0];
  if (m?.locked_until && new Date(m.locked_until) > new Date()) throw new AuthError("ログインに続けて失敗したため、15分間ロックしています");
  if (!m || !(await verifyPassword(password, m.password_hash))) {
    if (m) await q(`update {S}.members set failed = failed + 1, locked_until = case when failed + 1 >= 10 then now() + interval '15 minutes' else null end where user_id = $1`, [m.user_id]);
    throw new AuthError("メールアドレスまたはパスワードが違います");
  }
  await q(`update {S}.members set failed = 0, locked_until = null where user_id = $1`, [m.user_id]);
  await startSession(m.user_id);
  return { user_id: m.user_id, email: m.email, name: m.name, role: m.role, store_id: m.store_id, approved: m.approved };
}

export async function logout() {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (t) await q(`delete from {S}.sessions where token_hash = $1`, [sha(t)]);
  jar.delete(COOKIE);
}

export async function changePassword(userId: string, current: string, next: string) {
  const rows = await q<{ password_hash: string }>(`select password_hash from {S}.members where user_id = $1`, [userId]);
  if (!rows[0] || !(await verifyPassword(current, rows[0].password_hash))) throw new AuthError("現在のパスワードが違います");
  await q(`update {S}.members set password_hash = $2 where user_id = $1`, [userId, await hashPassword(next)]);
}

/** 管理者がパスワードを再設定（社員がパスワードを忘れたとき） */
export async function resetPassword(userId: string, next: string) {
  await q(`update {S}.members set password_hash = $2, failed = 0, locked_until = null where user_id = $1`, [userId, await hashPassword(next)]);
  await q(`delete from {S}.sessions where user_id = $1`, [userId]);
}

export async function currentMember(): Promise<Member | null> {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (!t) return null;
  const rows = await q<Member>(
    `select m.user_id, m.email, m.name, m.role, m.store_id, m.approved from {S}.sessions s join {S}.members m using (user_id) where s.token_hash = $1 and s.expires_at > now()`,
    [sha(t)],
  );
  return rows[0] ?? null;
}

/** 承認済みメンバーでなければ例外 */
export async function requireMember(): Promise<Member> {
  const m = await currentMember();
  if (!m) throw new HttpError(401, "ログインしてください");
  if (!m.approved) throw new HttpError(403, "管理者の承認待ちです");
  return m;
}

/** 他サイトからの書き込みリクエストを拒否（CSRF対策） */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (new URL(origin).host !== host) throw new HttpError(403, "不正なリクエストです");
}

export function httpError(e: unknown) {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  if (e instanceof AuthError) return Response.json({ error: e.message }, { status: 400 });
  console.error(e);
  return Response.json({ error: "サーバーでエラーが発生しました" }, { status: 500 });
}
