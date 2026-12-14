/**
 * 診断報告書の文章下書き
 * - 建物概要・調査概要などの事実項目はテンプレートで作成（AIに書かせない）
 * - 所見の文章化のみ Claude が担当。入力データにない事実は書かない
 */
import { aiGuard } from "@/lib/server/guard";
import { z } from "zod";
import { aiEnabled, callStructured, errorResponse } from "@/lib/ai/server";
import { buildReportSections, type ReportInput } from "@/lib/domain/report-builder";

const AI_KEYS = ["overall", "wall", "roof", "sealing", "accessories", "waterproof", "repairMethods", "proposal", "conclusion"] as const;

const Output = z.object({
  sections: z.array(z.object({ key: z.enum(AI_KEYS), body: z.string() })),
  cautions: z.array(z.string()).describe("担当者が確認すべき点（データ不足・矛盾など）"),
});

const SYSTEM = `あなたは外装リフォーム会社の建物診断士です。現地調査データから「外装劣化診断報告書」の各章の文章を作成します。
読み手は一般のお客様です。専門的で正確でありながら、わかりやすく丁寧な「です・ます」調で書いてください。
厳守事項：
- 入力データ（調査記録・担当者が確定した所見・テンプレート案）に書かれている事実だけを使う。記載のない劣化・数値・部位を作らない。
- 不安をあおる表現や断定的な将来予測（「必ず雨漏りします」等）は使わない。
- 金額・数量・工期・保証年数は書かない。
- 評価は1異常なし／2修繕歴あり／3注意／4要修繕／5早急修繕 の区分に従う。
- 各章は300字程度まで。箇条書きは「・」を使う。
- データが不足して書けない章は、その旨を簡潔に書き、cautions に追記する。`;

export async function POST(req: Request) {
  const denied = await aiGuard();
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { input?: ReportInput } | null;
  if (!body?.input?.survey) return Response.json({ error: "入力が不正です" }, { status: 400 });
  const input = body.input;
  const template = buildReportSections(input);
  if (!aiEnabled()) return Response.json({ mode: "demo", sections: template, cautions: [], usage: { model: "template", inputTokens: 0, outputTokens: 0, costUsd: 0 } });

  try {
    const facts = {
      建物: input.property,
      調査: { 調査日: input.survey.surveyDate, 天候: input.survey.weather, 総合メモ: input.survey.overallNote, 部位別: input.survey.parts },
      確定所見: input.findings.map((f) => ({ 部位: f.part, 種別: f.type, 評価: f.severity, 根拠: f.evidence, 位置: f.location })),
      写真解説: input.media.map((m) => ({ 部位: m.part, 方角: m.direction, 劣化: m.deteriorationTypes, 解説: m.caption })),
      テンプレート案: Object.fromEntries(template.filter((s) => (AI_KEYS as readonly string[]).includes(s.key)).map((s) => [s.key, s.body])),
    };
    const { data, usage } = await callStructured({
      system: SYSTEM,
      schema: Output,
      effort: "medium",
      content: [{ type: "text", text: `次の調査データをもとに、各章（${AI_KEYS.join(", ")}）の本文を作成してください。\n\n${JSON.stringify(facts, null, 1)}` }],
    });
    const byKey = new Map(data.sections.map((s) => [s.key, s.body]));
    const sections = template.map((s) => (byKey.has(s.key as (typeof AI_KEYS)[number]) ? { ...s, body: byKey.get(s.key as (typeof AI_KEYS)[number])! } : s));
    return Response.json({ mode: "claude", sections, cautions: data.cautions, usage });
  } catch (e) {
    return errorResponse(e);
  }
}
