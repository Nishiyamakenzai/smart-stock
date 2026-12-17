/**
 * ロール別権限（本番では Supabase RLS ポリシーと同じ定義をサーバー側でも強制する）
 */
import type { Role } from "./types";

export type Permission =
  | "masters.edit" // 単価マスター変更
  | "estimate.viewProfit" // 原価・粗利の閲覧
  | "estimate.approve" // 見積承認
  | "report.approve" // 診断報告書の承認・確定
  | "order.approve" // 発注承認
  | "order.view" // 外注発注書・協力業者の閲覧と作成
  | "mq.view" // 経営管理（MQ会計・固定費・B/S）
  | "case.viewAll" // 全案件の閲覧（自分担当以外）
  | "settings.edit" // 会社情報・ユーザー管理
  | "audit.view";

const MATRIX: Record<Role, Permission[]> = {
  admin: ["masters.edit", "estimate.viewProfit", "estimate.approve", "report.approve", "order.approve", "order.view", "mq.view", "case.viewAll", "settings.edit", "audit.view"],
  manager: ["estimate.viewProfit", "estimate.approve", "report.approve", "order.approve", "order.view", "mq.view", "case.viewAll", "audit.view"],
  sales: [],
  construction: ["order.view"],
};

export function can(role: Role | undefined, p: Permission): boolean {
  return !!role && MATRIX[role].includes(p);
}

export const PERMISSION_LABEL: Record<Permission, string> = {
  "masters.edit": "単価マスターの変更",
  "estimate.viewProfit": "原価・粗利益の閲覧",
  "estimate.approve": "見積の承認",
  "report.approve": "診断報告書の確定",
  "order.approve": "発注の承認",
  "order.view": "外注発注書・協力業者",
  "mq.view": "経営管理（粗利・固定費・損益分岐点）",
  "case.viewAll": "全案件の閲覧",
  "settings.edit": "会社情報・ユーザー管理",
  "audit.view": "監査ログの閲覧",
};

export const ROLE_PERMISSION_MATRIX = MATRIX;
