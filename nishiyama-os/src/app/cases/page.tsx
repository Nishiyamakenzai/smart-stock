"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { STATUS_TONE, visibleCases } from "@/lib/store/selectors";
import { andonNow, caseSteps } from "@/lib/store/case-steps";
import type { Case } from "@/lib/domain/types";
import { Badge, Empty, Input, LinkButton, PageHeader, Select, cx } from "@/components/ui";

type Filter = "active" | "sales" | "construction" | "done" | "lost" | "all";
const FILTERS: { v: Filter; label: string; test: (c: Case) => boolean }[] = [
  { v: "active", label: "進行中", test: (c) => !["完工", "失注"].includes(c.status) },
  { v: "sales", label: "営業中", test: (c) => ["問合せ", "現地調査", "診断書作成", "見積作成", "提出済", "商談中"].includes(c.status) },
  { v: "construction", label: "契約・施工中", test: (c) => ["契約", "施工中"].includes(c.status) },
  { v: "done", label: "完工", test: (c) => c.status === "完工" },
  { v: "lost", label: "失注", test: (c) => c.status === "失注" },
  { v: "all", label: "すべて", test: () => true },
];

export default function CasesPage() {
  const s = useAppState()!;
  const [q, setQ] = useState("");
  const [f, setF] = useState<Filter>("active");
  const [who, setWho] = useState("");
  const [sort, setSort] = useState<"updated" | "inquiry" | "next">("updated");
  const all = visibleCases(s);
  const cust = useMemo(() => new Map(s.customers.map((c) => [c.id, c])), [s.customers]);
  const props = useMemo(() => new Map(s.properties.map((p) => [p.id, p])), [s.properties]);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = all
    .filter(FILTERS.find((x) => x.v === f)!.test)
    .filter((c) => !who || c.salesUserId === who || c.constructionUserId === who)
    .filter((c) => {
      if (!words.length) return true;
      const cu = cust.get(c.customerId);
      const hay = [c.title, cu?.name, cu?.kana, cu?.phone, cu?.address, props.get(c.propertyId)?.address, c.memo].join(" ").toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) =>
      sort === "inquiry" ? (b.inquiryDate ?? "").localeCompare(a.inquiryDate ?? "") : sort === "next" ? (a.nextActionDate ?? "9999").localeCompare(b.nextActionDate ?? "9999") : b.updatedAt.localeCompare(a.updatedAt),
    );
  const count = (v: Filter) => all.filter(FILTERS.find((x) => x.v === v)!.test).length;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="案件一覧"
        subtitle="見たい案件を探して、報告書・見積・工程表などへすぐ移動できます"
        actions={
          <LinkButton href="/cases/new" variant="primary" size="lg">
            ＋ 案件登録
          </LinkButton>
        }
      />
      <div className="mb-3 flex flex-wrap gap-2">
        <Input placeholder="お客様の名前・電話・住所・案件名で探す" value={q} onChange={(e) => setQ(e.target.value)} className="h-12 min-w-0 flex-[3_1_16rem]" />
        <Select value={who} onChange={(e) => setWho(e.target.value)} className="h-12 w-auto flex-none">
          <option value="">担当：全員</option>
          {s.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-12 w-auto flex-none">
          <option value="updated">更新が新しい順</option>
          <option value="inquiry">受付が新しい順</option>
          <option value="next">次の予定が近い順</option>
        </Select>
      </div>
      <div className="mb-4 flex gap-1 overflow-x-auto">
        {FILTERS.map((x) => (
          <button key={x.v} onClick={() => setF(x.v)} className={cx("h-9 shrink-0 rounded-full border px-4 text-sm", f === x.v ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface")}>
            {x.label} <span className="num opacity-70">{count(x.v)}</span>
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <Empty title="該当する案件がありません">条件を変えるか「案件登録」から登録してください</Empty>
      ) : (
        <div className="space-y-2">
          {list.map((c) => {
            const cu = cust.get(c.customerId);
            const steps = caseSteps(s, c.id);
            const now = andonNow(s, c.id);
            const sales = s.users.find((u) => u.id === c.salesUserId)?.name;
            return (
              <div key={c.id} className="rounded-2xl border border-line bg-surface p-3 transition hover:shadow-md sm:p-4">
                <Link href={`/cases/${c.id}`} className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-semibold">{cu?.name ?? "―"} 様</span>
                      <Badge tone={STATUS_TONE[c.status]}>{c.status}</Badge>
                      {now && <span className="text-xs text-muted">🏮 {now}</span>}
                    </div>
                    <div className="truncate text-sm text-muted">
                      {c.title.replace(/^.*?様邸\s*/, "") || c.title} ・ 担当 {sales ?? "―"}
                      {cu?.address ? ` ・ ${cu.address}` : ""}
                    </div>
                    {c.nextAction && (
                      <div className="mt-0.5 truncate text-xs text-info">
                        次：{c.nextActionDate ? `${Number(c.nextActionDate.slice(5, 7))}/${Number(c.nextActionDate.slice(8))} ` : ""}
                        {c.nextAction}
                      </div>
                    )}
                  </div>
                  <span className="mt-1 text-muted">›</span>
                </Link>
                <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
                  {steps.map((st) => (
                    <Link
                      key={st.key}
                      href={st.href}
                      title={st.note}
                      className={cx("flex h-9 shrink-0 items-center gap-1 rounded-xl border px-3 text-sm", st.done ? "border-ok/30 bg-ok/10 text-ok" : "border-line bg-surface-2 text-fg hover:border-accent")}
                    >
                      {st.done ? "✓" : "○"} {st.short}
                    </Link>
                  ))}
                  <Link href={`/files?case=${c.id}`} className="flex h-9 shrink-0 items-center rounded-xl border border-line bg-surface-2 px-3 text-sm">
                    🗂
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
