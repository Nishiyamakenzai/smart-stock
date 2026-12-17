"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useCaseBundle } from "@/lib/store/selectors";
import { createEstimate, duplicateEstimate, patchProperty } from "@/lib/store/actions";
import { callAi, aiStatus } from "@/lib/ai/client";
import { buildPlan, DEFAULT_SCOPE, type BuildScope } from "@/lib/domain/estimate-builder";
import type { ParsedInstruction } from "@/lib/domain/nl-parser";
import { QTY_DEFS, type Quantities, type QtyKey } from "@/lib/domain/types";
import { computePlanTotals, yen } from "@/lib/domain/estimate-calc";
import { Badge, Button, Callout, Card, NumberInput, Textarea, Toggle, cx } from "@/components/ui";
import { VoiceInput } from "@/components/VoiceInput";
import { jpDate } from "@/lib/util/id";

const EXAMPLE = "外壁150㎡、屋根80㎡。外壁はシリコンプランとフッ素プランの2種類。シーリングは打ち替え120m、増し打ち40m。付帯部は標準仕様。";

const SCOPE_LABEL: Record<keyof BuildScope, string> = {
  scaffold: "足場",
  wall: "外壁塗装",
  roof: "屋根塗装",
  sealing: "シーリング",
  accessories: "付帯部塗装",
  waterproof: "ベランダ防水",
  roofCover: "屋根カバー工法",
  wallCover: "外壁カバー工法",
};

