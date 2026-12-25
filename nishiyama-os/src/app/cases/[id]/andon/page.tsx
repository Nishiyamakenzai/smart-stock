"use client";
/**
 * 案件進捗（ANDON方式）詳細
 * 工程ごとに 完了／不要／保留／問題あり を付け、誰がいつやったかを残す。
 * システム内の出来事（見積保存・契約締結・発注…）は「自動」で完了になる。
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import {
  ANDON_STATUSES,
  buildingAgeLabel,
  countDone,
  currentProcess,
  fmtDate,
  fmtDateTime,
  mapsUrl,
  nextNeeded,
  PHASE_ICONS,
  SYSTEM_ACTOR,
  type AndonProcess,
  type AndonStatus,
  type AndonTrack,
} from "@/lib/domain/andon";
import { actOnProcess, actorName, staffList, changeAndonStatus, editAndonInfo, resetTrack, syncAndon, updateProcess, type ProcAction } from "@/lib/store/actions-andon";
import type { InquirySource } from "@/lib/domain/types";
import { todayIso } from "@/lib/util/id";
import { Badge, Button, Card, Empty, Field, Input, Modal, NumberInput, Select, Textarea, cx } from "@/components/ui";
import { DeleteCaseButton } from "@/components/DeleteCase";
import { AndonDupCard } from "@/components/link/AndonDupCard";
import { CompletionPanel } from "@/components/andon/CompletionPanel";
import { useLinkStatus } from "@/lib/store/extsync";
import { ProcIcon, ProcTag, StatusTag, processHref, yenFmt } from "@/components/andon/common";
import { AndonInfoFields, type EditVals } from "@/components/andon/InfoFields";

type Pending = { ids: string[]; action: ProcAction; lost?: boolean };
const ACTION_LABEL: Record<ProcAction, string> = { complete: "完了", skip: "不要", hold: "保留", problem: "問題あり", reopen: "未完了に戻す" };

export default function CaseAndonPage() {
  const { id } = useParams<{ id: string }>();
  const s = useAppState();
  const { me, can } = useMe();
  const lst = useLinkStatus();
  const [open, setOpen] = useState<string | null>(null);
  const [multi, setMulti] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<Pending | null>(null);
  const [contractFor, setContractFor] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<AndonProcess | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const t = s?.andonTracks.find((x) => x.caseId === id);
  useEffect(() => {
    if (s && !t) syncAndon();
  }, [s, t]);
  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(h);
  }, [toast]);

  const groups = useMemo(() => {
    if (!t) return [];
    const ps = [...t.processes].sort((a, b) => a.sortOrder - b.sortOrder);
    const cats = Array.from(new Set(ps.map((p) => p.category)));
    return cats.map((c) => ({ cat: c, items: ps.filter((p) => p.category === c) }));
  }, [t]);

  if (!s) return null;
  const cs = s.cases.find((c) => c.id === id);
  if (!cs) return <Empty title="案件が見つかりません" />;
  if (!t) return <div className="py-10 text-center text-muted">工程表を用意しています…</div>;
  const customer = s.customers.find((c) => c.id === cs.customerId);
  const prop = s.properties.find((p) => p.id === cs.propertyId);
  const contract = s.contracts.find((c) => c.caseId === id && c.status === "締結済");
  const cur = currentProcess(t.processes);
  const next = nextNeeded(t.processes);
  const prog = countDone(t.processes);
  const meId = me?.id ?? s.currentUserId;

  const startAction = (ids: string[], action: ProcAction, lost?: boolean) => {
    if (action === "complete" && !contract && ids.some((pid) => t.processes.find((p) => p.id === pid)?.name === "契約")) {
      setContractFor(ids.find((pid) => t.processes.find((p) => p.id === pid)?.name === "契約")!);
      return;
    }
    setPending({ ids, action, lost });
  };
  const done = (msg: string) => {
    setToast(msg);
    setOpen(null);
    setSel(new Set());
    setMulti(false);
  };

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-3 empty:hidden">
        <AndonDupCard only={cs.id} admin={can("masters.edit") || can("settings.edit")} />
      </div>
      {/* ヘッダー */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold tracking-widest text-brand">🏮 案件進捗</div>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight">{cs.title}</h1>
          <div className="text-sm text-muted">{customer?.name} 様</div>
          {s.settings.extLink?.andon?.on && (
            <div className="mt-1 text-xs">
              {t.ext?.id ? (
                <span className="text-ok">● ANDONとつながっています{lst.lastRun ? `（${new Date(lst.lastRun).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} に確認）` : ""}</span>
              ) : t.ext ? (
                <span className="text-warn">● ANDONとはつながっていません（同じお客様の案件がANDONにあれば自動でつなぎます）</span>
              ) : (
                <span className="text-muted">● ANDONに登録しています…</span>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusTag status={t.status} onClick={() => setStatusOpen(true)} />
          <Button size="sm" variant={multi ? "primary" : "secondary"} onClick={() => (setMulti((v) => !v), setSel(new Set()))}>
            ☑ 複数選択
          </Button>
          <Button size="sm" onClick={() => setEditOpen(true)}>
            ✎ 編集
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setResetOpen(true)}>
            ↻ 作り直す
          </Button>
          <DeleteCaseButton caseId={id} />
        </div>
      </div>

      {t.status === "成約" || t.wonAt ? (
        t.wonAt && (
          <div className="mb-3 rounded-xl border border-ok/30 bg-ok/10 px-4 py-2.5 text-sm text-ok">
            🎉 成約日 {fmtDate(t.wonAt)}
            {t.contractAmount ? ` ・ 契約金額 ${yenFmt(t.contractAmount)}（税込）` : ""}
            {t.constructionPeriod ? ` ・ 工期 ${t.constructionPeriod}` : ""}
            {contract && (
              <Link href={`/cases/${id}/contract`} className="ml-2 underline">
                契約書を見る
              </Link>
            )}
          </div>
        )
      ) : null}
      {t.status === "失注" && (
        <div className="mb-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm text-danger">
          ❌ 失注 {fmtDate(t.lostAt)} ・ {t.lostReason ?? "理由未入力"}
          {t.lostDetail ? `（${t.lostDetail}）` : ""}
        </div>
      )}

      {/* 現在・次 */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border-2 border-accent/40 bg-accent/5 p-4">
          <div className="text-xs font-semibold text-accent">▶ 現在工程</div>
          <div className="mt-1 text-xl font-bold">{cur?.name ?? "全工程完了 🎉"}</div>
          {cur && <div className="mt-0.5 text-xs text-muted">{cur.category}</div>}
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="text-xs font-semibold text-muted">⏭ 次に必要</div>
          <div className="mt-1 text-lg font-semibold">{next.length ? next.map((n) => n.name).join("・") : "―"}</div>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-ok" style={{ width: `${prog.total ? (prog.done / prog.total) * 100 : 0}%` }} />
            </div>
            <span className="num text-xs text-muted">
              進捗 {prog.done}/{prog.total}
            </span>
          </div>
        </div>
      </div>

      {/* 基本情報 */}
      <Card className="mb-4">
        <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
          <Info label="住所">
            {prop?.address ? (
              <a href={mapsUrl(prop.address)} target="_blank" rel="noreferrer" className="text-accent">
                📍 {prop.address}
              </a>
            ) : (
              "―"
            )}
          </Info>
          <Info label="築年数">{buildingAgeLabel(prop?.builtYear) || "―"}</Info>
          <Info label="工事内容">{t.workContent || "―"}</Info>
          <Info label="お客様年代">{t.customerAgeRange || "―"}</Info>
          <Info label="発生日">{fmtDate(cs.inquiryDate) || "―"}</Info>
          <Info label="発生源">{cs.source || "―"}</Info>
          <Info label="工期">{t.constructionPeriod || "契約後入力"}</Info>
          <Info label="案件状況（OS）">
            <Link href={`/cases/${id}`} className="text-accent">
              {cs.status} ›
            </Link>
          </Info>
        </dl>
      </Card>

      <Callout>
        見積を保存すると「見積書」、契約を締結すると「契約」が自動で完了になり、成約日・契約金額・工期も入ります。<Badge tone="ai">自動</Badge> の付いた工程はシステムが完了にしたものです。
      </Callout>

      {/* 工程 */}
      <div className="mt-4 space-y-5">
        {groups.map((g) => {
          const d = g.items.filter((p) => p.status === "完了" || p.status === "不要").length;
          return (
            <section key={g.cat}>
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <span className="text-lg">{PHASE_ICONS[g.cat] ?? "📋"}</span>
                {g.cat}
                <span className="text-xs text-muted">
                  {d}/{g.items.length}
                </span>
              </h2>
              <div className="overflow-hidden rounded-2xl border border-line bg-surface">
                {g.items.map((p, i) => (
                  <ProcessRow
                    key={p.id}
                    p={p}
                    first={i === 0}
                    caseId={id}
                    isCurrent={cur?.id === p.id}
                    open={open === p.id}
                    multi={multi}
                    checked={sel.has(p.id)}
                    onCheck={() =>
                      setSel((x) => {
                        const n = new Set(x);
                        if (n.has(p.id)) n.delete(p.id);
                        else n.add(p.id);
                        return n;
                      })
                    }
                    onToggle={() => setOpen(open === p.id ? null : p.id)}
                    onAction={(a, lost) => startAction([p.id], a, lost)}
                    onNote={() => setNoteFor(p)}
                    users={staffList(s)}
                    actor={(uid) => actorName(s, uid)}
                    onPlanned={(uid) => updateProcess(id, p.id, { plannedAssigneeId: uid || null }, meId)}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>

      {/* 完工ボタン・集計に使う値 */}
      <CompletionPanel caseId={id} meId={meId} onDone={done} />

      {/* 履歴 */}
      <Card title="履歴" className="mt-6">
        <ul className="divide-y divide-line text-sm">
          {t.logs.slice(0, 60).map((l) => (
            <li key={l.id} className="flex gap-3 py-2">
              <span className="num w-20 shrink-0 text-xs text-muted">{fmtDateTime(l.at)}</span>
              <span className="min-w-0 flex-1">
                {l.processName && <span className="font-medium">{l.processName}：</span>}
                {l.detail}
                {l.toStatus && !l.processName && <span className="text-muted">（{l.fromStatus ? `${l.fromStatus} → ` : ""}{l.toStatus}）</span>}
              </span>
              <span className={cx("shrink-0 text-xs", l.by === SYSTEM_ACTOR ? "text-ai" : "text-muted")}>{actorName(s, l.by)}</span>
            </li>
          ))}
        </ul>
      </Card>

      {/* 複数選択の操作バー */}
      {multi && (
        <div className="fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-6 lg:pl-60">
          <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-2 shadow-2xl">
            <span className="px-2 text-sm">{sel.size}件選択</span>
            <Button size="sm" variant="primary" disabled={!sel.size} onClick={() => startAction([...sel], "complete")}>
              ✅ まとめて完了
            </Button>
            <Button size="sm" disabled={!sel.size} onClick={() => startAction([...sel], "skip")}>
              ➖ まとめて不要
            </Button>
          </div>
        </div>
      )}

      {pending && (
        <ActionSheet
          track={t}
          pending={pending}
          users={staffList(s)}
          meId={meId}
          lostReasons={s.andonConfig.lostReasons}
          onClose={() => setPending(null)}
          onDone={(v) => {
            actOnProcess(id, pending.ids, pending.action, v);
            setPending(null);
            done(pending.lost ? "失注にしました" : `${pending.ids.length > 1 ? `${pending.ids.length}件を` : ""}${ACTION_LABEL[pending.action]}にしました`);
          }}
        />
      )}
      {contractFor && (
        <ContractCompleteModal
          users={staffList(s)}
          meId={meId}
          caseId={id}
          onClose={() => setContractFor(null)}
          onDone={(v) => {
            actOnProcess(id, [contractFor], "complete", v);
            setContractFor(null);
            done("🎉 成約しました");
          }}
        />
      )}
      {noteFor && (
        <NoteModal
          p={noteFor}
          onClose={() => setNoteFor(null)}
          onSave={(v) => {
            updateProcess(id, noteFor.id, v, meId);
            setNoteFor(null);
            done("保存しました");
          }}
        />
      )}
      {statusOpen && (
        <StatusModal
          track={t}
          lostReasons={s.andonConfig.lostReasons}
          onClose={() => setStatusOpen(false)}
          onSave={(v) => {
            changeAndonStatus(id, v, meId);
            setStatusOpen(false);
            done(`案件状態を「${v.status}」にしました`);
          }}
        />
      )}
      {editOpen && (
        <EditModal
          init={{
            title: cs.title,
            customerName: customer?.name ?? "",
            inquiryDate: cs.inquiryDate ?? "",
            source: cs.source ?? "",
            address: prop?.address ?? "",
            builtYear: prop?.builtYear,
            customerAgeRange: t.customerAgeRange ?? "",
            workContent: t.workContent ?? "",
            constructionPeriod: t.constructionPeriod ?? "",
          }}
          onClose={() => setEditOpen(false)}
          onSave={(v) => {
            editAndonInfo(id, { ...v, builtYear: v.builtYear ?? undefined }, meId);
            setEditOpen(false);
            done("基本情報を更新しました");
          }}
        />
      )}
      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="工程表を作り直しますか？"
        footer={
          <>
            <Button onClick={() => setResetOpen(false)}>やめる</Button>
            <Button
              variant="danger"
              onClick={() => {
                resetTrack(id, meId);
                setResetOpen(false);
                done("工程表を作り直しました");
              }}
            >
              作り直す
            </Button>
          </>
        }
      >
        <p className="text-sm">今の工程マスターで工程表を作り直します。手で付けた完了・不要・コメントは消え、システムで起きたこと（見積・契約・発注など）は自動でもう一度反映されます。</p>
      </Modal>

      {toast && (
        <div className="fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 lg:bottom-8 lg:pl-60">
          <div className="rounded-full bg-fg px-5 py-2.5 text-sm font-medium text-bg shadow-xl">{toast}</div>
        </div>
      )}
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-24 shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Callout({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-ai/25 bg-ai/5 px-4 py-2.5 text-xs leading-relaxed text-fg">{children}</div>;
}

function ProcessRow(props: {
  p: AndonProcess;
  first: boolean;
  caseId: string;
  isCurrent: boolean;
  open: boolean;
  multi: boolean;
  checked: boolean;
  onCheck: () => void;
  onToggle: () => void;
  onAction: (a: ProcAction, lost?: boolean) => void;
  onNote: () => void;
  onPlanned: (uid: string) => void;
  users: { id: string; name: string }[];
  actor: (uid?: string) => string;
}) {
  const { p } = props;
  const resolved = p.status === "完了" || p.status === "不要";
  const href = processHref(props.caseId, p.name);
  const isContract = p.name === "契約";
  const sub = resolved
    ? `${props.actor(p.actualAssigneeId)} ・ ${fmtDateTime(p.completedAt)}${p.skipReason ? ` ・ ${p.skipReason}` : ""}`
    : p.status === "問題あり"
      ? p.problemNote
      : p.status === "保留"
        ? p.note
        : undefined;
  return (
    <div className={cx(!props.first && "border-t border-line", props.isCurrent && "bg-accent/5")}>
      <div className="flex items-center gap-2 px-3 py-2.5">
        {props.multi && !resolved && <input type="checkbox" checked={props.checked} onChange={props.onCheck} className="h-5 w-5 shrink-0" aria-label={`${p.name}を選択`} />}
        <button onClick={props.multi && !resolved ? props.onCheck : props.onToggle} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <ProcIcon status={p.status} />
          <span className="min-w-0 flex-1">
            <span className={cx("flex flex-wrap items-center gap-1.5", p.status === "不要" && "text-muted line-through")}>
              <span className={cx("font-medium", props.isCurrent && "text-accent")}>{p.name}</span>
              {props.isCurrent && <Badge tone="accent">現在</Badge>}
              {p.auto && <Badge tone="ai">自動</Badge>}
            </span>
            {sub && <span className="block truncate text-xs text-muted">{sub}</span>}
            {p.note && resolved && <span className="block truncate text-xs text-muted">💬 {p.note}</span>}
          </span>
          {p.status !== "未完了" && <ProcTag status={p.status} />}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2.5 pl-11">
        <select
          value={p.plannedAssigneeId ?? ""}
          onChange={(e) => props.onPlanned(e.target.value)}
          className={cx("h-7 rounded-full border px-2 text-xs", p.plannedAssigneeId ? "border-info/40 bg-info/10 text-info" : "border-line bg-surface-2 text-muted")}
          aria-label="予定担当者"
        >
          <option value="">👤 予定担当者</option>
          {props.users.map((u) => (
            <option key={u.id} value={u.id}>
              👤 {u.name}
            </option>
          ))}
        </select>
        <button onClick={props.onNote} className={cx("h-7 rounded-full border px-2.5 text-xs", p.note || p.dueDate ? "border-warn/40 bg-warn/10 text-warn" : "border-line bg-surface-2 text-muted")}>
          💬 コメント{p.dueDate ? ` ・ 期限${fmtDate(p.dueDate)}` : ""}
        </button>
        {href && (
          <Link href={href} className="h-7 rounded-full border border-line bg-surface-2 px-2.5 text-xs leading-7 text-accent">
            開く ›
          </Link>
        )}
      </div>
      {props.open && !props.multi && (
        <div className="border-t border-line bg-surface-2/60 px-3 py-3">
          {resolved ? (
            <Button size="sm" onClick={() => props.onAction("reopen")}>
              ← 未完了に戻す（訂正）
            </Button>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Button size="sm" variant="primary" className="bg-ok text-white" onClick={() => props.onAction("complete")}>
                ✅ 完了
              </Button>
              <Button size="sm" onClick={() => props.onAction("skip")}>
                ➖ 不要
              </Button>
              <Button size="sm" onClick={() => props.onAction("hold")}>
                ⏸ 保留
              </Button>
              {isContract ? (
                <Button size="sm" variant="danger" onClick={() => props.onAction("problem", true)}>
                  ❌ 失注
                </Button>
              ) : (
                <Button size="sm" className="border-danger/40 text-danger" onClick={() => props.onAction("problem")}>
                  ⚠️ 問題あり
                </Button>
              )}
            </div>
          )}
          {p.status !== "未完了" && !resolved && (
            <button onClick={() => props.onAction("reopen")} className="mt-2 text-xs text-muted underline">
              ← 未完了に戻す
            </button>
          )}
          {p.auto && <p className="mt-2 text-[11px] text-muted">システムが自動で完了にしました。戻すと、この工程は自動では完了にならなくなります。</p>}
        </div>
      )}
    </div>
  );
}

function ActorSelect({ users, value, onChange }: { users: { id: string; name: string }[]; value: string; onChange: (v: string) => void }) {
  return (
    <Field label="対応者">
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function ActionSheet({
  track,
  pending,
  users,
  meId,
  lostReasons,
  onClose,
  onDone,
}: {
  track: AndonTrack;
  pending: Pending;
  users: { id: string; name: string }[];
  meId: string;
  lostReasons: string[];
  onClose: () => void;
  onDone: (v: { actorId: string; reason?: string; lostReason?: string }) => void;
}) {
  const [actor, setActor] = useState(meId);
  const [reason, setReason] = useState("");
  const [lostReason, setLostReason] = useState("");
  const names = pending.ids.map((pid) => track.processes.find((p) => p.id === pid)?.name).filter(Boolean);
  const required = pending.action === "skip" || (pending.lost && !lostReason);
  const ok = pending.lost ? !!lostReason : pending.action === "skip" ? !!reason.trim() : true;
  const label = pending.lost ? "失注" : ACTION_LABEL[pending.action];
  return (
    <Modal
      open
      onClose={onClose}
      title={`${label}にする`}
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button variant={pending.lost ? "danger" : "primary"} disabled={!ok} onClick={() => onDone({ actorId: actor, reason: reason.trim() || undefined, lostReason: lostReason || undefined })}>
            {label}にする
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="text-sm">
          対象：<span className="font-semibold">{names.join("、")}</span>
        </div>
        <ActorSelect users={users} value={actor} onChange={setActor} />
        {pending.lost && (
          <Field label="失注理由（必須）">
            <Select value={lostReason} onChange={(e) => setLostReason(e.target.value)}>
              <option value="">選んでください</option>
              {lostReasons.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Select>
          </Field>
        )}
        {pending.action !== "reopen" && (
          <Field label={pending.action === "skip" ? "不要の理由（必須）" : pending.lost ? "詳細" : pending.action === "problem" ? "問題の内容" : "コメント"}>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={required ? "理由を入力" : "任意"} />
          </Field>
        )}
        {pending.action === "reopen" && <p className="text-sm text-muted">完了・不要の記録を消して「未完了」に戻します。</p>}
      </div>
    </Modal>
  );
}

function ContractCompleteModal({ users, meId, caseId, onClose, onDone }: { users: { id: string; name: string }[]; meId: string; caseId: string; onClose: () => void; onDone: (v: { actorId: string; reason?: string; contract: { amount: number; period: string } }) => void }) {
  const [actor, setActor] = useState(meId);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      title="🎉 契約を完了にする"
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button
            variant="primary"
            disabled={!amount}
            onClick={() => onDone({ actorId: actor, reason: comment.trim() || undefined, contract: { amount: amount ?? 0, period: start || end ? `${fmtDate(start) || "未定"}〜${fmtDate(end) || "未定"}` : "契約後入力" } })}
          >
            成約にする
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
          契約書をこのシステムで作って締結すると、成約日・金額・工期は自動で入ります。
          <Link href={`/cases/${caseId}/contract`} className="ml-1 text-accent">
            契約書を作る ›
          </Link>
        </p>
        <ActorSelect users={users} value={actor} onChange={setActor} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="工期 開始">
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="工期 終了">
            <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <Field label="契約金額（税込・必須）">
          <NumberInput value={amount} onChange={setAmount} placeholder="例 1650000" />
        </Field>
        <Field label="コメント">
          <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function NoteModal({ p, onClose, onSave }: { p: AndonProcess; onClose: () => void; onSave: (v: { note: string; dueDate: string | null }) => void }) {
  const [note, setNote] = useState(p.note ?? "");
  const [due, setDue] = useState(p.dueDate ?? "");
  return (
    <Modal
      open
      onClose={onClose}
      title={`💬 ${p.name}`}
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button variant="primary" onClick={() => onSave({ note, dueDate: due || null })}>
            保存
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="期限">
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <Field label="コメント">
          <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function StatusModal({
  track,
  lostReasons,
  onClose,
  onSave,
}: {
  track: AndonTrack;
  lostReasons: string[];
  onClose: () => void;
  onSave: (v: { status: AndonStatus; wonAt?: string; contractAmount?: number; lostAt?: string; lostReason?: string; lostDetail?: string }) => void;
}) {
  const [st, setSt] = useState<AndonStatus>(track.status);
  const [wonAt, setWonAt] = useState(track.wonAt ?? todayIso());
  const [amount, setAmount] = useState<number | null>(track.contractAmount ?? null);
  const [lostReason, setLostReason] = useState(track.lostReason ?? "");
  const [lostDetail, setLostDetail] = useState(track.lostDetail ?? "");
  const ok = st === "成約" ? !!wonAt && !!amount : st === "失注" ? !!lostReason : true;
  return (
    <Modal
      open
      onClose={onClose}
      title="案件状態を変更"
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button
            variant="primary"
            disabled={!ok}
            onClick={() =>
              onSave(
                st === "成約"
                  ? { status: st, wonAt, contractAmount: amount ?? undefined }
                  : st === "失注"
                    ? { status: st, lostAt: track.lostAt ?? todayIso(), lostReason, lostDetail: lostDetail || undefined }
                    : { status: st },
              )
            }
          >
            変更する
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ANDON_STATUSES.map((x) => (
            <button key={x} onClick={() => setSt(x)} className={cx("rounded-xl border-2 p-1", st === x ? "border-accent" : "border-transparent")}>
              <StatusTag status={x} />
            </button>
          ))}
        </div>
        {st === "成約" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="成約日（必須）">
              <Input type="date" value={wonAt} onChange={(e) => setWonAt(e.target.value)} />
            </Field>
            <Field label="契約金額（税込・必須）">
              <NumberInput value={amount} onChange={setAmount} />
            </Field>
          </div>
        )}
        {st === "失注" && (
          <>
            <Field label="失注理由（必須）">
              <Select value={lostReason} onChange={(e) => setLostReason(e.target.value)}>
                <option value="">選んでください</option>
                {lostReasons.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </Select>
            </Field>
            <Field label="詳細">
              <Textarea rows={2} value={lostDetail} onChange={(e) => setLostDetail(e.target.value)} />
            </Field>
          </>
        )}
        <p className="text-xs text-muted">ふだんは工程の操作で自動的に変わります（契約→成約、近隣挨拶→施工中、完工・近隣挨拶→工事完了・最終確認、完了→完了）。ここは訂正用です。</p>
      </div>
    </Modal>
  );
}

function EditModal({ init, onClose, onSave }: { init: EditVals; onClose: () => void; onSave: (v: Omit<EditVals, "source" | "builtYear"> & { source?: InquirySource; builtYear?: number | null }) => void }) {
  const [v, setV] = useState(init);
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="基本情報を編集"
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button variant="primary" disabled={!v.title.trim() || !v.customerName.trim()} onClick={() => onSave({ ...v, source: (v.source || undefined) as InquirySource | undefined })}>
            保存
          </Button>
        </>
      }
    >
      <AndonInfoFields v={v} set={(p) => setV((x) => ({ ...x, ...p }))} />
    </Modal>
  );
}
