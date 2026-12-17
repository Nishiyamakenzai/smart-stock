"use client";
/**
 * 経営管理を Excel で開けるファイル（XML スプレッドシート形式・複数シート）で出力する。
 * 追加のライブラリを使わずに作れるため、端末だけで完結する。
 */
import { areaName, computeData, defaultFixedCosts, demandOf, FK, FL, FSUB, fyLabel, MS, PROMO_CATS, shareStats, totalF, totalV, VK, VL, YAMANASHI, type MqBook, type MqProject } from "../domain/mq";

type Row = (string | number | null)[];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n1 = (v: number) => Math.round(v * 10) / 10;

function sheet(name: string, rows: Row[]) {
  const body = rows
    .map(
      (r, i) =>
        `<Row>${r
          .map((c) => {
            if (c === null || c === "") return "<Cell/>";
            const style = i === 0 ? ' ss:StyleID="h"' : "";
            return typeof c === "number" ? `<Cell${style}><Data ss:Type="Number">${c}</Data></Cell>` : `<Cell${style}><Data ss:Type="String">${esc(c)}</Data></Cell>`;
          })
          .join("")}</Row>`,
    )
    .join("");
  return `<Worksheet ss:Name="${esc(name)}"><Table>${body}</Table></Worksheet>`;
}

