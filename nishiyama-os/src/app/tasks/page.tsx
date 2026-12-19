"use client";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { groupTasks, TASK_GROUP_LABEL, type Task, type TaskGroup } from "@/lib/domain/tasks";
import { Card, Empty, PageHeader, cx } from "@/components/ui";
import { QuickAddTask, TaskEditModal, TaskRow } from "@/components/tasks/TaskWidgets";

const ORDER: TaskGroup[] = ["dated", "undated", "requested", "delegated", "done"];
const DESC: Record<TaskGroup, string> = {
  dated: "○月○日までに必ずやること（期限の近い順）",
  undated: "期限は決めていないけれど自分がやること",
  requested: "ほかの人から頼まれたこと",
  delegated: "自分がほかの人に頼んだこと（終わると「完了」に移ります）",
  done: "終わったこと（新しい順）",
};

export default function TasksPage() {
  const s = useAppState()!;
  const g = groupTasks(s.tasks, s.currentUserId);
  const [tab, setTab] = useState<TaskGroup | "all">("all");
  const [edit, setEdit] = useState<Task | null>(null);
  const shown = tab === "all" ? (["dated", "requested", "undated", "delegated"] as TaskGroup[]) : [tab];
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="タスク" subtitle="自分のやること・頼まれたこと・頼んだことをまとめて管理" />
      <Card className="mb-4">
        <QuickAddTask />
        <p className="mt-2 text-xs text-muted">期限を入れると「期限あり」、入れないと「期限なし」に入ります。「○○さんに頼む」を選ぶと、その人の「頼まれた」に届きます。</p>
      </Card>
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5">
        {(["all", ...ORDER] as const).map((k) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={cx("flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm", tab === k ? "bg-accent font-semibold text-accent-fg" : "hover:bg-surface-2")}
          >
            {k === "all" ? "すべて" : TASK_GROUP_LABEL[k]}
            {k !== "all" && k !== "done" && <span className={cx("num rounded-full px-1.5 text-xs", tab === k ? "bg-white/20" : "bg-surface-2")}>{g[k].length}</span>}
          </button>
        ))}
      </div>
      <div className="space-y-4">
        {shown.map((k) => (
          <Card key={k} title={`${TASK_GROUP_LABEL[k]}（${g[k].length}）`}>
            <p className="-mt-1 mb-1 text-xs text-muted">{DESC[k]}</p>
            {g[k].length ? (
              <div className="divide-y divide-line">
                {(k === "done" ? g[k].slice(0, 50) : g[k]).map((t) => (
                  <TaskRow key={t.id} t={t} onEdit={setEdit} />
                ))}
              </div>
            ) : (
              <Empty icon="✓" title="ありません" />
            )}
          </Card>
        ))}
      </div>
      <TaskEditModal key={edit?.id ?? "none"} task={edit} onClose={() => setEdit(null)} />
    </div>
  );
}
