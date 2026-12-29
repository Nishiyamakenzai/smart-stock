"use client";
/**
 * 外部見積の取り込み・すぐ契約・外注発注書・現場管理シート
 * 発注の確定（承認）は必ず承認権限のある人が行う。
 */
import { standardPayments } from "../domain/invoice";
import { getState, update } from "./state";
import { addMediaFiles, advanceCase, createCustomerWithCase, currentUser } from "./actions";
import { approveContract, createContract, submitContract } from "./actions-sales";
import { can } from "../domain/permissions";
import { autoFillSiteSheet, blankSiteSheet, type SiteContext } from "../domain/site-sheet";
import { defaultWorkName, nextSubOrderNumber, normalizeJa, refreshOrderLines, type OrderRefresh, type VendorDraft } from "../domain/suborder";
import type { ImportedDoc } from "../domain/doc-import";
import { UNITS, type Estimate, type EstimateLine, type EstimatePlan, type SiteSheet, type Subcontractor, type SubOrder, type Unit } from "../domain/types";
import { addDays, nowIso, todayIso, uid } from "../util/id";

// ───── 協力業者 ─────
export function canOrder() {
  return can(currentUser().role, "order.view");
}

export function addSubcontractor(v: Omit<Subcontractor, "id" | "sortOrder">) {
  const id = uid("sub");
  update(
    (d) => {
      const max = d.subcontractors.reduce((m, x) => Math.max(m, x.sortOrder), 0);
      d.subcontractors.push({ ...v, id, sortOrder: max + 1 });
    },
    { action: "協力業者を登録", entity: "subcontractor", entityId: id, detail: v.name },
  );
  return id;
}

/** 協力業者のファイル（まとめて登録・控え用）。同じ名前の業者は単価表などを上書き */
export type VendorFileEntry = Omit<Subcontractor, "id" | "sortOrder"> & { sortOrder?: number };
export function importSubcontractors(list: VendorFileEntry[]) {
  let added = 0;
  let updated = 0;
  const norm = (x: string) => x.replace(/[\s　]+/g, "").replace(/株式会社|有限会社|\(株\)|（株）/g, "");
  update(
    (d) => {
      let max = d.subcontractors.reduce((m, x) => Math.max(m, x.sortOrder), 0);
      for (const v of list) {
        if (!v?.name || !Array.isArray(v.priceList)) continue;
        const priceList = v.priceList.map((p) => ({ ...p, id: uid("vp"), keywords: p.keywords ?? [] }));
        const cur = d.subcontractors.find((x) => norm(x.name) === norm(v.name));
        if (cur) {
          // 連絡先など、ファイルに無い項目は今の値を残す
          Object.assign(cur, { ...v, id: cur.id, sortOrder: cur.sortOrder, priceList, person: v.person || cur.person, phone: v.phone || cur.phone, fax: v.fax || cur.fax, email: v.email || cur.email, address: v.address || cur.address });
          updated++;
        } else {
          d.subcontractors.push({ ...v, priceList, id: uid("sub"), sortOrder: ++max, active: v.active ?? true, rate: v.rate ?? 0, standardNotes: v.standardNotes ?? [], trades: v.trades ?? [] });
          added++;
        }
      }
    },
    { action: "協力業者をファイルから登録", entity: "subcontractor", detail: `${list.length}社` },
  );
  return { added, updated };
}

export function patchSubcontractor(id: string, fn: (v: Subcontractor) => void, audit?: string) {
  update(
    (d) => {
      const v = d.subcontractors.find((x) => x.id === id);
      if (v) fn(v);
    },
    audit ? { action: audit, entity: "subcontractor", entityId: id } : undefined,
  );
}

export function moveSubcontractor(id: string, dir: -1 | 1) {
  update((d) => {
    const list = [...d.subcontractors].sort((a, b) => a.sortOrder - b.sortOrder);
    const i = list.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    list.forEach((x, k) => {
      const v = d.subcontractors.find((y) => y.id === x.id)!;
      v.sortOrder = k + 1;
    });
  });
}

// ───── 外部の見積書を取り込む ─────
const toUnit = (u: string): { unit: Unit; note?: string } => {
  const n = normalizeJa(u).replace(/^m2$/, "㎡");
  if ((UNITS as string[]).includes(n)) return { unit: n as Unit };
  if (!n) return { unit: "式" };
  return { unit: "式", note: `元の単位：${u}` };
};

const PLAN_COLORS: [RegExp, string][] = [
  [/ホワイト/, "#9aa0a6"],
  [/ブロンズ/, "#a0612b"],
  [/シルバー/, "#6b7a8f"],
  [/ゴールド/, "#b8901a"],
  [/プラチナ/, "#8e1b8e"],
];
const planColor = (name: string) => PLAN_COLORS.find(([re]) => re.test(name))?.[1] ?? "#8e1b8e";

