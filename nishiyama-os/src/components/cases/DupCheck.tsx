"use client";
/**
 * 案件を新しく登録する前のダブりチェック（NOS・ANDON・COATEX）
 * 見つかったら知らせて「それでも登録しますか？」と聞く。登録しないときは、すでにある案件を使う。
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { getState } from "@/lib/store/state";
import { andonProjectsForDup, importAndonCase } from "@/lib/store/extsync";
import { findDuplicates, type DupHit, type DupInput } from "@/lib/domain/dup-check";
import { Badge, Button, Modal } from "@/components/ui";

export async function checkDuplicates(input: DupInput): Promise<DupHit[]> {
  const s = getState();
  const andon = await andonProjectsForDup();
  return findDuplicates(input, { cases: s.cases, customers: s.customers, andon: andon?.projects as never, andonLinked: andon?.linked, mqProjects: s.mqProjects });
}

const TAG: Record<DupHit["kind"], { label: string; tone: "info" | "warn" | "ok" }> = {
  nos: { label: "このシステム", tone: "info" },
  andon: { label: "ANDON", tone: "warn" },
  coatex: { label: "旧COATEX", tone: "ok" },
};

/** 見つかったダブりを見せて、どうするか選んでもらう */
export function DupModal({ name, hits, onRegister, onClose, onPicked }: { name: string; hits: DupHit[]; onRegister: (opt: { mqProjectId?: string }) => void; onClose: () => void; onPicked?: (caseId: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const use = async (h: DupHit) => {
    setErr("");
    if (h.kind === "nos") {
      onPicked?.(h.caseId);
      return router.push(`/cases/${h.caseId}`);
    }
    if (h.kind === "coatex") return onRegister({ mqProjectId: h.mqProjectId });
    setBusy(true);
    try {
      const id = await importAndonCase(h.extId);
      onPicked?.(id);
      router.push(`/cases/${id}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  const andonOrNos = hits.filter((h) => h.kind !== "coatex");
  return (
    <Modal
      open
      onClose={onClose}
      title="同じ案件がすでにあるかもしれません"
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => onRegister({})}>
            それでも新しく登録する
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm">
        「<b>{name}</b>」と同じお客様の案件が見つかりました。新しく登録すると、ANDON・旧COATEX にも同じ案件が<b>2つ</b>できてしまいます。
        <br />
        同じ案件なら「<b>これを使う</b>」を押してください（新しくは作りません）。
      </p>
      <ul className="space-y-2">
        {hits.map((h, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-3">
            <Badge tone={TAG[h.kind].tone}>{h.kind === "nos" && h.fromAndon ? "ANDON（取込済み）" : TAG[h.kind].label}</Badge>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{h.label}</div>
              <div className="text-xs text-muted">{h.detail}</div>
            </div>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void use(h)}>
              {h.kind === "coatex" ? "旧COATEXのこの案件とつなげて登録" : "これを使う"}
            </Button>
          </li>
        ))}
      </ul>
      {hits.some((h) => h.kind === "coatex") && (
        <p className="mt-3 text-xs text-muted">
          「旧COATEXのこの案件とつなげて登録」は、お客様・案件はこのシステムに登録し、契約したときに経営管理（旧COATEX）には新しく作らず、すでにある案件の売上・原価を更新します。
          {andonOrNos.length > 0 && " ANDON・このシステムの案件も同じなら、先にそちらの「これを使う」を押してください。"}
        </p>
      )}
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
    </Modal>
  );
}
