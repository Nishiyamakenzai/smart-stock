"use client";
import { setAdditionState } from "@/lib/store/actions-additions";
/**
 * 承認まとめ：見積・診断報告書・契約・外注発注の「承認待ち」を1画面に。
 * スマホで要点と🚩（見ておくべき点）を見て、その場で承認／差戻しできる。
 * 承認はボタンを押した人が行う（AIや自動処理が勝手に承認することはない）。
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe, visibleCases } from "@/lib/store/selectors";
import { patchEstimate, patchReport } from "@/lib/store/actions";
import { approveContract, patchContract } from "@/lib/store/actions-sales";
import { approveSubOrder, patchSubOrder } from "@/lib/store/actions-orders";
import { approvalQueue, type ApprovalItem, type ApprovalKind } from "@/lib/domain/approvals";
import { Badge, Button, Callout, Card, Empty, Input, PageHeader, cx } from "@/components/ui";
import { jpDateTime } from "@/lib/util/id";

const KIND: Record<ApprovalKind, { label: string; perm: "estimate.approve" | "report.approve" | "order.approve"; href: (i: ApprovalItem) => string }> = {
  estimate: { label: "見積", perm: "estimate.approve", href: (i) => `/cases/${i.caseId}/estimates/${i.id}` },
  report: { label: "診断報告書", perm: "report.approve", href: (i) => `/cases/${i.caseId}/report` },
  contract: { label: "契約", perm: "estimate.approve", href: (i) => `/cases/${i.caseId}/contract` },
  subOrder: { label: "外注発注", perm: "order.approve", href: (i) => `/cases/${i.caseId}/orders` },
  addition: { label: "追加見積", perm: "estimate.approve", href: (i) => `/cases/${i.caseId}/estimates/${i.id}` },
};

export default function ApprovalsPage() {
  const s = useAppState();
  const { me, can } = useMe();
  const [filter, setFilter] = useState<ApprovalKind | "all">("all");
  const items = useMemo(() => {
    if (!s) return [];
    const ids = new Set(visibleCases(s).map((c) => c.id));
    const inCase = <T extends { caseId: string }>(xs: T[]) => xs.filter((x) => ids.has(x.caseId));
    const customerName = (caseId: string) => {
      const c = s.cases.find((x) => x.id === caseId);
      const cu = s.customers.find((x) => x.id === c?.customerId);
      return cu ? `${cu.name}様` : (c?.title ?? "");
    };
    return approvalQueue({ cases: s.cases, estimates: inCase(s.estimates), reports: inCase(s.reports), contracts: inCase(s.contracts), subOrders: inCase(s.subOrders), settings: s.settings, customerName });
  }, [s]);
  if (!s) return null;
  const shown = items.filter((i) => filter === "all" || i.kind === filter);
  const count = (k: ApprovalKind) => items.filter((i) => i.kind === k).length;
  const showProfit = can("estimate.viewProfit");

  return (
    <div>
      <PageHeader title="承認まとめ" subtitle="承認待ちの書類をここでまとめて確認・承認できます。🚩は承認前に見ておきたい点です（最後に決めるのは承認する人です）。" />
      <div className="mb-4 flex flex-wrap gap-2">
        {(["all", "estimate", "addition", "report", "contract", "subOrder"] as const).map((k) => (
          <button key={k} onClick={() => setFilter(k)} className={cx("h-10 rounded-full border px-4 text-sm", filter === k ? "border-brand bg-brand text-white" : "border-line bg-surface")}>
            {k === "all" ? `すべて ${items.length}` : `${KIND[k].label} ${count(k)}`}
          </button>
        ))}
      </div>
      {!shown.length && <Empty icon="✓" title="承認待ちはありません">担当者が「承認依頼」を出すとここに並びます。</Empty>}
      <div className="mb-24 grid gap-3 lg:grid-cols-2">
        {shown.map((i) => (
          <ItemCard key={`${i.kind}-${i.id}`} i={i} canApprove={can(KIND[i.kind].perm)} showProfit={showProfit} meId={me?.id} />
        ))}
      </div>
    </div>
  );
}

function ItemCard({ i, canApprove, showProfit, meId }: { i: ApprovalItem; canApprove: boolean; showProfit: boolean; meId?: string }) {
  const [reason, setReason] = useState("");
  const [ack, setAck] = useState(false);
  const [err, setErr] = useState("");
  const reds = i.flags.filter((f) => f.level === "red");
  const flags = showProfit ? i.flags : i.flags.filter((f) => !/粗利|原価/.test(f.text));
  const now = () => new Date().toISOString();

  const approve = () => {
    setErr("");
    try {
      if (i.kind === "estimate") patchEstimate(i.id, (e) => ((e.status = "承認済"), (e.approvedBy = meId), (e.approvedAt = now())), { action: "見積を承認（承認まとめ）", detail: reds.length ? `🚩${reds.length}件を確認のうえ承認` : undefined });
      if (i.kind === "report") patchReport(i.id, (r) => ((r.status = "確定"), (r.approvedBy = meId), (r.approvedAt = now())), "報告書を承認・確定（承認まとめ）");
      if (i.kind === "contract") approveContract(i.id);
      if (i.kind === "subOrder") approveSubOrder(i.id);
      if (i.kind === "addition") setAdditionState(i.id, "承認済み");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const reject = () => {
    const why = reason.trim() || "（理由未記入）";
    if (i.kind === "estimate") patchEstimate(i.id, (e) => ((e.status = "差戻し"), (e.rejectReason = why)), { action: "見積を差戻し（承認まとめ）", detail: why });
    if (i.kind === "report") patchReport(i.id, (r) => void (r.status = "下書き"), `報告書を差戻し：${why}`);
    if (i.kind === "contract") patchContract(i.id, (c) => void (c.status = "下書き"), `契約を差戻し：${why}`);
    if (i.kind === "addition") setAdditionState(i.id, "作成中");
    if (i.kind === "subOrder") patchSubOrder(i.id, (o) => void (o.status = "案"), `外注発注を差戻し：${why}`);
  };

  return (
    <Card className={cx(reds.length > 0 && "border-danger/40")}>
      <div className="flex items-start gap-2">
        <Badge tone={i.kind === "estimate" || i.kind === "addition" ? "accent" : i.kind === "report" ? "info" : i.kind === "contract" ? "brand" : "warn"}>{KIND[i.kind].label}</Badge>
        <Link href={KIND[i.kind].href(i)} className="min-w-0 flex-1 font-semibold hover:underline">
          {i.title}
        </Link>
        {i.amount !== undefined && <span className="num shrink-0 font-bold">¥{Math.round(i.amount).toLocaleString("ja-JP")}</span>}
      </div>
      {showProfit && i.margin !== undefined && i.margin !== null && i.target !== undefined && (
        <div className="mt-2 flex items-center gap-2 text-sm">
          <span className={cx("num font-bold", i.margin < i.target ? "text-danger" : "text-ok")}>粗利 {(i.margin * 100).toFixed(1)}%</span>
          <span className="text-xs text-muted">{i.targetLabel}</span>
        </div>
      )}
      <ul className="mt-2 space-y-0.5 text-sm text-muted">
        {i.points.map((p, k) => (
          <li key={k}>・{showProfit ? p : p.replace(/ ・粗利[\d.]+%/, "")}</li>
        ))}
      </ul>
      {flags.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {flags.map((f, k) => (
            <li key={k} className={cx("rounded-lg px-2 py-1 text-xs", f.level === "red" ? "bg-danger/10 font-semibold text-danger" : "bg-warn/10 text-warn")}>
              {f.level === "red" ? "🚩" : "⚠"} {f.text}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 rounded-lg bg-ok/10 px-2 py-1 text-xs text-ok">✓ 気になる点は見つかりませんでした</p>
      )}
      {i.requestedAt && <p className="mt-2 text-xs text-muted">依頼 {jpDateTime(i.requestedAt)}</p>}
      {err && <Callout tone="danger">{err}</Callout>}
      {canApprove ? (
        <div className="mt-3 space-y-2">
          {reds.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-danger">
              <input type="checkbox" className="h-5 w-5" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              🚩{reds.length}件を確認した
            </label>
          )}
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="差戻し理由（差し戻すときだけ）" className="h-11 w-full" />
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={reject}>差戻し</Button>
            <Button variant="primary" disabled={reds.length > 0 && !ack} onClick={approve}>
              承認
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">承認は店長・管理者が行います</p>
      )}
    </Card>
  );
}
