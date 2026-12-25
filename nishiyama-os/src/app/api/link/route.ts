/**
 * 既存システム（スマートストック・COATEX・ANDON）との双方向連携の入口。
 *
 * - あちらのプログラムには手を加えず、あちらの画面が使っているのと同じ入口（API）だけを使う。
 * - 書き込みは「直前に最新を読む → こちらの変更（差分）だけ当てる → 書き戻す」をこのサーバーの中で一度に行う。
 * - パスワードは保存しない。ログインで受け取った期限つきのトークンだけをサーバーに保存する
 *   （端末だけで使うモードでは端末が持ち、毎回送ってくる）。
 * - 経営の数字（COATEX）は、経営管理を見られる人（社長・管理者）だけが読み書きできる。
 */
import { createHash } from "crypto";
import { z } from "zod";
import { cloudEnabled, getSecret, setSecret } from "@/lib/server/db";
import { assertSameOrigin, HttpError, httpError, requireMember, type Member } from "@/lib/server/auth";
import { andonLogin, coatexBase, coatexGetJson, coatexGetWithCookie, coatexLogin, coatexSend, tokenExpiry } from "@/lib/server/coatex-client";
import { applyInvOps, applyMqOps, mergeDeep, type InvOp, type MqOp } from "@/lib/domain/ext-apply";
import { can } from "@/lib/domain/permissions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface MainSaved {
  url: string;
  token: string;
  expiresAt?: string;
}
/** COATEX（経営管理）。スマートストックとは別のアプリ（別のアドレス・ID）。古い保存には無い＝①と同じアプリ */
interface CoatexSaved {
  url: string;
  token: string;
  expiresAt?: string;
  connectedAt: string;
  connectedBy: string;
}
interface AndonSaved {
  /** ANDON のアドレス（スマートストック・COATEX とは別のアプリ）。古い保存には無い＝①と同じアドレス */
  url?: string;
  token: string;
  expiresAt?: string;
  connectedAt: string;
  connectedBy: string;
}

