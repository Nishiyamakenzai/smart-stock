import "server-only";
/**
 * クラウドDB（Vercel Marketplace の Neon Postgres）
 * - DATABASE_URL が無い環境では「この端末だけに保存」モード（従来どおり）
 * - スキーマは初回アクセス時に自動作成（冪等）
 * - NOS_DB_SCHEMA でテスト用スキーマに切り替えられる（本番データと混ざらない）
 */
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

export function cloudEnabled(): boolean {
  return !!process.env.DATABASE_URL;
}

export const SCHEMA = (() => {
  const s = process.env.NOS_DB_SCHEMA || "nos";
  if (!/^[a-z_][a-z0-9_]{0,30}$/.test(s)) throw new Error("NOS_DB_SCHEMA が不正です");
  return s;
})();

let sqlFn: NeonQueryFunction<false, false> | null = null;
function sql() {
  sqlFn ??= neon(process.env.DATABASE_URL!);
  return sqlFn;
}

/** パラメータ付きクエリ（テーブル名の {S} はスキーマ名に置換） */
export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  return (await sql().query(text.replaceAll("{S}", SCHEMA), params)) as T[];
}

let ready: Promise<void> | null = null;
export function ensureSchema(): Promise<void> {
  ready ??= (async () => {
    const S = SCHEMA;
    const stmts = [
      `create schema if not exists ${S}`,
      `create table if not exists ${S}.members (
        user_id text primary key,
        email text not null unique,
        name text not null,
        role text not null default 'sales' check (role in ('admin','manager','sales','construction')),
        store_id text not null default 'st-fujiyoshida',
        approved boolean not null default false,
        password_hash text not null,
        failed int not null default 0,
        locked_until timestamptz,
        created_at timestamptz not null default now()
      )`,
      `create table if not exists ${S}.sessions (
        token_hash text primary key,
        user_id text not null references ${S}.members(user_id) on delete cascade,
        expires_at timestamptz not null,
        created_at timestamptz not null default now()
      )`,
      `create sequence if not exists ${S}.rev_seq`,
      `create table if not exists ${S}.records (
        kind text not null,
        id text not null,
        store_id text not null,
        data jsonb not null,
        deleted boolean not null default false,
        rev bigint not null default nextval('${S}.rev_seq'),
        updated_at timestamptz not null default now(),
        updated_by text,
        primary key (kind, id)
      )`,
      `create index if not exists records_store_rev on ${S}.records (store_id, rev)`,
      // サーバーだけが読む値（外部システムのログイン状態など）。端末には同期しない
      `create table if not exists ${S}.secrets (
        store_id text not null,
        key text not null,
        value jsonb not null,
        updated_at timestamptz not null default now(),
        primary key (store_id, key)
      )`,
    ];
    for (const s of stmts) await sql().query(s);
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

/** サーバー専用の保存値（端末へは同期しない） */
export async function getSecret<T>(storeId: string, key: string): Promise<T | null> {
  await ensureSchema();
  const rows = await q<{ value: T }>(`select value from ${SCHEMA}.secrets where store_id = $1 and key = $2`, [storeId, key]);
  return rows[0]?.value ?? null;
}
export async function setSecret(storeId: string, key: string, value: unknown | null): Promise<void> {
  await ensureSchema();
  if (value === null) await q(`delete from ${SCHEMA}.secrets where store_id = $1 and key = $2`, [storeId, key]);
  else await q(`insert into ${SCHEMA}.secrets (store_id, key, value, updated_at) values ($1, $2, $3, now()) on conflict (store_id, key) do update set value = excluded.value, updated_at = now()`, [storeId, key, JSON.stringify(value)]);
}
