"use client";
/** 案件の削除（確認つき）。担当者本人・管理者・マネージャーが使える */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { caseFootprint, deleteCase } from "@/lib/store/actions";
import { deleteAndonExt } from "@/lib/store/extsync";
import { Button, Modal } from "@/components/ui";

export function DeleteCaseButton({ caseId, size = "sm", className, after = "/andon" }: { caseId: string; size?: "sm" | "md"; className?: string; after?: string }) {
  const s = useAppState();
  const { me, can } = useMe();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [withCustomer, setWithCustomer] = useState(true);
  const [typed, setTyped] = useState("");
  const c = s?.cases.find((x) => x.id === caseId);
  if (!s || !c) return null;
  const allowed = can("case.viewAll") || c.salesUserId === me?.id;
  if (!allowed) return null;
  const customer = s.customers.find((x) => x.id === c.customerId);
  const f = open ? caseFootprint(caseId) : null;
  const items = f
    ? ([
        ["現地調査", f.surveys],
        ["写真・資料", f.media],
        ["診断報告書", f.reports],
        ["見積", f.estimates],
        ["契約", f.contracts],
        ["外注発注書", f.subOrders],
        ["連絡履歴", f.contacts],
      ] as [string, number][]).filter(([, n]) => n > 0)
    : [];
  const needType = !!f?.signed;
  return (
    <>
      <Button size={size} variant="ghost" className={className ?? "text-danger"} onClick={() => (setOpen(true), setTyped(""))}>
        🗑 削除
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="この案件を削除しますか？"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>やめる</Button>
            <Button
              variant="danger"
              disabled={needType && typed.trim() !== "削除"}
              onClick={() => {
                // ANDONとつながっていれば、ANDONからも消す（つながりの情報が消える前に）
                void deleteAndonExt(caseId);
                deleteCase(caseId, { withCustomer });
                setOpen(false);
                router.push(after);
              }}
            >
              削除する
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <div className="rounded-xl bg-surface-2 px-3 py-2">
            <div className="font-semibold">{c.title}</div>
            <div className="text-muted">{customer?.name} 様</div>
          </div>
          <p>案件と、案件進捗の工程表を削除します。{items.length > 0 && "次のデータも一緒に消えます："}</p>
          {items.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {items.map(([l, n]) => (
                <li key={l} className="rounded-full bg-danger/10 px-2.5 py-1 text-xs text-danger">
                  {l} {n}件
                </li>
              ))}
            </ul>
          )}
          {f && f.otherCases === 0 ? (
            <label className="flex items-start gap-2 rounded-xl border border-line px-3 py-2">
              <input type="checkbox" className="mt-1" checked={withCustomer} onChange={(e) => setWithCustomer(e.target.checked)} />
              <span>
                お客様（{customer?.name} 様）と物件の情報も消す
                <span className="block text-xs text-muted">このお客様の案件はこれだけです</span>
              </span>
            </label>
          ) : (
            f && <p className="text-xs text-muted">このお客様には他にも案件が{f.otherCases}件あるので、お客様の情報は残します。</p>
          )}
          {needType && (
            <div className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-danger">
              締結済の契約があります。経営管理に自動で入っていた売上も消えます。本当に消す場合は「削除」と入力してください。
              <input value={typed} onChange={(e) => setTyped(e.target.value)} className="mt-2 h-10 w-full rounded-lg border border-danger/40 bg-surface px-3 text-fg" placeholder="削除" aria-label="確認の入力" />
            </div>
          )}
          <p className="text-xs text-muted">削除すると元に戻せません。経営管理に手入力・旧COATEXから写した案件は消えません。</p>
        </div>
      </Modal>
    </>
  );
}
