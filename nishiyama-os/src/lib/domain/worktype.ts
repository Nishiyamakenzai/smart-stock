/**
 * 工事種別の自動振り分け（経営管理の「工事種別」用）
 *
 * 手がかりを強い順に見て、最初に分かったものを使う：
 *   案件画面で選んだ種別 → 契約したプランの工事項目 → ANDONの工事内容 → 経営管理の案件名・メモ
 *   → 見積の工事項目・見積の種別 → 案件名
 * COATEXから来た案件は caseId を持たないので、お客様の名前で案件を探す（候補が1人に絞れたときだけ）。
 * どれでも判別できないものは undefined（＝未分類のまま）。手で選んだ種別（manual.workType）は変えない。
 */
import { WORK_TYPES, workTypeOf, type MqProject, type WorkType } from "./mq";
import type { AndonTrack } from "./andon";
import type { Case, Contract, Customer, Estimate, EstimatePlan } from "./types";

const norm = (s: string) => s.normalize("NFKC").replace(/[\s　・,，、／/()（）「」【】\[\]]+/g, "");

/** 文章（工事内容・案件名など）から工事種別を判別する。分からなければ undefined */
export function classifyWorkText(raw: string | undefined | null): WorkType | undefined {
  if (!raw) return undefined;
  const t = norm(raw);
  if (!t) return undefined;
  if ((WORK_TYPES as readonly string[]).includes(t)) return t as WorkType;
  const paint = /塗|クリヤー|クリアー/.test(t);
  // カバー工法・葺き替え
  if (/外壁.{0,6}カバー|壁.{0,2}カバー|サイディング.{0,4}(張|貼|重ね)|外壁.{0,4}(張|貼)り?(替|換|増)/.test(t)) return "外壁カバー工法";
  if (/カバー|重ね葺|重ねぶき/.test(t)) return "屋根カバー工法";
  if (/葺き?替|ふき替|葺替|屋根.{0,4}(張|貼)り?替/.test(t)) return "屋根葺き替え";
  // 塗装
  const wall = /外壁|壁|サイディング|モルタル|ALC|外装.{0,2}塗/.test(t);
  const roof = /屋根|外屋根|ルーフ|スレート|瓦|トタン|コロニアル/.test(t);
  if (/外屋根|外壁屋根|屋根外壁/.test(t) || (wall && roof && (paint || /外壁/.test(t)))) return "外壁・屋根塗装";
  const repairOnly = (x: string) => /修理|修繕|補修|板金|棟|張替|交換/.test(x) && !paint;
  if (wall && !roof) {
    if (repairOnly(t)) return /雨漏/.test(t) ? "雨漏り修繕" : "付帯・部分工事";
    return "外壁塗装";
  }
  if (roof && !wall) {
    if (/雨漏/.test(t) && !paint) return "雨漏り修繕";
    if (repairOnly(t)) return "付帯・部分工事";
    return "屋根塗装";
  }
  if (/防水|ベランダ|バルコニー|屋上|陸屋根|FRP|ウレタン|シート/.test(t)) return "防水工事";
  if (/雨漏/.test(t)) return "雨漏り修繕";
  if (/付帯|雨樋|雨どい|とい交換|破風|軒天|鼻隠|板金|シーリング|コーキング|打ち?替|鉄部|塀|部分|補修|手すり|水切|戸袋|雨戸|木部|階段|笠木|庇|霧除/.test(t)) return "付帯・部分工事";
  if (/蓄電|太陽光|ソーラー|パワコン|V2H/.test(t)) return "蓄電池・太陽光";
  if (/給湯|エコキュート/.test(t)) return "エコキュート・給湯器";
  if (/電気|IH|照明|エアコン|コンセント|分電盤/.test(t)) return "給湯器・電気設備";
  if (/ユニットバス|浴室|風呂|キッチン|トイレ|洗面|内装|クロス|フローリング|水回り|水まわり/.test(t)) return "水回り・内装";
  if (/外構|フェンス|カーポート|門扉|ブロック|土間|ウッドデッキ|駐車場|物置|テラス/.test(t)) return "外構工事";
  return undefined;
}

/** 見積プランの工事項目から判別（項目が無いときは判別しない） */
export function classifyPlan(plan: Pick<EstimatePlan, "name" | "lines"> | undefined): WorkType | undefined {
  if (!plan?.lines?.length) return undefined;
  const w = workTypeOf({ name: "", lines: plan.lines }, "");
  if (w === "その他（外装以外）") return undefined;
  if (w === "付帯・部分工事") return classifyWorkText(plan.lines.map((l) => l.name).join(" ")) ?? w;
  return w;
}

export interface WorkTypeCtx {
  cases: Case[];
  customers: Customer[];
  estimates: Estimate[];
  contracts: Contract[];
  andonTracks: AndonTrack[];
}

