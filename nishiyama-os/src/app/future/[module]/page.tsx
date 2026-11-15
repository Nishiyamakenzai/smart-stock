"use client";
import { useParams } from "next/navigation";
import { Badge, Card, PageHeader } from "@/components/ui";

const MODULES: Record<string, { title: string; phase: string; points: string[] }> = {
  contract: { title: "商談・契約", phase: "第2期", points: ["承認済み見積からプランを選択して契約", "契約仕様（塗料・色・数量）の確定と版管理", "電子契約サービスとの連携（方式は要確認）", "契約時に必要材料を算出し、スマートストック在庫と照合 → 発注書案（承認後に発注確定）"] },
  construction: { title: "施工管理", phase: "第3期", points: ["契約仕様から施工指示書を自動作成", "職人・協力会社の割当て", "実績（使用数量・工数）を入力すると原価管理に反映", "現場ポケットとの連携（API/CSVの可否を確認後）"] },
  photos: { title: "施工写真", phase: "第3期", points: ["工程（高圧洗浄・下塗り・中塗り・上塗り等）ごとの撮影ガイド", "写真台帳の自動作成", "診断写真とのビフォーアフター比較"] },
  schedule: { title: "工程表", phase: "第3期", points: ["見積の工事項目から標準工程を自動生成", "天候による順延", "複数現場の横断ビュー（社長用）"] },
  inspection: { title: "完了検査", phase: "第3期", points: ["中間検査・完了検査のチェックリスト", "お客様立会いの電子サイン", "保証書・いえかるて発行"] },
};

export default function Future() {
  const { module } = useParams<{ module: string }>();
  const m = MODULES[module] ?? { title: module, phase: "将来", points: [] };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: "/", label: "ホーム" }} title={m.title} subtitle={<Badge>将来拡張（{m.phase}）</Badge>} />
      <Card title="予定している機能">
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          {m.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted">第1期のデータ（顧客ID・物件ID・案件ID、見積明細、塗料・数量）は、この機能にそのまま引き継げる構造で保存されています。</p>
      </Card>
    </div>
  );
}
