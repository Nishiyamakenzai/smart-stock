"use client";
/**
 * 画面のどこに居ても、システム内で起きたこと（案件登録・見積保存・契約締結・発注…）から
 * 案件進捗（ANDON）の工程を自動で進める。経営管理（MQ）への計上もここで行う。
 * 既存システム（スマートストック・COATEX・ANDON）との双方向連携もここから動かす。
 */
import { useEffect } from "react";
import { useAppState } from "@/lib/store/state";
import { syncAndon } from "@/lib/store/actions-andon";
import { canMq, syncMqFromContracts } from "@/lib/store/actions-mq";
import { startExtSync } from "@/lib/store/extsync";

export function AutoSync() {
  const s = useAppState();
  // スマートストック・COATEX・ANDON との双方向連携（連携がオンのときだけ動く）
  useEffect(() => startExtSync(), []);
  useEffect(() => {
    if (!s) return;
    const h = setTimeout(() => {
      syncAndon();
      if (canMq()) syncMqFromContracts();
    }, 300);
    return () => clearTimeout(h);
  }, [s?.cases, s?.surveys, s?.reports, s?.estimates, s?.contracts, s?.subOrders, s?.orders, s?.siteSheets, s?.properties, s?.andonConfig, s?.currentUserId, !!s]);
  return null;
}
