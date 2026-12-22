"use client";
import { syncAdditionAfterEdit } from "./actions-additions";
/**
 * 業務操作（ユースケース）。画面はここを通してデータを変更する。
 * 本番ではこれらをサーバー側 API（Server Actions / Route Handlers + RLS）に置き換える。
 */
import { getState, update } from "./state";
import { idb } from "./idb";
import { addDays, nowIso, todayIso, uid } from "../util/id";
import { emptyPartSurvey } from "../domain/diagnosis";
import { applyFacts as applyFactsDomain } from "../domain/report-apply";
import { contractFigures, rescalePayments } from "../domain/sales";
import { can } from "../domain/permissions";
import type { EstimateSettings, Paint as PaintT, WorkItem as WorkItemT, PlanTemplate as PlanT } from "../domain/types";
import type {
  AiUsage,
  Case,
  Customer,
  Estimate,
  EstimatePlan,
  Finding,
  InquirySource,
  Media,
  PartKey,
  PartSurvey,
  Property,
  Report,
  Survey,
} from "../domain/types";

export function currentUser() {
  const s = getState();
  return s.users.find((u) => u.id === s.currentUserId)!;
}

// ───── 顧客・物件・案件 ─────
export function createCustomerWithCase(input: {
  customer: Omit<Customer, "id" | "storeId" | "createdAt" | "updatedAt">;
  property: Omit<Property, "id" | "customerId" | "createdAt" | "updatedAt" | "quantities" | "drawingMediaIds" | "name" | "address"> & { name?: string; address?: string };
  caseTitle?: string;
  salesUserId?: string;
  source?: InquirySource;
}) {
  const t = nowIso();
  const u = currentUser();
  const customerId = uid("cu");
  const propertyId = uid("pr");
  const caseId = uid("cs");
  const propName = input.property.name || `${input.customer.name} 様邸`;
  update(
    (d) => {
      d.customers.unshift({ ...input.customer, id: customerId, storeId: u.storeId, createdAt: t, updatedAt: t });
      d.properties.unshift({ ...input.property, name: propName, address: input.property.address || input.customer.address || "", id: propertyId, customerId, quantities: {}, drawingMediaIds: [], createdAt: t, updatedAt: t });
      d.cases.unshift({
        id: caseId,
        storeId: u.storeId,
        customerId,
        propertyId,
        title: input.caseTitle || `${propName} 外装リフォーム工事`,
        status: "問合せ",
        salesUserId: input.salesUserId ?? u.id,
        inquiryDate: todayIso(),
        source: input.source,
        nextActionDate: todayIso(),
        nextAction: "現地調査の日程を決める",
        createdBy: u.id,
        createdAt: t,
        updatedAt: t,
      });
    },
    { action: "顧客・物件・案件を登録", entity: "case", entityId: caseId, detail: input.customer.name },
  );
  return { customerId, propertyId, caseId };
}

export function addCaseForProperty(propertyId: string, title: string) {
  const s = getState();
  const p = s.properties.find((x) => x.id === propertyId)!;
  const id = uid("cs");
  const t = nowIso();
  update(
    (d) => {
      d.cases.unshift({ id, storeId: currentUser().storeId, customerId: p.customerId, propertyId, title, status: "問合せ", salesUserId: d.currentUserId, inquiryDate: todayIso(), createdBy: d.currentUserId, createdAt: t, updatedAt: t });
    },
    { action: "案件を追加", entity: "case", entityId: id, detail: title },
  );
  return id;
}

export function patchCustomer(id: string, patch: Partial<Customer>) {
  update((d) => {
    const c = d.customers.find((x) => x.id === id);
    if (c) Object.assign(c, patch, { updatedAt: nowIso() });
  });
}

export function patchProperty(id: string, patch: Partial<Property>) {
  update((d) => {
    const p = d.properties.find((x) => x.id === id);
    if (p) Object.assign(p, patch, { updatedAt: nowIso() });
  });
}

