/**
 * 天気予報（出典：気象庁ホームページ）。山梨県の府県予報を読み、日ごとにまとめて返す。
 * 30分キャッシュ。予報が取れなくても工程表は作れる（天気を考えないだけ）。
 */
import { parseJma } from "@/lib/domain/schedule";

export const revalidate = 1800;

const OFFICE = "190000"; // 山梨県（甲府地方気象台）

export async function GET() {
  try {
    const r = await fetch(`https://www.jma.go.jp/bosai/forecast/data/forecast/${OFFICE}.json`, { next: { revalidate: 1800 }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) return Response.json({ days: [], error: `予報を取得できませんでした（${r.status}）` });
    const json = await r.json();
    const report = (Array.isArray(json) ? json[0]?.reportDatetime : undefined) as string | undefined;
    return Response.json({ days: parseJma(json), report, source: "気象庁ホームページ（甲府地方気象台・東部・富士五湖）" });
  } catch {
    return Response.json({ days: [], error: "予報を取得できませんでした" });
  }
}
