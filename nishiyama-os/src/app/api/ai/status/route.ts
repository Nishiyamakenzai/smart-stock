import { AI_MODEL, aiEnabled } from "@/lib/ai/server";

export async function GET() {
  return Response.json({ mode: aiEnabled() ? "claude" : "demo", model: aiEnabled() ? AI_MODEL : null, env: process.env.APP_ENV ?? "development" });
}
