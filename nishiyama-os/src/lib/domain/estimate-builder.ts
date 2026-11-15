/**
 * 見積明細の自動生成（ルールベース・決定的）
 *
 * - 数量は「物件の積算数量」または「指示文に明記された数値」のみを使用する
 * - 根拠のない数量は作らず null（未確定）にする
 * - 単価はマスターからのみ取得する
 * - 生成された行はすべて confirmed=false（担当者の確認が必要）
 */
import { paintCans } from "./estimate-calc";
import { REPAIR_MAP } from "./diagnosis";
import type {
  EstimateLine,
  EstimatePlan,
  EstimateSettings,
  Finding,
  Paint,
  PlanTemplate,
  Quantities,
  QtyKey,
  WorkItem,
} from "./types";
import { uid } from "../util/id";

export interface BuildScope {
  wall: boolean;
  roof: boolean;
  roofCover: boolean;
  wallCover: boolean;
  sealing: boolean;
  accessories: boolean;
  waterproof: boolean;
  scaffold: boolean;
}

export const DEFAULT_SCOPE: BuildScope = {
  wall: true,
  roof: true,
  roofCover: false,
  wallCover: false,
  sealing: true,
  accessories: true,
  waterproof: false,
  scaffold: true,
};

export interface Masters {
  workItems: WorkItem[];
  paints: Paint[];
  plans: PlanTemplate[];
  settings: EstimateSettings;
}

function costOf(wi: WorkItem): number {
  return wi.cost.material + wi.cost.labor + wi.cost.subcontract;
}

function qtyOf(q: Quantities, key: QtyKey | undefined) {
  if (!key) return { qty: null, source: undefined };
  const v = q[key];
  if (!v || v.value === null || v.source === "未確定") return { qty: null, source: "未確定" as const };
  return { qty: v.value, source: v.source };
}

export function lineFromWorkItem(wi: WorkItem, q: Quantities, overrideQty?: number | null): EstimateLine {
  const { qty, source } = overrideQty !== undefined ? { qty: overrideQty, source: overrideQty === null ? ("未確定" as const) : ("実測" as const) } : qtyOf(q, wi.qtyKey);
  return {
    id: uid("ln"),
    category: wi.category,
    name: wi.name,
    spec: [...wi.spec],
    qty,
    unit: wi.unit,
    unitPrice: wi.unitPrice,
    costUnitPrice: costOf(wi),
    origin: "マスター",
    confirmed: false,
    qtySource: source,
    workItemId: wi.id,
  };
}

export function lineFromPaint(p: Paint, area: number | null, category: EstimateLine["category"], decimals: number): EstimateLine {
  const qty = area === null ? null : paintCans(area, p.coverageMin, p.canKg, decimals);
  const spec = [p.description, `${p.role === "下塗" ? "下塗り" : "上塗り"}${p.coats}回`];
  if (p.durability) spec.push(p.durability);
  return {
    id: uid("ln"),
    category,
    name: p.name,
    spec,
    qty,
    unit: "缶",
    unitPrice: p.pricePerCan,
    costUnitPrice: p.costPerCan,
    origin: "マスター",
    confirmed: false,
    qtySource: area === null ? "未確定" : "缶数計算",
    paintId: p.id,
    note: area === null ? "塗装面積が未確定のため缶数を計算できません" : `${area}㎡ × ${p.coverageMin}kg/㎡ ÷ ${p.canKg}kg`,
  };
}

