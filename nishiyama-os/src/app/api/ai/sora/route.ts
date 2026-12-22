/**
 * ソラ（AIエージェント）の中継。APIキーはサーバーだけが持つ。
 * - 道具（データの読み書き）はブラウザ側で実行する。ここではAIに会話を渡して返事を返すだけ
 * - データを変える道具は、ブラウザで人が確認してから実行される
 */
import { aiGuard } from "@/lib/server/guard";
import { z } from "zod";
import { aiEnabled, callAgentStep, errorResponse } from "@/lib/ai/server";
import { SORA_SYSTEM, SORA_TOOLS } from "@/lib/sora/agent-defs";

const Msg = z.object({ role: z.enum(["user", "assistant"]), content: z.union([z.string().max(8000), z.array(z.record(z.string(), z.unknown())).max(40)]) });
const Input = z.object({ messages: z.array(Msg).min(1).max(80), context: z.string().max(6000) });

export async function POST(req: Request) {
  const denied = await aiGuard();
  if (denied) return denied;
  if (!aiEnabled()) return Response.json({ error: "AIのキーが設定されていません", mode: "demo" }, { status: 503 });
  const raw = await req.text();
  if (raw.length > 600_000) return Response.json({ error: "会話が長すぎます。新しい会話にしてください" }, { status: 413 });
  const parsed = Input.safeParse((() => { try { return JSON.parse(raw); } catch { return null; } })());
  if (!parsed.success) return Response.json({ error: "入力が不正です" }, { status: 400 });
  try {
    const r = await callAgentStep({ system: SORA_SYSTEM, context: parsed.data.context, tools: SORA_TOOLS, messages: parsed.data.messages as never });
    return Response.json({ mode: "claude", content: r.content, stopReason: r.stopReason, usage: r.usage });
  } catch (e) {
    return errorResponse(e);
  }
}
