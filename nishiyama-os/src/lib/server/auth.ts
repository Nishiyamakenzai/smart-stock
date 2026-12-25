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
  email: string | null;
  login_id: string;
  name: string;
  role: Role;
  store_id: string;
  approved: boolean;
  company_code: string;
  company_name: string;
  company_status: string;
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
const MEMBER_COLS = "m.user_id, m.email, coalesce(m.login_id, m.email) as login_id, m.name, m.role, m.store_id, m.approved, coalesce(c.code, '') as company_code, coalesce(c.name, '') as company_name, coalesce(c.status, 'active') as company_status";
const FROM_MEMBERS = "{S}.members m left join {S}.companies c on c.id = m.store_id";

async function startSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await q(`insert into {S}.sessions (token_hash, user_id, expires_at) values ($1, $2, $3)`, [sha(token), userId, expires.toISOString()]);
  const jar = await cookies();
  jar.set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires });
}

/** 会社ID：英小文字・数字・ハイフン 3〜20文字 */
export function normCode(v: string) {
  return v.normalize("NFKC").trim().toLowerCase();
}
export const CODE_RE = /^[a-z0-9][a-z0-9-]{2,19}$/;
/** ログインID：英数字と . _ - @ 3〜60文字（メールアドレスでもよい） */
export const LOGIN_RE = /^[A-Za-z0-9._@+-]{3,60}$/;

async function memberById(userId: string): Promise<Member> {
  const rows = await q<Member>(`select ${MEMBER_COLS} from ${FROM_MEMBERS} where m.user_id = $1`, [userId]);
  return rows[0];
}

async function insertMember(v: { storeId: string; name: string; loginId: string; email?: string | null; password: string; role: Role; approved: boolean }) {
  const loginId = v.loginId.normalize("NFKC").trim();
  if (!LOGIN_RE.test(loginId)) throw new AuthError("ログインIDは英数字（. _ - @ も可）3〜60文字にしてください");
  const email = v.email?.trim().toLowerCase() || null;
  const dupId = await q(`select 1 from {S}.members where store_id = $1 and lower(login_id) = lower($2)`, [v.storeId, loginId]);
  if (dupId.length) throw new AuthError("このログインIDはすでに使われています。別のIDにしてください");
  if (email) {
    const dupMail = await q(`select 1 from {S}.members where email = $1`, [email]);
    if (dupMail.length) throw new AuthError("このメールアドレスはすでに登録されています");
  }
  const userId = randomUUID();
  await q(`insert into {S}.members (user_id, email, login_id, name, password_hash, role, approved, store_id) values ($1, $2, $3, $4, $5, $6, $7, $8)`, [
    userId,
    email,
    loginId,
    v.name.trim(),
    await hashPassword(v.password),
    v.role,
    v.approved,
    v.storeId,
  ]);
  return userId;
}

/** 会社を新しく登録する（登録した人がその会社の管理者になる） */
export async function signupCompany(v: { companyName: string; companyCode: string; name: string; loginId: string; email?: string; password: string }): Promise<Member> {
  const code = normCode(v.companyCode);
  if (!CODE_RE.test(code)) throw new AuthError("会社IDは英小文字・数字・ハイフンで3〜20文字にしてください");
  if ((await q(`select 1 from {S}.companies where code = $1`, [code])).length) throw new AuthError("この会社IDはすでに使われています。別のIDにしてください");
  const storeId = `co-${randomBytes(9).toString("base64url")}`;
  await q(`insert into {S}.companies (id, code, name) values ($1, $2, $3)`, [storeId, code, v.companyName.trim()]);
  try {
    const userId = await insertMember({ storeId, name: v.name, loginId: v.loginId, email: v.email, password: v.password, role: "admin", approved: true });
    await q(`update {S}.companies set created_by = $2 where id = $1`, [storeId, userId]);
    await startSession(userId);
    return memberById(userId);
  } catch (e) {
    await q(`delete from {S}.companies where id = $1 and not exists (select 1 from {S}.members where store_id = $1)`, [storeId]);
    throw e;
  }
}

/** 会社に参加する（その会社の管理者が承認すると使える） */
export async function joinCompany(v: { companyCode: string; name: string; loginId: string; email?: string; password: string }): Promise<Member> {
  const co = (await q<{ id: string; status: string }>(`select id, status from {S}.companies where code = $1`, [normCode(v.companyCode)]))[0];
  if (!co || co.status !== "active") throw new AuthError("会社IDが見つかりません。会社の管理者に会社IDを確認してください");
  const userId = await insertMember({ storeId: co.id, name: v.name, loginId: v.loginId, email: v.email, password: v.password, role: "sales", approved: false });
  await startSession(userId);
  return memberById(userId);
}

/** 管理者が社員のアカウントを作る（すぐに使える） */
export async function createMemberByAdmin(storeId: string, v: { name: string; loginId: string; email?: string; password: string; role: Role }) {
  return insertMember({ storeId, ...v, approved: true });
}

