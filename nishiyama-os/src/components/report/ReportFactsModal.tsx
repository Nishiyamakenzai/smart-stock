"use client";
/**
 * 取り込んだ報告書から読み取った内容を見せて、記入するものを選んでもらう。
 * 空いているところは最初からチェック、すでに入っていて違うところは「上書き」としてチェックなし。
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { applyReportFacts } from "@/lib/store/actions";
import { buildProposals, type Proposal, type ProposalGroup } from "@/lib/domain/report-apply";
import { factCount, type ReportFacts } from "@/lib/domain/report-extract";
import { Button, Callout, Modal, cx } from "@/components/ui";

const GROUPS: { key: ProposalGroup; label: string; hint: string }[] = [
  { key: "建物", label: "建物の情報", hint: "案件の建物情報に入ります" },
  { key: "調査", label: "調査の記録", hint: "現地調査の記録に入ります" },
  { key: "数量", label: "数量", hint: "「未確定」として入ります。図面・実測で確認してください" },
  { key: "診断", label: "劣化診断の結果", hint: "現地調査のチェック項目と、報告書の部位ごとの評価に入ります" },
];

export function ReportFactsModal({ caseId, reportId, facts, fileName, onClose }: { caseId: string; reportId?: string; facts: ReportFacts | null; fileName?: string; onClose: () => void }) {
  const s = useAppState();
  const target = useMemo(() => {
    if (!s) return null;
    const cs = s.cases.find((c) => c.id === caseId);
    const property = s.properties.find((p) => p.id === cs?.propertyId);
    if (!cs || !property) return null;
    return { case: cs, property, customer: s.customers.find((c) => c.id === cs.customerId), survey: s.surveys.find((x) => x.caseId === caseId), report: reportId ? s.reports.find((r) => r.id === reportId) : undefined };
    // 開いたときの状態で一覧を作る（記入した後に一覧が変わらないように）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId, reportId]);
  const proposals = useMemo<Proposal[]>(() => (facts && target ? buildProposals(facts, target) : []), [facts, target]);
  const [sel, setSel] = useState<Set<string>>(() => new Set(proposals.filter((p) => p.on).map((p) => p.id)));
  const [done, setDone] = useState<number | null>(null);
  const toggle = (id: string) => setSel((x) => {
    const n = new Set(x);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const count = facts ? factCount(facts) : 0;
  const apply = () => {
    const n = applyReportFacts(caseId, reportId, facts!, [...sel]);
    setDone(n);
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="報告書から読み取った内容"
      footer={
        done !== null || !proposals.length ? (
          <Button variant="primary" onClick={onClose}>
            閉じる
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              やめる
            </Button>
            <Button variant="primary" disabled={!sel.size} onClick={apply}>
              チェックしたものを記入する（{sel.size}件）
            </Button>
          </>
        )
      }
    >
      {fileName && <p className="mb-3 text-xs text-muted">{fileName}</p>}
      {done !== null ? (
        <div className="space-y-3">
          <Callout tone="ok">{done}件を記入しました。</Callout>
          <div className="flex flex-wrap gap-2 text-sm">
            <Link className="text-accent underline" href={`/cases/${caseId}`} onClick={onClose}>
              案件の建物情報を見る
            </Link>
            <Link className="text-accent underline" href={`/cases/${caseId}/survey`} onClick={onClose}>
              現地調査（診断結果）を見る
            </Link>
          </div>
        </div>
      ) : !facts || facts.lineCount === 0 ? (
        <Callout tone="warn">このファイルは文字の情報がない（写真・スキャンしたPDF）ため、内容を読み取れませんでした。報告書は取り込んであります。建物の情報などは手で入れてください。</Callout>
      ) : !count ? (
        <Callout tone="warn">この報告書の書式からは、建物の情報や診断結果を見つけられませんでした。報告書は取り込んであります。よく使う報告書の書式があれば、読み取れるように合わせます。</Callout>
      ) : !proposals.length ? (
        <Callout tone="ok">読み取れた内容（{count}項目）は、すべて案件に入っています。</Callout>
      ) : (
        <>
          <p className="mb-3 text-sm">
            報告書に書いてあったものだけを拾っています。<b>空いているところは最初からチェック</b>、すでに入っていて違うところは「上書き」として<b>チェックなし</b>にしています。原本と見比べて、記入するものを選んでください。
          </p>
          <div className="space-y-4">
            {GROUPS.map((g) => {
              const list = proposals.filter((p) => p.group === g.key);
              if (!list.length) return null;
              const all = list.every((p) => sel.has(p.id));
              return (
                <section key={g.key}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-bold">
                      {g.label}（{list.length}）<span className="ml-2 text-xs font-normal text-muted">{g.hint}</span>
                    </h3>
                    <button
                      type="button"
                      className="shrink-0 text-xs text-accent underline"
                      onClick={() =>
                        setSel((x) => {
                          const n = new Set(x);
                          for (const p of list) if (all) n.delete(p.id);
                          else n.add(p.id);
                          return n;
                        })
                      }
                    >
                      {all ? "全部外す" : "全部チェック"}
                    </button>
                  </div>
                  <ul className="divide-y divide-line rounded-2xl border border-line">
                    {list.map((p) => (
                      <li key={p.id}>
                        <label className={cx("flex cursor-pointer items-start gap-3 px-3 py-2", sel.has(p.id) && "bg-accent/5")}>
                          <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-accent)]" checked={sel.has(p.id)} onChange={() => toggle(p.id)} />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-baseline gap-x-2">
                              <span className="text-xs text-muted">{p.label}</span>
                              <b className="break-words">{p.value}</b>
                              {p.current && <span className="text-xs text-warn">今：{p.current}（記入すると上書き）</span>}
                            </span>
                            {p.note && <span className="mt-0.5 block break-words text-[11px] text-muted">{p.note}</span>}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}
    </Modal>
  );
}
