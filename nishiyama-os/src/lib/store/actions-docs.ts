/**
 * 発注書・請求書・領収書の「外部から取り込む」「不要にする」と、請求書とは別の領収書
 * ファイルは端末内（IndexedDB）に保存し、クラウドモードでは非公開の保管場所に上げる（報告書の取り込みと同じ）。
 */
import { getState, update } from "./state";
import { idb } from "./idb";
import { patchContract } from "./actions-sales";
import { ensureSiteSheet } from "./actions-orders";
import { nextSubOrderNumber } from "../domain/suborder";
import type { DocKind, ImportedFile, Invoice, Receipt } from "../domain/types";
import type { SheetEdits } from "../domain/sheet-edit";
import { nowIso, todayIso, uid } from "../util/id";

const SKIP_PROCS: Record<DocKind, string[]> = { order: ["発注書作成"], invoice: ["着手金請求書", "完工金請求書"], receipt: ["領収書"] };
export const DOC_LABEL: Record<DocKind, string> = { order: "発注書", invoice: "請求書", receipt: "領収書" };

async function saveFile(prefix: string, file: File): Promise<ImportedFile> {
  const blobKey = `blob-${uid(prefix)}`;
  await idb.putBlob(blobKey, file);
  return { blobKey, fileName: file.name, mimeType: file.type || "application/pdf" };
}

/** 外部で作った現場シートを取り込む（シートがまだ無ければ作ってから付ける） */
export async function importSiteSheetFile(caseId: string, file: File): Promise<string> {
  const imported = await saveFile("sf", file);
  const sheetId = ensureSiteSheet(caseId);
  const t = nowIso();
  update(
    (d) => {
      const sh = d.siteSheets.find((x) => x.id === sheetId);
      if (!sh) return;
      const first = !sh.imported?.length;
      sh.imported = [...(sh.imported ?? []), { ...imported, at: t, by: d.currentUserId }];
      if (first) sh.useImported = true;
      sh.updatedAt = t;
    },
    { action: "現場シートを取り込み", entity: "siteSheet", entityId: sheetId, detail: file.name },
  );
  return sheetId;
}

export function removeSiteSheetFile(sheetId: string, blobKey: string) {
  const sh = getState().siteSheets.find((x) => x.id === sheetId);
  const f = sh?.imported?.find((x) => x.blobKey === blobKey);
  update(
    (d) => {
      const x = d.siteSheets.find((y) => y.id === sheetId);
      if (!x) return;
      x.imported = (x.imported ?? []).filter((y) => y.blobKey !== blobKey);
      if (!x.imported.length) x.useImported = false;
      x.updatedAt = nowIso();
    },
    { action: "取り込んだ現場シートを外した", entity: "siteSheet", entityId: sheetId, detail: f?.fileName },
  );
}

/** 取り込んだ現場シートへの書き込みを保存（原本は残す。書き込みを焼き込んだPDFも作っておく） */
export async function saveSiteSheetEdits(sheetId: string, blobKey: string, edits: SheetEdits, pdf: Blob | null) {
  const editedBlobKey = pdf ? `blob-${uid("sfe")}` : undefined;
  if (pdf && editedBlobKey) await idb.putBlob(editedBlobKey, pdf);
  const sh = getState().siteSheets.find((x) => x.id === sheetId);
  const f = sh?.imported?.find((x) => x.blobKey === blobKey);
  update(
    (d) => {
      const x = d.siteSheets.find((y) => y.id === sheetId);
      const g = x?.imported?.find((y) => y.blobKey === blobKey);
      if (!x || !g) return;
      const t = nowIso();
      if (pdf) Object.assign(g, { edits, editedBlobKey, editedAt: t, editedBy: d.currentUserId });
      else {
        delete g.edits;
        delete g.editedBlobKey;
        delete g.editedAt;
        delete g.editedBy;
      }
      x.updatedAt = t;
    },
    { action: pdf ? "取り込んだ現場シートに書き込み" : "取り込んだ現場シートの書き込みを消した", entity: "siteSheet", entityId: sheetId, detail: f?.fileName },
  );
}

export function setUseImportedSheet(sheetId: string, on: boolean) {
  update((d) => {
    const x = d.siteSheets.find((y) => y.id === sheetId);
    if (x) Object.assign(x, { useImported: on, updatedAt: nowIso() });
  });
}

/** この案件では作らない（不要）にする／戻す。ANDONの工程も不要として進む */
export function setDocSkip(caseId: string, kind: DocKind, reason: string | null) {
  update(
    (d) => {
      const c = d.cases.find((x) => x.id === caseId);
      if (!c) return;
      const m = { ...(c.docSkip ?? {}) };
      if (reason === null) delete m[kind];
      else m[kind] = { reason: reason.trim() || "不要", by: d.currentUserId, at: nowIso() };
      c.docSkip = Object.keys(m).length ? m : undefined;
      c.updatedAt = nowIso();
      // 「不要」から戻したら、自動で不要にしたANDONの工程も未完了に戻す（あとで作れば自動で完了になる）
      if (reason === null) {
        const t = d.andonTracks.find((x) => x.caseId === caseId);
        for (const p of t?.processes ?? [])
          if (SKIP_PROCS[kind].includes(p.name) && p.status === "不要" && p.auto) Object.assign(p, { status: "未完了", auto: undefined, skipReason: undefined, completedAt: undefined, actualAssigneeId: undefined, updatedAt: nowIso() });
      }
    },
    { action: reason === null ? `${DOC_LABEL[kind]}を「不要」から戻す` : `${DOC_LABEL[kind]}を不要にする`, entity: "case", entityId: caseId, detail: reason ?? undefined },
  );
}

