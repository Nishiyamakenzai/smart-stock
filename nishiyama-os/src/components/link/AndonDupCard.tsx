"use client";
/**
 * 同じお客様の案件が2つ（こちら・ANDON）になっているものを見せて、1つにまとめる。
 * 片方で更新しても、もう片方に出ない原因になるため。
 */
import { useState } from "react";
import Link from "next/link";
import { useAppState, type AppState } from "@/lib/store/state";
import { dismissAndonDup, mergeAndonDup, useLinkStatus, type AndonDup } from "@/lib/store/extsync";
import { Badge, Button, Callout, Card, Modal, cx } from "@/components/ui";
import { jpDate } from "@/lib/util/id";

/** その案件にこちらで入っている書類などの数（多い方を残す） */
export function caseDataCount(s: AppState, caseId: string) {
  const n = <T extends { caseId?: string }>(xs: T[]) => xs.filter((x) => x.caseId === caseId).length;
  return n(s.estimates) + n(s.contracts) + n(s.surveys) + n(s.reports) + n(s.subOrders) + n(s.siteSheets) + n(s.media);
}

export function AndonDupCard({ only, admin }: { only?: string; admin: boolean }) {
  const s = useAppState();
  const st = useLinkStatus();
  const [open, setOpen] = useState<AndonDup | null>(null);
  if (!s) return null;
  const dups = (st.dups ?? []).filter((d) => !only || d.caseIds.includes(only));
  if (!dups.length) return null;
  const title = (id: string) => s.cases.find((c) => c.id === id)?.title ?? id;
  return (
    <Card title={`ダブりをまとめる（${dups.length}件）`} className="border-warn">
      <Callout tone="warn">同じお客様の案件が2つあります。ANDONで更新している方と、こちらで見ている方が別の案件になっていると、更新が反映されません。1つにまとめてください。</Callout>
      <ul className="mt-3 space-y-2">
        {dups.map((d) => (
          <li key={d.key} className="rounded-xl border border-line p-3 text-sm">
            <div className="font-bold">{d.label}</div>
            <div className="mt-1 text-xs text-muted">
              こちら：{d.caseIds.map(title).join(" ／ ")}
              <br />
              ANDON：{d.exts.map((e) => `${e.name}（${e.done}/${e.total}済）`).join(" ／ ")}
            </div>
            {admin ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="primary" onClick={() => setOpen(d)}>
                  1つにまとめる
                </Button>
                <Button size="sm" variant="ghost" onClick={() => confirm("別のお客様・別の工事として、このままにしますか？") && dismissAndonDup(d.key)}>
                  別の案件です
                </Button>
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted">管理者がまとめます。</p>
            )}
          </li>
        ))}
      </ul>
      {open && <MergeModal g={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function MergeModal({ g, onClose }: { g: AndonDup; onClose: () => void }) {
  const s = useAppState()!;
  const counts = new Map(g.caseIds.map((id) => [id, caseDataCount(s, id)]));
  // 残す案件：書類などが多い方（同じなら、こちらで作った方）
  const defCase = [...g.caseIds].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || Number(a.startsWith("cs-ax-")) - Number(b.startsWith("cs-ax-")))[0];
  // 残すANDON：進んでいる方（同じなら古い方＝ANDONで先に作った方）
  const defExt = [...g.exts].sort((a, b) => b.done - a.done || (a.createdAt ?? "").localeCompare(b.createdAt ?? ""))[0]?.id;
  const [keepCase, setKeepCase] = useState(defCase);
  const [keepExt, setKeepExt] = useState(defExt);
  const others = g.caseIds.filter((id) => id !== keepCase);
  const [deleteNos, setDeleteNos] = useState(others.every((id) => !counts.get(id)));
  const [deleteAndon, setDeleteAndon] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const c = (id: string) => s.cases.find((x) => x.id === id);
  const go = async () => {
    setBusy(true);
    setErr("");
    try {
      await mergeAndonDup(g, keepCase, keepExt, { deleteNos: deleteNos && others.length > 0, deleteAndon });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const radio = (on: boolean) => cx("flex w-full items-start gap-2 rounded-xl border p-2.5 text-left text-sm", on ? "border-accent bg-accent/5" : "border-line");
  return (
    <Modal
      open
      onClose={onClose}
      title={`ダブりをまとめる：${g.label}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" disabled={busy || !keepCase || !keepExt} onClick={() => void go()}>
            {busy ? "まとめています…" : "この内容でまとめる"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="mb-1 text-sm font-semibold">こちらで残す案件</div>
          <div className="space-y-1.5">
            {g.caseIds.map((id) => (
              <button key={id} type="button" className={radio(keepCase === id)} onClick={() => setKeepCase(id)}>
                <span>{keepCase === id ? "◉" : "○"}</span>
                <span className="min-w-0 flex-1">
                  <b>{c(id)?.title}</b>
                  <span className="ml-1 text-xs text-muted">
                    {c(id)?.status}・見積や写真など{counts.get(id) ?? 0}件{id.startsWith("cs-ax-") ? "・ANDONから取り込んだ案件" : ""}
                  </span>
                  <Link href={`/cases/${id}/andon`} className="ml-2 text-xs text-accent underline" onClick={(e) => e.stopPropagation()}>
                    開く
                  </Link>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1 text-sm font-semibold">ANDONで残す案件（こちらの案件とつなぐ）</div>
          <div className="space-y-1.5">
            {g.exts.map((e) => (
              <button key={e.id} type="button" className={radio(keepExt === e.id)} onClick={() => setKeepExt(e.id)}>
                <span>{keepExt === e.id ? "◉" : "○"}</span>
                <span className="min-w-0 flex-1">
                  <b>{e.name}</b>
                  <span className="ml-1 text-xs text-muted">
                    {e.status}・工程 {e.done}/{e.total} 済{e.createdAt ? `・${jpDate(e.createdAt.slice(0, 10))}登録` : ""}
                  </span>
                </span>
                {e.done === Math.max(...g.exts.map((x) => x.done)) && <Badge tone="ok">進んでいる</Badge>}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted">工程は、こちらとANDONの進んでいる方にそろえます（片方だけ完了しているものは完了に）。</p>
        </div>
        {others.length > 0 && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={deleteNos} onChange={(e) => setDeleteNos(e.target.checked)} />
            <span>
              こちらのもう一方の案件（{others.map((id) => c(id)?.title).join("、")}）を削除する
              {others.some((id) => counts.get(id)) && <span className="block text-xs text-danger">見積や写真などが入っています。削除すると消えます。</span>}
              {!deleteNos && <span className="block text-xs text-muted">削除しない場合は、ANDONとのつながりだけ外します。</span>}
            </span>
          </label>
        )}
        {g.exts.length > 1 && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={deleteAndon} onChange={(e) => setDeleteAndon(e.target.checked)} />
            <span>
              ANDONのもう一方の案件（{g.exts.filter((e) => e.id !== keepExt).map((e) => e.name).join("、")}）もANDONから削除する
              {!deleteAndon && <span className="block text-xs text-muted">削除しない場合は、こちらに取り込まないようにするだけです（ANDONには残ります）。</span>}
            </span>
          </label>
        )}
        {err && <p className="text-sm text-danger">{err}</p>}
      </div>
    </Modal>
  );
}