export function patchCase(id: string, patch: Partial<Case>, auditAction?: string) {
  update(
    (d) => {
      const c = d.cases.find((x) => x.id === id);
      if (c) Object.assign(c, patch, { updatedAt: nowIso() });
    },
    auditAction ? { action: auditAction, entity: "case", entityId: id, detail: JSON.stringify(patch) } : undefined,
  );
}

function advanceCase(d: ReturnType<typeof getState>, caseId: string, to: Case["status"]) {
  const order: Case["status"][] = ["問合せ", "現地調査", "診断書作成", "見積作成", "提出済", "商談中", "契約", "施工中", "完工"];
  const c = d.cases.find((x) => x.id === caseId);
  if (!c || c.status === "失注") return;
  if (order.indexOf(to) > order.indexOf(c.status)) {
    c.status = to;
    c.updatedAt = nowIso();
  }
}

// ───── 現地調査 ─────
export function ensureSurvey(caseId: string): Survey {
  const s = getState();
  const found = s.surveys.find((x) => x.caseId === caseId);
  if (found) return found;
  const t = nowIso();
  const sv: Survey = { id: uid("sv"), caseId, surveyDate: todayIso(), surveyorId: s.currentUserId, parts: {}, overallNote: "", createdAt: t, updatedAt: t };
  update(
    (d) => {
      d.surveys.push(sv);
      advanceCase(d, caseId, "現地調査");
      const c = d.cases.find((x) => x.id === caseId);
      if (c && !c.surveyDate) c.surveyDate = sv.surveyDate;
    },
    { action: "現地調査を開始", entity: "survey", entityId: sv.id },
  );
  return sv;
}

export function patchSurvey(caseId: string, fn: (s: Survey) => void) {
  update((d) => {
    const sv = d.surveys.find((x) => x.caseId === caseId);
    if (sv) {
      fn(sv);
      sv.updatedAt = nowIso();
    }
  });
}

export function patchPart(caseId: string, part: PartKey, fn: (p: PartSurvey) => void) {
  patchSurvey(caseId, (sv) => {
    const p = (sv.parts[part] ??= emptyPartSurvey());
    fn(p);
    if (p.status === "未調査") p.status = "調査中";
  });
}

// ───── メディア ─────
/** 写真は長辺2400pxに縮小して保存（容量・通信量の削減）。原寸保存は本番Storageで対応 */
async function downscaleImage(file: Blob, maxSide = 2400): Promise<{ blob: Blob; width?: number; height?: number }> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") return { blob: file };
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    if (scale === 1 && file.size < 3_000_000) return { blob: file, width: w, height: h };
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b ?? file), "image/jpeg", 0.86));
    return { blob, width: w, height: h };
  } catch {
    return { blob: file };
  }
}

export async function addMediaFiles(caseId: string, files: File[], meta: Partial<Media>) {
  const created: Media[] = [];
  for (const f of files) {
    const kind: Media["kind"] = f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "audio" : f.type.startsWith("image/") ? "photo" : "document";
    const { blob, width, height } = kind === "photo" ? await downscaleImage(f) : { blob: f as Blob, width: undefined, height: undefined };
    const id = uid("md");
    const blobKey = `blob-${id}`;
    await idb.putBlob(blobKey, blob);
    created.push({
      id,
      caseId,
      kind,
      blobKey,
      mimeType: blob.type || f.type,
      fileName: f.name,
      deteriorationTypes: [],
      caption: "",
      takenAt: f.lastModified ? new Date(f.lastModified).toISOString() : nowIso(),
      uploadedAt: nowIso(),
      uploadedBy: getState().currentUserId,
      useInReport: kind === "photo",
      width,
      height,
      ...meta,
    });
  }
  update(
    (d) => {
      d.media.push(...created);
    },
    { action: `メディアを${created.length}件登録`, entity: "media", detail: created.map((m) => m.fileName).join(", ") },
  );
  return created;
}

