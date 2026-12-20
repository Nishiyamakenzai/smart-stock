"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useCaseBundle } from "@/lib/store/selectors";
import { addAudioNote, ensureSurvey, patchCase, patchPart, patchSurvey } from "@/lib/store/actions";
import { PARTS, PART_MAP, RATING_DEFS, partRating } from "@/lib/domain/diagnosis";
import type { Media, PartKey, Presence, Rating } from "@/lib/domain/types";
import { Badge, Button, Card, Field, Input, LinkButton, Tabs, Textarea, cx } from "@/components/ui";
import { MediaDetailModal, MediaDropZone, MediaGrid, mediaSaveItems } from "@/components/MediaWidgets";
import { SaveToOneDriveModal } from "@/components/files/SaveToOneDrive";
import { MediaThumb } from "@/components/MediaThumb";
import { VoiceInput } from "@/components/VoiceInput";
import { BuildingInfoCard, QuantitiesCard } from "@/components/PropertyEditor";
import { uid, nowIso, jpDateTime } from "@/lib/util/id";

const RATING_TONE: Record<Rating, string> = { 1: "bg-ok text-white", 2: "bg-info text-white", 3: "bg-warn text-white", 4: "bg-brand text-white", 5: "bg-danger text-white" };

export default function SurveyPage() {
  const { id } = useParams<{ id: string }>();
  const b = useCaseBundle(id);
  const [tab, setTab] = useState<"parts" | "building" | "media">("parts");
  const [part, setPart] = useState<PartKey>("wall");
  const [open, setOpen] = useState<Media | null>(null);
  const [toDrive, setToDrive] = useState(false);

  useEffect(() => {
    if (b && !b.survey) ensureSurvey(id);
  }, [b, id]);
  if (!b || !b.survey) return <div className="text-muted">現地調査を準備しています…</div>;
  const sv = b.survey;
  const ps = sv.parts[part];
  const def = PART_MAP[part];
  const partMedia = b.media.filter((m) => m.part === part && m.kind !== "audio");
  const openMedia = open ? b.media.find((m) => m.id === open.id) ?? null : null;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: "parts", label: "部位別調査" },
            { value: "building", label: "建物情報・数量" },
            { value: "media", label: `写真・動画（${b.media.filter((m) => m.kind !== "audio").length}）` },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" value={sv.surveyDate} onChange={(e) => patchSurvey(id, (s) => void (s.surveyDate = e.target.value))} className="h-10 w-40" />
          <Input value={sv.weather ?? ""} placeholder="天候" onChange={(e) => patchSurvey(id, (s) => void (s.weather = e.target.value))} className="h-10 w-24" />
          <LinkButton href={`/cases/${id}/diagnosis`} variant="ai">
            AI診断へ →
          </LinkButton>
        </div>
      </div>

      {tab === "building" && (
        <div className="grid gap-4 xl:grid-cols-2">
          <BuildingInfoCard p={b.property} />
          <QuantitiesCard p={b.property} compact />
        </div>
      )}

      {tab === "media" && (
        <Card>
          <MediaDropZone caseId={id} />
          {b.media.some((m) => m.kind !== "audio") && (
            <div className="mt-3 flex justify-end">
              <Button size="sm" onClick={() => setToDrive(true)}>
                🗂 写真・動画をまとめてOneDriveに保存
              </Button>
            </div>
          )}
          <SaveToOneDriveModal
            open={toDrive}
            onClose={() => setToDrive(false)}
            title="写真・動画をOneDriveに保存"
            items={mediaSaveItems(b.media.filter((m) => m.kind !== "audio"))}
            startPath={b.case.driveFolder}
            onSaved={(f) => !b.case.driveFolder && f.path && patchCase(id, { driveFolder: f.path }, "案件のOneDriveフォルダを設定")}
          />
          <div className="mt-4 space-y-5">
            {[...PARTS.map((p) => p.key), undefined].map((k) => {
              const list = b.media.filter((m) => m.part === k && m.kind !== "audio");
              if (!list.length) return null;
              return (
                <div key={k ?? "none"}>
                  <div className="mb-2 text-sm font-semibold">{k ? PART_MAP[k].label : "未分類"}</div>
                  <MediaGrid media={list} onOpen={setOpen} />
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {tab === "parts" && (
        <div className="grid min-w-0 gap-4 md:grid-cols-[13rem_1fr]">
          {/* 部位リスト */}
          <div className="flex min-w-0 gap-2 overflow-x-auto pb-1 md:flex-col md:overflow-visible">
            {PARTS.map((p) => {
              const st = sv.parts[p.key]?.status ?? "未調査";
              const r = partRating(sv.parts[p.key]);
              const n = b.media.filter((m) => m.part === p.key && m.kind === "photo").length;
              return (
                <button
                  key={p.key}
                  onClick={() => setPart(p.key)}
                  className={cx(
                    "flex min-w-36 shrink-0 items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left whitespace-nowrap transition md:min-w-0 md:shrink",
                    part === p.key ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface hover:bg-surface-2",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-4 text-center opacity-70">{p.icon}</span>
                    <span className="font-medium">{p.label}</span>
                  </span>
                  <span className="flex items-center gap-1">
                    {n > 0 && <span className="text-[11px] opacity-70">📷{n}</span>}
                    {r ? (
                      <span className={cx("flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold", RATING_TONE[r])}>{r}</span>
                    ) : (
                      <span className={cx("h-2.5 w-2.5 rounded-full", st === "調査済" ? "bg-ok" : st === "調査中" ? "bg-warn" : st === "対象外" ? "bg-line" : "border border-muted")} />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 部位の詳細 */}
          <div className="min-w-0 space-y-4">
            <Card
              title={
                <span className="flex items-center gap-2 text-lg">
                  {def.label}
                  <Badge>{ps?.status ?? "未調査"}</Badge>
                </span>
              }
              action={
                <div className="flex gap-1">
                  {(["調査中", "調査済", "対象外"] as const).map((st) => (
                    <Button key={st} size="sm" variant={ps?.status === st ? "primary" : "secondary"} onClick={() => patchPart(id, part, (p) => void (p.status = st))}>
                      {st}
                    </Button>
                  ))}
                </div>
              }
            >
              <MediaDropZone caseId={id} part={part} compact />
              <div className="mt-3">
                <MediaGrid media={partMedia} onOpen={setOpen} />
              </div>
            </Card>

            <Card title="チェック項目" action={<span className="text-xs text-muted">評価 1 異常なし 〜 5 早急修繕</span>}>
              <div className="divide-y divide-line">
                {def.checks.map((ch) => {
                  const r = ps?.checks[ch.id] ?? { presence: null, rating: null };
                  const setC = (patch: Partial<typeof r>) => patchPart(id, part, (p) => void (p.checks[ch.id] = { ...r, ...patch }));
                  return (
                    <div key={ch.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-48 flex-1 text-[15px]">{ch.label}</div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex overflow-hidden rounded-lg border border-line">
                          {(["有", "無", "対象外"] as Presence[]).map((v) => (
                            <button
                              key={v}
                              onClick={() => setC({ presence: v, rating: v === "有" ? r.rating : v === "無" ? 1 : null })}
                              className={cx("h-10 px-3 text-sm", r.presence === v ? (v === "有" ? "bg-danger text-white" : "bg-accent text-accent-fg") : "bg-surface")}
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                        <div className="flex gap-1">
                          {([1, 2, 3, 4, 5] as Rating[]).map((n) => (
                            <button
                              key={n}
                              title={RATING_DEFS[n].long}
                              onClick={() => setC({ rating: n, presence: n === 1 && r.presence !== "有" ? "無" : "有" })}
                              className={cx("h-10 w-10 rounded-lg border text-sm font-semibold", r.rating === n ? RATING_TONE[n] + " border-transparent" : "border-line bg-surface text-muted")}
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                        {ch.measure && (
                          <div className="flex items-center gap-1">
                            <Input value={r.value ?? ""} onChange={(e) => setC({ value: e.target.value })} className="h-10 w-20 text-right" inputMode="decimal" />
                            <span className="text-xs text-muted">{ch.measure}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card title="所見メモ・音声記録">
              <div className="mb-3 flex flex-wrap items-start gap-3">
                <VoiceInput
                  onText={(text) =>
                    patchPart(id, part, (p) => {
                      p.voiceNotes.push({ id: uid("vn"), text, createdAt: nowIso(), mediaId: partMedia.at(-1)?.id });
                      p.note = p.note ? `${p.note}\n${text}` : text;
                    })
                  }
                  onAudio={(blob) => void addAudioNote(id, blob, part)}
                />
                <p className="flex-1 text-xs text-muted">話した内容は文字起こしされ、所見メモに追記されます。直前に撮影した写真と自動で紐付けます（後から変更可）。</p>
              </div>
              <Textarea value={ps?.note ?? ""} onChange={(e) => patchPart(id, part, (p) => void (p.note = e.target.value))} placeholder="現地で気づいたことを記録" className="min-h-28" />
              {(ps?.voiceNotes.length ?? 0) > 0 && (
                <ul className="mt-3 space-y-2">
                  {ps!.voiceNotes.map((vn) => {
                    const m = b.media.find((x) => x.id === vn.mediaId);
                    return (
                      <li key={vn.id} className="flex items-start gap-3 rounded-xl bg-surface-2 p-2.5 text-sm">
                        {m ? <MediaThumb media={m} className="h-12 w-16 shrink-0" onClick={() => setOpen(m)} /> : <span className="flex h-12 w-16 items-center justify-center rounded-lg bg-line text-muted">🎙</span>}
                        <div className="flex-1">
                          <div>{vn.text}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                            {jpDateTime(vn.createdAt)}
                            <select
                              className="min-w-0 max-w-full rounded border border-line bg-surface px-1"
                              value={vn.mediaId ?? ""}
                              onChange={(e) => patchPart(id, part, (p) => void (p.voiceNotes.find((x) => x.id === vn.id)!.mediaId = e.target.value || undefined))}
                            >
                              <option value="">写真紐付けなし</option>
                              {partMedia.map((pm, i) => (
                                <option key={pm.id} value={pm.id}>
                                  写真{i + 1} {pm.caption.slice(0, 12)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {b.media.filter((m) => m.kind === "audio" && m.part === part).length > 0 && (
                <div className="mt-3 space-y-2">
                  <div className="text-xs text-muted">録音データ</div>
                  {b.media
                    .filter((m) => m.kind === "audio" && m.part === part)
                    .map((m) => (
                      <MediaThumb key={m.id} media={m} className="h-14" />
                    ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {tab === "parts" && (
        <Card title="総合所見（調査全体）" className="mt-4">
          <Field label="建物全体の状態・お客様のご要望など">
            <Textarea value={sv.overallNote} onChange={(e) => patchSurvey(id, (s) => void (s.overallNote = e.target.value))} />
          </Field>
        </Card>
      )}

      <MediaDetailModal media={openMedia} onClose={() => setOpen(null)} />
    </div>
  );
}
