/** 管理者が「Microsoftでサインイン」を押したとき — Microsoft の許可画面へ移動する（PKCE + state） */
import { createHash, randomBytes } from "node:crypto";
import { cloudEnabled } from "@/lib/server/db";
import { httpError, requireMember, HttpError } from "@/lib/server/auth";
import { callbackUrl, LOGIN, msApp, SCOPES } from "@/lib/server/msgraph";
import { can } from "@/lib/domain/permissions";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const m = cloudEnabled() ? await requireMember() : null;
    if (m && !can(m.role, "settings.edit")) throw new HttpError(403, "OneDriveの設定は管理者だけができます");
    const app = await msApp(m?.store_id ?? null);
    if (!app) throw new HttpError(409, "先にアプリの登録情報を入れてください");
    const state = randomBytes(24).toString("base64url");
    const verifier = randomBytes(48).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const u = new URL(`${LOGIN}/${encodeURIComponent(app.tenant)}/oauth2/v2.0/authorize`);
    u.search = new URLSearchParams({
      client_id: app.clientId,
      response_type: "code",
      redirect_uri: callbackUrl(req),
      response_mode: "query",
      scope: SCOPES,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    }).toString();
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    return new Response(null, {
      status: 302,
      headers: { location: u.toString(), "set-cookie": `nos_ms_oauth=${state}.${verifier}; Path=/api/onedrive; HttpOnly; SameSite=Lax; Max-Age=600${secure}`, "cache-control": "no-store" },
    });
  } catch (e) {
    return httpError(e);
  }
}