/** ログイン：会社ID＋ログインID（またはメールアドレス）＋パスワード。会社IDを省いたときはメールアドレスで探す */
export async function login(companyCode: string | undefined, id: string, password: string): Promise<Member> {
  const x = id.normalize("NFKC").trim();
  const code = companyCode ? normCode(companyCode) : "";
  const rows = await q<Member & { password_hash: string; locked_until: string | null }>(
    code
      ? `select ${MEMBER_COLS}, m.password_hash, m.locked_until from ${FROM_MEMBERS} where c.code = $1 and (lower(m.login_id) = lower($2) or m.email = lower($2))`
      : `select ${MEMBER_COLS}, m.password_hash, m.locked_until from ${FROM_MEMBERS} where $1 = '' and m.email = lower($2)`,
    [code, x],
  );
  const m = rows.length === 1 ? rows[0] : undefined;
  if (m?.locked_until && new Date(m.locked_until) > new Date()) throw new AuthError("ログインに続けて失敗したため、15分間ロックしています");
  if (!m || !(await verifyPassword(password, m.password_hash))) {
    if (m) await q(`update {S}.members set failed = failed + 1, locked_until = case when failed + 1 >= 10 then now() + interval '15 minutes' else null end where user_id = $1`, [m.user_id]);
    throw new AuthError(code ? "会社ID・ログインID・パスワードのどれかが違います" : "メールアドレスまたはパスワードが違います（会社IDも入れてください）");
  }
  await q(`update {S}.members set failed = 0, locked_until = null, last_login_at = case when approved then now() else last_login_at end where user_id = $1`, [m.user_id]);
  await startSession(m.user_id);
  return memberById(m.user_id);
}

export async function logout() {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (t) await q(`delete from {S}.sessions where token_hash = $1`, [sha(t)]);
  jar.delete(COOKIE);
}

export async function changePassword(userId: string, current: string, next: string) {
  const rows = await q<{ password_hash: string }>(`select password_hash from {S}.members where user_id = $1`, [userId]);
  if (!rows[0] || !(await verifyPassword(current, rows[0].password_hash))) throw new AuthError("今のパスワードが違います");
  await q(`update {S}.members set password_hash = $2 where user_id = $1`, [userId, await hashPassword(next)]);
  // ほかの端末のログインは終わらせる（この端末はそのまま）
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  await q(`delete from {S}.sessions where user_id = $1 and token_hash <> $2`, [userId, t ? sha(t) : ""]);
}

/** 自分の名前・ログインID・メールアドレスを変える */
export async function updateProfile(m: Member, v: { name?: string; loginId?: string; email?: string | null }) {
  if (v.loginId !== undefined) {
    const id = v.loginId.normalize("NFKC").trim();
    if (!LOGIN_RE.test(id)) throw new AuthError("ログインIDは英数字（. _ - @ も可）3〜60文字にしてください");
    if ((await q(`select 1 from {S}.members where store_id = $1 and lower(login_id) = lower($2) and user_id <> $3`, [m.store_id, id, m.user_id])).length) throw new AuthError("このログインIDはすでに使われています");
    await q(`update {S}.members set login_id = $2 where user_id = $1`, [m.user_id, id]);
  }
  if (v.email !== undefined) {
    const e = v.email?.trim().toLowerCase() || null;
    if (e && (await q(`select 1 from {S}.members where email = $1 and user_id <> $2`, [e, m.user_id])).length) throw new AuthError("このメールアドレスはすでに登録されています");
    await q(`update {S}.members set email = $2 where user_id = $1`, [m.user_id, e]);
  }
  if (v.name !== undefined && v.name.trim()) await q(`update {S}.members set name = $2 where user_id = $1`, [m.user_id, v.name.trim()]);
}

/** すべての端末からログアウト */
export async function logoutAll(userId: string) {
  await q(`delete from {S}.sessions where user_id = $1`, [userId]);
  (await cookies()).delete(COOKIE);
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
  const rows = await q<Member>(`select ${MEMBER_COLS} from {S}.sessions s join ${FROM_MEMBERS} on m.user_id = s.user_id where s.token_hash = $1 and s.expires_at > now()`, [sha(t)]);
  return rows[0] ?? null;
}

/** 承認済みメンバーでなければ例外 */
export async function requireMember(): Promise<Member> {
  const m = await currentMember();
  if (!m) throw new HttpError(401, "ログインしてください");
  if (!m.approved) throw new HttpError(403, "管理者の承認待ちです");
  if (m.company_status !== "active") throw new HttpError(403, "この会社のご利用は停止中です");
  return m;
}

/** 職人（在庫だけ）以外の社員 */
export async function requireStaff(): Promise<Member> {
  const m = await requireMember();
  if (m.role === "craftsman") throw new HttpError(403, "職人のアカウントでは在庫だけ使えます");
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
