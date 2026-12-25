import "server-only";
/**
 * クラウド同期（サーバー側）
 * - 店舗のメンバーだけが読み書きできる
 * - マスター（単価・塗料・プラン・会社情報・目標）は管理者のみ変更可
 * - 原価・粗利を見る権限がない人（営業・施工管理）には、原価を消したデータを返す。
 *   その人が保存したときは、サーバーにある原価を引き継ぐ（原価が消えないようにする）
 */
import { q } from "./db";
import { HttpError, type Member } from "./auth";
import { can } from "@/lib/domain/permissions";
import { computePlanTotals } from "@/lib/domain/estimate-calc";
import { DEFAULT_SETTINGS } from "@/lib/domain/masters-seed";
import { adminOnly, KINDS, MQ_KINDS, ORDER_KINDS, type Change, type RemoteRow } from "@/lib/sync/spec";
import type { Contract, Estimate, EstimateSettings, Paint, WorkItem } from "@/lib/domain/types";

const PAGE = 1500;
/** 1人が10分間に消せる件数 */
export const DELETE_LIMIT = 300;

type Obj = Record<string, unknown>;

function stripCosts(kind: string, data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  const d = structuredClone(data) as Obj;
  switch (kind) {
    case "estimates":
      for (const p of (d as unknown as Estimate).plans ?? []) for (const l of p.lines ?? []) {
        l.costUnitPrice = null;
        delete l.costAuto;
      }
      return d;
    case "contracts":
      (d as unknown as Contract).cost = null;
      return d;
    case "workItems":
      (d as unknown as WorkItem).cost = { material: 0, labor: 0, subcontract: 0 };
      return d;
    case "paints":
      (d as unknown as Paint).costPerCan = 0;
      return d;
    default:
      return d;
  }
}

/** 職人に送るデータ：在庫と、その表示に要るもの（塗料の名前・会社名・在庫の設定）だけ */
function craftCanRead(kind: string, id: string) {
  if (kind === "paints") return true;
  return kind === "singleton" && (id === "stock" || id === "company" || id === "settings");
}

export async function pull(m: Member, since: number) {
  const rows = await q<RemoteRow & { rev: string }>(
    `select kind, id, data, deleted, rev from {S}.records where store_id = $1 and rev > $2 order by rev limit ${PAGE}`,
    [m.store_id, since],
  );
  const hide = !can(m.role, "estimate.viewProfit");
  const orders = can(m.role, "order.view");
  const mq = can(m.role, "mq.view");
  const craft = m.role === "craftsman";
  const out = rows.filter((r) => (craft ? craftCanRead(r.kind, r.id) : (orders || !ORDER_KINDS.has(r.kind)) && (mq || !MQ_KINDS.has(r.kind)))).map((r) => ({ kind: r.kind, id: r.id, deleted: r.deleted, rev: Number(r.rev), data: hide ? stripCosts(r.kind, r.data) : r.data }));
  return { rows: out, rev: rows.length ? Number(rows[rows.length - 1].rev) : since, more: rows.length === PAGE };
}

async function existing(kind: string, ids: string[], store: string): Promise<Map<string, Obj>> {
  if (!ids.length) return new Map();
  const rows = await q<{ id: string; data: Obj }>(`select id, data from {S}.records where store_id = $1 and kind = $2 and id = any($3::text[])`, [store, kind, ids]);
  return new Map(rows.map((r) => [r.id, r.data]));
}

/** 原価を見られない人の保存：サーバー側の原価を引き継ぐ */
async function restoreCosts(changes: Change[], store: string) {
  const ests = changes.filter((c) => c.kind === "estimates" && c.data);
  const cts = changes.filter((c) => c.kind === "contracts" && c.data);
  if (!ests.length && !cts.length) return;
  const prevEst = await existing("estimates", [...ests.map((c) => c.id), ...cts.map((c) => (c.data as Contract).estimateId)], store);
  const paints = new Map<string, Obj>();
  const paintRows = await q<{ id: string; data: Paint }>(`select id, data from {S}.records where store_id = $1 and kind = 'paints' and not deleted`, [store]);
  for (const r of paintRows) paints.set(r.id, r.data as unknown as Obj);
  const wiRows = await q<{ id: string; data: WorkItem }>(`select id, data from {S}.records where store_id = $1 and kind = 'workItems' and not deleted`, [store]);
  const workItems = new Map(wiRows.map((r) => [r.id, r.data]));

  for (const c of ests) {
    const e = c.data as Estimate;
    const prev = prevEst.get(c.id) as unknown as Estimate | undefined;
    const prevCost = new Map<string, number | null>();
    for (const p of prev?.plans ?? []) for (const l of p.lines) prevCost.set(l.id, l.costUnitPrice);
    for (const p of e.plans) {
      for (const l of p.lines) {
        if (prevCost.has(l.id)) l.costUnitPrice = prevCost.get(l.id)!;
        else if (l.paintId && paints.has(l.paintId)) l.costUnitPrice = (paints.get(l.paintId) as unknown as Paint).costPerCan;
        else if (l.workItemId && workItems.has(l.workItemId)) {
          const w = workItems.get(l.workItemId)!;
          l.costUnitPrice = w.cost.material + w.cost.labor + w.cost.subcontract;
        } else l.costUnitPrice = null;
      }
    }
  }
  if (cts.length) {
    const prevCt = await existing("contracts", cts.map((c) => c.id), store);
    const sRows = await q<{ data: EstimateSettings }>(`select data from {S}.records where store_id = $1 and kind = 'singleton' and id = 'settings'`, [store]);
    const settings = sRows[0]?.data ?? DEFAULT_SETTINGS;
    for (const c of cts) {
      const ct = c.data as Contract;
      const prev = prevCt.get(c.id) as unknown as Contract | undefined;
      if (prev && prev.cost !== undefined) {
        ct.cost = prev.cost;
        continue;
      }
      const est = (ests.find((x) => x.id === ct.estimateId)?.data as Estimate | undefined) ?? (prevEst.get(ct.estimateId) as unknown as Estimate | undefined);
      const plan = est?.plans.find((p) => p.id === ct.planId);
      const t = plan ? computePlanTotals(plan, settings) : null;
      ct.cost = t && t.costKnown ? t.cost : null;
    }
  }
}

