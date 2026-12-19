/** Microsoft の許可画面から戻ってきたところ — トークンを受け取り、サーバーだけに保存する */
import { timingSafeEqual } from "node:crypto";
import { cloudEnabled } from "@/lib/server/db";
import { requireMember, HttpError } from "@/lib/server/auth";
import { callbackUrl, exchangeCode, graph, loadSecret, msApp, saveSecret, type MsSaved } from "@/lib/server/msgraph";
import { can } from "@/lib/domain/permissions";

export const dynamic = "force-dynamic";

function back(req: Request, q: Record<string, string>) {
  const u = new URL(callbackUrl(req));
  u.pathname = "/files";
  u.search = new URLSearchParams(q).toString();
  return new Response(null, { status: 302, headers: { location: u.toString(), "set-cookie": "nos_ms_oauth=; Path=/api/onedrive; HttpOnly; SameSite=Lax; Max-Age=0", "cache-control": "no-store" } });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  try {
    const m = cloudEnabled() ? await requireMember() : null;
    if (m && !can(m.role, "settings.edit")) throw new HttpError(403, "OneDriveの設定は管理者だけができます");
    const err = url.searchParams.get("error");
    if (err) {
      const d = url.searchParams.get("error_description") ?? "";
      const msg = /AADSTS65001|consent/i.test(d) ? "許可（同意）が完了しませんでした。組織の管理者として同意してください" : err === "access_denied" ? "サインインが取り消されました" : `Microsoftでエラーが発生しました（${err}）`;
      return back(req, { ms: "error", msg });
    }
    const code = url.searchParams.get("code") ?? "";
    const state = url.searchParams.get("state") ?? "";
    const cookie = (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith("nos_ms_oauth="))?.slice("nos_ms_oauth=".length) ?? "";
    const [want, verifier] = cookie.split(".");
    const ok = !!want && !!verifier && want.length === state.length && timingSafeEqual(Buffer.from(want), Buffer.from(state));
    if (!ok || !code) return back(req, { ms: "error", msg: "サインインの確認ができませんでした。もう一度やり直してください" });
    const store = m?.store_id ?? null;
    const app = await msApp(store);
    if (!app) return back(req, { ms: "error", msg: "アプリの登録情報がありません" });
    const t = await exchangeCode(app, code, verifier, callbackUrl(req));
    if (!t.refresh) return back(req, { ms: "error", msg: "更新用の許可（offline_access）を受け取れませんでした" });
    const me = await graph<{ displayName?: string; userPrincipalName?: string }>(t.access, "/me?$select=displayName,userPrincipalName").catch(() => ({}) as { displayName?: string; userPrincipalName?: string });
    const prev = await loadSecret<MsSaved>(store, "onedrive");
    const saved: MsSaved = { refresh: t.refresh, access: t.access, exp: t.exp, account: me.userPrincipalName || me.displayName, connectedAt: new Date().toISOString(), connectedBy: m?.name ?? "この端末", root: prev?.root };
    await saveSecret(store, "onedrive", saved);
    return back(req, { ms: "connected" });
  } catch (e) {
    return back(req, { ms: "error", msg: e instanceof HttpError ? e.message : "サインインの処理でエラーが発生しました" });
  }
}
