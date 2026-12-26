"use client";
/** 現場管理マスターシート（案件ごと）：画面で書き込み → 印刷・PDF保存 */
import { PdfSaveButton } from "@/components/docs/PdfSave";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { ensureSiteSheet, patchSiteSheet, refillSiteSheet, setSiteSheetPlan, sourcePlan } from "@/lib/store/actions-orders";
import { Button, Callout, Card, Empty, Modal, Select } from "@/components/ui";
import { FilePick, ImportedFileView } from "@/components/docs/DocImport";
import { importSiteSheetFile, removeSiteSheetFile, saveSiteSheetEdits, setUseImportedSheet } from "@/lib/store/actions-docs";
import { SheetEditor } from "@/components/docs/SheetEditor";
import type { ImportedFile, ImportedSheetFile, SiteSheet } from "@/lib/domain/types";
import { SiteSheetView } from "@/components/orders/SiteSheetView";
import { jpDateTime } from "@/lib/util/id";
import { applySpecialNote } from "@/lib/domain/site-sheet";

export default function SitePage() {
  const { id } = useParams<{ id: string }>();
  const s = useAppState()!;
  const sheet = s.siteSheets.find((x) => x.caseId === id);
  const [importing, setImporting] = useState(false);
  const [viewing, setViewing] = useState<ImportedFile | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [showOwn, setShowOwn] = useState(false);
  // 会社の設定の「現場責任者」を入れる（空欄か、前に自動で入れた欄だけ。手で書いた名前はそのまま）
  const mgr = s.company.siteManager?.trim();
  useEffect(() => {
    if (!sheet || !mgr || sheet.manager === mgr) return;
    if (sheet.manager && !sheet.auto.includes("manager")) return;
    patchSiteSheet(sheet.id, (x) => {
      x.manager = mgr;
      if (!x.auto.includes("manager")) x.auto.push("manager");
    });
  }, [sheet?.id, sheet?.manager, mgr]);
  // 契約の特記事項を注意事項に入れる（契約で直したら入れ替わる）
  const note = s.contracts.find((c) => c.caseId === id && c.status !== "取消")?.specialNote ?? "";
  useEffect(() => {
    if (!sheet) return;
    const next = applySpecialNote(sheet, note);
    if (next !== sheet) patchSiteSheet(sheet.id, (x) => void ((x.notes = next.notes), (x.specialBlock = next.specialBlock)));
  }, [sheet?.id, sheet?.notes, sheet?.specialBlock, note]);
  const editFile = editing ? sheet?.imported?.find((f) => f.blobKey === editing) : undefined;
  if (sheet && editFile)
    return (
      <SheetEditor
        blobKey={editFile.blobKey}
        mimeType={editFile.mimeType}
        fileName={editFile.fileName}
        initial={editFile.edits}
        onSave={(edits, pdf) => saveSiteSheetEdits(sheet.id, editFile.blobKey, edits, pdf)}
        onClose={() => setEditing(null)}
      />
    );
  if (viewing) return <ImportedFileView file={viewing} title="取り込んだ現場シート" onBack={() => setViewing(null)} />;
  if (!sheet) {
    return (
      <>
        <Empty icon="▦" title="現場管理マスターシートはまだありません">
          <div className="space-y-3">
            <div>契約・見積・取り込んだ見積書から、分かる所（お客様・住所・工期・色・対象外の工程・塗料と必要缶数・保証年数）を自動で埋めます。</div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" onClick={() => ensureSiteSheet(id)}>
                シートをつくる（自動入力）
              </Button>
              <Button onClick={() => setImporting(true)}>外部で作った現場シートを取り込む</Button>
            </div>
          </div>
        </Empty>
        {importing && <ImportSheetModal caseId={id} onClose={() => setImporting(false)} />}
      </>
    );
  }
  const files = sheet.imported ?? [];
  const hideOwn = !!sheet.useImported && files.length > 0 && !showOwn;
  const ct = s.contracts.find((c) => c.caseId === id && c.status !== "取消");
  const ests = s.estimates.filter((e) => e.caseId === id && e.status !== "失効").sort((a, z) => z.createdAt.localeCompare(a.createdAt));
  const options = ests.flatMap((e) => e.plans.map((p) => ({ key: `${e.id}|${p.id}`, label: `${e.plans.length > 1 ? "" : `${e.number} `}${p.name}${ct && ct.estimateId === e.id && ct.planId === p.id ? "（契約したプラン）" : ""}`, e, p })));
  const cur = sourcePlan(id, sheet.source);
  const curKey = cur.est && cur.plan ? `${cur.est.id}|${cur.plan.id}` : "";
  return (
    <div className="space-y-3">
      <ImportedSheets sheet={sheet} onView={setViewing} onEdit={setEditing} onImport={() => setImporting(true)} />
      {importing && <ImportSheetModal caseId={id} onClose={() => setImporting(false)} />}
      {hideOwn ? (
        <div className="no-print rounded-2xl border border-dashed border-line p-4 text-center text-sm text-muted">
          取り込んだ現場シートを使っています（上の「✏ 書き込む・直す」で編集できます）。COATEXの現場シートは隠しています。{" "}
          <Button size="sm" variant="ghost" onClick={() => setShowOwn(true)}>
            COATEXのシートも開いて編集する
          </Button>
        </div>
      ) : (
        <>
      {options.length > 1 && (
        <div className="no-print flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3">
          <span className="text-sm font-semibold">どのプランで作りますか</span>
          <Select
            className="h-10 w-auto min-w-[16rem]"
            value={curKey}
            onChange={(e) => {
              const [eid, pid] = e.target.value.split("|");
              const o = options.find((x) => x.key === e.target.value);
              if (o && confirm(`「${o.p.name}」の内容で、保証・対象外の工程・塗料と缶数を入れ直します（手で書いた欄はそのまま）。よろしいですか？`)) setSiteSheetPlan(sheet.id, eid, pid);
            }}
          >
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </Select>
          {ct && cur.plan && ct.planId !== cur.plan.id && <span className="text-sm text-warn">契約したプランと違うプランです</span>}
        </div>
      )}
      <div className="no-print flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => window.print()}>
          印刷（A3横）
        </Button>
<PdfSaveButton name="現場管理マスターシート" />
        <Button
          onClick={() => {
            if (confirm("契約・見積の最新の内容で、自動で入れた欄を入れ直します（手で書き換えた欄はそのまま）。よろしいですか？")) refillSiteSheet(sheet.id);
          }}
        >
          自動で入れ直す
        </Button>
        <span className="text-xs text-muted">
          <span className="mr-1 inline-block h-3 w-3 rounded-sm bg-sky-100 align-middle" />
          自動で入れた欄（印刷には色は出ません）・最終更新 {jpDateTime(sheet.updatedAt)}
        </span>
      </div>
      <div className="no-print">
        <Callout tone="info">シートのマス（枠の中）をタップすると、そのまま書き込み・書き直しができます（自動入力の欄も直せます）。書いた内容は自動で保存されます。行が足りないときは「＋」で増やせます。全部を埋める必要はなく、現場で手書きする欄は空欄のまま印刷できます。</Callout>
      </div>
      <div className="print-area overflow-x-auto rounded-2xl bg-surface-2 p-2 print:overflow-visible print:bg-white print:p-0">
        <SiteSheetView sheet={sheet} />
      </div>
        </>
      )}
    </div>
  );
}

