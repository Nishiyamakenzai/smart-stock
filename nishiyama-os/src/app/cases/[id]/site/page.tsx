"use client";
/** 現場管理マスターシート（案件ごと）：画面で書き込み → 印刷・PDF保存 */
import { useParams } from "next/navigation";
import { useAppState } from "@/lib/store/state";
import { ensureSiteSheet, refillSiteSheet } from "@/lib/store/actions-orders";
import { Button, Callout, Empty } from "@/components/ui";
import { SiteSheetView } from "@/components/orders/SiteSheetView";
import { jpDateTime } from "@/lib/util/id";

export default function SitePage() {
  const { id } = useParams<{ id: string }>();
  const s = useAppState()!;
  const sheet = s.siteSheets.find((x) => x.caseId === id);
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
  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => window.print()}>
          印刷・PDF保存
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
