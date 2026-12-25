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

const ALL: Permission[] = ["masters.edit", "estimate.viewProfit", "estimate.approve", "report.approve", "order.approve", "order.view", "mq.view", "case.viewAll", "settings.edit", "audit.view"];
/** システムに影響する変更（単価マスター・会社情報・設定・連携） */
const SYSTEM: Permission[] = ["masters.edit", "settings.edit"];
const STAFF = ALL.filter((p) => !SYSTEM.includes(p));

const MATRIX: Record<Role, Permission[]> = {
  // 管理者（社長）：すべて＋社員の承認・役職決め・バックアップ
  admin: ALL,
  // 管理者（その他）：すべて見られて直せる
  subadmin: ALL,
  // その他の社員：全部見られて直せる。システムに影響する変更はできない
  manager: STAFF,
  sales: STAFF,
  construction: STAFF,
  // 職人：在庫だけ
  craftsman: [],
};

export function can(role: Role | undefined, p: Permission): boolean {
  return !!role && (MATRIX[role] ?? []).includes(p);
}

/** 職人（在庫だけ見て直せる） */
export const isCraftsman = (role: Role | string | undefined) => role === "craftsman";
/** 職人が開ける画面 */
export const CRAFT_PATHS = ["/stock", "/account"];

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
