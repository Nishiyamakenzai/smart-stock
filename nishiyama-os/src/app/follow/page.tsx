"use client";
/**
 * 追客ボード：連絡が必要なお客様を優先順に並べ、その場で記録・LINE文面づくりまでできる
 */
import Link from "next/link";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { caseAmount, STATUS_TONE, visibleCases } from "@/lib/store/selectors";
import { FOLLOW_STATUSES, followState } from "@/lib/domain/sales";
import { yen } from "@/lib/domain/estimate-calc";
import { Badge, Card, Empty, Modal, PageHeader, Select, Tabs, cx } from "@/components/ui";
import { ContactHistory, ContactLogForm, FollowMessage, NextActionEditor } from "@/components/sales/ContactPanel";
import { addDays, jpDate, todayIso } from "@/lib/util/id";

const HEAT_TONE = { A: "danger", B: "warn", C: "info" } as const;

export default function FollowBoard() {
  const s = useAppState()!;
  const today = todayIso();
  const [staff, setStaff] = useState("all");
  const [heat, setHeat] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<"log" | "line" | "history">("log");

  const rows = visibleCases(s)
    .filter((c) => FOLLOW_STATUSES.includes(c.status))
    .filter((c) => staff === "all" || c.salesUserId === staff)
    .filter((c) => heat === "all" || (c.heat ?? "-") === heat)
    .map((c) => ({ c, f: followState(c, s.contacts, today, s.goals), amount: caseAmount(s, c.id), customer: s.customers.find((x) => x.id === c.customerId)! }));

  const week = addDays(today, 7);
  const groups = [
    { key: "overdue", title: "今日・期限切れ", tone: "danger" as const, list: rows.filter((r) => r.f.overdue) },
    { key: "week", title: "今週の予定", tone: "warn" as const, list: rows.filter((r) => !r.f.overdue && r.c.nextActionDate && r.c.nextActionDate <= week) },
    { key: "later", title: "予定あり", tone: "info" as const, list: rows.filter((r) => !r.f.overdue && r.c.nextActionDate && r.c.nextActionDate > week) },
    { key: "none", title: "次回予定なし", tone: "neutral" as const, list: rows.filter((r) => !r.f.overdue && !r.c.nextActionDate) },
  ];
  const heatRank = { A: 0, B: 1, C: 2 } as Record<string, number>;
  for (const g of groups) g.list.sort((a, b) => (a.c.nextActionDate ?? "9").localeCompare(b.c.nextActionDate ?? "9") || (heatRank[a.c.heat ?? ""] ?? 3) - (heatRank[b.c.heat ?? ""] ?? 3) || b.amount - a.amount);
  const sel = rows.find((r) => r.c.id === open);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="追客ボード" subtitle="連絡が必要なお客様を、急ぐ順に並べています" />
      <div className="mb-4 flex flex-wrap gap-2">
        <Select value={staff} onChange={(e) => setStaff(e.target.value)} className="h-10 w-44">
          <option value="all">担当：全員</option>
          {s.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </Select>
        <Select value={heat} onChange={(e) => setHeat(e.target.value)} className="h-10 w-40">
          <option value="all">見込み：すべて</option>
          <option value="A">A（今月契約見込み）</option>
          <option value="B">B（検討中）</option>
          <option value="C">C（長期）</option>
          <option value="-">未設定</option>
        </Select>
        <div className="ml-auto flex items-center gap-3 text-sm text-muted">
          <span>
            対象 <b className="text-fg">{rows.length}</b>件
          </span>
          <span>
            見込み合計 <b className="num text-fg">¥{yen(rows.reduce((a, r) => a + r.amount, 0))}</b>
          </span>
        </div>
      </div>

      {rows.length === 0 && <Empty title="追客中のお客様はいません">問合せ〜商談中の案件がここに表示されます。</Empty>}

      <div className="space-y-5">
        {groups
          .filter((g) => g.list.length)
          .map((g) => (
            <section key={g.key}>
              <div className="mb-2 flex items-center gap-2">
                <Badge tone={g.tone}>{g.title}</Badge>
                <span className="text-sm text-muted">{g.list.length}件</span>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {g.list.map(({ c, f, amount, customer }) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setOpen(c.id);
                      setTab("log");
                    }}
                    className={cx("rounded-2xl border bg-surface p-4 text-left transition hover:shadow-md active:scale-[.99]", f.overdue ? "border-danger/40" : "border-line")}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[17px] font-semibold">{customer.name} 様</div>
                        <div className="truncate text-sm text-muted">{c.title}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {c.heat && <Badge tone={HEAT_TONE[c.heat]}>見込{c.heat}</Badge>}
                        <Badge tone={STATUS_TONE[c.status]}>{c.status}</Badge>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className={cx(f.overdue ? "font-semibold text-danger" : "text-muted")}>
                        {c.nextActionDate ? `${jpDate(c.nextActionDate)}：${c.nextAction ?? ""}` : f.reason ?? "次回予定を決めましょう"}
                        {f.overdue && c.nextActionDate && `（${f.reason}）`}
                      </span>
                      <span className="num text-muted">{amount ? `¥${yen(amount)}` : ""}</span>
                    </div>
                    <div className="mt-1 text-xs text-muted">
                      最終連絡 {f.lastContactAt ? `${f.daysSinceContact}日前` : "記録なし"}
                      {c.source && ` ・ ${c.source}`}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}
      </div>

      <Modal open={!!sel} onClose={() => setOpen(null)} title={sel ? `${sel.customer.name} 様` : ""} wide>
        {sel && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone={STATUS_TONE[sel.c.status]}>{sel.c.status}</Badge>
              <span className="text-muted">{sel.c.title}</span>
              {sel.customer.phone && (
                <a href={`tel:${sel.customer.phone}`} className="ml-auto rounded-full bg-ok px-3 py-1.5 text-white">
                  ☎ {sel.customer.phone}
                </a>
              )}
              <Link href={`/cases/${sel.c.id}`} className="rounded-full border border-line px-3 py-1.5">
                案件を開く
              </Link>
            </div>
            <NextActionEditor caseId={sel.c.id} />
            <Tabs
              value={tab}
              onChange={setTab}
              items={[
                { value: "log", label: "連絡を記録" },
                { value: "line", label: "✦ LINE文面" },
                { value: "history", label: "履歴" },
              ]}
            />
            <Card>
              {tab === "log" && <ContactLogForm caseId={sel.c.id} onDone={() => setTab("history")} />}
              {tab === "line" && <FollowMessage caseId={sel.c.id} />}
              {tab === "history" && <ContactHistory caseId={sel.c.id} />}
            </Card>
          </div>
        )}
      </Modal>
    </div>
  );
}
