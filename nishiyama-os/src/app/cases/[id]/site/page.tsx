"use client";
/** 現場管理マスターシート（案件ごと）：画面で書き込み → 印刷・PDF保存 */
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { useAppState } from "@/lib/store/state";
import { ensureSiteSheet, patchSiteSheet, refillSiteSheet, setSiteSheetPlan, sourcePlan } from "@/lib/store/actions-orders";
import { Button, Callout, Empty, Select } from "@/components/ui";
import { SiteSheetView } from "@/components/orders/SiteSheetView";
import { jpDateTime } from "@/lib/util/id";
import { applySpecialNote } from "@/lib/domain/site-sheet";

export default function SitePage() {
  const { id } = useParams<{ id: string }>();
  const s = useAppState()!;
  const sheet = s.siteSheets.find((x) => x.caseId === id);
  // 会社の設定の「現場責任者」を入れる（空欄か、前に自動で入れた欄だけ。手で書いた名前はそのまま）
  const mgr = s.company.siteManager?.trim();
  useEffect(() => {
    if (!sheet || !mgr || sheet.manager === mgr) return;
    if (sheet.manager && !sheet.auto.includes("manager")) return;
    patchSiteSheet(sheet.id, (x) => {
      x.manager = mgr;
      if (!x.auto.includes("manager")) x.auto.push("manager");
    });
  }, [sheet?.id, sheet?.manager, mgr]);
  // 契約の特記事項を注意事項に入れる（契約で直したら入れ替わる）
  const note = s.contracts.find((c) => c.caseId === id && c.status !== "取消")?.specialNote ?? "";
  useEffect(() => {
    if (!sheet) return;
    const next = applySpecialNote(sheet, note);
    if (next !== sheet) patchSiteSheet(sheet.id, (x) => void ((x.notes = next.notes), (x.specialBlock = next.specialBlock)));
  }, [sheet?.id, sheet?.notes, sheet?.specialBlock, note]);
  if (!sheet) {
    return (
      <Empty icon="▦" title="現場管理マスターシートはまだありません">
        <div className="space-y-3">
          <div>契約・見積・取り込んだ見積書から、分かる所（お客様・住所・工期・色・対象外の工程・塗料と必要缶数・保証年数）を自動で埋めます。</div>
          <Button variant="primary" onClick={() => ensureSiteSheet(id)}>
            シートをつくる（自動入力）
          </Button>
        </div>
      </Empty>
    );
  }
  const ct = s.contracts.find((c) => c.caseId === id && c.status !== "取消");
  const ests = s.estimates.filter((e) => e.caseId === id && e.status !== "失効").sort((a, z) => z.createdAt.localeCompare(a.createdAt));
  const options = ests.flatMap((e) => e.plans.map((p) => ({ key: `${e.id}|${p.id}`, label: `${e.plans.length > 1 ? "" : `${e.number} `}${p.name}${ct && ct.estimateId === e.id && ct.planId === p.id ? "（契約したプラン）" : ""}`, e, p })));
  const cur = sourcePlan(id, sheet.source);
  const curKey = cur.est && cur.plan ? `${cur.est.id}|${cur.plan.id}` : "";
  return (
    <div className="space-y-3">
      {options.length > 1 && (
        <div className="no-print flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3">
          <span className="text-sm font-semibold">どのプランで作りますか</span>
          <Select
            className="h-10 w-auto min-w-[16rem]"
            value={curKey}
            onChange={(e) => {
              const [eid, pid] = e.target.value.split("|");
              const o = options.find((x) => x.key === e.target.value);
              if (o && confirm(`「${o.p.name}」の内容で、保証・対象外の工程・塗料と缶数を入れ直します（手で書いた欄はそのまま）。よろしいですか？`)) setSiteSheetPlan(sheet.id, eid, pid);
            }}
          >
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </Select>
          {ct && cur.plan && ct.planId !== cur.plan.id && <span className="text-sm text-warn">契約したプランと違うプランです</span>}
        </div>
      )}
      <div className="no-print flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => window.print()}>
          印刷・PDF保存（A3横）
        </Button>
        <Button
          onClick={() => {
            if (confirm("契約・見積の最新の内容で、自動で入れた欄を入れ直します（手で書き換えた欄はそのまま）。よろしいですか？")) refillSiteSheet(sheet.id);
          }}
        >
          自動で入れ直す
        </Button>
        <span className="text-xs text-muted">
          <span className="mr-1 inline-block h-3 w-3 rounded-sm bg-sky-100 align-middle" />
          自動で入れた欄（印刷には色は出ません）・最終更新 {jpDateTime(sheet.updatedAt)}
        </span>
      </div>
      <div className="no-print">
        <Callout tone="info">全部を埋める必要はありません。現場で手書きする欄は空欄のまま印刷できます。画面で書き込んだ内容は自動で保存されます。</Callout>
      </div>
      <div className="print-area overflow-x-auto rounded-2xl bg-surface-2 p-2 print:overflow-visible print:bg-white print:p-0">
        <SiteSheetView sheet={sheet} />
      </div>
    </div>
  );
}
