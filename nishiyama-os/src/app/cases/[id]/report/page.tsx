"use client";
import { BlobSaveButton, PdfSaveButton } from "@/components/docs/PdfSave";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useCaseBundle, useMe } from "@/lib/store/selectors";
import { importReportFile, patchReport, saveNewReport } from "@/lib/store/actions";
import { useBlobUrl } from "@/lib/store/useBlobUrl";
import { getBlob } from "@/lib/store/useBlobUrl";
import { SaveToOneDriveModal } from "@/components/files/SaveToOneDrive";
import { useRef } from "react";
import { callAi, aiStatus } from "@/lib/ai/client";
import { buildReportSections, ratingsOf, type ReportInput } from "@/lib/domain/report-builder";
import type { Report, ReportSection } from "@/lib/domain/types";
import { Badge, Button, Callout, Card, Empty, Field, Input, LinkButton, Select, Tabs, Textarea, Toggle, cx } from "@/components/ui";
import { ReportDocument } from "@/components/ReportDocument";
import { ReportFactsModal } from "@/components/report/ReportFactsModal";
import { readReportFacts } from "@/lib/client/read-report";
import type { ReportFacts } from "@/lib/domain/report-extract";
import { MediaThumb } from "@/components/MediaThumb";
import { jpDateTime, todayIso } from "@/lib/util/id";

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const s = useAppState()!;
  const b = useCaseBundle(id)!;
  const { me, can } = useMe();
  const [selId, setSelId] = useState<string | null>(null);
  /** 取り込んだばかりの報告書（開いたらすぐ中身を読み取る） */
  const [autoRead, setAutoRead] = useState<string | null>(null);
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cautions, setCautions] = useState<string[]>([]);
  const [mode, setMode] = useState<"claude" | "demo" | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  useEffect(() => {
    void aiStatus().then((x) => setMode(x.mode));
  }, []);

  const report: Report | undefined = b.reports.find((r) => r.id === selId) ?? b.reports[0];
  const surveyor = s.users.find((u) => u.id === (b.survey?.surveyorId ?? b.case.salesUserId));
  const confirmedFindings = b.findings.filter((f) => f.status === "承認" || f.status === "修正済");
  const pending = b.findings.filter((f) => f.status === "候補").length;
  const locked = report?.status === "確定" || report?.status === "承認待ち";

  function input(): ReportInput {
    return {
      customer: { name: b.customer.name },
      property: b.property,
      case: { title: b.case.title, surveyDate: b.case.surveyDate },
      survey: b.survey!,
      findings: confirmedFindings,
      media: b.media.filter((m) => m.kind === "photo" && m.useInReport),
      surveyorName: surveyor?.name ?? "",
      companyName: `${s.company.brandName} ${s.company.companyName}`,
    };
  }

  async function generate(useAi: boolean) {
    if (!b.survey) return;
    setBusy(true);
    setErr(null);
    setCautions([]);
    try {
      let sections: ReportSection[];
      let aiMode: "claude" | "demo" | undefined;
      if (useAi) {
        const r = await callAi<{ sections: ReportSection[]; cautions: string[] }>("report-draft", { input: input() }, "report-draft");
        sections = r.data.sections;
        aiMode = r.mode;
        setCautions(r.data.cautions ?? []);
      } else {
        sections = buildReportSections(input());
      }
      const newId = saveNewReport({
        caseId: id,
        status: "下書き",
        orientation: report?.orientation ?? "portrait",
        title: "外装劣化診断報告書",
        reportDate: todayIso(),
        sections,
        ratings: ratingsOf(b.survey),
        generatedBy: useAi ? "AI" : "テンプレート",
        aiMode,
      });
      setSelId(newId);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "生成に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  function exportJson() {
    if (!report) return;
    const blob = new Blob([JSON.stringify({ report, media: b.media.filter((m) => report.sections.some((x) => x.photoIds.includes(m.id))).map(({ id, caption, part, direction, deteriorationTypes }) => ({ id, caption, part, direction, deteriorationTypes })) }, null, 2)], { type: "application/json" });
    download(blob, `${b.customer.name}様邸_診断報告書_v${report.version}.json`);
  }

  function exportWord() {
    if (!report) return;
    const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(report.title)}</title></head><body style="font-family:'Yu Gothic',sans-serif">
<h1>${esc(b.customer.name)} 様邸 ${esc(report.title)}</h1>${report.sections
      .filter((x) => x.include && x.key !== "cover")
      .map((x) => `<h2>${esc(x.title)}</h2>${x.body.split("\n").map((l) => `<p>${esc(l)}</p>`).join("")}`)
      .join("")}<p>${esc(s.company.companyName)} ${esc(s.company.brandName)}</p></body></html>`;
    download(new Blob(["﻿", html], { type: "application/msword" }), `${b.customer.name}様邸_診断報告書_v${report.version}.doc`);
  }

  const importBtn = (
    <ImportReportButton
      caseId={id}
      onDone={(rid) => {
        setSelId(rid);
        setAutoRead(rid);
      }}
    />
  );

  if (!b.survey && !report)
    return (
      <Card>
        <h2 className="text-xl font-bold">現地調査報告書</h2>
        <p className="mt-1 text-sm text-muted">ここで作るには、先に現地調査（写真・チェック）を記録します。すでに別で作った報告書（PDF・写真）があれば、そのまま取り込めます。</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <LinkButton href={`/cases/${id}/survey`} variant="primary" size="lg">
            ✎ 現地調査を始める
          </LinkButton>
          {importBtn}
        </div>
      </Card>
    );

  const GenerateButtons = (
    <div className="flex flex-wrap gap-2">
      <Button variant="ai" size="lg" disabled={busy} onClick={() => generate(true)}>
        {busy ? "作成中…" : `✦ AIで下書きを作成${mode === "demo" ? "（デモ）" : ""}`}
      </Button>
      <Button size="lg" disabled={busy} onClick={() => generate(false)}>
        テンプレートで作成
      </Button>
    </div>
  );

  if (!report)
    return (
      <Card>
        <h2 className="text-xl font-bold">現地調査報告書を作成</h2>
        <p className="mt-1 text-sm text-muted">現地調査の記録と、担当者が確定した所見（{confirmedFindings.length}件）・報告書掲載の写真から下書きを作成します。</p>
        {pending > 0 && (
          <div className="mt-3">
            <Callout tone="warn" title={`AI候補が${pending}件、未確認です`}>
              未確認の候補は報告書に反映されません。<a className="underline" href={`/cases/${id}/diagnosis`}>AI診断確認</a>で採用・却下してください。
            </Callout>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {GenerateButtons}
          {importBtn}
        </div>
        {err && <p className="mt-2 text-sm text-danger">{err}</p>}
      </Card>
    );

  if (report.importedFile)
    return (
      <div>
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={report.id} onChange={(e) => setSelId(e.target.value)} className="h-10 w-auto">
              {b.reports.map((r) => (
                <option key={r.id} value={r.id}>
                  第{r.version}版（{r.status}・{r.generatedBy}）{jpDateTime(r.createdAt)}
                </option>
              ))}
            </Select>
            <Badge tone="ok">取り込み済み</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            {importBtn}
            {b.survey && GenerateButtons}
          </div>
        </div>
        <ImportedReportView report={report} caseId={id} who={s.users.find((u) => u.id === report.createdBy)?.name} autoRead={autoRead === report.id} onAutoRead={() => setAutoRead(null)} />
      </div>
    );

  const setSection = (key: string, patch: Partial<ReportSection>) =>
    patchReport(report.id, (r) => {
      const sec = r.sections.find((x) => x.key === key);
      if (sec) Object.assign(sec, patch);
    });
  const photos = b.media.filter((m) => m.kind === "photo");

  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={report.id} onChange={(e) => setSelId(e.target.value)} className="h-10 w-auto">
            {b.reports.map((r) => (
              <option key={r.id} value={r.id}>
                第{r.version}版（{r.status}・{r.generatedBy}）{jpDateTime(r.createdAt)}
              </option>
            ))}
          </Select>
          <Badge tone={report.status === "確定" ? "ok" : report.status === "承認待ち" ? "warn" : "neutral"}>{report.status}</Badge>
          {report.generatedBy === "AI" && <Badge tone="ai">AI下書き{report.aiMode === "demo" ? "（デモ）" : ""}</Badge>}
          <Tabs value={view} onChange={setView} items={[{ value: "edit", label: "編集" }, { value: "preview", label: "A4プレビュー" }]} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={report.orientation} disabled={locked} onChange={(e) => patchReport(report.id, (r) => void (r.orientation = e.target.value as Report["orientation"]))} className="h-10 w-auto">
            <option value="portrait">A4縦</option>
            <option value="landscape">A4横</option>
          </Select>
          <Button
            onClick={() => {
              setView("preview");
              setTimeout(() => window.print(), 600);
            }}
          >
            PDF出力（印刷）
          </Button>
          <PdfSaveButton name={report.title || "報告書"} prepare={() => setView("preview")} />
          <Button onClick={exportWord}>Word形式</Button>
          <Button onClick={exportJson}>データ(JSON)</Button>
        </div>
      </div>

      {/* 承認フロー */}
      <div className="no-print mb-4">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              {report.status === "下書き" && "内容を確認・編集したら承認依頼してください。"}
              {report.status === "承認待ち" && "承認者の確認待ちです（編集はロックされています）。"}
              {report.status === "確定" && `確定済み（${s.users.find((u) => u.id === report.approvedBy)?.name}・${jpDateTime(report.approvedAt)}）。修正する場合は新しい版を作成してください。`}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {report.status === "下書き" && (
                <Button variant="primary" onClick={() => patchReport(report.id, (r) => ((r.status = "承認待ち"), (r.submittedAt = new Date().toISOString())), "報告書の承認依頼")}>
                  承認依頼
                </Button>
              )}
              {report.status === "承認待ち" &&
                (can("report.approve") ? (
                  <>
                    <Input value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="差戻し理由" className="h-10 w-48" />
                    <Button onClick={() => patchReport(report.id, (r) => void (r.status = "下書き"), `報告書を差戻し：${rejectReason}`)}>差戻し</Button>
                    <Button variant="primary" onClick={() => patchReport(report.id, (r) => ((r.status = "確定"), (r.approvedBy = me?.id), (r.approvedAt = new Date().toISOString())), "報告書を承認・確定")}>
                      承認して確定
                    </Button>
                  </>
                ) : (
                  <span className="text-sm text-muted">承認権限がありません（店長・管理者が承認します）</span>
                ))}
              {GenerateButtons}
            </div>
          </div>
          {cautions.length > 0 && (
            <div className="mt-3">
              <Callout tone="warn" title="AIからの確認事項">
                <ul className="list-disc pl-5">
                  {cautions.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </Callout>
            </div>
          )}
          {err && <p className="mt-2 text-sm text-danger">{err}</p>}
        </Card>
      </div>

      {view === "edit" ? (
        <div className="no-print space-y-3">
          <Card>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="報告書タイトル">
                <Input value={report.title} disabled={locked} onChange={(e) => patchReport(report.id, (r) => void (r.title = e.target.value))} />
              </Field>
              <Field label="作成日">
                <Input type="date" value={report.reportDate} disabled={locked} onChange={(e) => patchReport(report.id, (r) => void (r.reportDate = e.target.value))} />
              </Field>
            </div>
          </Card>
          {report.sections.map((sec, i) => (
            <Card key={sec.key} className={cx(!sec.include && "opacity-60")}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-sm text-accent-fg">{i + 1}</span>
                  <Input value={sec.title} disabled={locked} onChange={(e) => setSection(sec.key, { title: e.target.value })} className="h-10 w-56 font-semibold" />
                </div>
                <Toggle checked={sec.include} onChange={(v) => !locked && setSection(sec.key, { include: v })} label="掲載" />
              </div>
              {sec.key !== "cover" && <Textarea value={sec.body} disabled={locked} onChange={(e) => setSection(sec.key, { body: e.target.value })} className="min-h-32 text-[15px]" />}
              <div className="mt-3">
                <div className="mb-1.5 text-xs text-muted">掲載する写真（タップで切替・自動配置）</div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {photos.map((m) => {
                    const on = sec.photoIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        disabled={locked}
                        onClick={() => setSection(sec.key, { photoIds: on ? sec.photoIds.filter((x) => x !== m.id) : [...sec.photoIds, m.id] })}
                        className={cx("relative shrink-0 rounded-xl", on ? "ring-3 ring-brand" : "opacity-50")}
                      >
                        <MediaThumb media={m} className="h-16 w-20" />
                        {on && <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-brand text-[11px] text-white">✓</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl bg-neutral-200 py-6 dark:bg-neutral-800 print:overflow-visible print:bg-white print:p-0">
          <ReportDocument report={report} media={b.media} company={s.company} customerName={b.customer.name} surveyorName={surveyor?.name ?? ""} />
        </div>
      )}
    </div>
  );
}

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function ImportReportButton({ caseId, onDone }: { caseId: string; onDone: (id: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button size="lg" disabled={busy} onClick={() => ref.current?.click()}>
        {busy ? "取り込み中…" : "⇪ 作ってある報告書を取り込む"}
      </Button>
      <input
        ref={ref}
        type="file"
        hidden
        accept="application/pdf,image/*"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          if (f.size > 25 * 1024 * 1024) return alert("25MBまでのファイルを選んでください");
          setBusy(true);
          try {
            // 取り込んだら、そのまま建物の情報・診断結果などを読み取る（この端末の中だけで読む）
            onDone(await importReportFile(caseId, f));
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}

function ReadFactsButton({ report, caseId, auto, onAuto }: { report: Report; caseId: string; auto?: boolean; onAuto?: () => void }) {
  const f = report.importedFile!;
  const [busy, setBusy] = useState(false);
  const [facts, setFacts] = useState<ReportFacts | null | undefined>(undefined);
  const isPdf = f.mimeType.includes("pdf") || f.fileName.toLowerCase().endsWith(".pdf");
  const run = async () => {
    setBusy(true);
    try {
      const b = await getBlob(f.blobKey);
      setFacts(b ? await readReportFacts(b, f.fileName) : null);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!auto) return;
    onAuto?.();
    if (isPdf) void run();
    else setFacts(null); // 写真の報告書は読めないことを知らせる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);
  if (!isPdf) return facts === null ? <ReportFactsModal caseId={caseId} reportId={report.id} facts={null} fileName={f.fileName} onClose={() => setFacts(undefined)} /> : null;
  return (
    <>
      <Button size="sm" disabled={busy} onClick={run}>
        {busy ? "読み取り中…" : "📋 報告書から案件に記入"}
      </Button>
      {facts !== undefined && <ReportFactsModal caseId={caseId} reportId={report.id} facts={facts} fileName={f.fileName} onClose={() => setFacts(undefined)} />}
    </>
  );
}

function ImportedReportView({ report, caseId, who, autoRead, onAutoRead }: { report: Report; caseId: string; who?: string; autoRead?: boolean; onAutoRead?: () => void }) {
  const f = report.importedFile!;
  const url = useBlobUrl(f.blobKey);
  const [toDrive, setToDrive] = useState(false);
  const cs = useAppState()?.cases.find((c) => c.id === caseId);
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <div>
          <b>{report.title}</b>
          <span className="ml-2 text-muted">
            {f.fileName} ・ {who ?? ""} が {jpDateTime(report.createdAt)} に取り込み
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <ReadFactsButton report={report} caseId={caseId} auto={autoRead} onAuto={onAutoRead} />
          {url && (
            <BlobSaveButton url={url} fileName={f.fileName} />
          )}
          <Button size="sm" onClick={() => setToDrive(true)}>
            🗂 OneDriveに保存
          </Button>
        </div>
      </div>
      {!url && <div className="p-10 text-center text-muted">読み込んでいます…</div>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && f.mimeType.startsWith("image/") && <img src={url} alt={report.title} className="mx-auto max-h-[80dvh] rounded-xl" />}
      {url && !f.mimeType.startsWith("image/") && <iframe src={url} title={report.title} className="h-[80dvh] w-full rounded-xl border border-line bg-white" />}
      <SaveToOneDriveModal open={toDrive} onClose={() => setToDrive(false)} items={[{ name: f.fileName, get: () => getBlob(f.blobKey) }]} startPath={cs?.driveFolder} />
    </Card>
  );
}
