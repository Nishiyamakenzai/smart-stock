"use client";
import Link from "next/link";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { addTask, deleteTask, patchTask, toggleTaskDone } from "@/lib/store/actions-tasks";
import { dueLabel, type Task } from "@/lib/domain/tasks";
import { todayIso } from "@/lib/util/id";
import { Button, Field, Input, Modal, Select, Textarea, cx } from "@/components/ui";
import { VoiceInput } from "@/components/VoiceInput";

const TONE = { danger: "bg-danger/10 text-danger", warn: "bg-warn/15 text-warn", neutral: "bg-surface-2 text-muted" } as const;

/** タスク1行（丸を押すと完了） */
export function TaskRow({ t, showPeople = true, onEdit }: { t: Task; showPeople?: boolean; onEdit?: (t: Task) => void }) {
  const s = useAppState()!;
  const today = todayIso();
  const due = dueLabel(t.due, today);
  const name = (id: string) => s.users.find((u) => u.id === id)?.name ?? "―";
  const cs = t.caseId ? s.cases.find((c) => c.id === t.caseId) : undefined;
  const me = s.currentUserId;
  return (
    <div className={cx("flex items-start gap-3 py-2.5", t.done && "opacity-50")}>
      <button
        aria-label={t.done ? "未完了に戻す" : "完了にする"}
        onClick={() => toggleTaskDone(t.id)}
        className={cx("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-sm transition", t.done ? "border-ok bg-ok text-white" : "border-line hover:border-ok")}
      >
        {t.done ? "✓" : ""}
      </button>
      <button className="min-w-0 flex-1 text-left" onClick={() => onEdit?.(t)}>
        <div className={cx("text-[15px] leading-snug", t.done && "line-through")}>
          {t.priority === "高" && !t.done && <span className="mr-1 text-danger">●</span>}
          {t.title}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          {due && !t.done && <span className={cx("rounded-full px-2 py-0.5 font-medium", TONE[due.tone])}>{due.text}</span>}
          {showPeople && t.requestedById !== t.assigneeId && t.assigneeId === me && <span className="rounded-full bg-info/10 px-2 py-0.5 text-info">{name(t.requestedById)}さんから</span>}
          {showPeople && t.assigneeId !== me && <span className="rounded-full bg-ai/10 px-2 py-0.5 text-ai">{name(t.assigneeId)}さんへ</span>}
          {cs && <span className="truncate text-muted">📁 {cs.title}</span>}
          {t.note && <span className="truncate text-muted">・{t.note}</span>}
        </div>
      </button>
      {cs && (
        <Link href={`/cases/${cs.id}`} className="shrink-0 rounded-lg px-2 py-1 text-xs text-accent hover:bg-surface-2">
          案件 ›
        </Link>
      )}
    </div>
  );
}

/** すばやく追加（タイトル＋期限＋だれが） */
export function QuickAddTask({ caseId, compact }: { caseId?: string; compact?: boolean }) {
  const s = useAppState()!;
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [who, setWho] = useState(s.currentUserId);
  const [hi, setHi] = useState(false);
  const submit = () => {
    if (!title.trim()) return;
    addTask({ title, due, assigneeId: who, caseId, priority: hi ? "高" : undefined });
    setTitle("");
    setDue("");
    setHi(false);
  };
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="やることを入力（例：見積書を送る）" className="h-11 min-w-0 flex-[3_1_14rem]" />
      <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="h-11 w-40 flex-none" aria-label="期限" />
      {!compact && (
        <Select value={who} onChange={(e) => setWho(e.target.value)} className="h-11 w-40 flex-none" aria-label="やる人">
          {s.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.id === s.currentUserId ? "自分" : `${u.name}さんに頼む`}
            </option>
          ))}
        </Select>
      )}
      <button type="button" onClick={() => setHi(!hi)} className={cx("h-11 rounded-xl border px-3 text-sm", hi ? "border-danger bg-danger/10 text-danger" : "border-line text-muted")}>
        ● 急ぎ
      </button>
      <Button type="submit" variant="primary" className="h-11" disabled={!title.trim()}>
        追加
      </Button>
      {!compact && <VoiceInput label="声で" stopOnSilence onText={(t) => setTitle((x) => (x ? `${x} ${t}` : t))} />}
    </form>
  );
}

/** 編集 */
export function TaskEditModal({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const s = useAppState()!;
  // 呼ぶ側で key={task.id} を付ける（別のタスクを開いたら作り直す）
  const [cur, setCur] = useState<Task | null>(task);
  if (!task || !cur) return null;
  const set = (p: Partial<Task>) => setCur({ ...cur, ...p });
  const save = () => {
    patchTask(cur.id, { title: cur.title.trim() || task.title, note: cur.note?.trim() || undefined, due: cur.due || undefined, assigneeId: cur.assigneeId, caseId: cur.caseId || undefined, priority: cur.priority });
    onClose();
  };
  const cases = s.cases.filter((c) => !["完工", "失注"].includes(c.status) || c.id === cur.caseId);
  return (
    <Modal
      open
      onClose={onClose}
      title="タスクを編集"
      footer={
        <>
          <Button
            variant="danger"
            onClick={() => {
              if (confirm("このタスクを削除しますか？")) {
                deleteTask(cur.id);
                onClose();
              }
            }}
          >
            削除
          </Button>
          <Button variant="primary" onClick={save}>
            保存
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="やること">
          <Input value={cur.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="期限（なしでもOK）">
            <Input type="date" value={cur.due ?? ""} onChange={(e) => set({ due: e.target.value || undefined })} />
          </Field>
          <Field label="やる人">
            <Select value={cur.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })}>
              {s.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="案件（任意）">
          <Select value={cur.caseId ?? ""} onChange={(e) => set({ caseId: e.target.value || undefined })}>
            <option value="">― 案件に紐づけない ―</option>
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="メモ">
          <Textarea rows={3} value={cur.note ?? ""} onChange={(e) => set({ note: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={cur.priority === "高"} onChange={(e) => set({ priority: e.target.checked ? "高" : undefined })} /> 急ぎ（上に表示）
        </label>
        <div className="text-xs text-muted">
          依頼した人：{s.users.find((u) => u.id === cur.requestedById)?.name ?? "―"} ・ 作成 {new Date(cur.createdAt).toLocaleString("ja-JP")}
          {cur.done && cur.doneAt ? ` ・ 完了 ${new Date(cur.doneAt).toLocaleString("ja-JP")}` : ""}
        </div>
      </div>
    </Modal>
  );
}
