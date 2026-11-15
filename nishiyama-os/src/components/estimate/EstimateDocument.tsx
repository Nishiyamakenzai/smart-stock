"use client";
/** 見積書（A4横）印刷・PDF用レイアウト。社内情報（原価・粗利）は一切出力しない */
import { Fragment } from "react";
import type { CompanyProfile, Estimate, EstimateSettings, Paint } from "@/lib/domain/types";
import { WORK_CATEGORIES } from "@/lib/domain/types";
import { computePlanTotals, lineAmount, loanMonthly, qtyFmt, yen } from "@/lib/domain/estimate-calc";
import { jpDate } from "@/lib/util/id";

export function EstimateDocument({ est, company, settings, customerName, address, paints, staffName }: { est: Estimate; company: CompanyProfile; settings: EstimateSettings; customerName: string; address: string; paints: Paint[]; staffName?: string }) {
  const head = (title: string, sub?: string, color?: string) => (
    <div className="mb-3 flex items-end justify-between border-b-2 pb-1.5" style={{ borderColor: color ?? "#111" }}>
      <div className="flex items-center gap-2">
        {color && <span className="h-6 w-6" style={{ background: color, clipPath: "polygon(0 0,100% 0,0 100%)" }} />}
        <span className="text-[17pt] font-bold">{title}</span>
      </div>
      <div className="text-[8.5pt] text-gray-700">
        見積番号 {est.number}
        {sub ? `-${sub}` : ""}　見積作成日 {jpDate(est.issueDate)}　有効期限 {jpDate(est.validUntil)}
      </div>
    </div>
  );
  const page = "a4-page relative mx-auto mb-6 bg-white p-[12mm] text-[#111] shadow-[0_4px_24px_rgba(0,0,0,.12)]";
  const pageStyle = { width: "297mm", minHeight: "210mm" };

  return (
    <div>
      <style>{`@media print { @page { size: A4 landscape; margin: 0; } }`}</style>
      {/* 表紙 */}
      <div className={page} style={{ ...pageStyle, height: "210mm" }}>
        <div className="flex justify-between">
          <div className="text-[16pt]">{customerName}　様</div>
          <div className="text-right text-[8.5pt] leading-relaxed">
            <div>見積番号　{est.number}{est.revision > 1 ? `（第${est.revision}版）` : ""}</div>
            <div>見積作成日　{jpDate(est.issueDate)}</div>
            <div>見積有効期限　{jpDate(est.validUntil)}</div>
            <div className="mt-2 inline-grid grid-cols-2 border border-gray-500 text-center text-[8pt]">
              <div className="border-r border-b border-gray-500 px-3 py-0.5">責任者印</div>
              <div className="border-b border-gray-500 px-3 py-0.5">担当者印</div>
              <div className="h-[16mm] border-r border-gray-500" />
              <div className="h-[16mm]" />
            </div>
          </div>
        </div>
        <div className="mt-[18mm] text-center">
          <div className="text-[28pt] tracking-[.2em]">お見積書</div>
          <div className="mx-auto mt-2 w-[110mm] border-b border-gray-700" />
          <div className="mt-4 text-[16pt]">{est.title}</div>
          <div className="mt-4 text-[15pt]">{customerName}　様邸</div>
          <div className="mt-1 text-[9pt]">{address}</div>
        </div>
        <div className="absolute bottom-[12mm] left-[12mm] w-[100mm] text-[8pt]">
          <div className="border-b border-gray-700 pb-0.5">備考欄</div>
          <div className="mt-1">{company.estimateNote}</div>
        </div>
        <div className="absolute right-[12mm] bottom-[12mm] text-[9pt] leading-relaxed">
          <div className="text-[13pt]">{company.brandName}</div>
          <div>{company.companyName}</div>
          <div className="mt-1 text-[8pt]">
            〒{company.postalCode} {company.address}
            <br />
            Tel:{company.tel}　FAX:{company.fax}
            <br />
            登録番号　{company.invoiceNumber}
            {staffName && (
              <>
                <br />
                担当　{staffName}
              </>
            )}
          </div>
        </div>
      </div>

      {/* プラン一覧 */}
      {est.plans.length > 1 && (
        <div className={page} style={pageStyle}>
          {head("プラン一覧表")}
          <div className="mb-2 text-[12pt]">{est.title}</div>
          <table className="w-full border-collapse text-[9pt]">
            <thead>
              <tr className="bg-[#333] text-left text-white">
                <th className="px-2 py-1">プラン</th>
                <th className="px-2 py-1">使用塗料</th>
                <th className="px-2 py-1">保証</th>
                <th className="px-2 py-1 text-right">工事金額</th>
                <th className="px-2 py-1">ローン（{(settings.loanRate * 100).toFixed(3)}%）</th>
              </tr>
            </thead>
            <tbody>
              {est.plans.map((p) => {
                const t = computePlanTotals(p, settings);
                const paintLines = p.lines.filter((l) => l.paintId);
                return (
                  <tr key={p.id} className="avoid-break border-b border-gray-300 align-top">
                    <td className="border-l-4 px-2 py-2" style={{ borderColor: p.color }}>
                      <div className="text-[11pt] font-bold">{p.name}</div>
                    </td>
                    <td className="px-2 py-2">
                      {paintLines.map((l) => (
                        <div key={l.id}>
                          <span className="mr-1 text-gray-500">{l.category.replace("工事", "")}</span>
                          {paints.find((x) => x.id === l.paintId)?.name ?? l.name}
                        </div>
                      ))}
                    </td>
                    <td className="px-2 py-2">
                      {p.warranty.map((w) => (
                        <div key={w.label}>
                          {w.label} {w.years}年
                        </div>
                      ))}
                    </td>
                    <td className="num px-2 py-2 text-right">
                      <div>税抜 {yen(t.net)}円</div>
                      <div>消費税 {yen(t.tax)}円</div>
                      <div className="font-bold">税込 {yen(t.total)}円</div>
                    </td>
                    <td className="num px-2 py-2">
                      {settings.loanMonths.map((m) => (
                        <div key={m}>
                          {m}回 月々 {yen(loanMonthly(t.total, settings.loanRate, m))}円
                        </div>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-2 text-[7.5pt] text-gray-500">※保証年数は施工店保証です。ローン月額は目安であり、審査・金利により変動します。</div>
        </div>
      )}

      {/* プラン明細 */}
      {est.plans.map((p, pi) => {
        const t = computePlanTotals(p, settings);
        let n = 0;
        return (
          <div key={p.id} className={page} style={pageStyle}>
            {head(p.name, String(pi + 1), p.color)}
            <div className="mb-2 text-[12pt]">{est.title}</div>
            <div className="flex gap-5">
              <table className="w-[190mm] border-collapse text-[8.5pt]">
                <thead>
                  <tr className="text-left text-gray-600">
                    <th className="py-0.5 font-normal">工事名称</th>
                    <th className="py-0.5 font-normal">備考</th>
                    <th className="py-0.5 text-right font-normal">数量</th>
                    <th className="py-0.5 text-right font-normal">単価(円)</th>
                    <th className="py-0.5 text-right font-normal">金額(円)</th>
                  </tr>
                </thead>
                <tbody>
                  {WORK_CATEGORIES.filter((c) => p.lines.some((l) => l.category === c)).map((c) => {
                    n++;
                    const ls = p.lines.filter((l) => l.category === c);
                    const sub = ls.reduce((s, l) => s + (lineAmount(l, settings.lineRounding) ?? 0), 0);
                    return (
                      <Fragment key={c}>
                        <tr className="bg-gray-200">
                          <td colSpan={5} className="px-1 py-0.5 font-bold">
                            {"①②③④⑤⑥⑦⑧"[n - 1]} {c}
                          </td>
                        </tr>
                        {ls.map((l) => (
                          <tr key={l.id} className="avoid-break border-b border-gray-200 align-top">
                            <td className="py-0.5 pl-3">{l.name}</td>
                            <td className="py-0.5">
                              {l.spec.filter(Boolean).map((sp, i) => (
                                <div key={i}>{sp}</div>
                              ))}
                            </td>
                            <td className="num py-0.5 text-right whitespace-nowrap">
                              {l.qty === null ? "未確定" : `${qtyFmt(l.qty)}${l.unit}`}
                            </td>
                            <td className="num py-0.5 text-right">{yen(l.unitPrice)}</td>
                            <td className="num py-0.5 text-right">{lineAmount(l, settings.lineRounding) === null ? "未確定" : yen(lineAmount(l, settings.lineRounding))}</td>
                          </tr>
                        ))}
                        <tr className="border-t border-gray-700">
                          <td colSpan={4} className="py-0.5 text-right text-[7.5pt]">
                            小計
                          </td>
                          <td className="num py-0.5 text-right font-bold">{yen(sub)}</td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              <div className="flex-1 text-[9pt]">
                <div className="mb-1">工事金額</div>
                <table className="w-full border-collapse">
                  <tbody className="num">
                    <tr className="border-b border-gray-300"><td>工事金額</td><td className="text-right">{yen(t.gross)} 円</td></tr>
                    {t.discount > 0 && <tr className="border-b border-gray-300"><td>値引き</td><td className="text-right">▲{yen(t.discount)} 円</td></tr>}
                    <tr className="border-b border-gray-300"><td>工事金額（税抜）</td><td className="text-right">{yen(t.net)} 円</td></tr>
                    <tr className="border-b border-gray-700"><td>消費税（{Math.round(settings.taxRate * 100)}%）</td><td className="text-right">{yen(t.tax)} 円</td></tr>
                    <tr><td className="font-bold">工事金額（税込）</td><td className="text-right text-[13pt] font-bold">{yen(t.total)} 円</td></tr>
                  </tbody>
                </table>
                {t.unresolved.length > 0 && <div className="mt-1 text-[8pt] text-red-600">※未確定の項目{t.unresolved.length}件は金額に含まれていません</div>}
                <div className="mt-5 mb-1">保証</div>
                <table className="w-full text-[8pt]">
                  <tbody>
                    {p.warranty.map((w) => (
                      <tr key={w.label} className="border-b border-gray-300">
                        <td>{w.label}</td>
                        <td>{w.years}年</td>
                        <td>{w.item}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
