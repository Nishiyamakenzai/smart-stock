/**
 * アフターフォローの自動お知らせ（AIを使わない確定的な計算）
 * - 口コミのお願い：完工から3日後
 * - 定期点検：完工から1年・3年・5年（と10年）
 * 期日の30日前から「やること」に出す。お客様への送信は自動ではしない（LINE用の文面をコピーして送る）。
 */
import type { Case, Contract, SiteSheet } from "./types";

export interface AfterRule {
  key: string;
  label: string;
  /** 完工からの日数 */
  days: number;
  kind: "review" | "inspection";
}

export const AFTER_RULES: AfterRule[] = [
  { key: "review", label: "口コミのお願い", days: 3, kind: "review" },
  { key: "y1", label: "1年点検", days: 365, kind: "inspection" },
  { key: "y3", label: "3年点検", days: 365 * 3 + 1, kind: "inspection" },
  { key: "y5", label: "5年点検", days: 365 * 5 + 1, kind: "inspection" },
  { key: "y10", label: "10年点検", days: 365 * 10 + 2, kind: "inspection" },
];

const pad = (n: number) => String(n).padStart(2, "0");
const add = (iso: string, n: number) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
const diff = (a: string, b: string) => Math.round((Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86400000);

/** 完工日（お客様立会い → 自社検査 → 現場シートの完工 → 契約の完工予定）。完工していなければ undefined */
export function completedOn(cs: Case, sheet: SiteSheet | undefined, ct: Contract | undefined): string | undefined {
  if (cs.status !== "完工") return undefined;
  return sheet?.customerInspectionDate || sheet?.inspectionDate || sheet?.endDate || ct?.endDate || cs.updatedAt.slice(0, 10);
}

export interface AfterTask {
  caseId: string;
  rule: AfterRule;
  completed: string;
  due: string;
  /** 期日まで（マイナス＝過ぎている） */
  daysLeft: number;
}

/** やることに出すアフターの一覧（済・見送りは除く） */
export function afterTasks(input: { cases: Case[]; siteSheets: SiteSheet[]; contracts: Contract[] }, today: string, lookAheadDays = 30): AfterTask[] {
  const out: AfterTask[] = [];
  for (const cs of input.cases) {
    const done = completedOn(
      cs,
      input.siteSheets.find((x) => x.caseId === cs.id),
      input.contracts.find((x) => x.caseId === cs.id && x.status === "締結済"),
    );
    if (!done) continue;
    for (const rule of AFTER_RULES) {
      if (cs.afterCare?.some((a) => a.key === rule.key)) continue;
      const due = add(done, rule.days);
      const daysLeft = diff(due, today);
      // 口コミは期日から60日、点検は期日から180日過ぎたら出さない（古い完工の分が溜まらないように）
      if (daysLeft > lookAheadDays || daysLeft < (rule.kind === "review" ? -60 : -180)) continue;
      out.push({ caseId: cs.id, rule, completed: done, due, daysLeft });
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

export function afterMessage(t: AfterTask, v: { customer: string; brand: string; staff?: string; reviewUrl?: string; tel?: string }): string {
  const me = `${v.brand}${v.staff ? `の${v.staff}` : ""}`;
  if (t.rule.kind === "review")
    return `${v.customer}様\nこのたびは${v.brand}にご依頼いただき、誠にありがとうございました。${me}です。\n仕上がりはいかがでしょうか。もしよろしければ、お感じになったことを口コミでお聞かせいただけますと、スタッフ一同の大きな励みになります。${v.reviewUrl ? `\n▼口コミはこちらから（1分ほどで書けます）\n${v.reviewUrl}` : ""}\n気になる点がございましたら、いつでもお気軽にご連絡ください。今後ともよろしくお願いいたします。`;
  return `${v.customer}様\nいつもお世話になっております。${me}です。\n塗装工事の完了から${t.rule.label.replace("点検", "")}が経ちましたので、無料の${t.rule.label}のご案内です。\n外壁や屋根の状態、シーリングのひび割れ、気になるところがないかを拝見します（30分ほど・費用はかかりません）。\nご都合のよい日時をいくつかお知らせいただけますでしょうか。${v.tel ? `\nお電話（${v.tel}）でも承ります。` : ""}\nよろしくお願いいたします。`;
}
