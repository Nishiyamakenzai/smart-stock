/**
 * AI画像解析：写真から劣化候補を抽出する
 * 出力は「候補」。確定は必ず担当者が画面で行う。
 */
import { aiGuard } from "@/lib/server/guard";
import { z } from "zod";
import { aiEnabled, callStructured, errorResponse } from "@/lib/ai/server";
import { DETERIORATION_TYPES, PARTS, REPAIR_MAP } from "@/lib/domain/diagnosis";

const Input = z.object({
  image: z.object({ data: z.string().max(8_000_000), mediaType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]) }),
  part: z.string().optional(),
  direction: z.string().optional(),
  caption: z.string().max(2000).optional(),
  notes: z.string().max(4000).optional(),
  building: z.object({ wallMaterial: z.string().optional(), roofMaterial: z.string().optional(), age: z.number().nullable().optional() }).optional(),
  taggedTypes: z.array(z.string()).optional(),
});

const Output = z.object({
  imageQuality: z.string().describe("画像の明るさ・ピント・距離など、判定の前提となる画質の所見"),
  candidates: z.array(
    z.object({
      type: z.enum(DETERIORATION_TYPES as [string, ...string[]]),
      part: z.enum(PARTS.map((p) => p.key) as [string, ...string[]]),
      severity: z.number().int().describe("1=異常なし 2=修繕歴あり 3=注意 4=要修繕 5=早急修繕"),
      confidence: z.number().describe("0〜1。画像から確認できる確からしさ"),
      evidence: z.string().describe("画像のどこに何が見えるか（確認根拠）"),
      uncertainty: z.string().describe("画像だけでは判断できないこと"),
      additionalChecks: z.array(z.string()).describe("現地で追加確認すべき事項"),
      location: z.string().describe("写真内の位置（例：中央の縦目地）"),
    }),
  ),
  cannotDetermine: z.array(z.string()).describe("この画像からは判断できない事項"),
});

const SYSTEM = `あなたは戸建住宅の外装劣化診断を補助する専門家です。現地調査の写真から外装の劣化「候補」を抽出します。
厳守事項：
- 画像に実際に写っているものだけを根拠にする。見えないものは推測で断定しない。
- 判断できない事項は cannotDetermine と各候補の uncertainty に正直に書く。
- 劣化が見当たらない場合は candidates を空配列にする。
- confidence は画像から確認できる確からしさ。不鮮明な場合は低くする。
- 評価(severity)の目安：1異常なし／2修繕歴あり／3注意を要する／4早急ではないが修繕を要する／5早急な修繕が必要。
- 数量・面積・金額は出力しない。
- 文章は日本語で、建築の専門用語を正しく使い簡潔に書く。
- 写真に人物や表札、車のナンバーが写っていても言及しない。`;

export async function POST(req: Request) {
  const denied = await aiGuard();
  if (denied) return denied;
  const parsed = Input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "入力が不正です" }, { status: 400 });
  const inp = parsed.data;

  if (!aiEnabled()) {
    // デモモード：画像は解析せず、担当者が付けた劣化タグから「候補の形」を示す
    const part = PARTS.find((p) => p.key === inp.part)?.key ?? "other";
    const types = (inp.taggedTypes ?? []).filter((t) => t in REPAIR_MAP);
    return Response.json({
      mode: "demo",
      imageQuality: "デモモードのため画像は解析していません",
      candidates: types.map((t) => ({
        type: t,
        part,
        severity: 3,
        confidence: 0.5,
        evidence: `【デモ】担当者が付けた劣化タグ「${t}」をもとに作成した候補です（画像解析なし）`,
        uncertainty: "デモモードでは画像を解析していないため、程度・範囲は担当者が判断してください",
        additionalChecks: ["劣化の範囲・程度を現地で確認"],
        location: "",
      })),
      cannotDetermine: ["ANTHROPIC_API_KEY を設定すると Claude による画像解析が有効になります"],
      usage: { model: "demo", inputTokens: 0, outputTokens: 0, costUsd: 0 },
    });
  }

  try {
    const context = [
      inp.part ? `部位：${PARTS.find((p) => p.key === inp.part)?.label ?? inp.part}` : "",
      inp.direction ? `方角：${inp.direction}` : "",
      inp.building?.wallMaterial ? `外壁材：${inp.building.wallMaterial}` : "",
      inp.building?.roofMaterial ? `屋根材：${inp.building.roofMaterial}` : "",
      inp.building?.age ? `築年数：${inp.building.age}年` : "",
      inp.caption ? `担当者メモ：${inp.caption}` : "",
      inp.notes ? `現地所見：${inp.notes}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const { data, usage } = await callStructured({
      system: SYSTEM,
      schema: Output,
      effort: "medium",
      content: [
        { type: "image", source: { type: "base64", media_type: inp.image.mediaType, data: inp.image.data } },
        { type: "text", text: `この写真の外装劣化候補を抽出してください。\n${context}` },
      ],
    });
    const candidates = data.candidates.map((c) => ({
      ...c,
      severity: Math.min(5, Math.max(1, Math.round(c.severity))),
      confidence: Math.min(1, Math.max(0, c.confidence)),
    }));
    return Response.json({ mode: "claude", ...data, candidates, usage });
  } catch (e) {
    return errorResponse(e);
  }
}
