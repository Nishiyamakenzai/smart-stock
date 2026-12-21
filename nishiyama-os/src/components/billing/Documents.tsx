"use client";
/**
 * 請求書・領収書（A4縦）。印刷・PDF保存・LINEで送る画像用。
 * 振込先や登録番号は「設定 → 会社情報」の値を使う（コードには書かない）。
 */
import type { CompanyProfile, Contract, Invoice } from "@/lib/domain/types";
import { invoiceFigures, taxIncluded } from "@/lib/domain/invoice";
import { jpDate } from "@/lib/util/id";

const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");
const page = "a4-page relative mx-auto mb-6 bg-white px-[15mm] py-[11mm] text-[9.5pt] leading-relaxed text-[#111] shadow-[0_4px_24px_rgba(0,0,0,.12)]";
const pageStyle = { width: "210mm", height: "297mm", overflow: "hidden" as const };

interface Who {
  customerName: string;
  postalCode?: string;
  address?: string;
  siteAddress: string;
}

function CompanyBlock({ co, number, date, numberLabel, dateLabel, seals = true }: { co: CompanyProfile; number: string; date: string; numberLabel: string; dateLabel: string; seals?: boolean }) {
  return (
    <div className="w-[78mm] text-[8.5pt] leading-snug">
      <div className="mb-1 flex justify-between">
        <span>{numberLabel}</span>
        <span>{number}</span>
      </div>
      <div className="mb-3 flex justify-between">
        <span>{dateLabel}</span>
        <span>{jpDate(date)}</span>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {co.logoDataUrl && <img src={co.logoDataUrl} alt="" className="mb-1 h-[12mm] object-contain" />}
      <div className="text-[11pt] font-bold">{co.brandName}</div>
      <div className="text-[10pt]">{co.companyName}</div>
      <div>
        〒{co.postalCode} {co.address}
      </div>
      <div>
        Tel:{co.tel}　FAX:{co.fax}
      </div>
      {co.invoiceNumber && <div>登録番号　{co.invoiceNumber}</div>}
      {seals && (
        <div className="mt-2 ml-auto grid w-[36mm] grid-cols-2 border border-gray-600 text-center text-[7.5pt]">
          <div className="border-r border-b border-gray-600 py-0.5">責任者印</div>
          <div className="border-b border-gray-600 py-0.5">担当者印</div>
          <div className="h-[13mm] border-r border-gray-600" />
          <div className="h-[13mm]" />
        </div>
      )}
    </div>
  );
}

function CustomerBlock({ w }: { w: Who }) {
  return (
    <div className="pt-4">
      <div className="border-b border-gray-700 pb-1 text-[15pt]">{w.customerName}　様</div>
      {w.postalCode && <div className="mt-2 text-[9pt]">〒{w.postalCode}</div>}
      {w.address && <div className="text-[9pt]">{w.address}</div>}
    </div>
  );
}

const SectionHead = ({ children }: { children: string }) => (
  <tr>
    <td colSpan={2} className="border border-gray-500 bg-gray-200 px-2 py-[3px] font-semibold">
      {children}
    </td>
  </tr>
);
const Row = ({ label, amount, bold, sub }: { label: string; amount: number | string; bold?: boolean; sub?: boolean }) => (
  <tr className={bold ? "font-bold" : ""}>
    <td className={`border border-gray-500 px-2 py-[3px] ${sub ? "pl-6 text-[8.5pt]" : ""}`}>{label}</td>
    <td className="num w-[45mm] border border-gray-500 px-2 py-[3px] text-right">{typeof amount === "number" ? `${yen(amount)} 円` : amount}</td>
  </tr>
);

function BankBox({ co }: { co: CompanyProfile }) {
  const holder = co.bankAccountHolder || [co.companyName, co.representative].filter(Boolean).join("　");
  return (
    <div className="mt-4 border border-gray-700 px-4 py-2 text-[9pt]">
      <div className="mb-1 font-semibold">振込先</div>
      {co.bankName ? (
        <>
          <div>
            {co.bankName}　{co.bankBranch}　{co.bankAccountType || "普通"}　{co.bankAccountNumber}
          </div>
          <div>{holder}</div>
        </>
      ) : (
        <div className="text-red-600">（設定 → 会社情報 で振込先を入れてください）</div>
      )}
    </div>
  );
}

