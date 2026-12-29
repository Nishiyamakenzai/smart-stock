/**
 * 協力業者の単価表（最初に登録するもの）を返す。
 * 実在の業者名・単価はリポジトリ（公開）に入れず、本番の環境変数 NOS_VENDOR_SEED_V2（無ければ NOS_VENDOR_SEED。gzip+base64 のJSON）に置く。
 * 業者の単価は発注書を見られる人、塗料の仕入価格（AP ONLINE）は原価を見られる人だけが受け取れる。
 */
import { gunzipSync } from "node:zlib";
import { NextResponse } from "next/server";
import { cloudEnabled, OWNER_STORE } from "@/lib/server/db";
import { httpError, requireStaff } from "@/lib/server/auth";
import { can } from "@/lib/domain/permissions";
import { withOverrides } from "@/lib/domain/paint-overrides";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const raw = process.env.NOS_VENDOR_SEED_V4 || process.env.NOS_VENDOR_SEED_V3 || process.env.NOS_VENDOR_SEED_V2 || process.env.NOS_VENDOR_SEED;
    if (!raw || !cloudEnabled()) return NextResponse.json({ vendors: [] });
    const m = await requireStaff();
    const orders = can(m.role, "order.view");
    const costs = can(m.role, "estimate.viewProfit");
    if (!orders && !costs) return NextResponse.json({ vendors: [] });
    // 西山建材工業の協力業者・仕入価格は、ほかの会社には渡さない
    if (m.store_id !== OWNER_STORE) return NextResponse.json({ vendors: [] });
    const j = JSON.parse(gunzipSync(Buffer.from(raw, "base64")).toString("utf8")) as { kind?: string; version?: number; vendors?: unknown[]; changes?: unknown[]; paintCosts?: { fetchedAt?: string; rows?: unknown[] }; costDefaults?: unknown };
    if (j.kind !== "nishiyama-os/vendors" || !Array.isArray(j.vendors)) return NextResponse.json({ vendors: [] });
    // 塗料の仕入価格（AP ONLINE）は原価を見られる人だけ。社長から聞いた仕入値（NOS_PAINT_COST_OVERRIDES）で上書きする
    const paintCosts = costs ? withOverrides(j.paintCosts) : undefined;
    return NextResponse.json({ vendors: orders ? j.vendors : [], version: j.version ?? 1, changes: orders ? j.changes : undefined, paintCosts, costDefaults: costs ? j.costDefaults : undefined }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return httpError(e);
  }
}