export async function addAudioNote(caseId: string, blob: Blob, part: PartKey) {
  const [m] = await addMediaFiles(caseId, [new File([blob], `音声メモ_${Date.now()}.webm`, { type: blob.type || "audio/webm" })], { part, kind: "audio", useInReport: false });
  return m;
}

export function patchMedia(id: string, patch: Partial<Media>) {
  update((d) => {
    const m = d.media.find((x) => x.id === id);
    if (m) Object.assign(m, patch);
  });
}

export async function saveAnnotation(mediaId: string, blob: Blob) {
  const key = `blob-${mediaId}-annot-${Date.now()}`;
  await idb.putBlob(key, blob);
  update(
    (d) => {
      const m = d.media.find((x) => x.id === mediaId);
      if (m) m.annotatedBlobKey = key;
    },
    { action: "写真に書き込み", entity: "media", entityId: mediaId },
  );
}

export async function deleteMedia(id: string) {
  const m = getState().media.find((x) => x.id === id);
  if (!m) return;
  update(
    (d) => {
      d.media = d.media.filter((x) => x.id !== id);
      for (const r of d.reports) for (const s of r.sections) s.photoIds = s.photoIds.filter((p) => p !== id);
    },
    { action: "メディアを削除", entity: "media", entityId: id, detail: m.fileName },
  );
  await idb.deleteBlob(m.blobKey).catch(() => {});
  if (m.annotatedBlobKey) await idb.deleteBlob(m.annotatedBlobKey).catch(() => {});
}

// ───── 所見（AI候補・担当者確定） ─────
export function addFindings(list: Omit<Finding, "id" | "createdAt">[]) {
  const t = nowIso();
  update(
    (d) => {
      for (const f of list) d.findings.push({ ...f, id: uid("fd"), createdAt: t });
    },
    { action: `劣化所見を${list.length}件追加`, entity: "finding" },
  );
}

export function reviewFinding(id: string, patch: Partial<Finding>, action: string) {
  update(
    (d) => {
      const f = d.findings.find((x) => x.id === id);
      if (f) Object.assign(f, patch, { reviewedBy: d.currentUserId, reviewedAt: nowIso() });
    },
    { action, entity: "finding", entityId: id },
  );
}

export function deleteFinding(id: string) {
  update((d) => void (d.findings = d.findings.filter((f) => f.id !== id)), { action: "所見を削除", entity: "finding", entityId: id });
}

// ───── 診断報告書 ─────
export function saveNewReport(r: Omit<Report, "id" | "createdAt" | "updatedAt" | "createdBy" | "version">) {
  const s = getState();
  const prev = s.reports.filter((x) => x.caseId === r.caseId);
  const id = uid("rp");
  const t = nowIso();
  update(
    (d) => {
      d.reports.push({ ...r, id, version: prev.length + 1, createdBy: d.currentUserId, createdAt: t, updatedAt: t });
      advanceCase(d, r.caseId, "診断書作成");
    },
    { action: "診断報告書の下書きを作成", entity: "report", entityId: id, detail: r.generatedBy },
  );
  return id;
}

export function patchReport(id: string, fn: (r: Report) => void, audit?: string) {
  update(
    (d) => {
      const r = d.reports.find((x) => x.id === id);
      if (r) {
        fn(r);
        r.updatedAt = nowIso();
      }
    },
    audit ? { action: audit, entity: "report", entityId: id } : undefined,
  );
}

// ───── 見積 ─────
export function nextEstimateNumber(): string {
  const s = getState();
  const ymd = todayIso().replace(/-/g, "").slice(2);
  const n = s.estimates.filter((e) => e.number.includes(ymd)).length + 1;
  return `NK-${ymd}-${String(n).padStart(3, "0")}`;
}

