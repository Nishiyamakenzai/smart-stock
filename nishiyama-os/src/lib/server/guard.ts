import "server-only";
import { cloudEnabled } from "./db";
import { httpError, requireMember } from "./auth";

/** クラウド運用時は、ログインした社員だけがAIを使える（APIキーの不正利用を防ぐ） */
export async function aiGuard(): Promise<Response | null> {
  if (!cloudEnabled()) return null;
  try {
    await requireMember();
    return null;
  } catch (e) {
    return httpError(e);
  }
}
