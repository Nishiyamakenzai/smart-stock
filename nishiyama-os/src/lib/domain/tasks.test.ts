import { describe, expect, it } from "vitest";
import { dueLabel, groupTasks, urgentTasks, type Task } from "./tasks";

const T = (p: Partial<Task> & { id: string }): Task => ({ title: p.id, assigneeId: "me", requestedById: "me", createdAt: "2026-12-01T00:00:00Z", updatedAt: "", ...p });

describe("tasks", () => {
  const list = [
    T({ id: "a", due: "2026-12-25" }),
    T({ id: "b", due: "2026-12-20" }),
    T({ id: "c" }),
    T({ id: "d", requestedById: "boss", due: "2026-12-22" }),
    T({ id: "e", assigneeId: "yu", due: "2026-12-21" }),
    T({ id: "f", done: true, doneAt: "2026-12-18T00:00:00Z" }),
    T({ id: "g", assigneeId: "yu", requestedById: "boss" }),
  ];
  it("groups", () => {
    const g = groupTasks(list, "me");
    expect(g.dated.map((t) => t.id)).toEqual(["b", "a"]);
    expect(g.undated.map((t) => t.id)).toEqual(["c"]);
    expect(g.requested.map((t) => t.id)).toEqual(["d"]);
    expect(g.delegated.map((t) => t.id)).toEqual(["e"]);
    expect(g.done.map((t) => t.id)).toEqual(["f"]);
    expect(groupTasks(list, "yu").requested.map((t) => t.id)).toEqual(["e", "g"]);
  });
  it("urgent and labels", () => {
    expect(urgentTasks(list, "me", "2026-12-19").map((t) => t.id)).toEqual(["b", "d"]);
    expect(dueLabel("2026-12-18", "2026-12-19")).toEqual({ text: "12/18（1日過ぎ）", tone: "danger" });
    expect(dueLabel("2026-12-19", "2026-12-19")?.text).toBe("12/19（今日まで）");
  });
});