export function planFromImport(doc: ImportedDoc): EstimatePlan {
  const lines: EstimateLine[] = doc.lines.map((l) => {
    const u = toUnit(l.unit);
    return {
      id: uid("ln"),
      category: l.category,
      name: l.name,
      spec: l.spec,
      qty: l.qty,
      unit: u.unit,
      unitPrice: l.unitPrice,
      costUnitPrice: null,
      origin: "外部取込",
      confirmed: l.ok,
      note: u.note,
    };
  });
  return {
    id: uid("pl"),
    name: doc.planName || "取込プラン",
    color: planColor(doc.planName),
    lines,
    discount: doc.discount ? { mode: "amount", amount: doc.discount, unit: 10000 } : { mode: "none", amount: 0, unit: 10000 },
    warranty: doc.warranty.map((w) => ({ label: w.label, years: w.years })),
  };
}

export async function importEstimate(input: {
  /** 進めるプラン */
  doc: ImportedDoc;
  /** 同じ見積書に入っていた全部のプラン（doc を含む・書類の順）。1プランなら省略 */
  allPlans?: ImportedDoc[];
  file?: File;
  mode: "claude" | "rule";
  caseId?: string;
  newCustomer?: { name: string; phone?: string; address?: string };
}): Promise<{ caseId: string; estimateId: string; planId: string }> {
  const { doc } = input;
  let caseId = input.caseId;
  if (!caseId) {
    const nc = input.newCustomer ?? { name: doc.customerName || "（お名前未入力）", address: doc.siteAddress };
    caseId = createCustomerWithCase({
      customer: { name: nc.name, phone: nc.phone, address: nc.address },
      property: { buildingType: "戸建", structure: "", address: doc.siteAddress || nc.address },
      caseTitle: doc.title || undefined,
    }).caseId;
  }
  let mediaId: string | undefined;
  if (input.file) {
    const [m] = await addMediaFiles(caseId, [input.file], { caption: `取込：${input.file.name}`, useInReport: false });
    mediaId = m?.id;
  }
  const s = getState();
  const docs = input.allPlans && input.allPlans.length > 1 ? input.allPlans : [doc];
  const plans = docs.map((x) => planFromImport(x));
  const plan = plans[Math.max(0, docs.indexOf(doc))];
  const id = uid("es");
  const t = nowIso();
  const issue = doc.issueDate ?? todayIso();
  const est: Estimate = {
    id,
    caseId,
    number: doc.number || `取込-${todayIso().replace(/-/g, "")}`,
    revision: 1,
    title: doc.title || "外装リフォーム工事",
    status: "提出済",
    workType: "外部見積取込",
    issueDate: issue,
    validUntil: doc.validUntil ?? addDays(issue, s.settings.validDays),
    plans,
    chosenPlanId: plan.id,
    parseNotes: doc.warnings,
    imported: { mediaId, fileName: input.file?.name ?? "", importedAt: t, mode: input.mode, originalTotal: doc.total },
    createdBy: s.currentUserId,
    createdAt: t,
    updatedAt: t,
    submittedAt: t,
  };
  const cid = caseId;
  update(
    (d) => {
      d.estimates.push(est);
      advanceCase(d, cid, "提出済");
      // 分かっている情報で、空欄だけを埋める
      const c = d.cases.find((x) => x.id === cid);
      const pr = c && d.properties.find((x) => x.id === c.propertyId);
      const cu = c && d.customers.find((x) => x.id === c.customerId);
      if (pr && !pr.address && doc.siteAddress) pr.address = doc.siteAddress;
      if (cu && !cu.address && doc.siteAddress) cu.address = doc.siteAddress;
    },
    { action: "外部の見積書を取り込み", entity: "estimate", entityId: id, detail: `${input.file?.name ?? ""} ${plans.length > 1 ? `${plans.length}プランのうち「${plan.name}」で進める` : `${plan.lines.length}行`}` },
  );
  return { caseId: cid, estimateId: id, planId: plan.id };
}

// ───── すぐ契約 ─────
/** 見積のプランから契約をつくり、承認権限があればその場で締結まで進める */
export function quickContract(caseId: string, estimateId: string, planId: string, pattern: { label: string; rate: number }[], dates?: { start?: string; end?: string; contract?: string }) {
  const id = createContract(caseId, estimateId, planId, pattern, dates?.contract);
  if (dates?.start || dates?.end) {
    update((d) => {
      const c = d.contracts.find((x) => x.id === id);
      if (!c) return;
      if (dates.start) c.startDate = dates.start;
      if (dates.end) c.endDate = dates.end;
      // 標準ルールは着工日で着手金が変わるので、日付が決まってから計算し直す
      if (!pattern.length) c.payments = standardPayments(c.total, c.contractDate, c.startDate, c.endDate).map((p) => ({ ...p, id: uid("pay") }));
    });
  }
  submitContract(id);
  const closed = can(currentUser().role, "estimate.approve");
  if (closed) approveContract(id);
  ensureSiteSheet(caseId);
  return { contractId: id, closed };
}

