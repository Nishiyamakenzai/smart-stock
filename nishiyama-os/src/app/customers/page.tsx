"use client";
import Link from "next/link";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { STATUS_TONE, visibleCases } from "@/lib/store/selectors";
import { Badge, Button, Empty, Input, PageHeader } from "@/components/ui";
import { NewCustomerModal } from "@/components/NewCustomerModal";

export default function CustomersPage() {
  const s = useAppState()!;
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const cases = visibleCases(s);
  const visibleCustomerIds = new Set(cases.map((c) => c.customerId));
  const list = s.customers
    .filter((c) => visibleCustomerIds.has(c.id))
    .filter((c) => !q || [c.name, c.kana, c.phone, c.address].some((v) => v?.includes(q)));
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="顧客管理" subtitle="顧客・物件・案件は共通IDで連携しています" actions={<Button variant="primary" size="lg" onClick={() => setOpen(true)}>＋ 新規登録</Button>} />
      <Input placeholder="氏名・フリガナ・電話番号・住所で検索" value={q} onChange={(e) => setQ(e.target.value)} className="mb-4 h-12" />
      {list.length === 0 ? (
        <Empty title="該当する顧客がいません">「新規登録」から登録してください</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((c) => {
            const cc = cases.filter((x) => x.customerId === c.id);
            return (
              <Link key={c.id} href={`/customers/${c.id}`} className="rounded-2xl border border-line bg-surface p-4 transition hover:shadow-md active:scale-[.99]">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-lg font-semibold">{c.name} 様</div>
                    <div className="text-xs text-muted">{c.kana}</div>
                  </div>
                  <span className="text-xs text-muted">{c.phone}</span>
                </div>
                <div className="mt-1 truncate text-sm text-muted">{c.address}</div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {cc.map((x) => (
                    <Badge key={x.id} tone={STATUS_TONE[x.status]}>
                      {x.status}：{x.title.replace(/^.*?様邸\s*/, "")}
                    </Badge>
                  ))}
                </div>
              </Link>
            );
          })}
        </div>
      )}
      <NewCustomerModal open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
