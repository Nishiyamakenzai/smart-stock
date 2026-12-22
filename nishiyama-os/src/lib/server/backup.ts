import "server-only";
/**
 * バックアップ（データが消えないようにする仕組み）
 *
 * 1. 変更履歴：保存・削除のたびに、その前の内容を records_history に残す（sync.ts）
 *    削除は「消した印」を付けるだけで、中身は消さない
 * 2. 毎日の丸ごとバックアップ：会社ごとの全データを圧縮して、データベースとは別のファイル置き場（Vercel Blob・非公開）に保存
 *    直近60日分は毎日、それより前は各月の最初の1つをずっと残す
 * 3. 大量削除の防止：1人が10分間に消せる件数に上限（sync.ts）
 * 4. 復元：バックアップの時点の内容に戻す（その後に追加したものは残す）／消したものを1件ずつ元に戻す
 *    復元の前にも、その時点のバックアップを自動で取る
 */
import { gunzipSync, gzipSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { del, get, put } from "@vercel/blob";
import { q, SCHEMA } from "./db";

export interface BackupRow {
  id: string;
  at: string;
  reason: string;
  records: number;
  bytes: number;
  by_user: string | null;
}

interface Snapshot {
  kind: "nishiyama-os/backup";
  version: 1;
  storeId: string;
  company: { code: string; name: string } | null;
  at: string;
  members: { user_id: string; name: string; login_id: string | null; email: string | null; role: string; approved: boolean }[];
  records: { kind: string; id: string; data: unknown; updated_at: string; updated_by: string | null }[];
}

const KEEP_DAILY_DAYS = 60;
const HISTORY_KEEP_DAYS = 400;
const blobOk = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const pathOf = (storeId: string, id: string) => `${SCHEMA}/_backups/${storeId}/${id}.json.gz`;

async function ensureFallback() {
  // ファイル置き場が無い環境（テスト）では、データベースに保存する
  await q(`create table if not exists {S}.backup_files (id text primary key, content text not null)`);
}

async function snapshotOf(storeId: string): Promise<Snapshot> {
  const company = (await q<{ code: string; name: string }>(`select code, name from {S}.companies where id = $1`, [storeId]))[0] ?? null;
  const members = await q<Snapshot["members"][number]>(`select user_id, name, login_id, email, role, approved from {S}.members where store_id = $1 order by created_at`, [storeId]);
  const records: Snapshot["records"] = [];
  // 大きな会社でも1度に読みすぎないよう、区切って読む
  let after = "";
  for (;;) {
    const rows = await q<Snapshot["records"][number] & { k: string }>(
      `select kind, id, data, updated_at, updated_by, kind || chr(1) || id as k from {S}.records where store_id = $1 and not deleted and kind || chr(1) || id > $2 order by kind || chr(1) || id limit 2000`,
      [storeId, after],
    );
    for (const r of rows) records.push({ kind: r.kind, id: r.id, data: r.data, updated_at: r.updated_at, updated_by: r.updated_by });
    if (rows.length < 2000) break;
    after = rows[rows.length - 1].k;
  }
  return { kind: "nishiyama-os/backup", version: 1, storeId, company, at: new Date().toISOString(), members, records };
}

/** 今の内容を丸ごとバックアップする */
export async function makeBackup(storeId: string, reason: string, by: string | null): Promise<BackupRow> {
  const snap = await snapshotOf(storeId);
  const gz = gzipSync(Buffer.from(JSON.stringify(snap), "utf8"));
  const id = `${snap.at.replace(/[-:.TZ]/g, "").slice(0, 14)}-${randomBytes(4).toString("hex")}`;
  if (blobOk()) await put(pathOf(storeId, id), gz, { access: "private", contentType: "application/gzip", addRandomSuffix: false });
  else {
    await ensureFallback();
    await q(`insert into {S}.backup_files (id, content) values ($1, $2)`, [id, gz.toString("base64")]);
  }
  const row = (
    await q<BackupRow>(`insert into {S}.backups (id, store_id, reason, path, records, bytes, by_user) values ($1, $2, $3, $4, $5, $6, $7) returning id, at, reason, records, bytes, by_user`, [
      id,
      storeId,
      reason,
      blobOk() ? pathOf(storeId, id) : `db:${id}`,
      snap.records.length,
      gz.length,
      by,
    ])
  )[0];
  return row;
}

export async function listBackups(storeId: string): Promise<BackupRow[]> {
  return q<BackupRow>(`select id, at, reason, records, bytes, by_user from {S}.backups where store_id = $1 order by at desc limit 200`, [storeId]);
}

export async function readBackup(storeId: string, id: string): Promise<Snapshot> {
  const row = (await q<{ path: string }>(`select path from {S}.backups where store_id = $1 and id = $2`, [storeId, id]))[0];
  if (!row) throw new Error("バックアップが見つかりません");
  let gz: Buffer;
  if (row.path.startsWith("db:")) {
    await ensureFallback();
    const f = (await q<{ content: string }>(`select content from {S}.backup_files where id = $1`, [row.path.slice(3)]))[0];
    if (!f) throw new Error("バックアップの中身が見つかりません");
    gz = Buffer.from(f.content, "base64");
  } else {
    const r = await get(row.path, { access: "private" });
    if (!r?.stream) throw new Error("バックアップの中身が見つかりません");
    gz = Buffer.from(await new Response(r.stream).arrayBuffer());
  }
  const snap = JSON.parse(gunzipSync(gz).toString("utf8")) as Snapshot;
  if (snap.kind !== "nishiyama-os/backup" || snap.storeId !== storeId) throw new Error("この会社のバックアップではありません");
  return snap;
}

/** 前回のバックアップのあとに変更があったか */
export async function changedSinceLast(storeId: string): Promise<boolean> {
  const r = (
    await q<{ last: string | null; changed: string | null }>(
      `select (select max(at) from {S}.backups where store_id = $1) as last, (select max(updated_at) from {S}.records where store_id = $1) as changed`,
      [storeId],
    )
  )[0];
  if (!r?.changed) return false;
  return !r.last || new Date(r.changed) > new Date(r.last);
}

/** 古いバックアップの整理：直近60日は全部、それより前は各月の最初の1つを残す。変更履歴は400日 */
export async function prune(storeId: string) {
  const old = await q<{ id: string; path: string }>(
    `select id, path from (
       select id, path, at, row_number() over (partition by date_trunc('month', at at time zone 'Asia/Tokyo') order by at) as n
       from {S}.backups where store_id = $1
     ) b where at < now() - interval '${KEEP_DAILY_DAYS} days' and n > 1`,
    [storeId],
  );
  for (const b of old) {
    if (b.path.startsWith("db:")) await q(`delete from {S}.backup_files where id = $1`, [b.path.slice(3)]);
    else await del(b.path).catch(() => {});
    await q(`delete from {S}.backups where id = $1`, [b.id]);
  }
  await q(`delete from {S}.records_history where store_id = $1 and replaced_at < now() - interval '${HISTORY_KEEP_DAYS} days'`, [storeId]);
  return old.length;
}

/** 書き戻し（今の内容は変更履歴に残してから） */
async function writeBack(storeId: string, by: string, rows: { kind: string; id: string; data: unknown }[]) {
  let n = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const payload = rows.slice(i, i + 500).map((r) => ({ kind: r.kind, id: r.id, data: r.data ?? {}, deleted: false }));
    const res = await q<{ id: string }>(
      `with x as (select * from jsonb_to_recordset($1::jsonb) as x(kind text, id text, data jsonb, deleted boolean)),
       h as (
         insert into {S}.records_history (store_id, kind, id, data, deleted, rev, updated_at, updated_by, replaced_by)
         select r.store_id, r.kind, r.id, r.data, r.deleted, r.rev, r.updated_at, r.updated_by, $3
         from {S}.records r join x on r.kind = x.kind and r.id = x.id
         where r.store_id = $2 and (r.data is distinct from x.data or r.deleted)
         returning 1
       )
       insert into {S}.records (kind, id, store_id, data, deleted, updated_by)
       select x.kind, x.id, $2, x.data, false, $3 from x
       on conflict (store_id, kind, id) do update set data = excluded.data, deleted = false, rev = nextval('{S}.rev_seq'), updated_at = now(), updated_by = excluded.updated_by
       where {S}.records.data is distinct from excluded.data or {S}.records.deleted
       returning id`,
      [JSON.stringify(payload), storeId, by],
    );
    n += res.length;
  }
  return n;
}