/** 外部で作った発注書を取り込む（取り込んだ時点で「発注済」） */
export async function importSubOrderFile(caseId: string, file: File, v: { vendor: string; subcontractorId?: string; number?: string; issueDate?: string; amount?: number | null; workName?: string }): Promise<string> {
  const s = getState();
  const cs = s.cases.find((x) => x.id === caseId);
  if (!cs) throw new Error("案件が見つかりません");
  const imported = await saveFile("so", file);
  const id = uid("so");
  const t = nowIso();
  const issueDate = v.issueDate || todayIso();
  const prop = s.properties.find((p) => p.id === cs.propertyId);
  const ct = s.contracts.find((c) => c.caseId === caseId && c.status !== "取消");
  update(
    (d) => {
      d.subOrders.unshift({
        id,
        caseId,
        contractId: ct?.id,
        number: v.number?.trim() || nextSubOrderNumber(issueDate, d.subOrders.map((x) => x.number)),
        status: "発注済",
        subcontractorId: v.subcontractorId,
        subcontractorName: v.vendor.trim() || "（取り込み）",
        trades: [],
        issueDate,
        workName: v.workName?.trim() || cs.title || "工事",
        siteAddress: prop?.address ?? "",
        paymentTerms: "",
        lines: v.amount ? [{ id: uid("sl"), name: "取り込んだ発注書のとおり", qty: 1, unit: "式", unitPrice: v.amount, basis: "取り込み" }] : [],
        notes: [],
        createdBy: d.currentUserId,
        createdAt: t,
        updatedAt: t,
        approvedBy: d.currentUserId,
        approvedAt: t,
        orderedAt: t,
        imported,
      });
    },
    { action: "発注書を取り込み", entity: "subOrder", entityId: id, detail: `${v.vendor} ${file.name}` },
  );
  return id;
}

/** 外部で作った請求書を取り込む。着手金・完工金なら、その支払条件に結びつける（入金の記録に使う） */
export async function importInvoiceFile(contractId: string, file: File, v: { kind: Invoice["kind"]; number?: string; issueDate?: string; dueDate?: string; amount: number }): Promise<string> {
  const s = getState();
  const c = s.contracts.find((x) => x.id === contractId);
  if (!c) throw new Error("契約が見つかりません");
  const imported = await saveFile("inv", file);
  const id = uid("inv");
  const pays = c.payments;
  const paymentIds = v.kind === "着手金" && pays.length > 1 ? [pays[0].id] : v.kind === "完工金" && pays.length ? [pays[pays.length - 1].id] : [];
  const issueDate = v.issueDate || todayIso();
  const inv: Invoice = {
    id,
    number: v.number?.trim() || `取込-${issueDate.replace(/-/g, "")}`,
    kind: v.kind,
    issueDate,
    dueDate: v.dueDate || issueDate,
    lines: [{ label: `${v.kind}（取り込んだ請求書のとおり）`, amount: v.amount }],
    paymentIds,
    createdBy: s.currentUserId,
    createdAt: nowIso(),
    imported,
  };
  patchContract(contractId, (x) => void (x.invoices = [...(x.invoices ?? []), inv]), `${v.kind}の請求書を取り込み ${file.name}`);
  return id;
}

/** 請求書とは別に領収書を作る（現金で受け取った など）。支払条件を選ぶとその入金も記録する */
export function createReceipt(contractId: string, v: { paidAt: string; amount: number; proviso: string; method?: string; paymentId?: string; issueDate?: string; number?: string }, imported?: ImportedFile): string {
  const s = getState();
  const c = s.contracts.find((x) => x.id === contractId);
  if (!c) throw new Error("契約が見つかりません");
  if (!(v.amount > 0)) throw new Error("金額を入れてください");
  const id = uid("rc");
  const issueDate = v.issueDate || todayIso();
  const all = [...(c.receipts ?? []).map((r) => r.number), ...(c.invoices ?? []).flatMap((i) => (i.receipt ? [i.receipt.number] : []))];
  let n = all.length + 1;
  const base = `R${issueDate.replace(/-/g, "")}`;
  while (all.includes(`${base}-${n}`)) n++;
  const r: Receipt = { id, number: v.number?.trim() || `${base}-${n}`, issueDate, paidAt: v.paidAt, amount: v.amount, proviso: v.proviso.trim() || "工事代金として", method: v.method?.trim() || undefined, paymentId: v.paymentId, imported, createdBy: s.currentUserId, createdAt: nowIso() };
  patchContract(
    contractId,
    (x) => {
      x.receipts = [...(x.receipts ?? []), r];
      const p = v.paymentId ? x.payments.find((y) => y.id === v.paymentId) : undefined;
      if (p && !p.paidAt) {
        p.paidAt = v.paidAt;
        p.paidAmount = v.amount;
      }
    },
    imported ? `領収書を取り込み ${imported.fileName}` : `領収書を作成 ${r.number}`,
  );
  return id;
}

export async function importReceiptFile(contractId: string, file: File, v: { paidAt: string; amount: number; proviso?: string; paymentId?: string; issueDate?: string; number?: string }) {
  const imported = await saveFile("rc", file);
  return createReceipt(contractId, { ...v, proviso: v.proviso ?? "工事代金として" }, imported);
}

export function patchReceipt(contractId: string, receiptId: string, fn: (r: Receipt) => void) {
  patchContract(contractId, (c) => {
    const r = c.receipts?.find((x) => x.id === receiptId);
    if (r) fn(r);
  }, "領収書を修正");
}

export function deleteReceipt(contractId: string, receiptId: string) {
  patchContract(contractId, (c) => void (c.receipts = (c.receipts ?? []).filter((x) => x.id !== receiptId)), "領収書を削除");
}
