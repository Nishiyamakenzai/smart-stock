/**
 * 販促のエリア部数・単価とチラシ業者（最初に設定へ入れるもの）を返す。
 * 実在の業者名・単価はリポジトリ（公開）に入れず、本番デプロイにだけ含めた private-assets/promo-rates.json に置く。
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { cloudEnabled, OWNER_STORE } from "@/lib/server/db";
import { httpError, requireStaff } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!cloudEnabled()) return NextResponse.json({});
    const m = await requireStaff();
    if (m.store_id !== OWNER_STORE) return NextResponse.json({});
    const raw = await readFile(path.join(process.cwd(), "private-assets", "promo-rates.json"), "utf8").catch(() => null);
    if (!raw) return NextResponse.json({});
    const j = JSON.parse(raw) as { kind?: string; version?: number; vendor?: string; printPerSheet?: number; foldPerSheet?: number; areas?: unknown[] };
    if (j.kind !== "nishiyama-os/promo-rates" || !Array.isArray(j.areas)) return NextResponse.json({});
    const n = (v: unknown) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : 0);
    const areas = j.areas
      .map((a) => a as Record<string, unknown>)
      .filter((a) => typeof a.area === "string" && a.area.trim())
      .map((a) => ({ area: String(a.area).trim(), insertQty: n(a.insertQty), insertUnit: n(a.insertUnit), postingQty: n(a.postingQty), postingUnit: n(a.postingUnit) }));
    return NextResponse.json(
      { rates: { version: j.version ?? 1, vendor: typeof j.vendor === "string" ? j.vendor.slice(0, 40) : undefined, printPerSheet: n(j.printPerSheet), foldPerSheet: n(j.foldPerSheet), areas } },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return httpError(e);
  }
}