export async function push(m: Member, changes: Change[]) {
  if (changes.length > 500) throw new HttpError(413, "一度に送れる件数を超えました");
  const rejected: { kind: string; id: string; reason: string }[] = [];
  const ok: Change[] = [];
  for (const c of changes) {
    if (!KINDS.has(c.kind) || typeof c.id !== "string" || !c.id || c.id.length > 200) {
      rejected.push({ kind: c.kind, id: c.id, reason: "不正なデータ" });
      continue;
    }
    if (m.role === "craftsman" && !(c.kind === "singleton" && c.id === "stock")) {
      rejected.push({ kind: c.kind, id: c.id, reason: "職人のアカウントでは在庫だけ変更できます" });
      continue;
    }
    if (adminOnly(c.kind, c.id) && !can(m.role, "settings.edit")) {
      rejected.push({ kind: c.kind, id: c.id, reason: "管理者のみ変更できます" });
      continue;
    }
    if (ORDER_KINDS.has(c.kind) && !can(m.role, "order.view")) {
      rejected.push({ kind: c.kind, id: c.id, reason: "発注の権限がありません" });
      continue;
    }
    if (MQ_KINDS.has(c.kind) && !can(m.role, "mq.view")) {
      rejected.push({ kind: c.kind, id: c.id, reason: "経営管理の権限がありません" });
      continue;
    }
    ok.push(c);
  }
  // 大量削除の防止：1人が10分間に消せるのは DELETE_LIMIT 件まで（それ以上は消さずに残す）
  const dels = ok.filter((c) => c.data === null);
  if (dels.length) {
    const recent = Number((await q<{ n: string }>(`select count(*) as n from {S}.records where store_id = $1 and updated_by = $2 and deleted and updated_at > now() - interval '10 minutes'`, [m.store_id, m.user_id]))[0]?.n ?? 0);
    const room = Math.max(0, DELETE_LIMIT - recent);
    for (const c of dels.slice(room)) {
      ok.splice(ok.indexOf(c), 1);
      rejected.push({ kind: c.kind, id: c.id, reason: "一度にたくさん消そうとしたため、消さずに残しました" });
    }
  }
  if (!can(m.role, "estimate.viewProfit")) await restoreCosts(ok, m.store_id);
  if (ok.length) {
    const payload = ok.map((c) => ({ kind: c.kind, id: c.id, data: c.data ?? {}, deleted: c.data === null }));
    // 上書き・削除の前の内容を変更履歴に残してから保存する（同じ1つの命令で行う）
    await q(
      `with x as (select * from jsonb_to_recordset($1::jsonb) as x(kind text, id text, data jsonb, deleted boolean)),
       h as (
         insert into {S}.records_history (store_id, kind, id, data, deleted, rev, updated_at, updated_by, replaced_by)
         select r.store_id, r.kind, r.id, r.data, r.deleted, r.rev, r.updated_at, r.updated_by, $3
         from {S}.records r join x on r.kind = x.kind and r.id = x.id
         where r.store_id = $2 and (r.data is distinct from x.data or r.deleted <> x.deleted)
         returning 1
       )
       insert into {S}.records (kind, id, store_id, data, deleted, updated_by)
       select x.kind, x.id, $2, x.data, x.deleted, $3 from x
       on conflict (store_id, kind, id) do update set data = excluded.data, deleted = excluded.deleted, rev = nextval('{S}.rev_seq'), updated_at = now(), updated_by = excluded.updated_by
       where {S}.records.data is distinct from excluded.data or {S}.records.deleted <> excluded.deleted`,
      [JSON.stringify(payload), m.store_id, m.user_id],
    );
  }
  return { accepted: ok.length, rejected };
}
