import "server-only";
/**
 * Claude API 呼び出し（サーバー専用）
 * - APIキーはサーバー環境変数のみで保持し、ブラウザには一切渡さない
 * - ANTHROPIC_API_KEY 未設定時は "demo" モード（ルールベース）で動作
 * - 金額計算は一切AIに任せない（ここでは抽出・文章化・画像所見のみ）
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

export const AI_MODEL = process.env.AI_MODEL || "claude-opus-5-5";

// USD / 100万トークン（料金表に合わせて更新）
const PRICING: Record<string, { in: number; out: number }> = {
  "claude-opus-5-5": { in: 4, out: 20 },
  "claude-sonnet-5-5": { in: 2, out: 10 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
};

export function aiEnabled(): boolean {
  return !!process.env.ANTHROPIC_API_KEY;
}

let client: Anthropic | null = null;
function getClient() {
  client ??= new Anthropic();
  return client;
}

export interface Usage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

function usageOf(model: string, u: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }): Usage {
  const p = PRICING[model] ?? PRICING["claude-opus-5-5"];
  const input = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  const costUsd = (u.input_tokens * p.in + (u.cache_creation_input_tokens ?? 0) * p.in * 1.25 + (u.cache_read_input_tokens ?? 0) * p.in * 0.1 + u.output_tokens * p.out) / 1_000_000;
  return { model, inputTokens: input, outputTokens: u.output_tokens, costUsd: Math.round(costUsd * 10000) / 10000 };
}

export class AiRefusalError extends Error {}

/**
 * 構造化出力で Claude を呼び出す。
 * 安全分類で拒否された場合はサーバー側フォールバック（"default"）で別モデルに切り替える。
 */
export async function callStructured<T extends z.ZodType>(opts: {
  system: string;
  content: Anthropic.Beta.BetaContentBlockParam[];
  schema: T;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
}): Promise<{ data: z.infer<T>; usage: Usage }> {
  const res = await getClient().beta.messages.parse({
    model: AI_MODEL,
    max_tokens: opts.maxTokens ?? 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
    output_config: { effort: opts.effort ?? "medium", format: betaZodOutputFormat(opts.schema) },
    messages: [{ role: "user", content: opts.content }],
  });
  if (res.stop_reason === "refusal") throw new AiRefusalError("AIが応答を控えました。内容を確認して再試行してください。");
  if (res.stop_reason === "max_tokens") throw new Error("AIの出力が上限に達しました。対象を絞って再試行してください。");
  if (!res.parsed_output) throw new Error("AIの出力を解析できませんでした");
  return { data: res.parsed_output as z.infer<T>, usage: usageOf(res.model ?? AI_MODEL, res.usage) };
}

export function errorResponse(e: unknown) {
  if (e instanceof AiRefusalError) return Response.json({ error: e.message }, { status: 422 });
  if (e instanceof Anthropic.RateLimitError) return Response.json({ error: "AIの利用が混み合っています。少し時間をおいて再試行してください。" }, { status: 429 });
  if (e instanceof Anthropic.AuthenticationError) return Response.json({ error: "AIのAPIキーが無効です（管理者に連絡してください）" }, { status: 500 });
  if (e instanceof Anthropic.APIError) return Response.json({ error: `AI APIエラー (${e.status})` }, { status: 502 });
  return Response.json({ error: e instanceof Error ? e.message : "不明なエラー" }, { status: 500 });
}

/**
 * ソラ（エージェント）の1手：会話と道具の定義を渡し、AIの返事（文章・道具の呼び出し）をそのまま返す。
 * 道具はブラウザで実行され、その結果を次の呼び出しで送ってくる。
 */
export async function callAgentStep(opts: {
  system: string;
  context: string;
  tools: { name: string; description: string; input_schema: Record<string, unknown> }[];
  messages: Anthropic.Beta.BetaMessageParam[];
}): Promise<{ content: Anthropic.Beta.BetaContentBlock[]; stopReason: string | null; usage: Usage }> {
  const res = await getClient().beta.messages.create({
    model: AI_MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    // 決まった部分（道具・説明）は使い回して速く・安くする。その時々の状況は後ろに付ける
    system: [
      { type: "text", text: opts.system, cache_control: { type: "ephemeral" } },
      { type: "text", text: opts.context },
    ],
    tools: opts.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema as Anthropic.Beta.BetaTool.InputSchema })),
    output_config: { effort: "low" },
    messages: opts.messages,
  });
  return { content: res.content, stopReason: res.stop_reason, usage: usageOf(res.model ?? AI_MODEL, res.usage) };
}
