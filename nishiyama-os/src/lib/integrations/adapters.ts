/**
 * 外部システム連携アダプター
 *
 * 連携方式（公式API / CSV / Excel / PDF）が未確定でも、アプリ本体は
 * IntegrationAdapter インターフェースだけに依存する。方式が確定したら
 * アダプター実装を追加・差し替えるだけで接続できる。
 *
 * 注意：利用規約で認められていない自動操作（画面スクレイピング等）や、
 * 公開・確認されていないAPIを前提とした実装は行わない。
 */
import type { Customer, Estimate, EstimateSettings, ExternalSystemKey, Property } from "../domain/types";
import { computePlanTotals, lineAmount } from "../domain/estimate-calc";

export type IntegrationMethod = "公式API" | "CSV" | "Excel" | "PDF" | "手動";
export type IntegrationStatus = "未確認" | "確認中" | "方式確定" | "接続済";

export interface IntegrationDescriptor {
  key: ExternalSystemKey;
  name: string;
  owner: "自社" | "外部";
  purpose: string;
  status: IntegrationStatus;
  candidateMethods: IntegrationMethod[];
  openQuestions: string[];
}

export interface ExportPayload {
  customer: Customer;
  property: Property;
  estimate?: Estimate;
}

export interface IntegrationAdapter {
  key: ExternalSystemKey;
  method: IntegrationMethod;
  /** 自社 → 外部（ファイル出力またはAPI送信） */
  export?(payload: ExportPayload, settings: EstimateSettings): Promise<{ fileName: string; mimeType: string; content: string } | { sent: true }>;
  /** 外部 → 自社（取り込み）。取り込んだデータは必ず担当者確認後に反映する */
  import?(file: File): Promise<{ preview: unknown; warnings: string[] }>;
}

export const INTEGRATIONS: IntegrationDescriptor[] = [
  {
    key: "smart_stock",
    name: "スマートストック",
    owner: "自社",
    purpose: "塗料・副資材の在庫照合、発注書案の作成",
    status: "確認中",
    candidateMethods: ["公式API", "CSV"],
    openQuestions: ["在庫テーブルの品目コードと塗料マスターの対応表", "発注書作成の承認フロー（既存の工程と統合するか）", "将来は同一DB（Supabase）に統合するか、API連携とするか"],
  },
  {
    key: "coatex",
    name: "旧COATEX",
    owner: "自社",
    purpose: "（機能範囲を確認のうえ統合）",
    status: "未確認",
    candidateMethods: ["公式API", "CSV"],
    openQuestions: ["旧COATEXの主な機能とデータ構造", "顧客・案件IDの持ち方"],
  },
  {
    key: "andon",
    name: "ANDON",
    owner: "自社",
    purpose: "（機能範囲を確認のうえ統合）",
    status: "未確認",
    candidateMethods: ["公式API", "CSV"],
    openQuestions: ["ANDONの主な機能とデータ構造"],
  },
  {
    key: "genba_pocket",
    name: "現場ポケット",
    owner: "外部",
    purpose: "現場情報・工程・写真の共有（プロタイムズ業務で継続利用）",
    status: "未確認",
    candidateMethods: ["公式API", "CSV", "PDF", "手動"],
    openQuestions: ["公式APIの提供有無と利用条件", "CSVインポート/エクスポートの項目仕様", "利用規約上、外部システムからの登録が認められるか", "案件IDの採番ルール"],
  },
  {
    key: "paint_brain",
    name: "ペイントブレイン",
    owner: "外部",
    purpose: "外装リフォーム図面（CAD）・積算数量・見積（プロタイムズ標準）",
    status: "未確認",
    candidateMethods: ["CSV", "Excel", "PDF", "手動"],
    openQuestions: ["積算数量（塗布面積表）のエクスポート形式", "見積データの出力形式（CSV/Excel/PDFのみか）", "利用規約上のデータ二次利用の範囲"],
  },
];

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 汎用CSV出力アダプター（Excelで開ける UTF-8 BOM 付き） */
export const genericCsvAdapter: IntegrationAdapter = {
  key: "genba_pocket",
  method: "CSV",
  async export({ customer, property, estimate }, settings) {
    const rows: unknown[][] = [["顧客名", "物件", "所在地", "見積番号", "版", "プラン", "工事区分", "工事名称", "備考", "数量", "単位", "単価", "金額", "確認済"]];
    for (const p of estimate?.plans ?? []) {
      for (const l of p.lines) {
        rows.push([customer.name, property.name, property.address, estimate!.number, estimate!.revision, p.name, l.category, l.name, l.spec.join(" / "), l.qty ?? "", l.unit, l.unitPrice ?? "", lineAmount(l, settings.lineRounding) ?? "", l.confirmed ? "1" : "0"]);
      }
      const t = computePlanTotals(p, settings);
      rows.push([customer.name, property.name, property.address, estimate!.number, estimate!.revision, p.name, "合計", "工事金額（税込）", "", "", "", "", t.total, ""]);
    }
    return { fileName: `${estimate?.number ?? "export"}.csv`, mimeType: "text/csv", content: "﻿" + rows.map((r) => r.map(csvEscape).join(",")).join("\r\n") };
  },
};