export function createEstimate(input: { caseId: string; title: string; workType: string; plans: EstimatePlan[]; instruction?: string; parseNotes: string[]; linkedReportId?: string }) {
  const s = getState();
  const id = uid("es");
  const t = nowIso();
  const today = todayIso();
  const est: Estimate = {
    id,
    caseId: input.caseId,
    number: nextEstimateNumber(),
    revision: 1,
    title: input.title,
    status: "下書き",
    workType: input.workType,
    issueDate: today,
    validUntil: addDays(today, s.settings.validDays),
    plans: input.plans,
    instruction: input.instruction,
    parseNotes: input.parseNotes,
    linkedReportId: input.linkedReportId,
    createdBy: s.currentUserId,
    createdAt: t,
    updatedAt: t,
  };
  update(
    (d) => {
      d.estimates.push(est);
      advanceCase(d, input.caseId, "見積作成");
    },
    { action: "見積を作成", entity: "estimate", entityId: id, detail: `${input.plans.length}プラン` },
  );
  return id;
}

export function patchEstimate(id: string, fn: (e: Estimate) => void, audit?: { action: string; detail?: string }) {
  update(
    (d) => {
      const e = d.estimates.find((x) => x.id === id);
      if (e) {
        fn(e);
        e.updatedAt = nowIso();
        if (e.addition) syncAdditionAfterEdit(d, e.id);
        syncContractsFromEstimate(d, e);
      }
    },
    audit ? { action: audit.action, entity: "estimate", entityId: id, detail: audit.detail } : undefined,
  );
}

/** 版管理：現在の見積を複製して新しい版を作る（旧版は変更不可で保持） */
export function reviseEstimate(id: string) {
  const s = getState();
  const src = s.estimates.find((x) => x.id === id)!;
  const sameRoot = s.estimates.filter((e) => e.number === src.number);
  const newId = uid("es");
  const t = nowIso();
  update(
    (d) => {
      d.estimates.push({
        ...structuredClone(src),
        id: newId,
        parentId: src.id,
        revision: Math.max(...sameRoot.map((e) => e.revision)) + 1,
        status: "下書き",
        approvedAt: undefined,
        approvedBy: undefined,
        submittedAt: undefined,
        rejectReason: undefined,
        createdBy: d.currentUserId,
        createdAt: t,
        updatedAt: t,
      });
    },
    { action: "見積の新しい版を作成", entity: "estimate", entityId: newId, detail: `元: ${src.number} 第${src.revision}版` },
  );
  return newId;
}

/** 既存見積の複製（別案件や別見積として） */
export function duplicateEstimate(id: string, toCaseId?: string) {
  const s = getState();
  const src = s.estimates.find((x) => x.id === id)!;
  const newId = uid("es");
  const t = nowIso();
  update(
    (d) => {
      d.estimates.push({
        ...structuredClone(src),
        id: newId,
        caseId: toCaseId ?? src.caseId,
        number: nextEstimateNumber(),
        revision: 1,
        parentId: undefined,
        status: "下書き",
        approvedAt: undefined,
        approvedBy: undefined,
        submittedAt: undefined,
        plans: src.plans.map((p) => ({ ...structuredClone(p), id: uid("pl"), lines: p.lines.map((l) => ({ ...l, id: uid("ln"), confirmed: false })) })),
        createdBy: d.currentUserId,
        createdAt: t,
        updatedAt: t,
      });
    },
    { action: "見積を複製", entity: "estimate", entityId: newId, detail: `複製元: ${src.number}` },
  );
  return newId;
}

export function logAiUsage(u: Omit<AiUsage, "id" | "at" | "userId">) {
  update((d) => {
    d.aiUsage.unshift({ ...u, id: uid("ai"), at: nowIso(), userId: d.currentUserId });
  });
}

export { advanceCase };

// ───── マスター（管理者のみ・変更履歴を記録） ─────

function assertMasterEditor() {
  const u = currentUser();
  if (!can(u.role, "masters.edit")) throw new Error("単価マスターの変更は管理者のみ可能です");
}

const PRICE_FIELDS = new Set(["unitPrice", "pricePerCan", "costPerCan", "cost", "coverageMin", "coverageMax", "canKg", "lossRate"]);