// ───── 外注発注書 ─────
export function createSubOrders(input: { caseId: string; contractId?: string; estimateId: string; planId: string; drafts: VendorDraft[]; issueDate: string; customerName: string; siteAddress: string; startDate?: string; endDate?: string }) {
  const s = getState();
  const est = s.estimates.find((e) => e.id === input.estimateId);
  const plan = est?.plans.find((p) => p.id === input.planId);
  const numbers = s.subOrders.map((o) => o.number);
  const ids: string[] = [];
  const created: SubOrder[] = input.drafts.map((dr) => {
    const number = nextSubOrderNumber(input.issueDate, numbers);
    numbers.push(number);
    const id = uid("so");
    ids.push(id);
    const t = nowIso();
    return {
      id,
      caseId: input.caseId,
      contractId: input.contractId,
      estimateId: input.estimateId,
      planId: input.planId,
      number,
      status: "案",
      subcontractorId: dr.vendor.id,
      subcontractorName: dr.vendor.name,
      trades: dr.trades,
      issueDate: input.issueDate,
      workName: defaultWorkName(input.customerName, dr.trades, plan),
      siteAddress: input.siteAddress,
      startDate: input.startDate,
      endDate: input.endDate,
      paymentTerms: dr.vendor.paymentTerms,
      lines: structuredClone(dr.lines),
      notes: [...dr.notes],
      createdBy: s.currentUserId,
      createdAt: t,
      updatedAt: t,
    };
  });
  update(
    (d) => {
      // 同じ見積・同じ業者の「案」は作り直す
      const replace = new Set(created.map((o) => o.subcontractorId));
      d.subOrders = d.subOrders.filter((o) => !(o.status === "案" && o.estimateId === input.estimateId && o.planId === input.planId && replace.has(o.subcontractorId)));
      d.subOrders.unshift(...created);
    },
    { action: "外注発注書を作成", entity: "subOrder", detail: created.map((o) => `${o.subcontractorName} ${o.number}`).join("、") },
  );
  return ids;
}

export function patchSubOrder(id: string, fn: (o: SubOrder) => void, audit?: string) {
  update(
    (d) => {
      const o = d.subOrders.find((x) => x.id === id);
      if (!o) return;
      fn(o);
      o.updatedAt = nowIso();
    },
    audit ? { action: audit, entity: "subOrder", entityId: id } : undefined,
  );
}

export function approveSubOrder(id: string) {
  const u = currentUser();
  if (!can(u.role, "order.approve")) throw new Error("発注の承認は店長・管理者のみ可能です");
  patchSubOrder(
    id,
    (o) => {
      o.status = "承認済";
      o.approvedBy = u.id;
      o.approvedAt = nowIso();
    },
    "外注発注を承認",
  );
}

export function deleteSubOrder(id: string) {
  update((d) => void (d.subOrders = d.subOrders.filter((o) => !(o.id === id && o.status === "案"))), { action: "外注発注書（案）を削除", entity: "subOrder", entityId: id });
}

