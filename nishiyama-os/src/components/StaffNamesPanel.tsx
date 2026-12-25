"use client";
/** ログインしない社員の名前（案件進捗の「対応者」などで選べるようにする） */
import { useState } from "react";
import { update, useAppState } from "@/lib/store/state";
import { uid } from "@/lib/util/id";
import { Badge, Button, Card, Input } from "./ui";

export function StaffNamesPanel({ editable }: { editable: boolean }) {
  const s = useAppState()!;
  const [name, setName] = useState("");
  const staff = s.settings.staff ?? [];
  const login = new Set(s.users.map((u) => u.name.replace(/[\s　]/g, "")));
  const add = () => {
    const n = name.trim();
    if (!n) return;
    update((d) => void (d.settings.staff = [...(d.settings.staff ?? []), { id: uid("sf"), name: n, from: "manual" }]), { action: "社員の名前を追加", entity: "settings", detail: n });
    setName("");
  };
  return (
    <Card title="対応者に選べる名前（ログインしない社員も）">
      <p className="mb-3 text-sm text-muted">案件進捗の「対応者」「予定担当者」で選べる人です。ログインできる社員は自動で入ります。ANDONとつながっていれば、ANDONの社員も自動で入ります。</p>
      <div className="flex flex-wrap gap-1.5">
        {s.users.map((u) => (
          <Badge key={u.id} tone="ok">
            {u.name}（ログイン可）
          </Badge>
        ))}
        {staff
          .filter((x) => !login.has(x.name.replace(/[\s　]/g, "")))
          .map((x) => (
            <span key={x.id} className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-0.5 text-xs">
              {x.name}
              <span className="text-muted">{x.from === "andon" ? "（ANDON）" : ""}</span>
              {editable && x.from !== "andon" && (
                <button aria-label={`${x.name}を外す`} className="text-muted hover:text-danger" onClick={() => update((d) => void (d.settings.staff = (d.settings.staff ?? []).filter((y) => y.id !== x.id)))}>
                  ×
                </button>
              )}
            </span>
          ))}
      </div>
      {editable && (
        <div className="mt-3 flex gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()} placeholder="名前を入れて追加（例：山田 太郎）" className="max-w-xs" />
          <Button onClick={add} disabled={!name.trim()}>
            追加
          </Button>
        </div>
      )}
    </Card>
  );
}
