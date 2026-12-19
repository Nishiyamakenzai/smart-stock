"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { StepGuide } from "@/components/cases/StepGuide";
import { AdditionsCard } from "@/components/cases/AdditionsCard";
import { useAppState } from "@/lib/store/state";
import { useCaseBundle } from "@/lib/store/selectors";
import { patchCase } from "@/lib/store/actions";
import { setCaseWorkType } from "@/lib/store/actions-mq";
import { WORK_TYPES } from "@/lib/domain/mq";
import { inferCaseWorkType } from "@/lib/domain/worktype";
import { CASE_STATUSES, type CaseStatus } from "@/lib/domain/types";
import { Card, Field, Input, LinkButton, Select, Textarea } from "@/components/ui";
import { BuildingInfoCard, QuantitiesCard } from "@/components/PropertyEditor";
import { computePlanTotals, yen } from "@/lib/domain/estimate-calc";
import { useState } from "react";
import { Tabs } from "@/components/ui";
import { DeleteCaseButton } from "@/components/DeleteCase";
import { ContactHistory, ContactLogForm, FollowMessage, NextActionEditor, SalesInfo } from "@/components/sales/ContactPanel";

function SalesCard({ caseId }: { caseId: string }) {
  const [tab, setTab] = useState<"history" | "log" | "line">("history");
  return (
    <Card title="営業・追客">
      <div className="space-y-4">
        <SalesInfo caseId={caseId} />
        <NextActionEditor caseId={caseId} />
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: "history", label: "連絡履歴" },
            { value: "log", label: "連絡を記録" },
            { value: "line", label: "✦ LINE文面" },
          ]}
        />
        {tab === "history" && <ContactHistory caseId={caseId} />}
        {tab === "log" && <ContactLogForm caseId={caseId} onDone={() => setTab("history")} />}
        {tab === "line" && <FollowMessage caseId={caseId} />}
      </div>
    </Card>
  );
}

export default function CaseOverview() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const s = useAppState()!;
  const b = useCaseBundle(id)!;
  const c = b.case;
  const autoType = inferCaseWorkType(id, { cases: s.cases, customers: s.customers, estimates: s.estimates, contracts: s.contracts, andonTracks: s.andonTracks ?? [] });
  const partsDone = Object.values(b.survey?.parts ?? {}).filter((p) => p?.status === "調査済").length;
  const pending = b.findings.filter((f) => f.status === "候補").length;

  const justCreated = sp.get("new") === "1";
  const next = !b.survey
    ? { href: `/cases/${id}/survey`, label: "現地調査を始める" }
    : pending > 0
      ? { href: `/cases/${id}/diagnosis`, label: `AI診断の確認（${pending}件）` }
      : !b.reports.length
        ? { href: `/cases/${id}/report`, label: "診断報告書を作成" }
        : !b.estimates.length
          ? { href: `/cases/${id}/estimates`, label: "見積を作成" }
          : ["提出済", "商談中", "契約", "施工中"].includes(c.status)
            ? { href: `/cases/${id}/contract`, label: "契約・入金へ" }
            : { href: `/cases/${id}/estimates/${b.estimates[0].id}`, label: "見積を確認" };

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card title="案件情報">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="案件名" className="sm:col-span-2">
              <Input value={c.title} onChange={(e) => patchCase(id, { title: e.target.value })} />
            </Field>
            <Field label="ステータス">
              <Select value={c.status} onChange={(e) => patchCase(id, { status: e.target.value as CaseStatus }, "案件ステータス変更")}>
                {CASE_STATUSES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            </Field>
            <Field label="営業担当">
              <Select value={c.salesUserId} onChange={(e) => patchCase(id, { salesUserId: e.target.value }, "担当者変更")}>
                {s.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="工事種別" hint="経営管理の種別別の集計に使います。空なら見積・ANDONの工事内容から自動">
              <Select value={c.workType ?? ""} onChange={(e) => setCaseWorkType(id, e.target.value || undefined)}>
                <option value="">自動（{autoType ?? "判別できず"}）</option>
                {WORK_TYPES.map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </Select>
            </Field>
            <Field label="受付日">
              <Input type="date" value={c.inquiryDate ?? ""} onChange={(e) => patchCase(id, { inquiryDate: e.target.value })} />
            </Field>
            <Field label="現地調査日">
              <Input type="date" value={c.surveyDate ?? ""} onChange={(e) => patchCase(id, { surveyDate: e.target.value })} />
            </Field>
            <Field label="メモ" className="sm:col-span-2">
              <Textarea value={c.memo ?? ""} onChange={(e) => patchCase(id, { memo: e.target.value })} />
            </Field>
          </div>
        </Card>
        <SalesCard caseId={id} />
        <BuildingInfoCard p={b.property} />
        <QuantitiesCard p={b.property} />
      </div>
      <div className="space-y-4">
        {justCreated && (
          <div className="rounded-2xl bg-ok/10 p-4 text-sm text-ok">
            ✓ 案件を登録しました。案件進捗（ANDON）にも記録されています。次は「現地調査」です。
          </div>
        )}
        <StepGuide caseId={id} />
        <Card title="顧客">
          <div className="space-y-1 text-sm">
            <div className="text-base font-semibold">{b.customer.name} 様</div>
            <div className="text-muted">{b.customer.phone}</div>
            <div className="text-muted">{b.customer.email}</div>
            <div className="text-muted">{b.customer.address}</div>
          </div>
        </Card>
        <Card title="進捗">
          <ul className="space-y-2 text-sm">
            <li className="flex justify-between">
              <span>調査済み部位</span>
              <b>{partsDone}</b>
            </li>
            <li className="flex justify-between">
              <span>写真・動画</span>
              <b>{b.media.filter((m) => m.kind !== "audio").length}</b>
            </li>
            <li className="flex justify-between">
              <span>劣化所見（確定/候補）</span>
              <b>
                {b.findings.filter((f) => f.status === "承認" || f.status === "修正済").length} / {pending}
              </b>
            </li>
            <li className="flex justify-between">
              <span>診断報告書</span>
              <b>{b.reports[0] ? `第${b.reports[0].version}版 ${b.reports[0].status}` : "未作成"}</b>
            </li>
          </ul>
        </Card>
        <AdditionsCard caseId={id} />
        {b.estimates.length > 0 && (
          <Card title="見積">
            <ul className="space-y-2 text-sm">
              {b.estimates.map((e) => (
                <li key={e.id}>
                  <Link href={`/cases/${id}/estimates/${e.id}`} className="block rounded-xl bg-surface-2 px-3 py-2">
                    <div className="flex justify-between">
                      <span>
                        {e.addition ? `追加${e.addition.no}　` : ""}
                        {e.number} 第{e.revision}版
                      </span>
                      <span className="text-muted">{e.addition ? e.addition.state : e.status}</span>
                    </div>
                    {e.plans.map((p) => (
                      <div key={p.id} className="num flex justify-between text-xs text-muted">
                        <span>{p.name}</span>
                        <span>¥{yen(computePlanTotals(p, s.settings).total)}</span>
                      </div>
                    ))}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      <div className="mt-8 mb-16 flex justify-start border-t border-line pt-4">
        <DeleteCaseButton caseId={id} />
      </div>
    </div>
  );
}
