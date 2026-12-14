/**
 * 追客メッセージ（LINE・メール用）の下書き
 * - APIキー未設定時はテンプレート文
 * - 金額・値引き・工期の約束はAIに書かせない
 */
import { aiGuard } from "@/lib/server/guard";
import { z } from "zod";
import { aiEnabled, callStructured, errorResponse } from "@/lib/ai/server";
import { followMessageTemplate, type FollowPurpose } from "@/lib/domain/sales";

const Input = z.object({
  purpose: z.enum(["お礼", "見積フォロー", "日程調整", "季節のご案内", "契約後のご挨拶"]),
  customerName: z.string().max(100),
  staffName: z.string().max(50),
  brandName: z.string().max(100),
  caseTitle: z.string().max(200).optional(),
  status: z.string().max(20).optional(),
  history: z.array(z.string().max(300)).max(10).default([]),
  candidateDates: z.array(z.string().max(40)).max(5).optional(),
  extra: z.string().max(500).optional(),
});
const Output = z.object({ message: z.string(), points: z.array(z.string()).describe("この文面で気をつけた点（担当者向け）") });

const SYSTEM = `あなたは山梨県・富士北麓エリアの外装リフォーム会社の営業担当として、お客様へのLINEメッセージの下書きを書きます。
- 丁寧だが堅すぎない、温かい文面。1通200〜300字程度。絵文字は使わない。
- 押し売り・不安をあおる表現・断定的な劣化の表現は使わない。
- 金額・値引き・工期・保証内容を新たに約束しない（必要なら「改めてご説明します」とする）。
- 連絡履歴を踏まえて、前回の話の続きになるようにする。
- 最後に会社名（屋号）と担当者名を入れる。`;

export async function POST(req: Request) {
  const denied = await aiGuard();
  if (denied) return denied;
  const parsed = Input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "入力が不正です" }, { status: 400 });
  const p = parsed.data;
  const template = followMessageTemplate({ purpose: p.purpose as FollowPurpose, customerName: p.customerName, staffName: p.staffName, brandName: p.brandName, caseTitle: p.caseTitle, candidateDates: p.candidateDates });
  const demoUsage = { model: "template", inputTokens: 0, outputTokens: 0, costUsd: 0 };
  if (!aiEnabled()) return Response.json({ mode: "demo", message: template, points: ["テンプレート文です（AI未接続）。お客様に合わせて一言加えてください。"], usage: demoUsage });
  try {
    const { data, usage } = await callStructured({
      system: SYSTEM,
      schema: Output,
      effort: "low",
      maxTokens: 3000,
      content: [
        {
          type: "text",
          text: `目的：${p.purpose}\nお客様：${p.customerName}様\n案件：${p.caseTitle ?? ""}（${p.status ?? ""}）\n担当：${p.staffName}\n屋号：${p.brandName}\n${p.candidateDates?.length ? `候補日：${p.candidateDates.join("、")}\n` : ""}連絡履歴（新しい順）：\n${p.history.map((h) => `- ${h}`).join("\n") || "なし"}\n${p.extra ? `補足：${p.extra}` : ""}`,
        },
      ],
    });
    return Response.json({ mode: "claude", ...data, usage });
  } catch (e) {
    const r = errorResponse(e);
    const err = (await r.json()) as { error: string };
    return Response.json({ mode: "demo", message: template, points: [`AIに接続できなかったためテンプレート文です（${err.error}）`], usage: demoUsage });
  }
}
