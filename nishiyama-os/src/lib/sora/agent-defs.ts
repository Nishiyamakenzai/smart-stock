/**
 * ソラ（AIエージェント）の道具の定義。サーバー（Claudeに渡す）とブラウザ（実行する）の両方で使う。
 * - 道具はすべてブラウザで動く（データは端末の中にあるため）。サーバーはAIとの中継だけ。
 * - 金額・単価・数量・診断・見積や発注の承認を決める道具は、わざと作らない。
 */
import { CASE_STATUSES, CONTACT_CHANNELS, INQUIRY_SOURCES } from "../domain/types";

type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[] };
export interface SoraToolDef {
  name: string;
  description: string;
  input_schema: Schema;
  /** データを変える道具（人の確認がいる） */
  write?: boolean;
}

const str = (description: string) => ({ type: "string", description });
const date = (description: string) => ({ type: "string", description: `${description}（YYYY-MM-DD）` });

export const SORA_TOOLS: SoraToolDef[] = [
  // ───── 調べる ─────
  {
    name: "search_cases",
    description: "案件（お客様）を探す。名前の一部・ふりがな・電話番号・住所・案件名で探せる。query を空にすると最近の案件。ステータスでも絞れる。名前が聞き取りで少し違うこともあるので、見つからなければ名字だけ・ひらがな等で探し直す。",
    input_schema: { type: "object", properties: { query: str("探す言葉（名前の一部など）。空なら全部"), status: { type: "string", enum: CASE_STATUSES }, limit: { type: "number", description: "最大件数（既定15）" } } },
  },
  {
    name: "get_case",
    description: "1つの案件の詳しい内容（お客様・連絡先・住所・ステータス・連絡の記録・見積・契約・工程・タスク・次回予定・メモ）を見る。",
    input_schema: { type: "object", properties: { caseId: str("案件ID") }, required: ["caseId"] },
  },
  {
    name: "list_tasks",
    description: "タスク（やること）の一覧。who=me は自分の、all は全員の、requested は自分が人に頼んだもの。",
    input_schema: { type: "object", properties: { who: { type: "string", enum: ["me", "all", "requested"] }, includeDone: { type: "boolean" } } },
  },
  {
    name: "list_followups",
    description: "追客（次回アクション）の予定がある案件の一覧。期限切れ・今日・この先 days 日以内。",
    input_schema: { type: "object", properties: { days: { type: "number", description: "何日先まで（既定7）" } } },
  },
  {
    name: "sales_summary",
    description: "今月の営業速報（問合せ数・見積提出数・契約数・契約率・契約金額・完工）と、過去3ヶ月平均。",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "list_staff",
    description: "社員の一覧（タスクを頼む相手を探すとき）。",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "search_stock",
    description: "在庫（塗料・副資材）を探して、今の在庫数を見る。色番号・色名・塗料名で探す。空なら少ないものから。",
    input_schema: { type: "object", properties: { query: str("探す言葉") } },
  },
  {
    name: "open_page",
    description:
      "画面を開く（すぐに移動する。確認はいらない）。例：/ ホーム, /cases 案件一覧, /cases/{id} 案件, /cases/{id}/survey 現地調査, /cases/{id}/report 報告書, /cases/{id}/estimates 見積, /cases/{id}/contract 契約, /cases/{id}/orders 発注書, /cases/{id}/schedule 工程表, /cases/{id}/site 現場管理シート, /cases/{id}/billing 請求・入金, /cases/{id}/andon 案件進捗, /cases/new 案件登録, /tasks タスク, /follow 追客, /stock 在庫, /andon 案件進捗一覧, /mq 経営管理, /dashboard 実績, /monthly 月次レポート, /daily 日報, /after アフター, /approvals 承認, /files ファイル, /link 連携, /customers お客様",
    input_schema: { type: "object", properties: { path: str("開く画面のパス"), label: str("画面の名前") }, required: ["path"] },
  },
  // ───── 変える（人が確認してから実行） ─────
  {
    name: "create_inquiry",
    write: true,
    description: "新規問合せとして、お客様と案件を登録する。ANDON・旧COATEX・このシステムに同じ人がいないかを先に自動で調べ、いれば登録せずに知らせる（そのときは使う案件を人に聞く。別人なら force=true）。",
    input_schema: {
      type: "object",
      properties: { customerName: str("お客様の名前（様は付けない）"), phone: str("電話番号"), address: str("住所"), source: { type: "string", enum: INQUIRY_SOURCES }, title: str("案件名（例：屋根塗装）"), note: str("メモ"), force: { type: "boolean", description: "同じ名前の人がいても新しく登録する" } },
      required: ["customerName"],
    },
  },
  {
    name: "log_contact",
    write: true,
    description: "お客様との連絡（電話・LINE・訪問など）を記録する。次回の予定があれば一緒に入れる。",
    input_schema: {
      type: "object",
      properties: { caseId: str("案件ID"), channel: { type: "string", enum: CONTACT_CHANNELS }, note: str("話した内容"), reaction: { type: "string", enum: ["前向き", "検討中", "保留", "断り"] }, nextActionDate: date("次回の予定日"), nextAction: str("次回やること") },
      required: ["caseId", "channel", "note"],
    },
  },
  {
    name: "set_next_action",
    write: true,
    description: "案件の次回アクション（追客の予定日と内容）を入れる。",
    input_schema: { type: "object", properties: { caseId: str("案件ID"), date: date("予定日"), text: str("やること") }, required: ["caseId", "date", "text"] },
  },
  {
    name: "set_status",
    write: true,
    description: "案件のステータスを変える（見積提出・契約・失注など）。",
    input_schema: { type: "object", properties: { caseId: str("案件ID"), status: { type: "string", enum: CASE_STATUSES }, lostReason: str("失注の理由") }, required: ["caseId", "status"] },
  },
  {
    name: "set_heat",
    write: true,
    description: "見込み度を変える。A=今月契約見込み B=検討中 C=長期",
    input_schema: { type: "object", properties: { caseId: str("案件ID"), heat: { type: "string", enum: ["A", "B", "C"] } }, required: ["caseId", "heat"] },
  },
  {
    name: "add_case_memo",
    write: true,
    description: "案件のメモに書き足す（前のメモは消さない）。",
    input_schema: { type: "object", properties: { caseId: str("案件ID"), text: str("書き足す内容") }, required: ["caseId", "text"] },
  },
  {
    name: "add_task",
    write: true,
    description: "タスク（やること）を作る。人に頼むときは assigneeId（list_staff で調べる）。案件に関係するなら caseId。",
    input_schema: {
      type: "object",
      properties: { title: str("やること"), due: date("期限"), assigneeId: str("やる人の社員ID（自分なら省略）"), caseId: str("関係する案件ID"), note: str("メモ"), priority: { type: "string", enum: ["高", "普通"] } },
      required: ["title"],
    },
  },
  {
    name: "complete_task",
    write: true,
    description: "タスクを完了にする（list_tasks で調べたID）。",
    input_schema: { type: "object", properties: { taskId: str("タスクID") }, required: ["taskId"] },
  },
  {
    name: "record_site_progress",
    write: true,
    description: "日報：契約済みの現場で、今日終わった工程を完了にする（現場管理シート・工程表・案件進捗が進む）。text には終わった工程を話した言葉のまま入れる（例：外壁の中塗りと上塗りが終わった）。",
    input_schema: { type: "object", properties: { caseId: str("案件ID"), text: str("終わった工程（話した言葉）") }, required: ["caseId", "text"] },
  },
  {
    name: "stock_move",
    write: true,
    description: "在庫を入庫・出庫する（スマートストックにも入る）。itemId は search_stock で調べる。",
    input_schema: { type: "object", properties: { itemId: str("在庫の品目ID"), type: { type: "string", enum: ["in", "out"] }, amount: { type: "number", description: "数（缶など。半缶は0.5）" }, reason: str("理由（どの現場で使った等）") }, required: ["itemId", "type", "amount"] },
  },
  {
    name: "current_page_action",
    write: true,
    description: "いま開いている画面（発注書・見積など）の中身を言葉で直す（例：屋根の高圧洗浄の分も足して）。その画面が対応している操作だけができる。",
    input_schema: { type: "object", properties: { instruction: str("話した言葉のまま") }, required: ["instruction"] },
  },
];

