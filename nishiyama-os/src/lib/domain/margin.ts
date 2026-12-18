/**
 * 工事種別ごとの目標粗利率。
 * 見積の粗利がこの目標を下回ると、承認まとめ画面や見積画面で赤旗を出す。
 * （AIは判定の材料を出すだけで、承認するかどうかは人が決める）
 */
import { workTypeOf } from "./mq";
import type { Case, Estimate, EstimatePlan, EstimateSettings } from "./types";

export const MARGIN_GROUPS = ["塗装", "カバー・防水", "下請け", "リフォーム", "エコキュート・給湯器", "蓄電池・太陽光"] as const;
export type MarginGroup = (typeof MARGIN_GROUPS)[number];

export interface MarginRules {
  /** 目標粗利率（%） */
  targets: Record<MarginGroup, number>;
  /** ポータルサイト経由の案件で目標から差し引くポイント（%） */
  portalCut: number;
}

export const DEFAULT_MARGIN_RULES: MarginRules = {
  targets: { 塗装: 48, "カバー・防水": 38, 下請け: 30, リフォーム: 30, "エコキュート・給湯器": 25, "蓄電池・太陽光": 30 },
  portalCut: 8,
};

export const MARGIN_GROUP_HINT: Record<MarginGroup, string> = {
  塗装: "外壁・屋根塗装、付帯・部分塗装",
  "カバー・防水": "屋根・外壁カバー、葺き替え、防水",
  下請け: "元請けから請けた案件（案件に「下請け」を付けたもの）",
  リフォーム: "水回り・大工・内装・外構など",
  "エコキュート・給湯器": "エコキュート・ガス給湯器",
  "蓄電池・太陽光": "蓄電池・ソーラー・電気設備",
};

export function marginRulesOf(settings: Pick<EstimateSettings, "marginRules"> | undefined): MarginRules {
  const r = settings?.marginRules;
  return { targets: { ...DEFAULT_MARGIN_RULES.targets, ...(r?.targets ?? {}) }, portalCut: r?.portalCut ?? DEFAULT_MARGIN_RULES.portalCut };
}

/** 見積のプランと案件から工事の分類を決める */
export function marginGroupOf(plan: EstimatePlan | undefined, estWorkType: string | undefined, cs?: Pick<Case, "subcontract">): MarginGroup {
  if (cs?.subcontract) return "下請け";
  const text = (estWorkType ?? "") + " " + (plan?.name ?? "") + " " + (plan?.lines ?? []).map((l) => l.name + (l.spec ?? []).join("")).join(" ");
  const wt = workTypeOf(plan, estWorkType);
  switch (wt) {
    case "外壁・屋根塗装":
    case "外壁塗装":
    case "屋根塗装":
    case "付帯・部分工事":
      return "塗装";
    case "屋根カバー工法":
    case "外壁カバー工法":
    case "屋根葺き替え":
    case "防水工事":
      return "カバー・防水";
    case "エコキュート・給湯器":
      return "エコキュート・給湯器";
    case "蓄電池・太陽光":
      return "蓄電池・太陽光";
    case "給湯器・電気設備":
      return /給湯|エコキュート/.test(text) && !/蓄電|太陽光|ソーラー/.test(text) ? "エコキュート・給湯器" : "蓄電池・太陽光";
    default:
      return "リフォーム";
  }
}

export interface MarginTarget {
  group: MarginGroup;
  /** 0〜1 */
  target: number;
  portal: boolean;
  label: string;
}

export function marginTargetOf(
  plan: EstimatePlan | undefined,
  estWorkType: string | undefined,
  cs: Pick<Case, "subcontract" | "source"> | undefined,
  settings: Pick<EstimateSettings, "marginRules"> | undefined,
): MarginTarget {
  const rules = marginRulesOf(settings);
  const group = marginGroupOf(plan, estWorkType, cs);
  const portal = cs?.source === "ポータルサイト";
  const pctv = Math.max(0, rules.targets[group] - (portal ? rules.portalCut : 0));
  return { group, target: pctv / 100, portal, label: `${group}${portal ? `（ポータル −${rules.portalCut}）` : ""} 目標${pctv}%` };
}

/** 見積の採用（なければ最初の）プラン */
export function mainPlanOf(est: Pick<Estimate, "plans" | "chosenPlanId">): EstimatePlan | undefined {
  return est.plans.find((p) => p.id === est.chosenPlanId) ?? est.plans[0];
}
