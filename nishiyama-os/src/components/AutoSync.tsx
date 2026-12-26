"use client";
import { can } from "@/lib/domain/permissions";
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
import { warmApRows } from "@/components/orders/VendorSeed";
import { update } from "@/lib/store/state";

export function AutoSync() {
  const s = useAppState();
  // スマートストック・COATEX・ANDON との双方向連携（連携がオンのときだけ動く）
  useEffect(() => startExtSync(), []);
  // AP ONLINE の価格表が読めたら、塗料代を入れ直す
  useEffect(() => {
    void warmApRows().then((changed) => changed && canMq() && syncMqFromContracts());
  }, []);
  useEffect(() => {
    if (!s) return;
    const h = setTimeout(() => {
      syncAndon();
      if (canMq()) syncMqFromContracts();
    }, 300);
    return () => clearTimeout(h);
  }, [s?.cases, s?.surveys, s?.reports, s?.estimates, s?.contracts, s?.subOrders, s?.orders, s?.siteSheets, s?.properties, s?.paints, s?.settings, s?.andonConfig, s?.currentUserId, !!s]);
  // 会社のロゴ・代表印・原価の標準値（HOME SHIELD など）を本番の設定から入れる（管理者・版ごとに1回。すでに入っている画像は上書きしない）
  const admin = !!s && can(s.users.find((u) => u.id === s.currentUserId)?.role, "settings.edit");
  useEffect(() => {
    if (!admin) return;
    let stop = false;
    fetch("/api/company-seed")
      .then((r) => (r.ok ? r.json() : {}))
      .then((j: { version?: number; logoDataUrl?: string; repSealDataUrl?: string; costDefaults?: Record<string, number>; siteManager?: string }) => {
        if (stop || !j.version) return;
        update(
          (d) => {
            if ((d.settings.companySeedVer ?? 0) >= j.version!) return;
            if (j.logoDataUrl && !d.company.logoDataUrl) d.company.logoDataUrl = j.logoDataUrl;
            if (j.repSealDataUrl && !d.company.repSealDataUrl) d.company.repSealDataUrl = j.repSealDataUrl;
            if (j.siteManager && !d.company.siteManager) d.company.siteManager = j.siteManager;
            if (j.costDefaults) d.settings.costDefaults = { iekarte: 6500, scaffoldPerM2: 550, ...(d.settings.costDefaults ?? {}), ...j.costDefaults };
            d.settings.companySeedVer = j.version;
          },
          { action: "会社のロゴ・代表印・原価の標準値を本番の設定から入れた", entity: "company" },
        );
      })
      .catch(() => {});
    return () => void (stop = true);
  }, [admin, s?.settings.companySeedVer]);
  return null;
}
