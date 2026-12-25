/**
 * 会社のロゴ・代表印・原価の標準値（最初に1回だけ設定へ入れるもの）を返す。
 * 代表印などはリポジトリ（公開）に入れず、本番デプロイにだけ含めた private-assets/company-seed.json に置く。
 * 受け取れるのは管理者だけ（設定へ入れたあとは、会社情報として発注書などに使う）。
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { cloudEnabled, OWNER_STORE } from "@/lib/server/db";
import { httpError, requireMember } from "@/lib/server/auth";
import { can } from "@/lib/domain/permissions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!cloudEnabled()) return NextResponse.json({});
    const m = await requireMember();
    if (!can(m.role, "settings.edit")) return NextResponse.json({});
    // 西山建材工業のロゴ・代表印は、ほかの会社には渡さない
    if (m.store_id !== OWNER_STORE) return NextResponse.json({});
    const raw = await readFile(path.join(process.cwd(), "private-assets", "company-seed.json"), "utf8").catch(() => null);
    if (!raw) return NextResponse.json({});
    const j = JSON.parse(raw) as { kind?: string; version?: number; logoDataUrl?: string; repSealDataUrl?: string; costDefaults?: Record<string, number>; siteManager?: string };
    if (j.kind !== "nishiyama-os/company-seed") return NextResponse.json({});
    const img = (v?: string) => (typeof v === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(v) ? v : undefined);
    return NextResponse.json(
      { version: j.version ?? 1, logoDataUrl: img(j.logoDataUrl), repSealDataUrl: img(j.repSealDataUrl), costDefaults: j.costDefaults, siteManager: typeof j.siteManager === "string" ? j.siteManager.slice(0, 40) : undefined },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return httpError(e);
  }
}