export default function EstimatesPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const s = useAppState()!;
  const b = useCaseBundle(id)!;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<"claude" | "demo" | null>(null);
  const [parsed, setParsed] = useState<ParsedInstruction | null>(null);
  const [qty, setQty] = useState<Partial<Record<QtyKey, number | null>>>({});
  const [plans, setPlans] = useState<string[]>([]);
  const [scope, setScope] = useState<BuildScope>(DEFAULT_SCOPE);
  const [saveToProperty, setSaveToProperty] = useState(true);
  const [linkFindings, setLinkFindings] = useState(true);

  useEffect(() => {
    void aiStatus().then((x) => setMode(x.mode));
  }, []);

  const propQ = b.property.quantities;

  async function analyze() {
    setBusy(true);
    setErr(null);
    try {
      const r = await callAi<{ parsed: ParsedInstruction }>("parse-estimate", { text }, "estimate-parse");
      const p = r.data.parsed;
      setMode(r.mode);
      setParsed(p);
      const merged: Partial<Record<QtyKey, number | null>> = {};
      for (const k of Object.keys(QTY_DEFS) as QtyKey[]) merged[k] = p.quantities[k] ?? propQ[k]?.value ?? null;
      setQty(merged);
      setPlans(p.planIds.length ? p.planIds : ["pl-bronze", "pl-silver", "pl-gold"]);
      setScope({ ...DEFAULT_SCOPE, ...Object.fromEntries(Object.entries(p.scope).filter(([, v]) => v !== undefined)) } as BuildScope);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "解析に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  function startFromSurvey() {
    setParsed({ quantities: {}, planIds: [], scope: {}, workType: "外壁・屋根塗装工事", notes: ["物件の積算数量から作成します"], missing: [], evidence: {} });
    const merged: Partial<Record<QtyKey, number | null>> = {};
    for (const k of Object.keys(QTY_DEFS) as QtyKey[]) merged[k] = propQ[k]?.value ?? null;
    setQty(merged);
    setPlans(s.plans.filter((p) => p.active).map((p) => p.id));
    setScope({ ...DEFAULT_SCOPE, waterproof: !!propQ.balconyArea?.value });
  }

  function create() {
    const q: Quantities = {};
    for (const [k, v] of Object.entries(qty) as [QtyKey, number | null][]) {
      const fromText = parsed?.quantities[k] !== undefined && parsed.quantities[k] === v;
      q[k] = v === null || v === undefined ? { value: null, source: "未確定" } : { value: v, source: fromText ? "実測" : propQ[k]?.source ?? "実測" };
    }
    if (saveToProperty && parsed) {
      const next = { ...propQ };
      for (const [k, v] of Object.entries(parsed.quantities) as [QtyKey, number][]) next[k] = { value: v, source: "実測", note: "見積指示から" };
      patchProperty(b.property.id, { quantities: next });
    }
    const masters = { workItems: s.workItems, paints: s.paints, plans: s.plans, settings: s.settings };
    const built = plans
      .map((pid) => s.plans.find((p) => p.id === pid))
      .filter((p): p is NonNullable<typeof p> => !!p)
      .sort((a, b2) => a.sortOrder - b2.sortOrder)
      .map((t) => buildPlan(t, q, masters, scope));
    const missing = (Object.keys(qty) as QtyKey[]).filter((k) => qty[k] === null && parsed?.missing.includes(k));
    const eid = createEstimate({
      caseId: id,
      title: b.case.title,
      workType: parsed?.workType ?? "外装リフォーム工事",
      plans: built,
      instruction: text || undefined,
      parseNotes: [...(parsed?.notes ?? []), ...missing.map((k) => `${QTY_DEFS[k].label}が未確定です`)],
      linkedReportId: linkFindings ? b.reports.find((r) => r.status === "確定")?.id ?? b.reports[0]?.id : undefined,
    });
    router.push(`/cases/${id}/estimates/${eid}`);
  }

  const requiredKeys = (Object.keys(QTY_DEFS) as QtyKey[]).filter((k) => {
    if (k === "perimeter") return false;
    if (["balconyArea", "balconyRise"].includes(k)) return scope.waterproof;
    if (["sealingReplace", "sealingOverlay"].includes(k)) return scope.sealing;
    if (["soffitArea", "gutterLength", "fasciaLength", "dripLength", "makuitaLength"].includes(k)) return scope.accessories;
    if (k === "scaffoldArea") return scope.scaffold;
    if (k === "wallArea") return scope.wall || scope.wallCover;
    if (k === "roofArea") return scope.roof || scope.roofCover;
    return false;
  });

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
        <Card title="AI見積作成">
          <p className="mb-3 text-sm text-muted">話し言葉や箇条書きで指示してください。AIは数量・プラン・工事範囲を抽出するだけで、単価はマスター、金額はプログラムが計算します。指示にない数量は推測しません。</p>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} className="min-h-28 text-[15px]" />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="ai" size="lg" disabled={!text.trim() || busy} onClick={analyze}>
              {busy ? "解析中…" : "✦ 指示を解析"}
            </Button>
            <VoiceInput label="音声で指示" onText={(t) => setText((x) => (x ? x + t : t))} />
            <Button variant="ghost" onClick={() => setText(EXAMPLE)}>
              例文を入力
            </Button>
            <span className="mx-1 text-muted">または</span>
            <Button onClick={startFromSurvey}>現地調査の数量から作成</Button>
            {mode && <Badge tone={mode === "claude" ? "ai" : "warn"}>{mode === "claude" ? "Claude＋ルール解析" : "ルール解析（デモ）"}</Badge>}
          </div>
          {err && <p className="mt-2 text-sm text-danger">{err}</p>}
        </Card>

        {parsed && (
          <>
            {parsed.notes.length > 0 && (
              <Callout tone="info" title="解析メモ">
                <ul className="list-disc pl-5">
                  {parsed.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </Callout>
            )}
            <Card title="工事範囲とプラン">
              <div className="mb-4 flex flex-wrap gap-x-6 gap-y-3">
                {(Object.keys(SCOPE_LABEL) as (keyof BuildScope)[]).map((k) => (
                  <Toggle key={k} checked={scope[k]} onChange={(v) => setScope((x) => ({ ...x, [k]: v, ...(k === "roofCover" && v ? { roof: false } : {}), ...(k === "wallCover" && v ? { wall: false } : {}) }))} label={SCOPE_LABEL[k]} />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {s.plans
                  .filter((p) => p.active)
                  .map((p) => {
                    const on = plans.includes(p.id);
                    return (
                      <button key={p.id} onClick={() => setPlans((x) => (on ? x.filter((y) => y !== p.id) : [...x, p.id]))} className={cx("rounded-xl border-2 p-3 text-left transition", on ? "border-accent bg-accent/5" : "border-line")}>
                        <div className="flex items-center gap-2 font-semibold">
                          <span className="h-3 w-3 rounded-sm" style={{ background: p.color }} />
                          {p.name}
                        </div>
                        <div className="mt-1 text-xs text-muted">耐用 {p.durabilityText}</div>
                      </button>
                    );
                  })}
              </div>
            </Card>
            <Card title="数量の確認" action={<span className="text-xs text-muted">空欄は「未確定」として見積に表示</span>}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="py-2">項目</th>
                      <th className="py-2">指示文</th>
                      <th className="py-2">物件の積算数量</th>
                      <th className="w-40 py-2">見積に使う数量</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {requiredKeys.map((k) => {
                      const fromText = parsed.quantities[k];
                      const fromProp = propQ[k];
                      const v = qty[k] ?? null;
                      return (
                        <tr key={k} className={cx(v === null && "bg-warn/5")}>
                          <td className="py-2">
                            {QTY_DEFS[k].label}
                            {v === null && <Badge tone="warn" className="ml-2">未確定</Badge>}
                          </td>
                          <td className="py-2">
                            {fromText !== undefined ? (
                              <span title={parsed.evidence[k]}>
                                {fromText}
                                {QTY_DEFS[k].unit} <span className="text-xs text-muted">「{parsed.evidence[k]}」</span>
                              </span>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td className="py-2">{fromProp?.value != null ? `${fromProp.value}${QTY_DEFS[k].unit}（${fromProp.source}）` : <span className="text-muted">—</span>}</td>
                          <td className="py-2">
                            <NumberInput value={v} onChange={(x) => setQty((q) => ({ ...q, [k]: x }))} className="h-10" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-2">
                  <Toggle checked={saveToProperty} onChange={setSaveToProperty} label="指示文の数量を物件の積算数量にも保存（重複入力をなくす）" />
                  <Toggle checked={linkFindings} onChange={setLinkFindings} label="診断報告書と紐付ける（所見から補修項目を提案）" />
                </div>
                <Button variant="primary" size="lg" disabled={!plans.length} onClick={create}>
                  {plans.length}プランの見積を作成 →
                </Button>
              </div>
            </Card>
          </>
        )}
      </div>

      <div className="space-y-4">
        <Card title="この案件の見積">
          {!b.estimates.length && <p className="text-sm text-muted">まだありません</p>}
          <Link href={`/import?caseId=${id}`} className="mb-3 flex items-center justify-between rounded-xl border border-dashed border-line p-3 text-sm hover:bg-surface-2">
            <span>他で作った見積書（PDF・写真）を取り込む</span>
            <span aria-hidden>⇪</span>
          </Link>
          <ul className="space-y-2">
            {b.estimates.map((e) => (
              <li key={e.id} className="rounded-xl bg-surface-2 p-3">
                <Link href={`/cases/${id}/estimates/${e.id}`} className="block">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">
                      {e.number} 第{e.revision}版
                    </span>
                    <Badge tone={e.status === "承認済" ? "ok" : e.status === "承認待ち" ? "warn" : "neutral"}>{e.status}</Badge>
                  </div>
                  <div className="text-xs text-muted">{jpDate(e.issueDate)}</div>
                  {e.plans.map((p) => (
                    <div key={p.id} className="num flex justify-between text-sm">
                      <span>{p.name}</span>
                      <span>¥{yen(computePlanTotals(p, s.settings).total)}</span>
                    </div>
                  ))}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="既存見積を複製して作成">
          <p className="mb-2 text-xs text-muted">他の案件の見積をこの案件にコピーします（全行が「未確認」に戻ります）。</p>
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {s.estimates
              .filter((e) => e.caseId !== id)
              .map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{e.title}</span>
                  <Button size="sm" onClick={() => router.push(`/cases/${id}/estimates/${duplicateEstimate(e.id, id)}`)}>
                    複製
                  </Button>
                </li>
              ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
