"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { addCaseForProperty, patchCustomer } from "@/lib/store/actions";
import { STATUS_TONE } from "@/lib/store/selectors";
import { Badge, Button, Card, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { jpDate } from "@/lib/util/id";

export default function CustomerDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const s = useAppState()!;
  const c = s.customers.find((x) => x.id === id);
  const [title, setTitle] = useState("");
  if (!c) return <div>顧客が見つかりません</div>;
  const props = s.properties.filter((p) => p.customerId === id);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader back={{ href: "/customers", label: "顧客管理" }} title={`${c.name} 様`} subtitle={`顧客ID: ${c.id}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="顧客情報（自動保存）">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="顧客名"><Input value={c.name} onChange={(e) => patchCustomer(id, { name: e.target.value })} /></Field>
            <Field label="フリガナ"><Input value={c.kana ?? ""} onChange={(e) => patchCustomer(id, { kana: e.target.value })} /></Field>
            <Field label="電話番号"><Input value={c.phone ?? ""} inputMode="tel" onChange={(e) => patchCustomer(id, { phone: e.target.value })} /></Field>
            <Field label="メール"><Input value={c.email ?? ""} onChange={(e) => patchCustomer(id, { email: e.target.value })} /></Field>
            <Field label="住所" className="sm:col-span-2"><Input value={c.address ?? ""} onChange={(e) => patchCustomer(id, { address: e.target.value })} /></Field>
            <Field label="メモ" className="sm:col-span-2"><Textarea value={c.note ?? ""} onChange={(e) => patchCustomer(id, { note: e.target.value })} /></Field>
          </div>
          <div className="mt-4 rounded-xl bg-surface-2 p-3 text-xs text-muted">
            外部システム連携ID：{c.externalRefs?.length ? c.externalRefs.map((r) => `${r.system}:${r.externalId}`).join(" / ") : "未連携（現場ポケット・ペイントブレインとの連携方式確定後に設定）"}
          </div>
        </Card>
        <div className="space-y-4">
          {props.map((p) => {
            const cases = s.cases.filter((x) => x.propertyId === p.id);
            return (
              <Card key={p.id} title={`物件：${p.name}`}>
                <div className="mb-3 text-sm text-muted">
                  {p.address}
                  <br />
                  {p.buildingType}・{p.structure}・{p.floors ?? "-"}階・{p.builtYear ? `${p.builtYear}年築` : "築年不明"}
                </div>
                <ul className="divide-y divide-line">
                  {cases.map((x) => (
                    <li key={x.id}>
                      <Link href={`/cases/${x.id}`} className="flex items-center justify-between py-2.5">
                        <div>
                          <div className="font-medium">{x.title}</div>
                          <div className="text-xs text-muted">受付 {jpDate(x.inquiryDate)}</div>
                        </div>
                        <Badge tone={STATUS_TONE[x.status]}>{x.status}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex gap-2">
                  <Input placeholder="新しい案件名（例：雨樋交換工事）" value={title} onChange={(e) => setTitle(e.target.value)} />
                  <Button disabled={!title.trim()} onClick={() => router.push(`/cases/${addCaseForProperty(p.id, title.trim())}`)}>
                    案件追加
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