/** バックアップの時点の内容に戻す（その後に追加したものは消さずに残す）。戻す前に今の内容もバックアップする */
export async function restoreBackup(storeId: string, id: string, by: string) {
  const snap = await readBackup(storeId, id);
  const before = await makeBackup(storeId, "復元の前（自動）", by);
  const changed = await writeBack(storeId, by, snap.records);
  return { changed, total: snap.records.length, before: before.id };
}

/** 最近消したもの（元に戻せる） */
export async function recentlyDeleted(storeId: string) {
  return q<{ kind: string; id: string; deleted_at: string; deleted_by: string | null; data: Record<string, unknown> | null }>(
    `select r.kind, r.id, r.updated_at as deleted_at, r.updated_by as deleted_by, h.data
     from {S}.records r
     left join lateral (select data from {S}.records_history h where h.store_id = r.store_id and h.kind = r.kind and h.id = r.id and not h.deleted order by hid desc limit 1) h on true
     where r.store_id = $1 and r.deleted and r.kind not in ('audit', 'aiUsage', 'priceHistory')
     order by r.updated_at desc limit 200`,
    [storeId],
  );
}

/** 消したものを元に戻す（消す直前の内容で） */
export async function undelete(storeId: string, kind: string, id: string, by: string) {
  const h = (await q<{ data: unknown }>(`select data from {S}.records_history where store_id = $1 and kind = $2 and id = $3 and not deleted order by hid desc limit 1`, [storeId, kind, id]))[0];
  if (!h) throw new Error("消す前の内容が見つかりません");
  return writeBack(storeId, by, [{ kind, id, data: h.data }]);
}

export async function historyStats(storeId: string) {
  return (await q<{ n: string; oldest: string | null }>(`select count(*) as n, min(replaced_at) as oldest from {S}.records_history where store_id = $1`, [storeId]))[0];
}