/** 名前から「様」より前（なければ最初の語）を取り出す */
function nameKey(name: string): string {
  const s = name.normalize("NFKC").trim();
  const head = s.split(/様|邸|殿|さん/)[0] ?? s;
  return norm(head);
}

/** 経営管理の案件に対応する案件（お客様）を探す。1人に絞れなければ undefined */
export function caseForMq(p: Pick<MqProject, "name" | "caseId">, ctx: WorkTypeCtx): Case | undefined {
  if (p.caseId) return ctx.cases.find((c) => c.id === p.caseId);
  const key = nameKey(p.name);
  if (key.length < 2) return undefined;
  const cust = new Map(ctx.customers.map((c) => [c.id, c]));
  const hits = ctx.cases.filter((c) => {
    const cu = cust.get(c.customerId);
    const full = cu ? norm(cu.name) : "";
    const family = cu ? norm(cu.name.normalize("NFKC").trim().split(/[\s　]+/)[0] ?? "") : "";
    return (full && (full === key || (key.length >= 3 && full.startsWith(key)))) || (family.length >= 2 && family === key && cu!.name.trim().includes(" ")) || nameKey(c.title) === key;
  });
  if (!hits.length) return undefined;
  if (new Set(hits.map((c) => c.customerId)).size > 1) return undefined;
  const contracted = new Set(ctx.contracts.filter((x) => x.status !== "取消").map((x) => x.caseId));
  return [...hits].sort((a, b) => Number(contracted.has(b.id)) - Number(contracted.has(a.id)) || Number(a.status === "失注") - Number(b.status === "失注") || b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** 案件の工事種別（案件画面で選んだものを除いた自動の判別） */
export function inferCaseWorkType(caseId: string, ctx: WorkTypeCtx): WorkType | undefined {
  const cs = ctx.cases.find((c) => c.id === caseId);
  if (!cs) return undefined;
  const r = inferMqWorkType({ id: "", fy: 0, name: "", month: 0, p: 0, v: {} as MqProject["v"], status: "見積中", caseId, createdAt: "", updatedAt: "" }, { ...ctx, cases: ctx.cases.map((c) => (c.id === caseId ? { ...c, workType: undefined } : c)) });
  return r.type;
}

/** 経営管理の案件の工事種別を推定する（根拠つき） */
export function inferMqWorkType(p: MqProject, ctx: WorkTypeCtx): { type?: WorkType; from?: string; caseId?: string } {
  const cs = caseForMq(p, ctx);
  const tries: [string, () => WorkType | undefined][] = [];
  if (cs) {
    tries.push(["案件画面で選んだ種別", () => classifyWorkText(cs.workType)]);
    const ct = ctx.contracts.filter((x) => x.caseId === cs.id).sort((a, b) => b.contractDate.localeCompare(a.contractDate))[0];
    if (ct) {
      const est = ctx.estimates.find((e) => e.id === ct.estimateId);
      tries.push(["契約した見積の工事項目", () => classifyPlan(est?.plans.find((x) => x.id === ct.planId))]);
    }
    tries.push(["ANDONの工事内容", () => classifyWorkText(ctx.andonTracks.find((t) => t.caseId === cs.id)?.workContent)]);
  }
  tries.push(["案件名", () => classifyWorkText(`${p.name} ${p.memo && !/^COATEXで登録$/.test(p.memo) ? p.memo : ""}`)]);
  if (cs) {
    const ests = ctx.estimates.filter((e) => e.caseId === cs.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    tries.push(["見積の工事項目", () => {
      for (const e of ests) {
        const w = classifyPlan(e.plans.find((x) => x.id === e.chosenPlanId) ?? e.plans[0]);
        if (w) return w;
      }
      return undefined;
    }]);
    tries.push(["見積の種別", () => ests.map((e) => classifyWorkText(e.workType)).find(Boolean)]);
    tries.push(["案件名", () => classifyWorkText(cs.title)]);
  }
  for (const [from, f] of tries) {
    const type = f();
    if (type) return { type, from, caseId: cs?.id };
  }
  return { caseId: cs?.id };
}

/** さかのぼって振り分ける：変えるべきものだけ返す（手で選んだもの・判別できないものはそのまま） */
export function planWorkTypes(projects: MqProject[], ctx: WorkTypeCtx): { id: string; workType: WorkType; from: string }[] {
  const out: { id: string; workType: WorkType; from: string }[] = [];
  for (const p of projects) {
    // 手で選んだもの・契約から自動で作られたもの（契約のプラン／案件画面の種別で決まる）は触らない
    if (p.manual?.workType || p.contractId) continue;
    const r = inferMqWorkType(p, ctx);
    if (!r.type || !r.from) continue;
    if (r.type !== p.workType || r.from !== p.workTypeFrom) out.push({ id: p.id, workType: r.type, from: r.from });
  }
  return out;
}
