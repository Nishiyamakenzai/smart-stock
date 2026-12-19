"use client";
import Link from "next/link";
import { useAppState } from "@/lib/store/state";
import { caseSteps, nextStep } from "@/lib/store/case-steps";
import { cx } from "@/components/ui";

const fmt = (at?: string) => (at ? new Date(at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

/** 案件のステップ（1つずつ進める）。終わったものは「だれが・いつ」を表示 */
export function StepGuide({ caseId }: { caseId: string }) {
  const s = useAppState()!;
  const steps = caseSteps(s, caseId);
  const next = nextStep(steps);
  return (
    <div className="rounded-3xl border border-line bg-surface p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-base font-semibold">進め方</div>
        <div className="num text-sm text-muted">
          {steps.filter((x) => x.done).length} / {steps.length}
        </div>
      </div>
      <ol className="space-y-2">
        {steps.map((st, i) => {
          const isNext = st.key === next?.key;
          return (
            <li key={st.key} className={cx("rounded-2xl border p-3", isNext ? "border-accent bg-accent/5" : st.done ? "border-transparent bg-ok/5" : "border-transparent bg-surface-2/60")}>
              <div className="flex items-center gap-3">
                <span className={cx("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold", st.done ? "bg-ok text-white" : isNext ? "bg-accent text-accent-fg" : "bg-line text-muted")}>{st.done ? "✓" : i + 1}</span>
                <Link href={st.href} className="min-w-0 flex-1">
                  <div className={cx("font-medium", !st.done && !isNext && "text-muted")}>{st.label}</div>
                  <div className="truncate text-xs text-muted">
                    {st.done && (st.by || st.at) ? `${st.by ?? ""} ${fmt(st.at)}` : ""}
                    {st.note ? `${st.done && (st.by || st.at) ? " ・ " : ""}${st.note}` : ""}
                  </div>
                </Link>
                {!isNext && (
                  <Link href={st.href} className="shrink-0 text-sm text-accent">
                    開く ›
                  </Link>
                )}
              </div>
              {isNext && (
                <div className="mt-2 flex flex-wrap gap-2 pl-10">
                  {st.make && (
                    <Link href={st.make.href} className="inline-flex h-10 items-center rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg">
                      {st.make.label} →
                    </Link>
                  )}
                  {st.import && (
                    <Link href={st.import.href} className="inline-flex h-10 items-center rounded-xl border border-line bg-surface px-4 text-sm">
                      ⇪ {st.import.label}
                    </Link>
                  )}
                  {!st.make && (
                    <Link href={st.href} className="inline-flex h-10 items-center rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg">
                      {st.label}へ →
                    </Link>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-xs text-muted">各ステップを終えると、案件進捗（ANDON）にも「だれが・いつ」が自動で記録されます。</p>
    </div>
  );
}
