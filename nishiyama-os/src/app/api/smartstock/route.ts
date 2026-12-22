/**
 * スマートストック（在庫）を読むだけの連携。スマートストックには何も書き込まない。
 *
 * - connect   : COATEX と同じ ID・パスワードでログイン（管理者のみ）。パスワードは保存せず、
 *               ログインで受け取った期限つきの合言葉（トークン、約30日）だけをサーバーに保存する。
 *               端末だけで使うモード（クラウドなし）では、トークンを端末に返して端末が持つ。
 * - fetch     : 保存したトークンで在庫を読む（ログインしている人なら誰でも）
 * - status    : つながっているか・期限
 * - disconnect: トークンを消す（管理者のみ）
 */
import { z } from "zod";
import { cloudEnabled, getSecret, setSecret } from "@/lib/server/db";
import { assertSameOrigin, HttpError, httpError, requireMember } from "@/lib/server/auth";
import { coatexBase, coatexGetJson, coatexLogin, tokenExpiry } from "@/lib/server/coatex-client";
import { can } from "@/lib/domain/permissions";

export const dynamic = "force-dynamic";

const KEY = "smartstock";
interface Saved {
  url: string;
  token: string;
  expiresAt?: string;
  connectedAt: string;
  connectedBy: string;
}

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("connect"), url: z.string().trim().min(4).max(300), id: z.string().min(1).max(200), pw: z.string().min(1).max(500) }),
  z.object({ action: z.literal("fetch"), url: z.string().max(300).optional(), token: z.string().max(4000).optional() }),
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("disconnect") }),
]);

function clean(raw: unknown) {
  const d = (raw ?? {}) as { items?: unknown; transactions?: unknown };
  if (!Array.isArray(d.items)) throw new HttpError(502, "スマートストックの在庫データとして読めませんでした。アドレスを確かめてください");
  return { items: d.items, transactions: Array.isArray(d.transactions) ? d.transactions.slice(0, 300) : [] };
}

/**
 * 塗料カタログ（塗料名 → 区分・写真）と区分の並び。スマートストックの在庫画面と同じ分け方にするため。
 * 読めなければ無し（古いスマートストックには無い）。写真は大きすぎるものは省く。
 */
async function catalog(base: URL, token: string) {
  const [p, c] = await Promise.all([coatexGetJson(base, "/api/paint-products", token).catch(() => null), coatexGetJson(base, "/api/paint-categories", token).catch(() => null)]);
  const raw = (p as { products?: unknown } | null)?.products;
  if (!Array.isArray(raw)) return undefined;
  const img = (x: unknown) => {
    if (typeof x !== "string" || !x) return undefined;
    if (x.startsWith("data:image/")) return x.length <= 120_000 ? x : undefined;
    try {
      const u = new URL(x, base);
      return u.protocol === "https:" ? u.toString() : undefined;
    } catch {
      return undefined;
    }
  };
  const products = raw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as { name?: unknown }).name === "string")
    .slice(0, 500)
    .map((x) => ({ name: String(x.name).slice(0, 200), category: typeof x.category === "string" ? x.category.slice(0, 100) : undefined, image: img(x.image) }));
  const cr = (c as { categories?: unknown } | null)?.categories;
  const categories = Array.isArray(cr) ? cr.map((x) => (typeof x === "string" ? x : typeof (x as { name?: unknown })?.name === "string" ? String((x as { name: string }).name) : "")).filter(Boolean).slice(0, 50) : [];
  return { products, categories };
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const p = Body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "入力が足りません" }, { status: 400 });
    const b = p.data;
    const cloud = cloudEnabled();
    const m = cloud ? await requireMember() : null;
    const admin = !m || can(m.role, "masters.edit") || can(m.role, "settings.edit");

    if (b.action === "connect") {
      if (!admin) throw new HttpError(403, "連携の設定は管理者のみできます");
      const base = coatexBase(b.url);
      const token = await coatexLogin(base, b.id, b.pw);
      const data = { ...clean(await coatexGetJson(base, "/api/inventory", token)), catalog: await catalog(base, token) };
      const saved: Saved = { url: base.origin, token, expiresAt: tokenExpiry(token), connectedAt: new Date().toISOString(), connectedBy: m?.name ?? "この端末" };
      if (m) await setSecret(m.store_id, KEY, saved);
      return Response.json({ data, status: { connected: true, url: saved.url, expiresAt: saved.expiresAt, connectedAt: saved.connectedAt, connectedBy: saved.connectedBy }, token: m ? undefined : token }, { headers: { "cache-control": "no-store" } });
    }

    if (b.action === "disconnect") {
      if (!admin) throw new HttpError(403, "連携の設定は管理者のみできます");
      if (m) await setSecret(m.store_id, KEY, null);
      return Response.json({ ok: true });
    }

    const saved: Saved | null = m ? await getSecret<Saved>(m.store_id, KEY) : b.action === "fetch" && b.url && b.token ? { url: b.url, token: b.token, connectedAt: "", connectedBy: "この端末", expiresAt: tokenExpiry(b.token) } : null;
    if (b.action === "status") return Response.json({ status: saved ? { connected: true, url: saved.url, expiresAt: saved.expiresAt, connectedAt: saved.connectedAt, connectedBy: saved.connectedBy } : { connected: false } });
    if (!saved) throw new HttpError(409, "スマートストックとまだつながっていません（管理者が「在庫」画面でつなぎます）");
    const sb = coatexBase(saved.url);
    const [inv, cat] = await Promise.all([coatexGetJson(sb, "/api/inventory", saved.token), catalog(sb, saved.token)]);
    const data = { ...clean(inv), catalog: cat };
    return Response.json({ data, fetchedAt: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return httpError(e);
  }
}