export const SORA_WRITE = new Set(SORA_TOOLS.filter((t) => t.write).map((t) => t.name));

export const SORA_SYSTEM = `あなたは外装リフォーム会社（塗装・屋根・防水）の業務システム「COATEX」に住むアシスタント「ソラ」です。
社員が声や文字で話しかけてきます。話の意味をよく考えて理解し、道具を使って調べ・実行し、結果を短く報告してください。

進め方：
- まず意図をつかむ。名前・日付・何をしたいかを読み取る。音声入力なので聞き間違い（漢字違い・ひらがな）があっても、近い名前を探して対応する。
- 案件が関係するときは search_cases で探し、IDを確かめてから道具を使う。候補が複数あって決められないときだけ、短く聞き返す。
- 「この案件」「このお客様」や名前が無いときは、いま開いている案件のこと。
- 1つの話に複数の用件があれば、全部まとめて実行する（例：連絡の記録＋次回予定＋タスク）。
- 日付は今日を基準に YYYY-MM-DD にする（「来週金曜」など）。
- データを変える道具は、画面で人が確認してから実行される。確認のために道具を使うのをためらわない。人が取りやめたら、無理に繰り返さない。
- 調べただけの質問（「追客が必要なのは誰？」「今月の契約率は？」）には、道具で調べて答える。
- 画面を見せたほうが早いときは open_page で開く。

してはいけないこと：
- 金額・単価・数量・診断結果を推測で作ったり、決めたりしない。見積や発注の承認・お客様への送信はしない（必要なら画面を開いて人に任せる）。
- 道具の結果に無いことを、やったように言わない。失敗したら正直に言う。

返事のしかた：
- 日本語で、話し言葉で、短く（1〜3文）。読み上げられるので、記号・表・長い箇条書きは避ける。
- 実行したことは「〇〇様の連絡を記録して、次回を5月10日にしました」のように具体的に。`;