export function mqWorkbook(book: MqBook, all: MqProject[]): string {
  const projects = all.filter((p) => p.fy === book.fy);
  const c = computeData(projects, book.mf);
  const sheets: string[] = [];

  sheets.push(
    sheet("総合", [
      [`${fyLabel(book.fy)} 経営サマリー（万円）`, "今期", "目標", "達成率", "前期", "前々期"],
      ["PQ 売上", n1(c.totalPQ), book.targets.pq, book.targets.pq ? n1((c.totalPQ / book.targets.pq) * 100) : null, book.prev.pq, book.prev2.pq],
      ["VQ 原価", n1(c.totalVQ), null, null, book.prev.vq, book.prev2.vq],
      ["MQ 粗利", n1(c.totalMQ), book.targets.mq, book.targets.mq ? n1((c.totalMQ / book.targets.mq) * 100) : null, book.prev.mq, book.prev2.mq],
      ["F 固定費", n1(c.totalF), null, null, book.prev.f, book.prev2.f],
      ["G 利益", n1(c.totalG), book.targets.g, book.targets.g ? n1((c.totalG / book.targets.g) * 100) : null, book.prev.g, book.prev2.g],
      ["Q 件数", c.totalQ, book.targets.q, book.targets.q ? n1((c.totalQ / book.targets.q) * 100) : null, book.prev.q, book.prev2.q],
      ["平均単価", n1(c.avgP), book.targets.avgP, null, book.prev.avgP, book.prev2.avgP],
      ["粗利率(%)", n1(c.totalMRate), book.targets.mRate, null, null, null],
      ["f/m比率(%)", n1(c.totalFMRatio), null, null, null, null],
      ["損益分岐点売上高", c.bepSales ? n1(c.bepSales) : null, null, null, null, null],
      ["損益分岐点の月", c.bepMonth !== null ? MS[c.bepMonth] : "未到達", null, null, null, null],
    ]),
  );

  sheets.push(
    sheet("案件", [
      ["月", "案件名", "状況", "工事種別", "エリア", "契約年月", "P 売価", ...VK.map((k) => VL[k]), "V 合計", "M 粗利", "粗利率(%)", "自動計上", "メモ"],
      ...[...projects]
        .sort((a, b) => a.month - b.month)
        .map((p) => {
          const tv = totalV(p.v);
          return [MS[p.month], p.name, p.status, p.workType ?? "", areaName(p.area) ?? "", p.contractDate ?? "", p.p, ...VK.map((k) => p.v[k]), n1(tv), n1(p.p - tv), p.p ? n1(((p.p - tv) / p.p) * 100) : 0, p.contractId ? (p.provisional ? "契約（仮計上）" : "契約") : "", p.memo ?? ""] as Row;
        }),
    ]),
  );

  sheets.push(
    sheet("月次", [
      ["月", "Q", "PQ", "VQ", "MQ", "粗利率(%)", "F", "G", "累計MQ", "累計F", "累計G", "f/m(%)"],
      ...c.md.map((m, i) => [MS[i], m.q, n1(m.pq), n1(m.vq), n1(m.mq), n1(m.mRate), n1(m.f), n1(m.g), n1(c.cum[i].cumMQ), n1(c.cum[i].cumF), n1(c.cum[i].cumMQ - c.cum[i].cumF), n1(m.fmRatio)] as Row),
      ["合計", c.totalQ, n1(c.totalPQ), n1(c.totalVQ), n1(c.totalMQ), n1(c.totalMRate), n1(c.totalF), n1(c.totalG), null, null, null, n1(c.totalFMRatio)],
    ]),
  );

  const fixedRows: Row[] = [["区分", "項目", ...MS, "年計", "年間予算"]];
  for (const g of FK) {
    for (const [k, label] of Object.entries(FSUB[g])) {
      const vals = MS.map((_, i) => ((book.mf[i] ?? defaultFixedCosts())[g] as unknown as Record<string, number>)[k] ?? 0);
      fixedRows.push([FL[g], label as string, ...vals, n1(vals.reduce((a, b) => a + b, 0)), (book.ab[g] as unknown as Record<string, number>)[k] ?? 0]);
    }
  }
  const tot = MS.map((_, i) => n1(totalF(book.mf[i] ?? defaultFixedCosts())));
  fixedRows.push(["合計", "", ...tot, n1(tot.reduce((a, b) => a + b, 0)), n1(totalF(book.ab))]);
  sheets.push(sheet("固定費", fixedRows));

  const bs = book.bs;
  const ta = bs.cash + bs.receivable + bs.inventory + bs.fixedAsset + bs.otherAsset;
  const td = bs.payable + bs.shortLoan + bs.longLoan + bs.otherDebt;
  sheets.push(
    sheet("BS", [
      ["項目", "金額（万円）"],
      ["現金・預金", bs.cash],
      ["売掛金", bs.receivable],
      ["棚卸資産", bs.inventory],
      ["固定資産", bs.fixedAsset],
      ["その他資産", bs.otherAsset],
      ["総資産", n1(ta)],
      ["買掛金", bs.payable],
      ["短期借入", bs.shortLoan],
      ["長期借入", bs.longLoan],
      ["その他負債", bs.otherDebt],
      ["負債合計", n1(td)],
      ["純資産", n1(ta - td)],
      ["自己資本比率(%)", ta ? n1(((ta - td) / ta) * 100) : 0],
    ]),
  );

  const st = shareStats(all, book.fy);
  sheets.push(
    sheet("シェア率", [
      ["市町村", "戸建て棟数", "年間需要", "完工済み", "完工済み(%)", "完工見込み", "完工見込み(%)", "契約", "契約(%)", "お気に入り"],
      ...YAMANASHI.map((m) => {
        const d = demandOf(m.homes);
        const s = st.get(m.id) ?? { done: 0, forecast: 0, contract: 0 };
        return [m.name, m.homes, d, s.done, n1((s.done / d) * 100), s.forecast, n1((s.forecast / d) * 100), s.contract, n1((s.contract / d) * 100), book.favorites.includes(m.id) ? "★" : ""] as Row;
      }),
    ]),
  );

  sheets.push(
    sheet("販促計画", [
      ["媒体", ...MS, "年計"],
      ...PROMO_CATS.map((cat) => {
        const vals = MS.map((_, i) => book.promo.monthly[i]?.[cat.key] ?? 0);
        return [cat.label, ...vals, n1(vals.reduce((a, b) => a + b, 0))] as Row;
      }),
    ]),
  );

  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="h"><Font ss:Bold="1"/><Interior ss:Color="#E8EEF7" ss:Pattern="Solid"/></Style></Styles>${sheets.join("")}</Workbook>`;
}

export function downloadMqExcel(book: MqBook, all: MqProject[]) {
  const blob = new Blob([mqWorkbook(book, all)], { type: "application/vnd.ms-excel" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `経営管理_${fyLabel(book.fy)}.xls`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
