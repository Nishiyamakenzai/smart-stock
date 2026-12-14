/**
 * 自然言語の見積指示 → 構造化（数量・プラン・工事範囲）
 * - まずルールベースで解析し、Claude 利用時は補完する
 * - Claude が出した数値は原文照合（validateAgainstSource）で検証し、原文にない数値は破棄する
 * - 金額・単価は扱わない（単価はマスター、計算はプログラム）
 */
import { aiGuard } from "@/lib/server/guard";
import { z } from "zod";
import { aiEnabled, callStructured, errorResponse } from "@/lib/ai/server";
import { parseInstruction, validateAgainstSource } from "@/lib/domain/nl-parser";
import { QTY_DEFS, type QtyKey } from "@/lib/domain/types";

const Input = z.object({ text: z.string().min(1).max(4000) });

const qtyKeys = Object.keys(QTY_DEFS) as [QtyKey, ...QtyKey[]];
const Output = z.object({
  quantities: z.array(z.object({ key: z.enum(qtyKeys), value: z.number(), quote: z.string().describe("根拠となった原文の抜粋") })),
  planIds: z.array(z.enum(["pl-white", "pl-bronze", "pl-silver", "pl-gold", "pl-platinum"])),
  scope: z.object({ wall: z.boolean(), roof: z.boolean(), roofCover: z.boolean(), wallCover: z.boolean(), sealing: z.boolean(), accessories: z.boolean(), waterproof: z.boolean(), scaffold: z.boolean() }),
  notes: z.array(z.string()).describe("担当者に確認すべき点・解釈に迷った点"),
});

const SYSTEM = `あなたは外装リフォーム会社の積算補助です。担当者の見積指示文から、数量・プラン・工事範囲を抽出します。
厳守事項：
- 数量は指示文に数値として明記されているものだけを抽出する。推測・換算・概算で数量を作らない。
- 金額や単価は抽出しない。
- 数量キー：${qtyKeys.map((k) => `${k}=${QTY_DEFS[k].label}(${QTY_DEFS[k].unit})`).join(" / ")}
- プラン：pl-white=ホワイト(ラジカルシリコン) / pl-bronze=ブロンズ(シリコン) / pl-silver=シルバー(フッ素) / pl-gold=ゴールド(無機) / pl-platinum=プラチナ(無機+光触媒)
- 曖昧な点は notes に書く。`;

export async function POST(req: Request) {
  const denied = await aiGuard();
  if (denied) return denied;
  const parsed = Input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "入力が不正です" }, { status: 400 });
  const { text } = parsed.data;
  const rule = parseInstruction(text);
  if (!aiEnabled()) return Response.json({ mode: "demo", parsed: rule, rejected: [], usage: { model: "rule", inputTokens: 0, outputTokens: 0, costUsd: 0 } });

  try {
    const { data, usage } = await callStructured({ system: SYSTEM, schema: Output, effort: "low", maxTokens: 4000, content: [{ type: "text", text }] });
    const aiQty = Object.fromEntries(data.quantities.map((q) => [q.key, q.value])) as Partial<Record<QtyKey, number>>;
    const { accepted, rejected } = validateAgainstSource(text, aiQty);
    // ルールベースの結果を優先し、AIは不足分のみ補完
    const quantities = { ...accepted, ...rule.quantities };
    const evidence = { ...Object.fromEntries(data.quantities.filter((q) => q.key in accepted).map((q) => [q.key, q.quote])), ...rule.evidence };
    const missing = rule.missing.filter((k) => quantities[k] === undefined);
    const planIds = rule.planIds.length ? rule.planIds : data.planIds;
    const notes = [...rule.notes, ...data.notes, ...rejected.map((r) => `AIが抽出した ${QTY_DEFS[r.key].label}=${r.value} は原文に根拠がないため破棄しました`)];
    return Response.json({ mode: "claude", parsed: { ...rule, quantities, evidence, missing, planIds, scope: { ...data.scope, ...rule.scope }, notes }, rejected, usage });
  } catch (e) {
    // AIが失敗してもルールベースの結果で継続できる
    const r = errorResponse(e);
    const err = (await r.json()) as { error: string };
    return Response.json({ mode: "demo", parsed: { ...rule, notes: [...rule.notes, `AI解析に失敗したためルール解析の結果を表示しています（${err.error}）`] }, rejected: [], usage: { model: "rule", inputTokens: 0, outputTokens: 0, costUsd: 0 } });
  }
}
