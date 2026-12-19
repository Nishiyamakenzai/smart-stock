/**
 * タスク管理
 * - 期限あり：自分で決めた「○月○日までに必ずやる」こと（期限の近い順）
 * - 期限なし：自分のやること（期限は決めていない）
 * - 頼まれた：ほかの人から頼まれたこと（期限があれば近い順）
 * - 頼んだ：自分がほかの人に頼んだこと（進み具合を見る）
 */
export type TaskPriority = "高" | "普通";

export interface Task {
  id: string;
  title: string;
  note?: string;
  /** 期限（YYYY-MM-DD） */
  due?: string;
  /** やる人 */
  assigneeId: string;
  /** 頼んだ人（自分で作ったタスクは assigneeId と同じ） */
  requestedById: string;
  caseId?: string;
  priority?: TaskPriority;
  done?: boolean;
  doneAt?: string;
  doneBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type TaskGroup = "dated" | "undated" | "requested" | "delegated" | "done";
export const TASK_GROUP_LABEL: Record<TaskGroup, string> = {
  dated: "期限あり",
  undated: "期限なし",
  requested: "頼まれた",
  delegated: "頼んだ",
  done: "完了",
};

const byDue = (a: Task, b: Task) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || (a.priority === "高" ? -1 : 0) - (b.priority === "高" ? -1 : 0) || a.createdAt.localeCompare(b.createdAt);

export function groupTasks(tasks: Task[], me: string): Record<TaskGroup, Task[]> {
  const g: Record<TaskGroup, Task[]> = { dated: [], undated: [], requested: [], delegated: [], done: [] };
  for (const t of tasks) {
    const mine = t.assigneeId === me;
    const fromOther = mine && t.requestedById && t.requestedById !== me;
    const toOther = !mine && t.requestedById === me;
    if (!mine && !toOther) continue;
    if (t.done) {
      g.done.push(t);
      continue;
    }
    if (toOther) g.delegated.push(t);
    else if (fromOther) g.requested.push(t);
    else if (t.due) g.dated.push(t);
    else g.undated.push(t);
  }
  g.dated.sort(byDue);
  g.requested.sort(byDue);
  g.delegated.sort(byDue);
  g.undated.sort((a, b) => (a.priority === "高" ? -1 : 0) - (b.priority === "高" ? -1 : 0) || b.createdAt.localeCompare(a.createdAt));
  g.done.sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  return g;
}

/** 期限までの日数（マイナス＝過ぎている） */
export function daysLeft(due: string, today: string): number {
  return Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
}

export function dueLabel(due: string | undefined, today: string): { text: string; tone: "danger" | "warn" | "neutral" } | null {
  if (!due) return null;
  const d = daysLeft(due, today);
  const md = `${Number(due.slice(5, 7))}/${Number(due.slice(8, 10))}`;
  if (d < 0) return { text: `${md}（${-d}日過ぎ）`, tone: "danger" };
  if (d === 0) return { text: `${md}（今日まで）`, tone: "danger" };
  if (d === 1) return { text: `${md}（明日まで）`, tone: "warn" };
  if (d <= 3) return { text: `${md}（あと${d}日）`, tone: "warn" };
  return { text: `${md}（あと${d}日）`, tone: "neutral" };
}

/** 今日見るべきもの（期限切れ・今日・3日以内、頼まれた分） */
export function urgentTasks(tasks: Task[], me: string, today: string): Task[] {
  const g = groupTasks(tasks, me);
  return [...g.dated, ...g.requested].filter((t) => !t.due || daysLeft(t.due, today) <= 3).sort(byDue);
}