export function patchWorkItem(id: string, patch: Partial<WorkItemT>, reason?: string) {
  assertMasterEditor();
  update(
    (d) => {
      const w = d.workItems.find((x) => x.id === id);
      if (!w) return;
      for (const [k, v] of Object.entries(patch)) {
        const old = (w as unknown as Record<string, unknown>)[k];
        if (PRICE_FIELDS.has(k) && JSON.stringify(old) !== JSON.stringify(v))
          d.priceHistory.unshift({ id: uid("ph"), masterType: "workItem", masterId: id, masterName: w.name, field: k, oldValue: JSON.stringify(old), newValue: JSON.stringify(v), reason, changedBy: d.currentUserId, changedAt: nowIso() });
      }
      Object.assign(w, patch);
    },
    { action: "工事項目マスターを変更", entity: "workItem", entityId: id, detail: JSON.stringify(patch) },
  );
}

export function addWorkItem(w: WorkItemT) {
  assertMasterEditor();
  update((d) => void d.workItems.push(w), { action: "工事項目マスターを追加", entity: "workItem", entityId: w.id, detail: w.name });
}

export function patchPaint(id: string, patch: Partial<PaintT>, reason?: string) {
  assertMasterEditor();
  update(
    (d) => {
      const p = d.paints.find((x) => x.id === id);
      if (!p) return;
      for (const [k, v] of Object.entries(patch)) {
        const old = (p as unknown as Record<string, unknown>)[k];
        if (PRICE_FIELDS.has(k) && old !== v)
          d.priceHistory.unshift({ id: uid("ph"), masterType: "paint", masterId: id, masterName: p.name, field: k, oldValue: String(old), newValue: String(v), reason, changedBy: d.currentUserId, changedAt: nowIso() });
      }
      Object.assign(p, patch);
    },
    { action: "塗料マスターを変更", entity: "paint", entityId: id, detail: JSON.stringify(patch) },
  );
}

export function addPaint(p: PaintT) {
  assertMasterEditor();
  update((d) => void d.paints.push(p), { action: "塗料マスターを追加", entity: "paint", entityId: p.id, detail: p.name });
}

export function patchPlanTemplate(id: string, patch: Partial<PlanT>) {
  assertMasterEditor();
  update(
    (d) => {
      const p = d.plans.find((x) => x.id === id);
      if (p) Object.assign(p, patch);
    },
    { action: "プランテンプレートを変更", entity: "plan", entityId: id, detail: JSON.stringify(patch) },
  );
}

export function patchSettings(patch: Partial<EstimateSettings>) {
  assertMasterEditor();
  update(
    (d) => {
      for (const [k, v] of Object.entries(patch)) {
        const old = (d.settings as unknown as Record<string, unknown>)[k];
        if (JSON.stringify(old) !== JSON.stringify(v))
          d.priceHistory.unshift({ id: uid("ph"), masterType: "settings", masterId: "settings", masterName: "計算設定", field: k, oldValue: JSON.stringify(old), newValue: JSON.stringify(v), changedBy: d.currentUserId, changedAt: nowIso() });
      }
      Object.assign(d.settings, patch);
    },
    { action: "見積計算設定を変更", entity: "settings", detail: JSON.stringify(patch) },
  );
}

/** 案件にひもづくデータの件数（削除の確認用） */
export function caseFootprint(caseId: string) {
  const s = getState();
  const c = s.cases.find((x) => x.id === caseId);
  const others = c ? s.cases.filter((x) => x.id !== caseId && x.customerId === c.customerId).length : 0;
  return {
    surveys: s.surveys.filter((x) => x.caseId === caseId).length,
    media: s.media.filter((x) => x.caseId === caseId).length,
    reports: s.reports.filter((x) => x.caseId === caseId).length,
    estimates: s.estimates.filter((x) => x.caseId === caseId).length,
    contracts: s.contracts.filter((x) => x.caseId === caseId).length,
    signed: s.contracts.filter((x) => x.caseId === caseId && x.status === "締結済").length,
    subOrders: s.subOrders.filter((x) => x.caseId === caseId).length,
    contacts: s.contacts.filter((x) => x.caseId === caseId).length,
    /** このお客様の他の案件の数（0ならお客様・物件も消せる） */
    otherCases: others,
  };
}

