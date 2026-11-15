"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useCaseBundle } from "@/lib/store/selectors";
import { addFindings, deleteFinding, reviewFinding } from "@/lib/store/actions";
import { aiStatus, callAi } from "@/lib/ai/client";
import { blobToBase64 } from "@/lib/store/useBlobUrl";
import { DETERIORATION_TYPES, PARTS, PART_MAP, RATING_DEFS } from "@/lib/domain/diagnosis";
import type { DeteriorationType, Finding, Media, PartKey, Rating } from "@/lib/domain/types";
import { Badge, Button, Callout, Card, Empty, LinkButton, Select, Textarea, cx } from "@/components/ui";
import { MediaThumb } from "@/components/MediaThumb";
import { MediaDetailModal } from "@/components/MediaWidgets";

type Candidate = Omit<Finding, "id" | "createdAt" | "caseId" | "status" | "source">;

const SEV_TONE: Record<Rating, string> = { 1: "bg-ok", 2: "bg-info", 3: "bg-warn", 4: "bg-brand", 5: "bg-danger" };

export default function DiagnosisPage() {
  const { id } = useParams<{ id: string }>();
  const b = useCaseBundle(id)!;
  const [mode, setMode] = useState<"claude" | "demo" | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [edited, setEdited] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Media | null>(null);

  useEffect(() => {
    void aiStatus().then((s) => setMode(s.mode));
  }, []);

  const photos = b.media.filter((m) => m.kind === "photo");
  const candidates = b.findings.filter((f) => f.status === "候補");
  const confirmed = b.findings.filter((f) => f.status === "承認" || f.status === "修正済");
  const rejected = b.findings.filter((f) => f.status === "却下");
  const age = b.property.builtYear ? new Date().getFullYear() - b.property.builtYear : null;

  async function analyze(m: Media) {
    setBusy((x) => ({ ...x, [m.id]: true }));
    setMsg((x) => ({ ...x, [m.id]: "" }));
    try {
      const img = await blobToBase64(m.annotatedBlobKey ?? m.blobKey);
      if (!img) throw new Error("画像を読み込めません");
      const part = m.part;
      const { mode: md, data } = await callAi<{ candidates: (Candidate & { part: PartKey })[]; cannotDetermine: string[]; imageQuality: string }>(
        "analyze-photo",
        {
          image: img,
          part,
          direction: m.direction,
          caption: m.caption,
          notes: part ? b.survey?.parts[part]?.note : undefined,
          building: { wallMaterial: b.property.wallMaterial, roofMaterial: b.property.roofMaterial, age },
          taggedTypes: m.deteriorationTypes,
        },
        "photo-analysis",
      );
      setMode(md);
      // 同じ写真の未確認候補は置き換える
      for (const f of b.findings.filter((x) => x.mediaId === m.id && x.status === "候補" && x.source === "AI")) deleteFinding(f.id);
      addFindings(
        data.candidates.map((c) => ({
          ...c,
          caseId: id,
          mediaId: m.id,
          severity: c.severity as Rating,
          type: c.type as DeteriorationType,
          source: "AI" as const,
          aiMode: md,
          status: "候補" as const,
        })),
      );
      setMsg((x) => ({ ...x, [m.id]: data.candidates.length ? `${data.candidates.length}件の候補` : `劣化候補なし${data.cannotDetermine.length ? `（${data.cannotDetermine[0]}）` : ""}` }));
    } catch (e) {
      setMsg((x) => ({ ...x, [m.id]: e instanceof Error ? e.message : "エラー" }));
    } finally {
      setBusy((x) => ({ ...x, [m.id]: false }));
    }
  }

  async function analyzeAll() {
    for (const m of photos.filter((p) => !b.findings.some((f) => f.mediaId === p.id))) await analyze(m);
  }

  const patch = (f: Finding, p: Partial<Finding>) => {
    reviewFinding(f.id, p, "所見を編集");
    setEdited((s) => new Set(s).add(f.id));
  };

  const addManual = () =>
    addFindings([{ caseId: id, part: "wall", type: "その他", severity: 3, evidence: "", additionalChecks: [], source: "担当者", status: "承認" }]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">AI診断支援</h1>
          <p className="text-sm text-muted">AIは劣化の「候補」を示すだけです。採用・修正・却下は担当者が判断し、確定した所見だけが報告書と見積に使われます。</p>
        </div>
        <div className="flex items-center gap-2">
          {mode && <Badge tone={mode === "claude" ? "ai" : "warn"}>{mode === "claude" ? "Claude 画像解析 有効" : "デモAI（画像解析なし）"}</Badge>}
          <Button variant="ai" onClick={analyzeAll} disabled={!photos.length}>
            ✦ 未解析の写真をまとめて解析
          </Button>
          <LinkButton href={`/cases/${id}/report`} variant="primary">
            報告書へ →
          </LinkButton>
        </div>
      </div>
      {mode === "demo" && (
        <Callout tone="warn" title="デモモードで動作中">
          サーバーに ANTHROPIC_API_KEY が設定されていないため、画像は解析せず「担当者が付けた劣化タグ」から候補の形だけを作ります。キーを設定すると Claude が写真を解析し、根拠・不確実性・追加確認事項を提示します。
        </Callout>
      )}

      <div className="mt-4 grid gap-4 xl:grid-cols-[22rem_1fr]">
        <Card title={`写真（${photos.length}）`}>
          {!photos.length && <Empty title="写真がありません">現地調査で写真を登録してください</Empty>}
          <ul className="space-y-2">
            {photos.map((m) => {
              const n = b.findings.filter((f) => f.mediaId === m.id && f.status !== "却下").length;
              return (
                <li key={m.id} className="flex items-center gap-3 rounded-xl bg-surface-2 p-2">
                  <MediaThumb media={m} className="h-16 w-20 shrink-0 cursor-pointer" onClick={() => setOpen(m)} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{m.part ? PART_MAP[m.part].label : "未分類"}{m.direction && m.direction !== "-" ? `・${m.direction}` : ""}</div>
                    <div className="truncate text-xs text-muted">{msg[m.id] || (n ? `所見 ${n}件` : m.caption || "未解析")}</div>
                  </div>
                  <Button size="sm" variant="ai" onClick={() => analyze(m)} disabled={busy[m.id]}>
                    {busy[m.id] ? "解析中…" : "解析"}
                  </Button>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="space-y-4">
          <Card title={<span className="text-ai">確認待ちのAI候補（{candidates.length}）</span>}>
            {!candidates.length && <p className="text-sm text-muted">確認待ちの候補はありません。</p>}
            <div className="space-y-3">
              {candidates.map((f) => {
                const m = b.media.find((x) => x.id === f.mediaId);
                return (
                  <div key={f.id} className="rounded-2xl border border-ai/30 bg-ai/5 p-3">
                    <div className="flex flex-col gap-3 sm:flex-row">
                      {m && <MediaThumb media={m} className="aspect-[4/3] w-full shrink-0 cursor-pointer sm:w-44" onClick={() => setOpen(m)} />}
                      <div className="flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="ai">AI候補{f.aiMode === "demo" ? "（デモ）" : ""}</Badge>
                          <Select value={f.type} onChange={(e) => patch(f, { type: e.target.value as DeteriorationType })} className="h-9 w-auto">
                            {DETERIORATION_TYPES.map((t) => (
                              <option key={t}>{t}</option>
                            ))}
                          </Select>
                          <Select value={f.part} onChange={(e) => patch(f, { part: e.target.value as PartKey })} className="h-9 w-auto">
                            {PARTS.map((p) => (
                              <option key={p.key} value={p.key}>
                                {p.label}
                              </option>
                            ))}
                          </Select>
                          {f.confidence !== undefined && (
                            <span className="flex items-center gap-1 text-xs text-muted">
                              確からしさ
                              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-line">
                                <span className="block h-full bg-ai" style={{ width: `${Math.round(f.confidence * 100)}%` }} />
                              </span>
                              {Math.round(f.confidence * 100)}%
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="mr-1 text-xs text-muted">評価</span>
                          {([1, 2, 3, 4, 5] as Rating[]).map((n) => (
                            <button key={n} title={RATING_DEFS[n].long} onClick={() => patch(f, { severity: n })} className={cx("h-9 w-9 rounded-lg text-sm font-semibold", f.severity === n ? `${SEV_TONE[n]} text-white` : "border border-line bg-surface text-muted")}>
                              {n}
                            </button>
                          ))}
                          <span className="ml-2 text-xs text-muted">{RATING_DEFS[f.severity].short}</span>
                        </div>
                        <dl className="grid gap-1 text-sm">
                          <div>
                            <dt className="inline font-medium">確認根拠：</dt>
                            <dd className="inline">{f.evidence}</dd>
                          </div>
                          {f.uncertainty && (
                            <div className="text-warn">
                              <dt className="inline font-medium">不確実性：</dt>
                              <dd className="inline">{f.uncertainty}</dd>
                            </div>
                          )}
                          {f.additionalChecks.length > 0 && (
                            <div>
                              <dt className="font-medium">追加確認事項：</dt>
                              <dd>
                                <ul className="list-disc pl-5 text-muted">
                                  {f.additionalChecks.map((c) => (
                                    <li key={c}>{c}</li>
                                  ))}
                                </ul>
                              </dd>
                            </div>
                          )}
                        </dl>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button size="sm" variant="primary" onClick={() => reviewFinding(f.id, { status: edited.has(f.id) ? "修正済" : "承認" }, edited.has(f.id) ? "AI候補を修正して採用" : "AI候補を採用")}>
                            ✓ {edited.has(f.id) ? "修正して採用" : "採用"}
                          </Button>
                          <Button size="sm" onClick={() => reviewFinding(f.id, { status: "却下" }, "AI候補を却下")}>
                            却下
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card title={`確定した所見（${confirmed.length}）`} action={<Button size="sm" onClick={addManual}>＋ 手入力で追加</Button>}>
            {!confirmed.length && <p className="text-sm text-muted">まだありません。AI候補を採用するか、手入力で追加してください。</p>}
            <div className="space-y-2">
              {confirmed.map((f) => {
                const m = b.media.find((x) => x.id === f.mediaId);
                return (
                  <div key={f.id} className="flex gap-3 rounded-xl border border-line p-2.5">
                    {m ? <MediaThumb media={m} className="h-16 w-20 shrink-0" onClick={() => setOpen(m)} /> : <div className="flex h-16 w-20 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-xs text-muted">写真なし</div>}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="ok">確定</Badge>
                        {f.source === "AI" && <Badge tone="ai">{f.status === "修正済" ? "AI候補を修正" : "AI候補を採用"}</Badge>}
                        <Select value={f.type} onChange={(e) => reviewFinding(f.id, { type: e.target.value as DeteriorationType }, "所見を編集")} className="h-9 w-auto">
                          {DETERIORATION_TYPES.map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </Select>
                        <Select value={f.part} onChange={(e) => reviewFinding(f.id, { part: e.target.value as PartKey }, "所見を編集")} className="h-9 w-auto">
                          {PARTS.map((p) => (
                            <option key={p.key} value={p.key}>
                              {p.label}
                            </option>
                          ))}
                        </Select>
                        <Select value={f.severity} onChange={(e) => reviewFinding(f.id, { severity: Number(e.target.value) as Rating }, "所見を編集")} className="h-9 w-auto">
                          {([1, 2, 3, 4, 5] as Rating[]).map((n) => (
                            <option key={n} value={n}>
                              評価{n} {RATING_DEFS[n].short}
                            </option>
                          ))}
                        </Select>
                        <button className="ml-auto text-xs text-muted hover:text-danger" onClick={() => reviewFinding(f.id, { status: "候補" }, "所見の確定を取り消し")}>
                          確定を取消
                        </button>
                      </div>
                      <Textarea value={f.evidence} placeholder="確認根拠（報告書に反映されます）" onChange={(e) => reviewFinding(f.id, { evidence: e.target.value }, "所見を編集")} className="min-h-14 text-sm" />
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {rejected.length > 0 && (
            <details className="rounded-2xl border border-line bg-surface px-5 py-3 text-sm">
              <summary className="cursor-pointer text-muted">却下した候補（{rejected.length}）</summary>
              <ul className="mt-2 space-y-1">
                {rejected.map((f) => (
                  <li key={f.id} className="flex items-center justify-between">
                    <span>
                      {PART_MAP[f.part].label}：{f.type}
                    </span>
                    <button className="text-accent" onClick={() => reviewFinding(f.id, { status: "候補" }, "却下を取消")}>
                      戻す
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
      <MediaDetailModal media={open ? b.media.find((m) => m.id === open.id) ?? null : null} onClose={() => setOpen(null)} />
    </div>
  );
}