export function InvoiceDocument({ inv, contract: c, company: co, who, workName, taxRate }: { inv: Invoice; contract: Contract; company: CompanyProfile; who: Who; workName: string; taxRate: number }) {
  const f = invoiceFigures(c, inv, taxRate);
  return (
    <div className={page} style={pageStyle}>
      <div className="flex justify-between gap-6">
        <CustomerBlock w={who} />
        <CompanyBlock co={co} number={inv.number} date={inv.issueDate} numberLabel="請求書No." dateLabel="請求日" />
      </div>
      <h1 className="mt-3 text-center text-[20pt] tracking-[.6em]">請求書</h1>
      <p className="mt-2 text-[9pt]">平素は格別のご高配を賜り厚く御礼申し上げます。下記の通りご請求申し上げます。よろしくお願いいたします。</p>
      <table className="mt-3 w-full text-[10pt]">
        <tbody>
          <tr>
            <td className="w-[22mm] py-1 align-top">工事内容</td>
            <td className="border-b border-gray-400 py-1">{inv.workContent || workName}</td>
          </tr>
          <tr>
            <td className="py-1 align-top">工事現場</td>
            <td className="border-b border-gray-400 py-1">{who.siteAddress}</td>
          </tr>
        </tbody>
      </table>
      <div className="mt-4 flex items-end justify-between gap-6">
        <div className="flex border-2 border-gray-800">
          <div className="bg-gray-200 px-4 py-2 text-[11pt] font-semibold">今回請求額</div>
          <div className="num min-w-[60mm] px-4 py-2 text-right text-[16pt] font-bold">¥{yen(f.thisTotal)}-</div>
        </div>
        <div className="border-b-2 border-gray-800 pb-0.5 text-[11pt]">お支払期限　{jpDate(inv.dueDate)}</div>
      </div>
      <table className="mt-4 w-full border-collapse text-[9.5pt]">
        <tbody>
          <SectionHead>ご契約金額</SectionHead>
          <Row label="ご契約金額（税込み）" amount={f.contractTotal} bold />
          {f.breakdown.length > 0 && (
            <>
              <Row label="（内訳）" amount="" sub />
              {f.breakdown.map((b, i) => (
                <Row key={i} label={b.label} amount={b.amount} sub />
              ))}
            </>
          )}
          <SectionHead>ご入金済金額</SectionHead>
          {f.paid.length ? (
            f.paid.map((p, i) => <Row key={i} label={`${p.label}（${jpDate(p.paidAt)} 入金）`} amount={p.amount} />)
          ) : (
            <Row label="―" amount={0} />
          )}
          <SectionHead>今回請求金額</SectionHead>
          {inv.lines.map((l, i) => (
            <Row key={i} label={l.label} amount={l.amount} />
          ))}
          <Row label="合計" amount={f.thisTotal} bold />
          <Row label={`${Math.round(taxRate * 100)}% 対象 ${yen(f.thisTotal)}円（内消費税 ${yen(f.thisTax)} 円）`} amount="" sub />
          <SectionHead>お支払い後残額</SectionHead>
          <Row label="残額" amount={f.remaining} bold />
        </tbody>
      </table>
      <BankBox co={co} />
      <div className="mt-2 space-y-0.5 text-[8pt]">
        <p>※お支払いは金額にかかわらずお振り込みにてお願いしております。領収書はお振り込み時の控えをもって当社の領収書に代えさせて頂きます。</p>
        <p>※恐れ入りますが、振込手数料はお客様にてご負担願います。</p>
        {inv.note && <p className="whitespace-pre-wrap">{inv.note}</p>}
      </div>
    </div>
  );
}

/**
 * 領収書。electronic=true は LINE・メールで送る電子領収書（紙を渡さないので収入印紙は不要）。
 * 紙で渡すときは electronic=false（5万円以上なら印紙の欄を出す）。
 */
export function ReceiptDocument({ inv, receipt, company: co, who, taxRate, electronic }: { inv?: Invoice; receipt?: { number: string; issueDate: string; paidAt: string; amount: number; proviso: string; method?: string }; company: CompanyProfile; who: Who; taxRate: number; electronic: boolean }) {
  const r: { number: string; issueDate: string; paidAt: string; amount: number; proviso: string; method?: string } = receipt ?? inv!.receipt!;
  const tax = taxIncluded(r.amount, taxRate);
  const net = r.amount - tax;
  const stamp = !electronic && net >= 50_000;
  return (
    <div className={page} style={pageStyle}>
      <div className="flex justify-between gap-6">
        <CustomerBlock w={who} />
        <CompanyBlock co={co} number={r.number} date={r.issueDate} numberLabel="領収書No." dateLabel="発行日" seals={false} />
      </div>
      <h1 className="mt-8 text-center text-[22pt] tracking-[.6em]">領収書</h1>
      {electronic && <div className="mt-1 text-center text-[9pt] text-gray-600">（電子発行）</div>}
      <div className="mx-auto mt-8 flex w-[140mm] border-2 border-gray-800">
        <div className="bg-gray-200 px-4 py-3 text-[12pt] font-semibold">金額</div>
        <div className="num flex-1 px-4 py-3 text-right text-[20pt] font-bold">¥{yen(r.amount)}-</div>
      </div>
      <div className="mx-auto mt-5 w-[140mm] space-y-2 text-[11pt]">
        <div className="border-b border-gray-500 pb-1">但し　{r.proviso}</div>
        <div>上記正に領収いたしました。</div>
      </div>
      <div className="mx-auto mt-6 flex w-[140mm] items-start justify-between gap-4">
        <table className="w-[80mm] border-collapse text-[9.5pt]">
          <tbody>
            <Row label="内訳　税抜金額" amount={net} />
            <Row label={`消費税（${Math.round(taxRate * 100)}%）`} amount={tax} />
            <Row label="ご入金日" amount={jpDate(r.paidAt)} />
            <Row label="お支払方法" amount={r.method || "銀行振込"} />
            {inv && <Row label="請求書No." amount={inv.number} />}
          </tbody>
        </table>
        {stamp ? (
          <div className="flex h-[24mm] w-[24mm] items-center justify-center border border-dashed border-gray-500 text-center text-[8pt] text-gray-500">
            収入
            <br />
            印紙
          </div>
        ) : (
          <div className="relative h-[24mm] w-[24mm]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {co.sealDataUrl && <img src={co.sealDataUrl} alt="" className="absolute inset-0 h-full w-full object-contain opacity-90" />}
          </div>
        )}
      </div>
      {electronic && (
        <p className="mx-auto mt-8 w-[140mm] text-[8.5pt] text-gray-700">
          ※本領収書は電子データ（PDF等）でお渡しするものです。紙でお渡ししていないため収入印紙は貼付しておりません。
        </p>
      )}
    </div>
  );
}