/**
 * 案件を削除する（調査・写真・診断・報告書・見積・契約・発注書・現場シート・連絡履歴・進捗・経営管理の自動計上も一緒に）。
 * withCustomer：このお客様に他の案件が無ければ、お客様・物件も消す。
 */
export function deleteCase(caseId: string, opts: { withCustomer: boolean }) {
  const s = getState();
  const c = s.cases.find((x) => x.id === caseId);
  if (!c) return;
  const others = s.cases.some((x) => x.id !== caseId && x.customerId === c.customerId);
  const propOthers = s.cases.some((x) => x.id !== caseId && x.propertyId === c.propertyId);
  const name = s.customers.find((x) => x.id === c.customerId)?.name;
  update(
    (d) => {
      const keep = <T extends { caseId?: string }>(xs: T[]) => xs.filter((x) => x.caseId !== caseId);
      d.cases = d.cases.filter((x) => x.id !== caseId);
      d.surveys = keep(d.surveys);
      d.media = keep(d.media);
      d.findings = keep(d.findings);
      d.reports = keep(d.reports);
      d.estimates = keep(d.estimates);
      d.contracts = keep(d.contracts);
      d.orders = keep(d.orders);
      d.subOrders = keep(d.subOrders);
      d.siteSheets = keep(d.siteSheets);
      d.contacts = keep(d.contacts);
      d.andonTracks = keep(d.andonTracks);
      // 契約から自動で入っていた経営管理の案件も外す（手入力・COATEXの案件はそのまま）
      d.mqProjects = d.mqProjects.filter((x) => x.caseId !== caseId);
      if (opts.withCustomer && !others) {
        d.customers = d.customers.filter((x) => x.id !== c.customerId);
        d.properties = d.properties.filter((x) => x.customerId !== c.customerId);
      } else if (opts.withCustomer && !propOthers) {
        d.properties = d.properties.filter((x) => x.id !== c.propertyId);
      }
    },
    { action: "案件を削除", entity: "case", entityId: caseId, detail: `${name ?? ""} ${c.title}` },
  );
}

/** 作ってある報告書（PDF・写真）を取り込む。取り込んだ時点で「確定」扱い（中身はAIが決めない） */
export async function importReportFile(caseId: string, file: File, title?: string): Promise<string> {
  const s = getState();
  const id = uid("rp");
  const t = nowIso();
  const blobKey = `blob-${id}`;
  await idb.putBlob(blobKey, file);
  const prev = s.reports.filter((x) => x.caseId === caseId);
  update(
    (d) => {
      d.reports.unshift({
        id,
        caseId,
        version: prev.length + 1,
        status: "確定",
        orientation: "portrait",
        title: title?.trim() || file.name.replace(/\.[^.]+$/, "") || "現地調査報告書",
        reportDate: todayIso(),
        sections: [],
        ratings: {},
        generatedBy: "取り込み",
        importedFile: { blobKey, fileName: file.name, mimeType: file.type || "application/pdf" },
        createdBy: d.currentUserId,
        createdAt: t,
        updatedAt: t,
        approvedBy: d.currentUserId,
        approvedAt: t,
      });
      advanceCase(d, caseId, "診断書作成");
    },
    { action: "現地調査報告書を取り込み", entity: "report", entityId: id, detail: file.name },
  );
  return id;
}

