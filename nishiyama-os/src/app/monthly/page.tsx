"use client";
/**
 * 月次経営レポート（A4・印刷/PDF）
 * 1か月の 営業（問合せ・契約）／MQ（売上・粗利・固定費・利益）／お金（入金・未入金）／現場 を1枚にまとめる。
 * 数字はシステムの中の記録から計算する（AIの推測は入れない）。
 */
import { PdfSaveButton } from "@/components/docs/PdfSave";
import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe, visibleCases } from "@/lib/store/selectors";
import { bookOf } from "@/lib/store/actions-mq";
import { computeData, fmt1, fyOf, fyLabel, monthIndexOf } from "@/lib/domain/mq";
import { liveContracts, monthKey, monthlyStats, sourceStats } from "@/lib/domain/sales";
import { grandTotal, receivables } from "@/lib/domain/invoice";
import { marginTargetOf } from "@/lib/domain/margin";
import { stagnationDays } from "@/lib/domain/andon";
import { Button, Callout, Input, PageHeader } from "@/components/ui";
import { todayIso } from "@/lib/util/id";

const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");
const pct = (n: number | null) => (n === null || !Number.isFinite(n) ? "—" : `${Math.round(n * 1000) / 10}%`);
const prevMonth = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mm - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const nextMonth = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mm, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export default function MonthlyReportPage() {
  const s = useAppState();
  const { can } = useMe();
  const today = todayIso();
  const [month, setMonth] = useState(() => (Number(today.slice(8, 10)) <= 10 ? prevMonth(today.slice(0, 7)) : today.slice(0, 7)));

  const r = useMemo(() => {
    if (!s) return null;
    const cases = visibleCases(s);
    const ids = new Set(cases.map((c) => c.id));
    const contracts = s.contracts.filter((c) => ids.has(c.caseId));
    const [cur, prev] = monthlyStats(cases, contracts, [month, prevMonth(month)]);
    const monthCases = cases.filter((c) => c.inquiryDate && monthKey(c.inquiryDate) === month);
    const src = sourceStats(monthCases, contracts).filter((x) => x.inquiries > 0);
    const live = liveContracts(contracts).filter((c) => monthKey(c.contractDate) === month);
    const low = live
      .map((c) => {
        const est = s.estimates.find((e) => e.id === c.estimateId);
        const t = marginTargetOf(est?.plans.find((p) => p.id === c.planId), est?.workType || c.planName, s.cases.find((x) => x.id === c.caseId), s.settings);
        const m = c.cost !== null && c.subtotal > 0 ? (c.subtotal - c.cost) / c.subtotal : null;
        return { c, m, t };
      })
      .filter((x) => x.m !== null && x.m < x.t.target);
    // MQ（万円）
    const fy = fyOf(`${month}-15`);
    const idx = monthIndexOf(`${month}-15`);
    const book = bookOf(s, fy);
    const mq = computeData(s.mqProjects.filter((p) => p.fy === fy), book.mf);
    const md = mq.md[idx];
    const cum = mq.cum[idx];
    // お金
    const paidIn = contracts.flatMap((c) => c.payments.filter((p) => p.paidAt && monthKey(p.paidAt) === month).map((p) => p.paidAmount ?? p.amount)).reduce((a, b) => a + b, 0);
    const endOfMonth = `${nextMonth(month)}-01`;
    const recv = receivables(contracts, endOfMonth < today ? endOfMonth : today);
    const lateSum = recv.filter((x) => (x.overdueDays ?? 0) > 0).reduce((a, b) => a + b.amount, 0);
    const openSum = recv.reduce((a, b) => a + b.amount, 0);
    // 現場
    const starts = s.contracts.filter((c) => ids.has(c.caseId) && c.status === "締結済" && c.startDate && monthKey(c.startDate) === nextMonth(month));
    const done = s.siteSheets.filter((x) => ids.has(x.caseId) && (x.customerInspectionDate || x.inspectionDate || x.endDate) && monthKey((x.customerInspectionDate || x.inspectionDate || x.endDate)!) === month);
    const stuck = s.andonTracks.filter((t) => ids.has(t.caseId) && !["完了", "失注", "取消"].includes(t.status) && stagnationDays(t, Date.now()) >= s.andonConfig.alertDays);
    const lost = cases.filter((c) => c.status === "失注" && monthKey(c.updatedAt) === month);
    // ひとこと（数字から組み立てる）
    const notes: string[] = [];
    const goal = s.goals.monthlyContract;
    if (goal) notes.push(`契約は目標の${Math.round((cur.contractAmount / goal) * 100)}%（¥${yen(cur.contractAmount)} ／ 目標¥${yen(goal)}）。`);
    if (prev.contractAmount) notes.push(`前月比 ${cur.contractAmount >= prev.contractAmount ? "＋" : "−"}¥${yen(Math.abs(cur.contractAmount - prev.contractAmount))}。`);
    if (cur.inquiries) notes.push(`問合せ${cur.inquiries}件のうち契約${cur.contracts}件（成約率${pct(cur.contracts / cur.inquiries)}）。`);
    if (low.length) notes.push(`目標粗利を下回った契約が${low.length}件あります。`);
    if (lateSum) notes.push(`入金遅れが¥${yen(lateSum)}あります。早めに連絡を。`);
    if (md && md.g < 0) notes.push(`この月の経常利益（G）はマイナス（${fmt1(md.g)}万円）。`);
    return { cur, prev, src, live, low, fy, md, cum, mq, book, paidIn, lateSum, openSum, starts, done, stuck, lost, notes, idx };
  }, [s, month, today]);

  if (!s || !r) return null;
  if (!can("mq.view")) return <Callout tone="warn">月次レポートは社長・管理者のみ見られます。</Callout>;
  const name = (caseId: string) => {
    const c = s.cases.find((x) => x.id === caseId);
    return `${s.customers.find((x) => x.id === c?.customerId)?.name ?? c?.title ?? ""}様`;
  };
  const [y, m] = month.split("-").map(Number);

  return (
    <div className="mb-24">
      <div className="no-print">
        <PageHeader title="月次経営レポート" subtitle="1か月の数字を1枚にまとめます。印刷・PDFにして会議や振り返りに使えます。" />
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Button onClick={() => setMonth(prevMonth(month))}>‹ 前の月</Button>
          <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" />
          <Button onClick={() => setMonth(nextMonth(month))}>次の月 ›</Button>
          <Button variant="primary" className="ml-auto" onClick={() => window.print()}>
            印刷
          </Button>
<PdfSaveButton name="月次経営レポート" />
        </div>
      </div>
      <div className="-mx-4 overflow-x-auto px-4 pb-2 print:m-0 print:overflow-visible print:p-0">
      <div className="a4-page mx-auto bg-white print:!min-h-0 px-[14mm] py-[12mm] text-[9.5pt] leading-relaxed text-[#111] shadow-[0_4px_24px_rgba(0,0,0,.12)]" style={{ width: "210mm", minHeight: "296mm" }}>
        <div className="flex items-end justify-between border-b-2 border-[#111] pb-1">
          <div className="text-[17pt] font-bold">
            月次経営レポート　{y}年{m}月
          </div>
          <div className="text-[8.5pt] text-gray-600">
            {s.company.brandName}　{fyLabel(r.fy)}　作成 {today}
          </div>
        </div>
        <Box title="今月のひとこと">
          <ul className="list-disc pl-5">
            {r.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
            {!r.notes.length && <li>大きな動きはありませんでした。</li>}
          </ul>
        </Box>
        <div className="grid grid-cols-2 gap-3">
          <Box title="営業">
            <T
              rows={[
                ["問合せ", `${r.cur.inquiries}件`, `前月 ${r.prev.inquiries}件`],
                ["契約件数", `${r.cur.contracts}件`, `目標 ${s.goals.monthlyContractCount}件`],
                ["契約金額（税込）", `¥${yen(r.cur.contractAmount)}`, `前月 ¥${yen(r.prev.contractAmount)}`],
                ["粗利（税抜・見込み）", `¥${yen(r.cur.profit)}`, r.cur.net ? `粗利率 ${pct(r.cur.profit / r.cur.net)}` : ""],
                ["失注", `${r.lost.length}件`, ""],
              ]}
            />
          </Box>
          <Box title={`MQ会計（${r.md?.label ?? ""}・万円）`}>
            {r.md ? (
              <T
                rows={[
                  ["PQ 売上", fmt1(r.md.pq), `${r.md.q}件`],
                  ["MQ 粗利", fmt1(r.md.mq), `粗利率 ${pct(r.md.pq ? r.md.mq / r.md.pq : null)}`],
                  ["F 固定費", fmt1(r.md.f), ""],
                  ["G 利益", fmt1(r.md.g), ""],
                  ["期首からの累計 MQ", fmt1(r.cum.cumMQ), `固定費累計 ${fmt1(r.cum.cumF)}`],
                ]}
              />
            ) : (
              <p>データがありません</p>
            )}
          </Box>
          <Box title="お金">
            <T
              rows={[
                ["今月の入金", `¥${yen(r.paidIn)}`, ""],
                ["未入金の残り", `¥${yen(r.openSum)}`, ""],
                ["うち期日を過ぎたもの", `¥${yen(r.lateSum)}`, r.lateSum ? "要連絡" : ""],
              ]}
            />
          </Box>
          <Box title="現場">
            <T
              rows={[
                ["今月の完工", `${r.done.length}件`, r.done.slice(0, 3).map((x) => name(x.caseId)).join("・")],
                ["来月の着工予定", `${r.starts.length}件`, r.starts.slice(0, 3).map((x) => name(x.caseId)).join("・")],
                [`${s.andonConfig.alertDays}日以上止まっている案件`, `${r.stuck.length}件`, ""],
              ]}
            />
          </Box>
        </div>
        <Box title="反響媒体（今月の問合せ）">
          {!r.src.length ? (
            <p>今月の問合せはありません。</p>
          ) : (
            <table className="w-full border-collapse text-[9pt]">
              <thead>
                <tr className="bg-gray-100">
                  {["媒体", "問合せ", "契約", "成約率", "契約金額"].map((h) => (
                    <th key={h} className="border border-gray-300 px-2 py-0.5 text-left font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.src.map((x) => (
                  <tr key={x.source}>
                    <td className="border border-gray-300 px-2 py-0.5">{x.source}</td>
                    <td className="border border-gray-300 px-2 py-0.5 text-right">{x.inquiries}</td>
                    <td className="border border-gray-300 px-2 py-0.5 text-right">{x.contracts}</td>
                    <td className="border border-gray-300 px-2 py-0.5 text-right">{pct(x.rate)}</td>
                    <td className="border border-gray-300 px-2 py-0.5 text-right">¥{yen(x.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Box>
        <Box title="今月の契約">
          {!r.live.length ? (
            <p>今月の契約はありません。</p>
          ) : (
            <table className="w-full border-collapse text-[9pt]">
              <tbody>
                {r.live.map((c) => {
                  const lo = r.low.find((x) => x.c.id === c.id);
                  return (
                    <tr key={c.id}>
                      <td className="border border-gray-300 px-2 py-0.5">{c.contractDate.slice(5).replace("-", "/")}</td>
                      <td className="border border-gray-300 px-2 py-0.5">{name(c.caseId)}</td>
                      <td className="border border-gray-300 px-2 py-0.5">{c.planName}</td>
                      <td className="border border-gray-300 px-2 py-0.5 text-right">¥{yen(grandTotal(c))}</td>
                      <td className={`border border-gray-300 px-2 py-0.5 text-right ${lo ? "font-bold text-red-700" : ""}`}>
                        {c.cost !== null && c.subtotal ? pct((c.subtotal - c.cost) / c.subtotal) : "—"}
                        {lo && ` ⚑目標${pct(lo.t.target)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Box>
        <p className="mt-3 text-[7.5pt] text-gray-500">※ 数字はシステムに記録された契約・入金・MQ会計のデータから計算しています。MQ会計は万円単位です。</p>
      </div>
      </div>
    </div>
  );
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-3 rounded border border-gray-400 p-2.5">
      <div className="mb-1 border-b border-gray-300 pb-0.5 text-[10pt] font-bold">{title}</div>
      {children}
    </div>
  );
}

function T({ rows }: { rows: [string, string, string][] }) {
  return (
    <table className="w-full text-[9pt]">
      <tbody>
        {rows.map(([a, b, c]) => (
          <tr key={a}>
            <td className="py-0.5 text-gray-600">{a}</td>
            <td className="py-0.5 text-right font-semibold">{b}</td>
            <td className="py-0.5 pl-2 text-right text-[8pt] text-gray-500">{c}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
