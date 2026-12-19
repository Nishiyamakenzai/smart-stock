"use client";
import { getState, update } from "./state";
import { nowIso, uid } from "../util/id";
import type { Task } from "../domain/tasks";

export function addTask(v: { title: string; note?: string; due?: string; assigneeId?: string; caseId?: string; priority?: Task["priority"] }): string {
  const s = getState();
  const t = nowIso();
  const id = uid("tk");
  const me = s.currentUserId;
  const task: Task = { id, title: v.title.trim(), note: v.note?.trim() || undefined, due: v.due || undefined, assigneeId: v.assigneeId || me, requestedById: me, caseId: v.caseId || undefined, priority: v.priority, createdAt: t, updatedAt: t };
  const who = s.users.find((u) => u.id === task.assigneeId)?.name;
  update((d) => void d.tasks.unshift(task), { action: task.assigneeId === me ? "タスクを登録" : `タスクを${who}さんに依頼`, entity: "task", entityId: id, detail: task.title });
  return id;
}

export function patchTask(id: string, patch: Partial<Omit<Task, "id" | "createdAt">>) {
  update((d) => {
    const t = d.tasks.find((x) => x.id === id);
    if (t) Object.assign(t, patch, { updatedAt: nowIso() });
  });
}

export function toggleTaskDone(id: string) {
  const s = getState();
  const cur = s.tasks.find((x) => x.id === id);
  if (!cur) return;
  const done = !cur.done;
  update(
    (d) => {
      const t = d.tasks.find((x) => x.id === id);
      if (t) Object.assign(t, { done, doneAt: done ? nowIso() : undefined, doneBy: done ? d.currentUserId : undefined, updatedAt: nowIso() });
    },
    { action: done ? "タスクを完了" : "タスクを未完了に戻す", entity: "task", entityId: id, detail: cur.title },
  );
}

export function deleteTask(id: string) {
  const cur = getState().tasks.find((x) => x.id === id);
  update((d) => void (d.tasks = d.tasks.filter((x) => x.id !== id)), { action: "タスクを削除", entity: "task", entityId: id, detail: cur?.title });
}