/** 案件登録（新しいお客様 or 登録済みのお客様） */
export function registerCase(v: {
  customerId?: string;
  customer?: { name: string; kana?: string; phone?: string; email?: string; address?: string };
  property?: { builtYear?: number; floors?: number; wallMaterial?: string; roofMaterial?: string; buildingType?: string };
  title?: string;
  source?: InquirySource;
  inquiryDate?: string;
  surveyDate?: string;
  salesUserId?: string;
  constructionUserId?: string;
  memo?: string;
  subcontract?: boolean;
  /** COATEX（経営管理）にすでにある案件を使う */
  mqProjectId?: string;
}): string {
  let caseId: string;
  if (v.customerId) {
    const s = getState();
    const prop = s.properties.find((p) => p.customerId === v.customerId);
    const cu = s.customers.find((c) => c.id === v.customerId);
    if (prop) caseId = addCaseForProperty(prop.id, v.title || `${prop.name} 外装リフォーム工事`);
    else
      caseId = createCustomerWithCase({ customer: { name: cu?.name ?? "" }, property: { buildingType: "戸建", structure: "" }, caseTitle: v.title }).caseId;
  } else {
    caseId = createCustomerWithCase({
      customer: { name: v.customer!.name.trim(), kana: v.customer!.kana, phone: v.customer!.phone, email: v.customer!.email, address: v.customer!.address },
      property: { buildingType: v.property?.buildingType ?? "戸建", structure: "", builtYear: v.property?.builtYear, floors: v.property?.floors, wallMaterial: v.property?.wallMaterial, roofMaterial: v.property?.roofMaterial },
      caseTitle: v.title || undefined,
      source: v.source,
      salesUserId: v.salesUserId,
    }).caseId;
  }
  update((d) => {
    const c = d.cases.find((x) => x.id === caseId);
    if (!c) return;
    if (v.source) c.source = v.source;
    if (v.inquiryDate !== undefined) c.inquiryDate = v.inquiryDate || undefined;
    if (v.surveyDate) {
      c.surveyDate = v.surveyDate;
      c.nextActionDate = v.surveyDate;
      c.nextAction = "現地調査";
    }
    if (v.salesUserId) c.salesUserId = v.salesUserId;
    if (v.constructionUserId) c.constructionUserId = v.constructionUserId;
    if (v.memo) c.memo = v.memo;
    if (v.subcontract) c.subcontract = true;
    if (v.mqProjectId) {
      const p = d.mqProjects.find((x) => x.id === v.mqProjectId && !x.contractId);
      if (p) {
        c.mqProjectId = p.id;
        p.caseId = c.id;
      }
    }
  });
  return caseId;
}

/** 取り込んだ報告書から読み取った内容のうち、担当者が選んだものを記入する */
export function applyReportFacts(caseId: string, reportId: string | undefined, facts: import("../domain/report-extract").ReportFacts, ids: string[]): number {
  let n = 0;
  const set = new Set(ids);
  update(
    (d) => {
      n = applyFactsDomain(d, facts, caseId, reportId, set, nowIso(), () => uid("sv"));
      if (n) advanceCase(d, caseId, "診断書作成");
    },
    { action: "報告書の内容を案件に記入", entity: "case", entityId: caseId, detail: `${ids.length}項目` },
  );
  return n;
}

/**
 * 見積を直したら、その見積から作った契約にも反映する。
 * - 原価（社内の数字）はいつでも最新にする（経営管理の仮計上もこれを使う）
 * - 金額（契約時の値引き）は、まだ締結していない契約だけ（締結済は契約金額の調整カードから承認者が直す）
 */
function syncContractsFromEstimate(d: ReturnType<typeof getState>, e: Estimate) {
  for (const c of d.contracts) {
    if (c.estimateId !== e.id || c.status === "取消") continue;
    const plan = e.plans.find((p) => p.id === c.planId);
    if (!plan) continue;
    const f = contractFigures(plan, d.settings);
    if (c.cost !== f.cost) c.cost = f.cost;
    if ((c.status === "下書き" || c.status === "承認待ち") && f.unresolved === 0 && c.total !== f.total) {
      c.payments = rescalePayments(c.payments, c.total, f.total);
      c.subtotal = f.subtotal;
      c.tax = f.tax;
      c.total = f.total;
      c.updatedAt = nowIso();
    }
  }
}
