/**
 * ソラ（話しかけ入力）→ 操作の提案
 * - APIキー未設定時はルールベース解析
 * - AIの提案に含まれる案件IDは、送られてきた案件一覧に存在するものだけ採用する
 * - ここではデータを変更しない。実行するかどうかは画面で人が決める
 */
import { aiGuard } from "@/lib/server/guard";
import { z } from "zod";
import { aiEnabled, callStructured, errorResponse } from "@/lib/ai/server";
import { parseAssistant, type AssistantAction, type AssistantContext } from "@/lib/domain/assistant";
import { CASE_STATUSES, CONTACT_CHANNELS, INQUIRY_SOURCES } from "@/lib/domain/types";

const Input = z.object({
  text: z.string().min(1).max(2000),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cases: z.array(z.object({ id: z.string(), customerId: z.string(), title: z.string(), status: z.enum(CASE_STATUSES as [string, ...string[]]) })).max(2000),
  customers: z.array(z.object({ id: z.string(), name: z.string() })).max(2000),
  currentCaseId: z.string().max(100).optional(),
});

const Action = z.object({
  kind: z.enum(["createInquiry", "setStatus", "logContact", "setNextAction", "setHeat", "navigate"]),
  caseId: z.string().optional().describe("対象案件のID（一覧にあるものだけ）"),
  customerName: z.string().optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  source: z.enum(INQUIRY_SOURCES as [string, ...string[]]).optional(),
  title: z.string().optional(),
  status: z.enum(CASE_STATUSES as [string, ...string[]]).optional(),
  lostReason: z.string().optional(),
  channel: z.enum(CONTACT_CHANNELS as [string, ...string[]]).optional(),
  note: z.string().optional(),
  reaction: z.enum(["前向き", "検討中", "保留", "断り"]).optional(),
  date: z.string().optional().describe("YYYY-MM-DD（次回予定日）"),
  text: z.string().optional().describe("次回アクションの内容"),
  heat: z.enum(["A", "B", "C"]).optional(),
  target: z.enum(["case", "survey", "report", "estimates", "contract", "dashboard", "follow"]).optional(),
});
const Output = z.object({ actions: z.array(Action), answer: z.string().optional(), notes: z.array(z.string()) });

const SYSTEM = `あなたは外装リフォーム会社（塗装・屋根・防水）の業務アシスタント「ソラ」です。
社員が話しかけた内容を、業務システムへの「操作の提案」に変換します。提案は人が確認してから実行されます。
ルール：
- 案件IDは与えられた案件一覧にあるものだけを使う。誰のことか特定できない場合は actions を空にし、notes で聞き返す。
- 日付は今日を基準に YYYY-MM-DD に変換する。
- 金額・単価・診断結果を推測で作らない。
- 新規の問合せなら createInquiry（customerName 必須）。
- 連絡した報告は logContact（channel・note・reaction、次回予定があれば date と text）。
- ステータスの変化（見積提出・契約・失注など）は setStatus。
- 「〇〇を開いて」は navigate（caseId と target）。
- notes は短く日本語で。`;

function toActions(raw: z.infer<typeof Output>["actions"], ctx: AssistantContext): { actions: AssistantAction[]; dropped: number } {
  const ids = new Set(ctx.cases.map((c) => c.id));
  const out: AssistantAction[] = [];
  let dropped = 0;
  const nav: Record<string, (id?: string) => string> = {
    case: (id) => `/cases/${id}`,
    survey: (id) => `/cases/${id}/survey`,
    report: (id) => `/cases/${id}/report`,
    estimates: (id) => `/cases/${id}/estimates`,
    contract: (id) => `/cases/${id}/contract`,
    dashboard: () => "/dashboard",
    follow: () => "/follow",
  };
  for (const a of raw) {
    const needsCase = a.kind !== "createInquiry" && !(a.kind === "navigate" && (a.target === "dashboard" || a.target === "follow"));
    if (needsCase && (!a.caseId || !ids.has(a.caseId))) {
      dropped++;
      continue;
    }
    const id = a.caseId!;
    switch (a.kind) {
      case "createInquiry":
        if (a.customerName) out.push({ kind: "createInquiry", customerName: a.customerName, phone: a.phone, address: a.address, source: a.source as never, note: a.note, title: a.title });
        else dropped++;
        break;
      case "setStatus":
        if (a.status) out.push({ kind: "setStatus", caseId: id, status: a.status as never, lostReason: a.lostReason });
        break;
      case "logContact":
        out.push({ kind: "logContact", caseId: id, channel: (a.channel ?? "その他") as never, note: a.note ?? "", reaction: a.reaction, nextActionDate: a.date, nextAction: a.text });
        break;
      case "setNextAction":
        if (a.date) out.push({ kind: "setNextAction", caseId: id, date: a.date, text: a.text ?? "次回アクション" });
        break;
      case "setHeat":
        if (a.heat) out.push({ kind: "setHeat", caseId: id, heat: a.heat });
        break;
      case "navigate": {
        const t = a.target ?? "case";
        out.push({ kind: "navigate", href: nav[t](id), label: a.text ?? "画面を開く" });
        break;
      }
    }
  }
  return { actions: out, dropped };
}

export async function POST(req: Request) {
  const denied = await aiGuard();
  if (denied) return denied;
  const parsed = Input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "入力が不正です" }, { status: 400 });
  const ctx = parsed.data as AssistantContext & { text: string };
  const rule = parseAssistant(ctx.text, ctx);
  const demoUsage = { model: "rule", inputTokens: 0, outputTokens: 0, costUsd: 0 };
  if (!aiEnabled()) return Response.json({ mode: "demo", result: rule, usage: demoUsage });
  try {
    const list = ctx.cases
      .map((c) => `${c.id}\t${ctx.customers.find((x) => x.id === c.customerId)?.name ?? ""}\t${c.title}\t${c.status}`)
      .join("\n");
    const { data, usage } = await callStructured({
      system: SYSTEM,
      schema: Output,
      effort: "low",
      maxTokens: 4000,
      content: [{ type: "text", text: `今日：${ctx.today}\n\n案件一覧（ID / お客様 / 案件名 / ステータス）：\n${list}${ctx.currentCaseId && ctx.cases.some((c) => c.id === ctx.currentCaseId) ? `\n\nいま開いている案件ID：${ctx.currentCaseId}（「この案件」「このお客様」や名前が無いときはこの案件）` : ""}\n\n話しかけられた内容：\n${ctx.text}` }],
    });
    const { actions, dropped } = toActions(data.actions, ctx);
    const notes = [...data.notes, ...(dropped ? [`対象が特定できない提案を${dropped}件除外しました`] : [])];
    return Response.json({ mode: "claude", result: { actions, answer: data.answer, notes }, usage });
  } catch (e) {
    const r = errorResponse(e);
    const err = (await r.json()) as { error: string };
    return Response.json({ mode: "demo", result: { ...rule, notes: [...rule.notes, `AIに接続できなかったため簡易解析の結果です（${err.error}）`] }, usage: demoUsage });
  }
}
