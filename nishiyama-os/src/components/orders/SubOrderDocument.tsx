"use client";
/** 外注発注書（印刷・PDF保存用）。いつもの発注書の書式に合わせたA4縦 */
import type { CompanyProfile, SubOrder } from "@/lib/domain/types";
import { subLineAmount, subOrderTotals } from "@/lib/domain/suborder";
import { yen } from "@/lib/domain/estimate-calc";

const NAVY = "#1e2a6e";
const jp = (iso?: string) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${y}年${m}月${d}日`;
};
const qtyText = (n: number | null) => (n === null ? "" : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

export function SubOrderDocument({ order, company, taxRate }: { order: SubOrder; company: CompanyProfile; taxRate: number }) {
  const t = subOrderTotals(order.lines, taxRate);
  const rows = Math.max(order.lines.length, order.notes.length > 6 ? 12 : 15);
  const draft = order.status === "案" || order.status === "承認待ち";
  /** 承認されたら「代表」欄に代表印を押す */
  const approved = order.status === "承認済" || order.status === "発注済";
  const label = "border px-2 py-[5px] text-center font-semibold";
  return (
    <div className="a4-page relative mx-auto bg-white text-[11px] leading-snug text-black shadow-lg print:shadow-none" style={{ width: "210mm", minHeight: "296mm", fontFamily: "'Noto Sans JP', 'Hiragino Sans', sans-serif" }}>
      <div style={{ background: NAVY, height: "6mm" }} />
      <div className="px-[10mm] pt-[6mm] pb-[4mm]">
        {/* 見出し */}
        <div className="relative flex items-start">
          <div className="flex-1">
            {company.logoDataUrl && (
              <div className="flex items-center gap-2 pt-1">
                <img src={company.logoDataUrl} alt={company.companyName} className="h-[13mm] w-auto object-contain" />
                <div className="leading-tight" style={{ color: NAVY }}>
                  <div className="text-[12px] font-bold">{company.companyName}</div>
                  {company.brandName && <div className="text-[9px]">{company.brandName}</div>}
                </div>
              </div>
            )}
          </div>
          <div className="flex-[1.4] text-center">
            <div className="inline-block border-b-[3px] border-double px-10 pb-1 text-[28px] font-bold tracking-[.6em]" style={{ color: NAVY, borderColor: NAVY }}>
              発注書
            </div>
            {draft && <div className="mt-1 text-[12px] font-bold text-red-600">（案・未承認）</div>}
          </div>
          <div className="flex-1 space-y-1.5 pt-1 text-[11px]">
            <div className="flex items-end gap-3">
              <span className="w-12 text-[10px] text-gray-500">発注No.</span>
              <span className="flex-1 border-b border-gray-400 text-center">{order.number}</span>
            </div>
            <div className="flex items-end gap-3">
              <span className="w-12 text-[10px] text-gray-500">発注日</span>
              <span className="flex-1 border-b border-gray-400 text-center">{jp(order.issueDate)}</span>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-[1.05fr_1fr] gap-6">
          {/* 発注先・工事情報 */}
          <div>
            <div className="text-[10px] font-semibold" style={{ color: NAVY }}>
              発注先
            </div>
            <div className="flex items-end justify-between border-b-2 pb-0.5" style={{ borderColor: NAVY }}>
              <span className="text-[17px] font-bold">{order.subcontractorName}</span>
              <span className="text-[13px] font-bold" style={{ color: NAVY }}>
                御中
              </span>
            </div>
            <div className="mt-2 mb-2 text-[10px] text-gray-600">下記の通り発注いたします。</div>
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                {[
                  ["工事名", order.workName],
                  ["現場住所", order.siteAddress],
                  ["工　期", order.startDate || order.endDate ? `${jp(order.startDate)} 〜 ${jp(order.endDate)}` : ""],
                  ["支払条件", order.paymentTerms],
                ].map(([k, v]) => (
                  <tr key={k} className="border-b border-gray-300">
                    <th className="w-[24mm] py-[5px] text-center font-semibold" style={{ background: "#eef0f7", color: NAVY }}>
                      {k}
                    </th>
                    <td className="py-[5px] pl-3">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex border-2" style={{ borderColor: NAVY }}>
              <div className="flex w-[34mm] flex-col items-center justify-center py-2 text-white" style={{ background: NAVY }}>
                <span className="text-[13px] font-bold">発注金額</span>
                <span className="text-[9px]">（税込）</span>
              </div>
              <div className="flex flex-1 items-center justify-end gap-1 pr-4">
                <span className="num text-[22px] font-bold">{yen(t.total)}</span>
                <span className="text-[14px] font-bold" style={{ color: NAVY }}>
                  円
                </span>
              </div>
            </div>
          </div>

          {/* 自社 */}
          <div className="relative">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[15px] font-bold" style={{ color: NAVY }}>
                  {company.companyName}
                </span>
              </div>
              {company.sealDataUrl ? <img src={company.sealDataUrl} alt="社印" className="h-[22mm] w-[22mm] object-contain" /> : <div className="h-[22mm] w-[22mm]" />}
            </div>
            <div className="mt-2 space-y-0.5 text-[11px]">
              <div>〒{company.hqPostalCode || company.postalCode}</div>
              <div>{company.hqAddress || company.address}</div>
              <div>TEL {company.tel}</div>
              {company.representative && <div>{company.representative}</div>}
            </div>
            <table className="mt-3 ml-auto w-[68mm] border-collapse text-center text-[10px]">
              <thead>
                <tr>
                  {["代表", "部長", "担当者"].map((h) => (
                    <th key={h} className={label} style={{ background: "#eef0f7", color: NAVY, borderColor: "#9aa3c7" }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  {[0, 1, 2].map((i) => (
                    <td key={i} className="h-[16mm] border" style={{ borderColor: "#9aa3c7" }}>
                      {i === 0 && approved && company.repSealDataUrl && <img src={company.repSealDataUrl} alt="代表印" className="mx-auto h-[13mm] w-[13mm] object-contain" style={{ mixBlendMode: "multiply", transform: "rotate(-4deg)" }} />}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* 明細 */}
        <table className="mt-4 w-full border-collapse text-[11px]" style={{ border: `1.5px solid ${NAVY}` }}>
          <thead>
            <tr className="text-white" style={{ background: NAVY }}>
              <th className="w-[8mm] py-1.5">No.</th>
              <th className="py-1.5">品名・工事内容</th>
              <th className="w-[14mm] py-1.5">数量</th>
              <th className="w-[10mm] py-1.5">単位</th>
              <th className="w-[19mm] py-1.5">単価</th>
              <th className="w-[23mm] py-1.5">金額</th>
              <th className="w-[44mm] py-1.5">備考</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }).map((_, i) => {
              const l = order.lines[i];
              const amt = l ? subLineAmount(l) : null;
              return (
                <tr key={i} className="h-[6.4mm] border-b border-gray-300" style={{ background: i % 2 ? "#f6f7fb" : "#fff" }}>
                  <td className="border-r border-gray-300 text-center text-[10px] text-gray-500">{i + 1}</td>
                  <td className="border-r border-gray-300 px-2">{l?.name}</td>
                  <td className="num border-r border-gray-300 px-1 text-right">{l ? qtyText(l.qty) : ""}</td>
                  <td className="border-r border-gray-300 text-center">{l?.unit}</td>
                  <td className="num border-r border-gray-300 px-1 text-right">{l && l.unitPrice !== null ? yen(l.unitPrice) : ""}</td>
                  <td className="num border-r border-gray-300 px-1 text-right">{amt !== null && l ? yen(amt) : ""}</td>
                  <td className="px-1.5 py-0.5 text-[9px] leading-tight whitespace-pre-wrap">{l?.remark ?? ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* 注意事項・合計 */}
        <div className="mt-3 grid grid-cols-[1fr_76mm] gap-4">
          <div className="border" style={{ borderColor: "#9aa3c7" }}>
            <div className="px-2 py-1 text-[11px] font-bold" style={{ background: "#eef0f7", color: NAVY }}>
              注意事項
            </div>
            <ul className="space-y-0.5 px-2 py-1.5 text-[10px] leading-[1.45]">
              {order.notes
                .filter((n) => n.trim())
                .map((n, i) => (
                  <li key={i} className="pl-2 -indent-2">
                    ・{n}
                  </li>
                ))}
            </ul>
          </div>
          <table className="h-fit w-full border-collapse text-[11px]">
            <tbody>
              <tr className="border" style={{ borderColor: "#9aa3c7" }}>
                <th className="w-[30mm] py-1.5 font-semibold" style={{ background: "#eef0f7", color: NAVY }}>
                  小　計
                </th>
                <td className="num px-2 text-right">{yen(t.subtotal)}</td>
              </tr>
              <tr className="border" style={{ borderColor: "#9aa3c7" }}>
                <th className="py-1.5 font-semibold" style={{ background: "#eef0f7", color: NAVY }}>
                  消費税（{Math.round(taxRate * 100)}%）
                </th>
                <td className="num px-2 text-right">{yen(t.tax)}</td>
              </tr>
              <tr style={{ border: `1.5px solid ${NAVY}` }}>
                <th className="py-1.5 font-bold text-white" style={{ background: NAVY }}>
                  合　計
                </th>
                <td className="num px-2 text-right text-[13px] font-bold">{yen(t.total)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 請書 */}
        <div className="mt-4 border-t-2 border-dashed pt-2" style={{ borderColor: "#9aa3c7" }}>
          <div className="flex items-baseline gap-4">
            <span className="text-[12px] font-bold" style={{ color: NAVY }}>
              受注者確認欄（請書）
            </span>
            <span className="text-[10px] text-gray-600">上記内容にて受注いたします。ご署名・ご捺印のうえご返送ください。</span>
          </div>
          <div className="mt-2 grid grid-cols-[1fr_1.4fr_24mm] gap-4">
            <div className="flex items-end gap-2">
              <span className="px-3 py-1 font-semibold" style={{ background: "#eef0f7", color: NAVY }}>
                受注日
              </span>
              <span className="flex-1 border-b border-gray-400" />
            </div>
            <div className="space-y-3">
              {["会社名", "代表者"].map((k) => (
                <div key={k} className="flex items-end gap-2">
                  <span className="px-3 py-1 font-semibold" style={{ background: "#eef0f7", color: NAVY }}>
                    {k}
                  </span>
                  <span className="flex-1 border-b border-gray-400" />
                </div>
              ))}
            </div>
            <div className="flex h-[20mm] items-center justify-center border border-dashed text-gray-300" style={{ borderColor: "#9aa3c7" }}>
              印
            </div>
          </div>
        </div>
        <div className="mt-3 text-right text-[9px] text-gray-500">{company.companyName}</div>
      </div>
      <div className="absolute right-0 bottom-0 left-0" style={{ background: NAVY, height: "5mm" }} />
    </div>
  );
}
