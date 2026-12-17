"use client";
import { ANDON_STATUS_COLORS, ANDON_STATUS_ICONS, PROC_STATUS_COLORS, PROC_STATUS_ICONS, type AndonStatus, type ProcStatus } from "@/lib/domain/andon";
import { cx } from "@/components/ui";

export function StatusTag({ status, className, onClick }: { status: AndonStatus; className?: string; onClick?: () => void }) {
  const c = ANDON_STATUS_COLORS[status];
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      onClick={onClick}
      className={cx("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", onClick && "h-9 px-3.5 text-sm", className)}
      style={{ color: c, borderColor: `${c}55`, background: `${c}14` }}
    >
      <span>{ANDON_STATUS_ICONS[status]}</span>
      {status}
      {onClick && <span className="opacity-60">▾</span>}
    </Tag>
  );
}

export function ProcTag({ status }: { status: ProcStatus }) {
  const c = PROC_STATUS_COLORS[status];
  return (
    <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap" style={{ color: c, borderColor: `${c}55`, background: `${c}14` }}>
      {status}
    </span>
  );
}

export function ProcIcon({ status }: { status: ProcStatus }) {
  return <span className="w-6 shrink-0 text-center text-lg leading-none">{PROC_STATUS_ICONS[status]}</span>;
}

/** 工程から、その作業をするNISHIYAMA OSの画面へ */
export function processHref(caseId: string, name: string): string | null {
  const m: [RegExp, string][] = [
    [/^(現地調査|CAD)$/, "survey"],
    [/^診断報告書$/, "report"],
    [/^(見積書|見積・診断書確認|保存・印刷)$/, "estimates"],
    [/^(契約|契約処理|着手金請求書|完工金請求書|入金確認|領収書)/, "contract"],
    [/^(足場手配|協力業者手配|発注書作成)$/, "orders"],
    [/^(色決め・打合せ|材料発注|挨拶資料準備|近隣挨拶|完了検査|完工・近隣挨拶|完了報告書)$/, "site"],
  ];
  for (const [re, path] of m) if (re.test(name)) return `/cases/${caseId}/${path}`;
  return null;
}

export const yenFmt = (n?: number) => (n || n === 0 ? `¥${Math.round(n).toLocaleString("ja-JP")}` : "");
