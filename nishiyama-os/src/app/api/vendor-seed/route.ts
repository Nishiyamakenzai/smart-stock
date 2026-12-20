/**
 * 協力業者の単価表（最初に登録するもの）を返す。
 * 実在の業者名・単価はリポジトリ（公開）に入れず、本番の環境変数 NOS_VENDOR_SEED（gzip+base64 のJSON）に置く。
 * 発注書を見られる人だけが受け取れる。
 */
import { gunzipSync } from "node:zlib";
import { NextResponse } from "next/server";
import { cloudEnabled } from "@/lib/server/db";
import { httpError, requireMember } from "@/lib/server/auth";
import { can } from "@/lib/domain/permissions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const raw = process.env.NOS_VENDOR_SEED;
    if (!raw || !cloudEnabled()) return NextResponse.json({ vendors: [] });
    const m = await requireMember();
    if (!can(m.role, "order.view")) return NextResponse.json({ vendors: [] });
    const j = JSON.parse(gunzipSync(Buffer.from(raw, "base64")).toString("utf8")) as { kind?: string; vendors?: unknown[] };
    if (j.kind !== "nishiyama-os/vendors" || !Array.isArray(j.vendors)) return NextResponse.json({ vendors: [] });
    return NextResponse.json({ vendors: j.vendors }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return httpError(e);
  }
}
