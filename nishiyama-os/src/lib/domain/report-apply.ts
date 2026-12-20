/**
 * 報告書から拾った情報 → 「記入してよいか」の一覧と、選んだものの記入。
 * - 空いているところだけ最初からチェックを入れる。すでに入っている値は、違うときだけ「上書き」の候補にする（最初はチェックなし）
 * - 記入するかどうかは担当者が選ぶ（自動で確定しない）
 */
import { PART_MAP, RATING_DEFS, emptyPartSurvey } from "./diagnosis";
import type { FoundCheck, ReportFacts } from "./report-extract";
import { QTY_DEFS, type Case, type Customer, type PartKey, type Property, type QtyKey, type Rating, type Report, type Survey } from "./types";

export type ProposalGroup = "建物" | "調査" | "数量" | "診断";
export interface Proposal {
  id: string;
  group: ProposalGroup;
  label: string;
  value: string;
  current?: string;
  /** 最初からチェックを入れるか（今が空のとき） */
  on: boolean;
  /** 根拠（報告書の元の行）・計算したときの説明 */
  note?: string;
}

export interface ApplyTarget {
  property: Property;
  customer?: Customer;
  case: Case;
  survey?: Survey;
  report?: Report;
}

const empty = (v: unknown) => v === undefined || v === null || v === "" || (typeof v === "number" && !Number.isFinite(v));
const RATING_TEXT = (r: Rating | null) => (r ? `評価${r}（${RATING_DEFS[r].short}）` : "");

function prop<T extends string | number>(out: Proposal[], id: string, group: ProposalGroup, label: string, found: { value: T; evidence: string; derived?: string } | undefined, current: T | undefined | null, fmt: (v: T) => string = String) {
  if (!found) return;
  if (!empty(current) && String(current) === String(found.value)) return; // 同じ値
  out.push({ id, group, label, value: fmt(found.value), current: empty(current) ? undefined : fmt(current as T), on: empty(current), note: [found.derived, `報告書：「${found.evidence.slice(0, 60)}」`].filter(Boolean).join("　") });
}

export function buildProposals(f: ReportFacts, t: ApplyTarget): Proposal[] {
  const out: Proposal[] = [];
  const p = t.property;
  prop(out, "p:address", "建物", "所在地", f.address, p.address);
  prop(out, "p:buildingType", "建物", "建物種別", f.buildingType, p.buildingType);
  prop(out, "p:structure", "建物", "構造", f.structure, p.structure);
  prop(out, "p:floors", "建物", "階数", f.floors, p.floors, (v) => `${v}階`);
  prop(out, "p:builtYear", "建物", "建築年", f.builtYear, p.builtYear, (v) => `${v}年`);
  prop(out, "p:totalFloorArea", "建物", "延床面積", f.totalFloorArea, p.totalFloorArea, (v) => `${v}㎡`);
  prop(out, "p:wallMaterial", "建物", "外壁材", f.wallMaterial, p.wallMaterial);
  prop(out, "p:roofMaterial", "建物", "屋根材", f.roofMaterial, p.roofMaterial);
  prop(out, "p:paintHistory", "建物", "塗装履歴", f.paintHistory, p.paintHistory);

  prop(out, "s:surveyDate", "調査", "調査日", f.surveyDate, t.survey ? t.survey.surveyDate : t.case.surveyDate, (v) => String(v).replace(/-/g, "/"));
  prop(out, "s:weather", "調査", "天候", f.weather, t.survey?.weather);
  prop(out, "s:overall", "調査", "総合所見", f.overall, t.survey?.overallNote);

  for (const [k, v] of Object.entries(f.quantities) as [QtyKey, NonNullable<ReportFacts["quantities"][QtyKey]>][]) {
    const def = QTY_DEFS[k];
    prop(out, `q:${k}`, "数量", def.label, v, p.quantities[k]?.value, (x) => `${x}${def.unit}`);
  }

  for (const [part, checks] of Object.entries(f.checks) as [PartKey, Record<string, FoundCheck>][]) {
    const def = PART_MAP[part];
    for (const [cid, c] of Object.entries(checks)) {
      const label = def.checks.find((x) => x.id === cid)?.label ?? cid;
      const cur = t.survey?.parts[part]?.checks[cid];
      const txt = (x: { presence: string | null; rating: Rating | null; value?: string }) => [x.presence ?? "", RATING_TEXT(x.rating), x.value ?? ""].filter(Boolean).join("・");
      const curTxt = cur && (cur.presence || cur.rating || cur.value) ? txt(cur) : undefined;
      const val = txt(c);
      if (curTxt === val) continue;
      out.push({ id: `d:${part}:${cid}`, group: "診断", label: `${def.label}｜${label}`, value: val, current: curTxt, on: !curTxt, note: `報告書：「${c.evidence.slice(0, 60)}」` });
    }
  }
  for (const [part, r] of Object.entries(f.partRatings) as [PartKey, NonNullable<ReportFacts["partRatings"][PartKey]>][]) {
    const cur = t.report?.ratings[part] ?? null;
    if (cur === r.value) continue;
    out.push({ id: `r:${part}`, group: "診断", label: `${PART_MAP[part].label}｜部位の総合評価`, value: RATING_TEXT(r.value), current: cur ? RATING_TEXT(cur) : undefined, on: !cur, note: `報告書：「${r.evidence.slice(0, 60)}」` });
  }
  return out;
}