function ImportedSheets({ sheet, onView, onEdit, onImport }: { sheet: SiteSheet; onView: (f: ImportedFile) => void; onEdit: (blobKey: string) => void; onImport: () => void }) {
  const s = useAppState()!;
  const files = sheet.imported ?? [];
  if (!files.length)
    return (
      <div className="no-print flex justify-end">
        <Button size="sm" onClick={onImport}>
          外部で作った現場シートを取り込む
        </Button>
      </div>
    );
  return (
    <div className="no-print">
      <Card
        title={`取り込んだ現場シート（${files.length}件）`}
        action={
          <Button size="sm" onClick={onImport}>
            ＋ 取り込む
          </Button>
        }
      >
        <ul className="divide-y divide-line">
          {files.map((f) => (
            <li key={f.blobKey} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium">{f.fileName}</span>
              <span className="text-xs text-muted">
                {jpDateTime(f.at)}・{s.users.find((u) => u.id === f.by)?.name ?? ""}
                {f.editedAt && (
                  <span className="ml-1 rounded bg-accent/10 px-1 text-accent">
                    書き込みあり {jpDateTime(f.editedAt)}・{s.users.find((u) => u.id === f.editedBy)?.name ?? ""}
                  </span>
                )}
              </span>
              <Button size="sm" variant="primary" onClick={() => onEdit(f.blobKey)}>
                ✏ 書き込む・直す
              </Button>
              <Button size="sm" onClick={() => onView(viewFile(f))}>
                見る・印刷
              </Button>
              {f.editedBlobKey && (
                <Button size="sm" variant="ghost" onClick={() => onView(f)}>
                  原本
                </Button>
              )}
              <Button size="sm" variant="ghost" className="text-danger" onClick={() => confirm(`「${f.fileName}」を外しますか？`) && removeSiteSheetFile(sheet.id, f.blobKey)}>
                外す
              </Button>
            </li>
          ))}
        </ul>
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={!!sheet.useImported} onChange={(e) => setUseImportedSheet(sheet.id, e.target.checked)} />
          この案件は取り込んだ現場シートを使う（COATEXの自動入力のシートは隠す）
        </label>
      </Card>
    </div>
  );
}

function ImportSheetModal({ caseId, onClose }: { caseId: string; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    if (!file) return setErr("ファイルを選んでください");
    setBusy(true);
    try {
      await importSiteSheetFile(caseId, file);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="外部で作った現場シートを取り込む"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" disabled={busy || !file} onClick={save}>
            {busy ? "取り込み中…" : "取り込む"}
          </Button>
        </>
      }
    >
      <FilePick file={file} onFile={setFile} />
      <p className="mt-2 text-xs text-muted">PDF・写真を取り込めます（何枚でも）。取り込んだシートは案件の中でいつでも見られ、印刷・ダウンロードできます。ファイルは社内だけで見られる場所に保存します。</p>
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
    </Modal>
  );
}

/** 書き込みがあれば、書き込みを焼き込んだPDFを見せる */
function viewFile(f: ImportedSheetFile): ImportedFile {
  return f.editedBlobKey ? { blobKey: f.editedBlobKey, mimeType: "application/pdf", fileName: f.fileName.replace(/\.[^.]+$/, "") + "（書き込み）.pdf" } : f;
}