export function buildPlan(template: PlanTemplate, q: Quantities, m: Masters, scope: BuildScope, fixedStairs = 4): EstimatePlan {
  const byCode = new Map(m.workItems.map((w) => [w.code, w]));
  const byId = new Map(m.workItems.map((w) => [w.id, w]));
  const paintById = new Map(m.paints.map((p) => [p.id, p]));
  const lines: EstimateLine[] = [];
  const add = (code: string, overrideQty?: number | null) => {
    const wi = byCode.get(code);
    if (wi && wi.active) lines.push(lineFromWorkItem(wi, q, overrideQty));
  };

  if (scope.scaffold) {
    add("T-SCAFFOLD");
    add("T-SHEET");
    add("T-STAIRS", fixedStairs);
  }

  const wallArea = q.wallArea?.value ?? null;
  const roofArea = q.roofArea?.value ?? null;

  if (scope.wallCover) {
    add("C-WALL");
  } else if (scope.wall) {
    add("W-WASH");
    add("W-CURE");
    add("W-REPAIR", 1);
  }
  if (scope.sealing) {
    add("S-REPLACE");
    add("S-OVERLAY");
  }
  if (scope.wall && !scope.wallCover) {
    for (const pid of template.wallPaintIds) {
      const p = paintById.get(pid);
      if (p) lines.push(lineFromPaint(p, wallArea, "外壁工事", m.settings.canDecimals));
    }
    const labor = byId.get(template.wallLaborItemId);
    if (labor) lines.push(lineFromWorkItem(labor, q));
    if (template.id === "pl-platinum") add("W-PHOTOCAT");
  }

  if (scope.roofCover) {
    add("C-ROOF");
  } else if (scope.roof) {
    add("R-WASH");
    add("R-KEREN");
    for (const pid of template.roofPaintIds) {
      const p = paintById.get(pid);
      if (p) lines.push(lineFromPaint(p, roofArea, "屋根工事", m.settings.canDecimals));
    }
    const labor = byId.get(template.roofLaborItemId);
    if (labor) lines.push(lineFromWorkItem(labor, q));
  }

  if (scope.accessories) {
    add("A-SOFFIT");
    add("A-GUTTER");
    add("A-FASCIA");
    add("A-DRIP");
    if (q.makuitaLength?.value) add("A-MAKUITA");
  }

  if (scope.waterproof) {
    add("WP-URETHANE");
    add("WP-RISE");
  }

  add("E-MISC", 1);

  return {
    id: uid("pl"),
    name: template.name,
    templateId: template.id,
    color: template.color,
    lines,
    discount: { mode: "roundDown", amount: 0, unit: m.settings.discountUnit },
    warranty: [
      ...(scope.roof && !scope.roofCover ? [{ label: "屋根工事", years: template.warrantyRoofYears, item: paintById.get(template.roofPaintIds.at(-1) ?? "")?.name }] : []),
      ...(scope.wall && !scope.wallCover ? [{ label: "外壁工事", years: template.warrantyWallYears, item: paintById.get(template.wallPaintIds.at(-1) ?? "")?.name }] : []),
      ...(scope.accessories ? [{ label: "付帯塗装工事", years: 2 }] : []),
    ],
  };
}

/**
 * 承認済みの診断所見から見積の「提案行」を作る。
 * プランに既に同じ工事項目がある場合は所見を紐付けるだけで行は追加しない。
 */
export interface Suggestion {
  finding: Finding;
  workItem: WorkItem;
  alreadyIncluded: boolean;
  existingLineId?: string;
}

export function suggestFromFindings(plan: EstimatePlan, findings: Finding[], workItems: WorkItem[]): Suggestion[] {
  const byCode = new Map(workItems.map((w) => [w.code, w]));
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  for (const f of findings) {
    if (f.status !== "承認" && f.status !== "修正済") continue;
    for (const code of REPAIR_MAP[f.type]?.workCodes ?? []) {
      const wi = byCode.get(code);
      if (!wi) continue;
      const key = `${f.id}:${wi.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const existing = plan.lines.find((l) => l.workItemId === wi.id);
      out.push({ finding: f, workItem: wi, alreadyIncluded: !!existing, existingLineId: existing?.id });
    }
  }
  return out;
}

export function suggestionLine(s: Suggestion, q: Quantities): EstimateLine {
  const line = lineFromWorkItem(s.workItem, q);
  return { ...line, origin: "診断連携", findingIds: [s.finding.id], note: `診断所見「${s.finding.type}」からの提案` };
}
