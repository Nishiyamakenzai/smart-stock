/**
 * COATEX からデータを読む（経営管理の「COATEXから写す」用）
 * COATEX の ID・パスワードでログインし、/api/data を読んで返すだけ。COATEX には何も書き込まない。
 * パスワードは保存しない（この1回の読み込みにだけ使う）。経営管理を見られる人（社長・管理者）だけが使える。
 */
import { z } from "zod";
import { cloudEnabled } from "@/lib/server/db";
import { assertSameOrigin, HttpError, httpError, requireMember } from "@/lib/server/auth";
import { can } from "@/lib/domain/permissions";

export const dynamic = "force-dynamic";

const Body = z.object({ url: z.string().trim().min(4).max(300), id: z.string().min(1).max(200), pw: z.string().min(1).max(500) });

function baseUrl(raw: string): URL {
  let s = raw.trim();
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new HttpError(400, "COATEXのアドレスが正しくありません");
  }
  const h = u.hostname.toLowerCase();
  const local = h === "localhost" || h === "127.0.0.1";
  // 社内ネットワーク等へ向けた不正な使い方を防ぐ（公開されているHTTPSのサイトだけ）
  if (cloudEnabled()) {
    if (u.protocol !== "https:" || local || /^[\d.]+$/.test(h) || h.includes(":") || !h.includes(".") || /\.(local|internal|lan)$/.test(h)) throw new HttpError(400, "COATEXのアドレス（https://〜）を入れてください");
  } else if (u.protocol !== "https:" && !local) throw new HttpError(400, "COATEXのアドレス（https://〜）を入れてください");
  return new URL(u.origin);
}

async function call(url: URL, init: RequestInit) {
  try {
    return await fetch(url, { ...init, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(15000) });
  } catch {
    throw new HttpError(502, "COATEXにつながりませんでした。アドレスを確かめてください");
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    if (cloudEnabled()) {
      const m = await requireMember();
      if (!can(m.role, "mq.view")) throw new HttpError(403, "経営管理は社長・管理者のみ使えます");
    }
    const p = Body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "アドレス・ID・パスワードを入れてください" }, { status: 400 });
    const base = baseUrl(p.data.url);

    const login = await call(new URL("/api/auth/login", base), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.data.id, pw: p.data.pw }) });
    if (login.status === 401 || login.status === 404) throw new HttpError(400, "COATEXのIDまたはパスワードが違います");
    if (!login.ok) throw new HttpError(502, `COATEXにログインできませんでした（${login.status}）。アドレスを確かめてください`);
    const token = (login.headers.getSetCookie?.() ?? [login.headers.get("set-cookie") ?? ""]).map((c) => c.match(/(?:^|\s)mq-token=([^;]+)/)?.[1]).find(Boolean);
    if (!token) throw new HttpError(502, "COATEXのログインの返事が想定と違いました。アドレスがCOATEXか確かめてください");

    const res = await call(new URL("/api/data", base), { headers: { cookie: `mq-token=${token}` } });
    if (!res.ok) throw new HttpError(502, `COATEXのデータを読めませんでした（${res.status}）`);
    const text = await res.text();
    if (text.length > 10_000_000) throw new HttpError(502, "COATEXのデータが大きすぎます");
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new HttpError(502, "COATEXのデータとして読めませんでした。アドレスがCOATEXか確かめてください");
    }
    return Response.json({ data }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return httpError(e);
  }
}
