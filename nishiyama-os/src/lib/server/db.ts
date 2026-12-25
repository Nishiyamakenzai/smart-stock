import "server-only";
/**
 * クラウドDB（Vercel Marketplace の Neon Postgres）
 * - DATABASE_URL が無い環境では「この端末だけに保存」モード（従来どおり）
 * - スキーマは初回アクセス時に自動作成（冪等）
 * - NOS_DB_SCHEMA でテスト用スキーマに切り替えられる（本番データと混ざらない）
 */
import { neon, neonConfig, type NeonQueryFunction } from "@neondatabase/serverless";

// テスト専用：ローカルのPostgresにつなぐときの中継先（本番では設定しない）
if (process.env.NOS_TEST_SQL_ENDPOINT && /@localhost[:/]/.test(process.env.DATABASE_URL ?? "")) neonConfig.fetchEndpoint = process.env.NOS_TEST_SQL_ENDPOINT;

/** 以前から使っている会社（西山建材工業）。ロゴ・代表印・協力業者の単価はこの会社だけが受け取れる */
export const OWNER_STORE = "st-fujiyoshida";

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
      // ───── 会社ごとのアカウント（複数の会社で使う） ─────
      `create table if not exists ${S}.companies (
        id text primary key,
        code text not null unique,
        name text not null,
        plan text not null default 'trial',
        status text not null default 'active',
        created_by text,
        created_at timestamptz not null default now()
      )`,
      // 以前からの会社（西山建材工業）を1社目として登録
      `insert into ${S}.companies (id, code, name, plan) select '${OWNER_STORE}', 'nishiyama', '株式会社西山建材工業', 'owner'
        where exists (select 1 from ${S}.members where store_id = '${OWNER_STORE}') on conflict (id) do nothing`,
      `alter table ${S}.members add column if not exists login_id text`,
      `alter table ${S}.members alter column email drop not null`,
      `alter table ${S}.members add column if not exists last_login_at timestamptz`,
      `update ${S}.members set login_id = email where login_id is null`,
      `create unique index if not exists members_store_login on ${S}.members (store_id, lower(login_id))`,
      // データの主キーに会社を含める（会社が違えば同じIDでも別のデータ）
      `do $m$ begin
        if (select count(*) from information_schema.key_column_usage where table_schema = '${S}' and table_name = 'records' and constraint_name = 'records_pkey') = 2 then
          alter table ${S}.records drop constraint records_pkey;
          alter table ${S}.records add primary key (store_id, kind, id);
        end if;
      end $m$`,
      // ───── バックアップ ─────
      // 変更履歴：上書き・削除される前の内容をすべて残す
      `create table if not exists ${S}.records_history (
        hid bigserial primary key,
        store_id text not null,
        kind text not null,
        id text not null,
        data jsonb not null,
        deleted boolean not null,
        rev bigint not null,
        updated_at timestamptz not null,
        updated_by text,
        replaced_at timestamptz not null default now(),
        replaced_by text
      )`,
      `create index if not exists records_history_item on ${S}.records_history (store_id, kind, id, hid)`,
      `create index if not exists records_history_at on ${S}.records_history (store_id, replaced_at)`,
      // 毎日の丸ごとバックアップ（中身はファイル置き場に保存し、ここには一覧だけ）
      `create table if not exists ${S}.backups (
        id text primary key,
        store_id text not null,
        at timestamptz not null default now(),
        reason text not null,
        path text not null,
        records int not null,
        bytes int not null,
        by_user text
      )`,
      `create index if not exists backups_store_at on ${S}.backups (store_id, at desc)`,
      // 役職を増やした（管理者（その他）・職人）
      `do $r$ begin
        if not exists (select 1 from pg_constraint where conname = 'members_role_check2' and conrelid = '${S}.members'::regclass) then
          alter table ${S}.members drop constraint if exists members_role_check;
          alter table ${S}.members add constraint members_role_check2 check (role in ('admin','subadmin','manager','sales','construction','craftsman'));
        end if;
      end $r$`,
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