// ───── 現場管理シート ─────
/** 現場シート・発注書の元にする見積とプラン：シートで選んだもの → 契約 → 採用プラン → 最新の見積の1つ目 */
export function sourcePlan(caseId: string, pick?: { estimateId: string; planId: string }) {
  const s = getState();
  const ct = s.contracts.filter((x) => x.caseId === caseId && x.status !== "取消").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const ests = s.estimates.filter((e) => e.caseId === caseId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const ref = pick ?? (ct ? { estimateId: ct.estimateId, planId: ct.planId } : undefined);
  const est = ref ? s.estimates.find((e) => e.id === ref.estimateId) : ests.find((e) => e.status !== "失効");
  const plan = (ref && est?.plans.find((p) => p.id === ref.planId)) || est?.plans.find((p) => p.id === est.chosenPlanId) || est?.plans[0];
  return { ct, est, plan };
}

/** 見積のうち、進めるプランを選ぶ */
export function chooseEstimatePlan(estimateId: string, planId: string) {
  update(
    (d) => {
      const e = d.estimates.find((x) => x.id === estimateId);
      if (e && e.plans.some((p) => p.id === planId)) e.chosenPlanId = planId;
    },
    { action: "進めるプランを選択", entity: "estimate", entityId: estimateId, detail: planId },
  );
}

export function siteContext(caseId: string, pick?: { estimateId: string; planId: string }): SiteContext {
  const s = getState();
  const c = s.cases.find((x) => x.id === caseId);
  const cu = c && s.customers.find((x) => x.id === c.customerId);
  const pr = c && s.properties.find((x) => x.id === c.propertyId);
  const { ct, est, plan } = sourcePlan(caseId, pick);
  return {
    siteNo: est?.number,
    customerName: cu?.name,
    phone: cu?.phone,
    siteAddress: pr?.address || cu?.address,
    startDate: ct?.startDate,
    endDate: ct?.endDate,
    manager: s.company.siteManager?.trim() || (c?.constructionUserId ? s.users.find((u) => u.id === c.constructionUserId)?.name : undefined),
    plan,
    colors: ct?.colors,
    specialNote: ct?.specialNote ?? "",
  };
}

export function ensureSiteSheet(caseId: string): string {
  const s = getState();
  const found = s.siteSheets.find((x) => x.caseId === caseId);
  if (found) return found.id;
  const id = uid("ss");
  const sheet = autoFillSiteSheet(blankSiteSheet(id, caseId, todayIso(), nowIso()), siteContext(caseId));
  const src = sourcePlan(caseId);
  if (src.est && src.plan) sheet.source = { estimateId: src.est.id, planId: src.plan.id };
  update((d) => void d.siteSheets.push(sheet), { action: "現場管理シートを作成", entity: "siteSheet", entityId: id });
  return id;
}

export function patchSiteSheet(id: string, fn: (s: SiteSheet) => void) {
  update((d) => {
    const x = d.siteSheets.find((y) => y.id === id);
    if (!x) return;
    fn(x);
    x.updatedAt = nowIso();
  });
}

/** 現場シートの元にするプランを変えて、プランから決まる欄を入れ直す（手で書いた欄はそのまま） */
export function setSiteSheetPlan(id: string, estimateId: string, planId: string) {
  update(
    (d) => {
      const i = d.siteSheets.findIndex((y) => y.id === id);
      if (i < 0) return;
      const sh = d.siteSheets[i];
      const source = { estimateId, planId };
      d.siteSheets[i] = { ...autoFillSiteSheet({ ...sh, source }, siteContext(sh.caseId, source), false, true), source, updatedAt: nowIso() };
    },
    { action: "現場シートのプランを変更", entity: "siteSheet", entityId: id },
  );
}

export function refillSiteSheet(id: string) {
  update(
    (d) => {
      const i = d.siteSheets.findIndex((y) => y.id === id);
      if (i < 0) return;
      d.siteSheets[i] = { ...autoFillSiteSheet(d.siteSheets[i], siteContext(d.siteSheets[i].caseId, d.siteSheets[i].source)), updatedAt: nowIso() };
    },
    { action: "現場管理シートを自動で入れ直し", entity: "siteSheet", entityId: id },
  );
}

/** 発注書の元の見積・業者（見積から取り込み直すときに使う） */
export function orderSource(orderId: string) {
  const s = getState();
  const o = s.subOrders.find((x) => x.id === orderId);
  const est = s.estimates.find((e) => e.id === o?.estimateId);
  const plan = est?.plans.find((p) => p.id === o?.planId) ?? est?.plans.find((p) => p.id === est.chosenPlanId) ?? est?.plans[0];
  const vendor = s.subcontractors.find((v) => v.id === o?.subcontractorId) ?? s.subcontractors.find((v) => v.name === o?.subcontractorName);
  return { o, est, plan, vendor };
}

/** 見積から取り込み直す：見積の今の内容・業者の今の単価表で行を作り直す（承認済・発注済は「案」に戻す） */
export function refreshSubOrder(orderId: string, keepManual: boolean): OrderRefresh {
  const s = getState();
  const { o, plan, vendor } = orderSource(orderId);
  if (!o) throw new Error("発注書が見つかりません");
  if (!plan) throw new Error("この発注書の元の見積が見つかりません（外部から取り込んだ発注書は取り込み直せません）");
  if (!vendor) throw new Error("発注先の業者が協力業者に登録されていません");
  const d = s.settings.costDefaults;
  const r = refreshOrderLines(o, plan, vendor, { keepManual, roofOnlyOverhead: d?.roofOnlyOverhead, amadoPerSheet: d?.amadoPerSheet, wallPrepPerM2: d?.wallPrepPerM2 });
  patchSubOrder(
    orderId,
    (x) => {
      x.lines = r.lines;
      x.notes = r.notes;
      if (x.status !== "案") {
        x.status = "案";
        x.approvedBy = undefined;
        x.approvedAt = undefined;
        x.orderedAt = undefined;
      }
    },
    `発注書を見積から取り込み直し（追加${r.added.length}・削除${r.removed.length}・変更${r.changed.length}）`,
  );
  return r;
}
