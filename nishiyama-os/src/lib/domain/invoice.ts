/**
 * 請求書・領収書の計算（AIを使わない確定的な計算）
 *
 * 着手金のルール（既定・画面で手直しできる）
 *   税込50万円以上 かつ 着工が契約日から1か月以上先 → 税込金額の30%（1万円単位に繰り上げ）
 *   期日は契約日から1か月以内
 * 完工金 = 残り全部（追加工事を含む）。期日は工事完了から10日以内
 */
import type { AdditionalWork, Contract, Invoice, InvoiceLine, PaymentTerm } from "./types";

export const DEPOSIT_MIN_TOTAL = 500_000;
export const DEPOSIT_RATE = 0.3;
export const DEPOSIT_ROUND = 10_000;
export const FINAL_DUE_DAYS = 10;

const pad = (n: number) => String(n).padStart(2, "0");

/** 1か月後（月末をまたぐ日は月末にそろえる） */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(d, last))}`;
}

export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** 着手金の額（ルールに当てはまらなければ 0） */
export function depositAmount(total: number, contractDate: string, startDate: string | undefined): number {
  if (total < DEPOSIT_MIN_TOTAL || !startDate) return 0;
  if (startDate < addMonths(contractDate, 1)) return 0;
  return Math.min(total, Math.ceil((total * DEPOSIT_RATE) / DEPOSIT_ROUND) * DEPOSIT_ROUND);
}

/** 標準ルールの支払条件（着手金＋完工金、または完工金のみ） */
export function standardPayments(total: number, contractDate: string, startDate: string | undefined, endDate: string | undefined): Omit<PaymentTerm, "id">[] {
  const dep = depositAmount(total, contractDate, startDate);
  const finalDue = endDate ? addDaysIso(endDate, FINAL_DUE_DAYS) : undefined;
  if (!dep) return [{ label: "完工金", rate: 1, amount: total, dueDate: finalDue }];
  return [
    { label: "着手金", rate: Math.round((dep / total) * 1000) / 1000, amount: dep, dueDate: addMonths(contractDate, 1) },
    { label: "完工金", rate: Math.round(((total - dep) / total) * 1000) / 1000, amount: total - dep, dueDate: finalDue },
  ];
}

export function additionsTotal(c: Pick<Contract, "additions">): number {
  return (c.additions ?? []).reduce((n, a) => n + a.total, 0);
}

/** ご契約金額（税込・追加工事込み） */
export function grandTotal(c: Pick<Contract, "total" | "additions">): number {
  return c.total + additionsTotal(c);
}

export function makeAddition(name: string, subtotal: number, taxRate: number, date: string, id: string): AdditionalWork {
  const tax = Math.floor(subtotal * taxRate);
  return { id, name, date, subtotal, tax, total: subtotal + tax };
}

/** 税込金額に含まれる消費税（10%） */
export function taxIncluded(total: number, taxRate = 0.1): number {
  return Math.floor((total * taxRate) / (1 + taxRate));
}

/** 請求書No.：契約番号の数字-YYMMDD-連番 */
export function invoiceNumber(c: Pick<Contract, "number" | "invoices">, issueDate: string): string {
  const base = c.number.replace(/\D/g, "") || "0";
  const ymd = issueDate.replace(/-/g, "").slice(2, 8);
  const same = (c.invoices ?? []).filter((i) => i.number.includes(`-${ymd}-`)).length;
  return `${base}-${ymd}-${pad(same + 1)}`;
}

/** 契約の支払条件から、着手金／完工金の請求書の下書きを作る */
export function draftInvoice(c: Contract, kind: Invoice["kind"], issueDate: string, actualEnd?: string): Omit<Invoice, "id" | "createdBy" | "createdAt"> {
  const pays = c.payments;
  const deposit = pays.length > 1 ? pays[0] : undefined;
  const final = pays[pays.length - 1];
  const adds = c.additions ?? [];
  let lines: InvoiceLine[] = [];
  let paymentIds: string[] = [];
  let dueDate = issueDate;
  if (kind === "着手金" && deposit) {
    lines = [{ label: deposit.label, amount: deposit.amount }];
    paymentIds = [deposit.id];
    dueDate = deposit.dueDate ?? addMonths(c.contractDate, 1);
  } else if (kind === "完工金" && final) {
    // 完工金の支払条件には追加工事分も入っている → 本契約分と追加工事に分けて書く
    const addSum = adds.reduce((n, a) => n + a.total, 0);
    const middle = pays.slice(deposit ? 1 : 0, -1).filter((p) => !p.paidAt);
    const mainPart = final.amount - addSum + middle.reduce((n, p) => n + p.amount, 0);
    lines = [{ label: adds.length ? `完工金（${c.planName}）` : final.label, amount: mainPart }, ...adds.map((a) => ({ label: `完工金（追加工事：${a.name}）`, amount: a.total }))];
    paymentIds = [...middle.map((p) => p.id), final.id];
    const end = actualEnd ?? c.endDate;
    dueDate = end ? addDaysIso(end, FINAL_DUE_DAYS) : addDaysIso(issueDate, FINAL_DUE_DAYS);
  } else {
    lines = [{ label: "ご請求", amount: 0 }];
  }
  return {
    number: invoiceNumber(c, issueDate),
    kind,
    issueDate,
    dueDate,
    lines,
    paymentIds,
    workContent: adds.length ? "※ご契約金額欄の内訳をご参照ください。" : undefined,
  };
}

export interface InvoiceFigures {
  contractTotal: number;
  breakdown: InvoiceLine[];
  paid: { label: string; amount: number; paidAt: string }[];
  paidTotal: number;
  thisTotal: number;
  thisTax: number;
  remaining: number;
}

/** 請求書に載せる数字（ご契約金額・入金済・今回請求・残額） */
export function invoiceFigures(c: Contract, inv: Pick<Invoice, "lines" | "paymentIds" | "issueDate">, taxRate = 0.1): InvoiceFigures {
  const contractTotal = grandTotal(c);
  const adds = c.additions ?? [];
  const breakdown: InvoiceLine[] = adds.length ? [{ label: `ご契約（${c.planName}）`, amount: c.total }, ...adds.map((a) => ({ label: `追加工事（${a.name}）`, amount: a.total }))] : [];
  const paid = c.payments
    .filter((p) => p.paidAt && !inv.paymentIds.includes(p.id))
    .map((p) => ({ label: p.label, amount: p.paidAmount ?? p.amount, paidAt: p.paidAt! }));
  const paidTotal = paid.reduce((n, p) => n + p.amount, 0);
  const thisTotal = inv.lines.reduce((n, l) => n + (l.amount || 0), 0);
  return { contractTotal, breakdown, paid, paidTotal, thisTotal, thisTax: taxIncluded(thisTotal, taxRate), remaining: contractTotal - paidTotal - thisTotal };
}

/** 請求書の入金状況：支払条件がすべて入金済なら入金済 */
export function invoicePaidAt(c: Contract, inv: Invoice): string | undefined {
  const ps = c.payments.filter((p) => inv.paymentIds.includes(p.id));
  if (!ps.length || ps.some((p) => !p.paidAt)) return undefined;
  return ps.map((p) => p.paidAt!).sort().at(-1);
}

export interface Receivable {
  contractId: string;
  caseId: string;
  paymentId: string;
  label: string;
  amount: number;
  dueDate?: string;
  /** 期日を何日過ぎたか（マイナスは残り日数） */
  overdueDays: number | null;
  invoiced: boolean;
}

/** 入金待ちの一覧（期日の近い順）。締結済の契約だけ */
export function receivables(contracts: Contract[], today: string): Receivable[] {
  const out: Receivable[] = [];
  const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;
  for (const c of contracts) {
    if (c.status !== "締結済") continue;
    for (const p of c.payments) {
      if (p.paidAt) continue;
      out.push({
        contractId: c.id,
        caseId: c.caseId,
        paymentId: p.id,
        label: p.label,
        amount: p.amount,
        dueDate: p.dueDate,
        overdueDays: p.dueDate ? day(today) - day(p.dueDate) : null,
        invoiced: (c.invoices ?? []).some((i) => i.paymentIds.includes(p.id)),
      });
    }
  }
  return out.sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
}