const Conn = z.object({ url: z.string().max(300), token: z.string().max(4000), andonToken: z.string().max(4000).optional(), andonUrl: z.string().max(300).optional(), coatexUrl: z.string().max(300).optional(), coatexToken: z.string().max(4000).optional() }).optional();
const num = z.number().finite();
const InvOpZ = z.discriminatedUnion("op", [
  z.object({ op: z.literal("move"), txId: z.string().min(1).max(100), itemId: z.string().min(1).max(200), type: z.enum(["in", "out"]), amount: num.min(0).max(100000), reason: z.string().max(300), date: z.string().max(20) }),
  z.object({ op: z.literal("add"), item: z.object({ id: z.string().min(1).max(200), colorCode: z.string().min(1).max(100), colorName: z.string().max(200), colorHex: z.string().max(20).optional(), category: z.string().max(100), unit: z.string().max(20), stock: num.min(0).max(100000).optional(), minStock: num.min(0).max(100000).optional(), note: z.string().max(500).optional(), paintName: z.string().max(200).optional(), gloss: z.string().max(20).optional() }) }),
  z.object({ op: z.literal("edit"), itemId: z.string().min(1).max(200), patch: z.object({ colorName: z.string().max(200).optional(), colorHex: z.string().max(20).optional(), minStock: num.min(0).max(100000).optional(), note: z.string().max(500).optional(), unit: z.string().max(20).optional(), category: z.string().max(100).optional(), paintName: z.string().max(200).optional(), gloss: z.string().max(20).optional() }) }),
  z.object({ op: z.literal("delete"), itemId: z.string().min(1).max(200) }),
]);
const MqProjectZ = z.object({ name: z.string().max(300), month: z.number().int().min(0).max(11), p: num, v: z.record(z.string().max(40), num), status: z.string().max(40), area: z.string().max(40).optional(), contractDate: z.string().max(10).optional(), nextYear: z.boolean().optional() });
const MqOpZ = z.discriminatedUnion("op", [z.object({ op: z.literal("upsert"), id: z.number().optional(), nosId: z.string().min(1).max(200), project: MqProjectZ }), z.object({ op: z.literal("delete"), id: z.number() })]);
const MQ_KEYS = ["mq-mf", "mq-ab", "mq-targets", "mq-bs", "mq-prev", "mq-prev2", "mq-promo"] as const;
const AndonFields = z.object({
  name: z.string().max(300).optional(),
  customer_name: z.string().max(300).nullable().optional(),
  occurred_at: z.string().max(20).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  source: z.string().max(100).nullable().optional(),
  building_age: z.string().max(100).nullable().optional(),
  customer_age_range: z.string().max(100).nullable().optional(),
  work_content: z.string().max(1000).nullable().optional(),
  construction_period: z.string().max(200).nullable().optional(),
  status: z.enum(["進行中", "成約", "施工中", "工事完了・最終確認", "完了", "保留", "失注", "取消"]).optional(),
  won_at: z.string().max(20).nullable().optional(),
  contract_amount: num.nullable().optional(),
  lost_at: z.string().max(20).nullable().optional(),
  lost_reason: z.string().max(200).nullable().optional(),
  lost_reason_detail: z.string().max(1000).nullable().optional(),
});
const AndonOpZ = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create"), nosId: z.string().min(1).max(200), fields: AndonFields }),
  z.object({ op: z.literal("patch"), id: z.string().uuid(), fields: AndonFields }),
  z.object({ op: z.literal("proc"), id: z.string().uuid(), processId: z.string().uuid(), action: z.enum(["complete", "skip", "hold", "problem", "reopen", "update"]), reason: z.string().max(1000).optional(), note: z.string().max(1000).nullable().optional(), due_date: z.string().max(20).nullable().optional() }),
  z.object({ op: z.literal("delete"), id: z.string().uuid() }),
]);

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), conn: Conn }),
  /** 3つのシステムに変化があったかだけを見る（中身の指紋だけを返す。軽い） */
  z.object({ action: z.literal("peek"), conn: Conn }),
  z.object({ action: z.literal("andonConnect"), url: z.string().trim().min(1).max(300), id: z.string().min(1).max(200), pw: z.string().min(1).max(500), conn: Conn }),
  z.object({ action: z.literal("andonDisconnect") }),
  z.object({ action: z.literal("coatexConnect"), url: z.string().trim().min(1).max(300), id: z.string().min(1).max(200), pw: z.string().min(1).max(500), conn: Conn }),
  z.object({ action: z.literal("coatexDisconnect") }),
  z.object({ action: z.literal("inv.apply"), ops: z.array(InvOpZ).min(1).max(200), conn: Conn }),
  z.object({ action: z.literal("mq.get"), conn: Conn }),
  z.object({ action: z.literal("mq.apply"), ops: z.array(MqOpZ).max(500), keys: z.record(z.enum(MQ_KEYS), z.unknown()).optional(), conn: Conn }),
  z.object({ action: z.literal("andon.get"), conn: Conn }),
  z.object({ action: z.literal("andon.apply"), ops: z.array(AndonOpZ).min(1).max(300), conn: Conn }),
]);
type BodyT = z.infer<typeof Body>;