type Draft = { properties: Property[]; customers: Customer[]; cases: Case[]; surveys: Survey[]; reports: Report[]; currentUserId: string };

/**
 * 選んだ項目を記入する（store の update の中で呼ぶ）。記入した件数を返す。
 * 調査（Survey）がまだなければ、報告書の内容で作る。
 */
export function applyFacts(d: Draft, f: ReportFacts, caseId: string, reportId: string | undefined, ids: Set<string>, now: string, newId: () => string): number {
  const cs = d.cases.find((c) => c.id === caseId);
  if (!cs) return 0;
  const p = d.properties.find((x) => x.id === cs.propertyId);
  const cu = d.customers.find((x) => x.id === cs.customerId);
  const rp = reportId ? d.reports.find((x) => x.id === reportId) : undefined;
  let n = 0;
  const on = (id: string) => ids.has(id);
  if (p) {
    const set = <K extends keyof Property>(id: string, key: K, v: Property[K] | undefined) => {
      if (v === undefined || !on(id)) return;
      p[key] = v;
      n++;
    };
    set("p:address", "address", f.address?.value);
    set("p:buildingType", "buildingType", f.buildingType?.value);
    set("p:structure", "structure", f.structure?.value);
    set("p:floors", "floors", f.floors?.value);
    set("p:builtYear", "builtYear", f.builtYear?.value);
    set("p:totalFloorArea", "totalFloorArea", f.totalFloorArea?.value);
    set("p:wallMaterial", "wallMaterial", f.wallMaterial?.value);
    set("p:roofMaterial", "roofMaterial", f.roofMaterial?.value);
    set("p:paintHistory", "paintHistory", f.paintHistory?.value);
    for (const [k, v] of Object.entries(f.quantities) as [QtyKey, { value: number }][]) {
      if (!on(`q:${k}`)) continue;
      // 報告書の数字は図面・実測の確認が済むまで「未確定」にしておく
      p.quantities[k] = { value: v.value, source: "未確定", note: "取り込んだ報告書より（図面・実測で確認してください）" };
      n++;
    }
    p.updatedAt = now;
    if (cu && on("p:address") && f.address && !cu.address) {
      cu.address = f.address.value;
      cu.updatedAt = now;
    }
  }

  const wantsSurvey = [...ids].some((x) => x.startsWith("d:") || x.startsWith("s:"));
  let sv = d.surveys.find((x) => x.caseId === caseId);
  if (!sv && wantsSurvey) {
    sv = { id: newId(), caseId, surveyDate: f.surveyDate?.value ?? cs.surveyDate ?? now.slice(0, 10), surveyorId: d.currentUserId, parts: {}, overallNote: "", createdAt: now, updatedAt: now };
    d.surveys.push(sv);
  }
  if (sv) {
    if (on("s:surveyDate") && f.surveyDate) {
      sv.surveyDate = f.surveyDate.value;
      n++;
    }
    if (on("s:weather") && f.weather) {
      sv.weather = f.weather.value;
      n++;
    }
    if (on("s:overall") && f.overall) {
      sv.overallNote = f.overall.value;
      n++;
    }
    for (const [part, checks] of Object.entries(f.checks) as [PartKey, Record<string, FoundCheck>][]) {
      for (const [cid, fc] of Object.entries(checks)) {
        if (!on(`d:${part}:${cid}`)) continue;
        const ps = (sv.parts[part] ??= emptyPartSurvey());
        ps.checks[cid] = { presence: fc.presence, rating: fc.rating, ...(fc.value ? { value: fc.value } : {}) };
        if (ps.status === "未調査") ps.status = "調査済";
        if (!ps.note) ps.note = "取り込んだ報告書より";
        n++;
      }
    }
    sv.updatedAt = now;
  }
  if (on("s:surveyDate") && f.surveyDate && !cs.surveyDate) cs.surveyDate = f.surveyDate.value;
  if (rp) {
    for (const [part, r] of Object.entries(f.partRatings) as [PartKey, { value: Rating }][]) {
      if (!on(`r:${part}`)) continue;
      rp.ratings[part] = r.value;
      n++;
    }
    // 評価の書いていない部位は、記入したチェック項目の一番重い評価にする
    if (sv) {
      for (const part of Object.keys(f.checks) as PartKey[]) {
        if (rp.ratings[part]) continue;
        const max = Math.max(0, ...Object.values(sv.parts[part]?.checks ?? {}).map((c) => (c.presence === "有" && c.rating ? c.rating : 0)));
        if (max > 0) rp.ratings[part] = max as Rating;
      }
    }
    rp.updatedAt = now;
  }
  cs.updatedAt = now;
  return n;
}