async function connOf(b: BodyT, m: Member | null) {
  const conn = "conn" in b ? b.conn : undefined;
  const main: MainSaved | null = m ? await getSecret<MainSaved>(m.store_id, "smartstock") : conn?.url && conn.token ? { url: conn.url, token: conn.token } : null;
  const andon: AndonSaved | null = m ? await getSecret<AndonSaved>(m.store_id, "andon") : conn?.andonToken ? { url: conn.andonUrl, token: conn.andonToken, connectedAt: "", connectedBy: "この端末" } : null;
  const coatex: CoatexSaved | null = m ? await getSecret<CoatexSaved>(m.store_id, "coatex") : conn?.coatexUrl && conn.coatexToken ? { url: conn.coatexUrl, token: conn.coatexToken, connectedAt: "", connectedBy: "この端末" } : null;
  const base = main ? coatexBase(main.url) : null;
  const andonBase = andon?.url ? coatexBase(andon.url) : base;
  return { base, main, andon, andonBase, coatex, coatexBase: coatex ? coatexBase(coatex.url) : null };
}
const NO_MAIN = "スマートストックとまだつながっていません（管理者が「連携」画面の①でつなぎます）";
const NO_COATEX = "旧COATEX（経営管理）とまだつながっていません（管理者が「連携」画面の②で旧COATEXのアドレスを入れてつなぎます）";
function needs<T>(x: T | null | undefined, msg: string): T {
  if (!x) throw new HttpError(409, msg);
  return x;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const named = (rows: unknown) => new Map((Array.isArray(rows) ? rows : []).filter(isObj).map((r) => [String(r.name), String(r.id)]));

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const p = Body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "送られた内容が正しくありません" }, { status: 400 });
    const b = p.data;
    const m = cloudEnabled() ? await requireMember() : null;
    // 職人は在庫（スマートストック）の読み書きだけ
    if (m?.role === "craftsman" && !["status", "inv.apply"].includes(b.action)) throw new HttpError(403, "職人のアカウントでは在庫だけ使えます");
    const admin = !m || can(m.role, "masters.edit") || can(m.role, "settings.edit");
    const mqOk = !m || can(m.role, "mq.view");
    const noStore = { headers: { "cache-control": "no-store" } };

    if (b.action === "andonDisconnect") {
      if (!admin) throw new HttpError(403, "連携の設定は管理者のみできます");
      if (m) await setSecret(m.store_id, "andon", null);
      return Response.json({ ok: true });
    }

    if (b.action === "coatexDisconnect") {
      if (!admin) throw new HttpError(403, "連携の設定は管理者のみできます");
      if (m) await setSecret(m.store_id, "coatex", null);
      return Response.json({ ok: true });
    }

    const c = await connOf(b, m);
    const { main, andon, coatex } = c;
    const mainCookie = main ? `mq-token=${main.token}` : "";
    const andonCookie = andon ? `project-token=${andon.token}` : "";

    if (b.action === "status") {
      return Response.json({
        main: main && c.base ? { connected: true, url: c.base.origin, expiresAt: main.expiresAt ?? tokenExpiry(main.token) } : { connected: false },
        coatex: coatex && c.coatexBase ? { connected: true, url: c.coatexBase.origin, expiresAt: coatex.expiresAt ?? tokenExpiry(coatex.token), connectedAt: coatex.connectedAt, connectedBy: coatex.connectedBy } : { connected: false },
        andon: andon && c.andonBase ? { connected: true, url: c.andonBase.origin, expiresAt: andon.expiresAt ?? tokenExpiry(andon.token), connectedAt: andon.connectedAt, connectedBy: andon.connectedBy } : { connected: false } }, noStore);
    }

    if (b.action === "peek") {
      const fp = (x: unknown) => createHash("sha1").update(JSON.stringify(x ?? null)).digest("base64url").slice(0, 16);
      const safe = <T,>(f: () => Promise<T>) => f().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
      const andonBase = c.andonBase;
      const mq = coatex && c.coatexBase ? { base: c.coatexBase, token: coatex.token } : main && c.base ? { base: c.base, token: main.token } : null;
      const [inv, andonFp, mqFp] = await Promise.all([
        main && c.base ? safe(async () => fp(await coatexGetJson(c.base!, "/api/inventory", main.token))) : null,
        andon && andonBase
          ? safe(async () => {
              const [pj, so, lr] = await Promise.all([
                coatexGetWithCookie(andonBase, "/api/projects", andonCookie),
                coatexGetWithCookie(andonBase, "/api/project-sources", andonCookie).catch(() => []),
                coatexGetWithCookie(andonBase, "/api/project-lost-reasons", andonCookie).catch(() => []),
              ]);
              return fp([pj, so, lr]);
            })
          : null,
        mqOk && mq ? safe(async () => fp(await coatexGetJson(mq.base, "/api/data", mq.token))) : null,
      ]);
      return Response.json({ inv, andon: andonFp, mq: mqFp, at: new Date().toISOString() }, noStore);
    }

    if (b.action === "andonConnect") {
      if (!admin) throw new HttpError(403, "連携の設定は管理者のみできます");
      const aBase = coatexBase(b.url);
      const token = await andonLogin(aBase, b.id, b.pw);
      const projects = await coatexGetWithCookie(aBase, "/api/projects", `project-token=${token}`);
      if (!Array.isArray(projects)) throw new HttpError(502, "ANDONの案件として読めませんでした（ANDONのアドレスか確かめてください）");
      const saved: AndonSaved = { url: aBase.origin, token, expiresAt: tokenExpiry(token), connectedAt: new Date().toISOString(), connectedBy: m?.name ?? "この端末" };
      if (m) await setSecret(m.store_id, "andon", saved);
      return Response.json({ andon: { connected: true, url: saved.url, expiresAt: saved.expiresAt, connectedAt: saved.connectedAt, connectedBy: saved.connectedBy }, token: m ? undefined : token, count: projects.length }, noStore);
    }

    if (b.action === "coatexConnect") {
      if (!admin) throw new HttpError(403, "連携の設定は管理者のみできます");
      if (!mqOk) throw new HttpError(403, "経営管理は社長・管理者のみ使えます");
      const cb = coatexBase(b.url);
      const token = await coatexLogin(cb, b.id, b.pw);
      const data = await coatexGetJson(cb, "/api/data", token).catch((e) => {
        throw new HttpError(502, `ログインはできましたが、旧COATEXの経営データが見つかりませんでした（${e instanceof Error ? e.message : e}）。旧COATEXのアドレスか確かめてください`);
      });
      if (!isObj(data) || !Array.isArray(data["mq-projects"])) throw new HttpError(502, "旧COATEXの経営データとして読めませんでした。旧COATEXのアドレスか確かめてください");
      const saved: CoatexSaved = { url: cb.origin, token, expiresAt: tokenExpiry(token), connectedAt: new Date().toISOString(), connectedBy: m?.name ?? "この端末" };
      if (m) await setSecret(m.store_id, "coatex", saved);
      return Response.json({ coatex: { connected: true, url: saved.url, expiresAt: saved.expiresAt, connectedAt: saved.connectedAt, connectedBy: saved.connectedBy }, token: m ? undefined : token, count: (data["mq-projects"] as unknown[]).length }, noStore);
    }

    if (b.action === "inv.apply") {
      const base = needs(c.base, NO_MAIN);
      const fresh = await coatexGetJson(base, "/api/inventory", needs(main, NO_MAIN).token);
      const r = applyInvOps(fresh, b.ops as InvOp[], new Date().toISOString());
      if (r.results.some((x) => x.status === "applied")) await coatexSend(base, "/api/inventory", "POST", mainCookie, r.data);
      return Response.json({ results: r.results, data: { items: r.data.items, transactions: r.data.transactions.slice(0, 300) }, fetchedAt: new Date().toISOString() }, noStore);
    }

    if (b.action === "mq.get" || b.action === "mq.apply") {
      if (!mqOk) throw new HttpError(403, "経営管理は社長・管理者のみ使えます");
      // COATEX を別につないでいればそちら、無ければ①と同じアプリ（以前の使い方）
      const mq = needs(coatex && c.coatexBase ? { base: c.coatexBase, token: coatex.token } : main && c.base ? { base: c.base, token: main.token } : null, NO_COATEX);
      const base = mq.base;
      const mqCookie = `mq-token=${mq.token}`;
      const fresh = (await coatexGetJson(base, "/api/data", mq.token).catch((e) => {
        if (e instanceof HttpError && /（404）/.test(e.message)) throw new HttpError(502, `${e.message}。旧COATEXのアドレスが違うようです。「連携」画面の②で旧COATEXのアドレスを入れてつないでください`);
        throw e;
      })) as Record<string, unknown>;
      if (!isObj(fresh) || !Array.isArray(fresh["mq-projects"])) throw new HttpError(502, "旧COATEXのデータとして読めませんでした");
      if (b.action === "mq.get") return Response.json({ data: fresh }, noStore);
      let ids: Record<string, number> = {};
      if (b.ops.length) {
        const t = Date.now();
        let k = 0;
        const r = applyMqOps(fresh["mq-projects"], b.ops as MqOp[], () => t + k++);
        ids = r.ids;
        if (r.changed) {
          await coatexSend(base, "/api/data", "POST", mqCookie, { key: "mq-projects", value: r.projects });
          fresh["mq-projects"] = r.projects;
        }
      }
      for (const [key, value] of Object.entries(b.keys ?? {})) {
        const merged = mergeDeep(fresh[key], value);
        await coatexSend(base, "/api/data", "POST", mqCookie, { key, value: merged });
        fresh[key] = merged;
      }
      return Response.json({ ids, data: fresh }, noStore);
    }

    // ── ANDON ──
    if (!andon) throw new HttpError(409, "ANDONとまだつながっていません（管理者が「連携」画面でつなぎます）");
    const andonBase = needs(c.andonBase, "ANDONのアドレスがわかりません。「連携」画面でANDONをつなぎ直してください");
    const getProjects = async () => {
      const x = await coatexGetWithCookie(andonBase, "/api/projects", andonCookie);
      if (!Array.isArray(x)) throw new HttpError(502, "ANDONの案件として読めませんでした");
      return x as Record<string, unknown>[];
    };
    if (b.action === "andon.get") {
      const [projects, sources, lostReasons, members] = await Promise.all([
        getProjects(),
        coatexGetWithCookie(andonBase, "/api/project-sources", andonCookie).catch(() => []),
        coatexGetWithCookie(andonBase, "/api/project-lost-reasons", andonCookie).catch(() => []),
        // ANDONの社員（名前だけ使う）
        coatexGetWithCookie(andonBase, "/api/members", andonCookie)
          .then((x) => (Array.isArray(x) ? x.filter((r) => r && r.is_active !== false && r.name).map((r) => ({ id: String(r.id), name: String(r.name).slice(0, 40) })) : []))
          .catch(() => []),
      ]);
      return Response.json({ projects, sources, lostReasons, members, fetchedAt: new Date().toISOString() }, noStore);
    }

    // andon.apply
    const needNames = b.ops.some((o) => (o.op === "create" || o.op === "patch") && (o.fields.source != null || o.fields.lost_reason != null));
    const [sources, reasons] = needNames ? await Promise.all([coatexGetWithCookie(andonBase, "/api/project-sources", andonCookie).then(named).catch(() => new Map()), coatexGetWithCookie(andonBase, "/api/project-lost-reasons", andonCookie).then(named).catch(() => new Map())]) : [new Map<string, string>(), new Map<string, string>()];
    const body = (f: z.infer<typeof AndonFields>) => {
      const { source, lost_reason, ...rest } = f;
      const out: Record<string, unknown> = { ...rest };
      if (source !== undefined) out.source_id = source ? (sources.get(source) ?? null) : null;
      if (lost_reason !== undefined && (lost_reason == null || reasons.has(lost_reason))) out.lost_reason_id = lost_reason ? reasons.get(lost_reason) : null;
      // 名前で見つからないものは送らない（あちらのマスターを勝手に増やさない）
      if (source && !sources.has(source)) delete out.source_id;
      return out;
    };
    let existing: Record<string, unknown>[] | null = null;
    const results: { op: string; key: string; ok: boolean; id?: string; error?: string }[] = [];
    for (const o of b.ops) {
      try {
        if (o.op === "create") {
          // 同じ案件を二重に作らない（別の端末が少し前に作っていたらそれを使う）
          existing ??= await getProjects();
          const dup = existing.find((x) => x.name === o.fields.name && (x.customer_name ?? null) === (o.fields.customer_name ?? null) && Date.now() - new Date(String(x.created_at)).getTime() < 15 * 60_000);
          if (dup) {
            results.push({ op: o.op, key: o.nosId, ok: true, id: String(dup.id) });
            continue;
          }
          const { status, won_at, contract_amount, lost_at, lost_reason_detail, ...basic } = body(o.fields);
          const created = (await coatexSend(andonBase, "/api/projects", "POST", andonCookie, basic)) as Record<string, unknown>;
          const id = String(created?.id ?? "");
          if (!id) throw new HttpError(502, "作った案件のIDが返ってきませんでした");
          const extra = Object.fromEntries(Object.entries({ status, won_at, contract_amount, lost_at, lost_reason_detail }).filter(([, v]) => v !== undefined && v !== null && v !== "進行中"));
          if (Object.keys(extra).length) await coatexSend(andonBase, `/api/projects/${id}`, "PATCH", andonCookie, extra);
          results.push({ op: o.op, key: o.nosId, ok: true, id });
        } else if (o.op === "patch") {
          const f = body(o.fields);
          if (Object.keys(f).length) await coatexSend(andonBase, `/api/projects/${o.id}`, "PATCH", andonCookie, f);
          results.push({ op: o.op, key: o.id, ok: true, id: o.id });
        } else if (o.op === "proc") {
          const { op: _o, id, processId, ...rest } = o;
          await coatexSend(andonBase, `/api/projects/${id}/processes/${processId}`, "PATCH", andonCookie, rest);
          results.push({ op: o.op, key: processId, ok: true, id });
        } else {
          await coatexSend(andonBase, `/api/projects/${o.id}`, "DELETE", andonCookie);
          results.push({ op: o.op, key: o.id, ok: true, id: o.id });
        }
      } catch (e) {
        results.push({ op: o.op, key: o.op === "create" ? o.nosId : o.op === "proc" ? o.processId : o.id, ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return Response.json({ results, projects: await getProjects(), fetchedAt: new Date().toISOString() }, noStore);
  } catch (e) {
    return httpError(e);
  }
}
