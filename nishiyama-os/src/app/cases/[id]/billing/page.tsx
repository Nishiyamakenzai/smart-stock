"use client";
/**
 * 請求書・領収書
 * 契約の支払条件から着手金・完工金の請求書をつくり、入金を記録したら領収書を出す。
 * 追加工事はここで登録すると完工金に上乗せされる。
 * お客様へは自動で送らない（PDF保存・LINE用の文面コピーまで）。
 */
import { PdfSaveButton } from "@/components/docs/PdfSave";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useCaseBundle, useMe } from "@/lib/store/selectors";
import { addAddition, createInvoice, patchContract, deleteInvoice, issueReceipt, patchInvoice, recordInvoicePaid, removeAddition } from "@/lib/store/actions-sales";
import { grandTotal, invoiceFigures, invoicePaidAt, standardPayments } from "@/lib/domain/invoice";
import { paidTotal } from "@/lib/domain/sales";
import type { Contract, Invoice, InvoiceLine } from "@/lib/domain/types";
import { InvoiceDocument, ReceiptDocument } from "@/components/billing/Documents";
import { DocSkipBar, FilePick, ImportedFileView } from "@/components/docs/DocImport";
import { createReceipt, deleteReceipt, importInvoiceFile, importReceiptFile } from "@/lib/store/actions-docs";
import type { Receipt } from "@/lib/domain/types";
import { Badge, Button, Callout, Card, Empty, Field, Input, LinkButton, Modal, NumberInput, Select, Textarea, cx } from "@/components/ui";
import { jpDate, todayIso } from "@/lib/util/id";

const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");
type View = { type: "invoice" | "receipt" | "invfile" | "rc" | "rcfile"; id: string } | null;

export default function BillingPage() {
  const { id } = useParams<{ id: string }>();
  const s = useAppState()!;
  const b = useCaseBundle(id)!;
  const { me } = useMe();
  const ct = s.contracts.filter((c) => c.caseId === id && c.status !== "取消").sort((a, z) => z.createdAt.localeCompare(a.createdAt))[0];
  const [view, setView] = useState<View>(null);
  const [electronic, setElectronic] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [modal, setModal] = useState<null | "importInvoice" | "receipt" | "importReceipt">(null);

  if (!ct)
    return (
      <Empty icon="¥" title="契約がまだありません">
        契約を作ると、ここで着手金・完工金の請求書と領収書を作れます。
        <div className="mt-3">
          <LinkButton href={`/cases/${id}/contract`}>契約をつくる</LinkButton>
        </div>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <DocSkipBar caseId={id} kind="invoice" />
          <DocSkipBar caseId={id} kind="receipt" />
        </div>
      </Empty>
    );

  const who = { customerName: b.customer.name, postalCode: b.customer.postalCode, address: b.customer.address, siteAddress: b.property.address || b.customer.address || "" };
  const workName = ct.planName ? `${b.case.title.replace(/\s*様邸\s*/, " 様邸 ").trim()}（${ct.planName}）` : b.case.title;
  const invoices = ct.invoices ?? [];
  const deposit = ct.payments.length > 1 ? ct.payments[0] : undefined;
  const hasDepositInv = !!deposit && invoices.some((i) => i.paymentIds.includes(deposit.id));
  const final = ct.payments[ct.payments.length - 1];
  const hasFinalInv = !!final && invoices.some((i) => i.paymentIds.includes(final.id));
  const total = grandTotal(ct);
  const paid = paidTotal(ct);
  const closed = ct.status === "締結済";
  const run = (fn: () => void) => {
    setErr("");
    try {
      fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  if (view?.type === "invfile") {
    const inv = invoices.find((i) => i.id === view.id);
    if (inv?.imported) return <ImportedFileView file={inv.imported} title={`${inv.kind}の請求書 No.${inv.number}`} onBack={() => setView(null)} />;
  }
  if (view?.type === "rc" || view?.type === "rcfile") {
    const r = (ct.receipts ?? []).find((x) => x.id === view.id);
    if (r?.imported) return <ImportedFileView file={r.imported} title={`領収書 No.${r.number}`} onBack={() => setView(null)} />;
    if (r)
      return (
        <div>
          <div className="no-print mb-4 flex flex-wrap items-center gap-2">
            <Button onClick={() => setView(null)}>← 戻る</Button>
            <Button variant="primary" onClick={() => window.print()}>
              印刷
            </Button>
            <PdfSaveButton name="請求書・領収書" />
            <div className="flex overflow-hidden rounded-xl border border-line text-sm">
              <button className={cx("h-10 px-3", electronic ? "bg-brand text-white" : "bg-surface")} onClick={() => setElectronic(true)}>
                電子領収書（LINE・メール）
              </button>
              <button className={cx("h-10 px-3", !electronic ? "bg-brand text-white" : "bg-surface")} onClick={() => setElectronic(false)}>
                紙で渡す
              </button>
            </div>
            <CopyText text={`${b.customer.name}様\nこのたびはお支払いいただき、誠にありがとうございました。${s.company.brandName}${me?.name ? `の${me.name}` : ""}です。\n${r.proviso.replace(/として$/, "")}（${yen(r.amount)}円）の領収書をお送りいたします。\n今後ともどうぞよろしくお願いいたします。`} />
          </div>
          {!electronic && r.amount >= 55_000 && (
            <div className="no-print mb-3">
              <Callout tone="warn">紙でお渡しする領収書は、税抜5万円以上だと収入印紙が必要です（印紙の欄を出しています）。LINE・メールでPDFを送るだけなら印紙は不要です。</Callout>
            </div>
          )}
          <ReceiptDocument receipt={r} company={s.company} who={who} taxRate={s.settings.taxRate} electronic={electronic} />
        </div>
      );
  }
  if (view) {
    const inv = invoices.find((i) => i.id === view.id);
    if (inv)
      return (
        <div>
          <div className="no-print mb-4 flex flex-wrap items-center gap-2">
            <Button onClick={() => setView(null)}>← 戻る</Button>
            <Button variant="primary" onClick={() => window.print()}>
              印刷
            </Button>
            <PdfSaveButton name="請求書・領収書" />
            {view.type === "receipt" && (
              <div className="flex overflow-hidden rounded-xl border border-line text-sm">
                <button className={cx("h-10 px-3", electronic ? "bg-brand text-white" : "bg-surface")} onClick={() => setElectronic(true)}>
                  電子領収書（LINE・メール）
                </button>
                <button className={cx("h-10 px-3", !electronic ? "bg-brand text-white" : "bg-surface")} onClick={() => setElectronic(false)}>
                  紙で渡す
                </button>
              </div>
            )}
            <CopyText text={view.type === "invoice" ? lineInvoiceText(inv, ct, b.customer.name, s.company, me?.name) : lineReceiptText(inv, b.customer.name, s.company, me?.name)} />
          </div>
          {view.type === "receipt" && !electronic && (inv.receipt?.amount ?? 0) >= 55_000 && (
            <div className="no-print mb-3">
              <Callout tone="warn">紙でお渡しする領収書は、税抜5万円以上だと収入印紙が必要です（印紙の欄を出しています）。LINE・メールでPDFを送るだけなら印紙は不要です。</Callout>
            </div>
          )}
          {view.type === "invoice" ? (
            <InvoiceDocument inv={inv} contract={ct} company={s.company} who={who} workName={workName} taxRate={s.settings.taxRate} />
          ) : inv.receipt ? (
            <ReceiptDocument inv={inv} company={s.company} who={who} taxRate={s.settings.taxRate} electronic={electronic} />
          ) : null}
        </div>
      );
  }

  const std = standardPayments(total, ct.contractDate, ct.startDate, ct.endDate);
  const stdDiffers = !paid && !invoices.length && (std.length !== ct.payments.length || std.some((p, i) => p.amount !== ct.payments[i]?.amount));

  return (
    <div className="mb-24 grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {!s.company.bankName && (
          <Callout tone="warn" title="振込先が未設定です">
            設定 → 会社情報 で銀行名・支店・口座番号を入れると、請求書に振込先が載ります。
          </Callout>
        )}
        {!closed && <Callout tone="info">契約が「{ct.status}」です。請求書の下書きは作れますが、入金の記録は締結後にできます。</Callout>}
        {err && <Callout tone="danger">{err}</Callout>}
        <Card title="請求書">
          <div className="mb-3 flex flex-wrap gap-2">
            {deposit && !hasDepositInv && (
              <Button variant="primary" onClick={() => run(() => createInvoice(ct.id, "着手金"))}>
                ＋ 着手金の請求書をつくる（¥{yen(deposit.amount)}）
              </Button>
            )}
            {final && !hasFinalInv && (
              <Button variant={deposit && !hasDepositInv ? "secondary" : "primary"} onClick={() => run(() => createInvoice(ct.id, "完工金"))}>
                ＋ 完工金の請求書をつくる（¥{yen(final.amount)}）
              </Button>
            )}
            <Button variant="ghost" onClick={() => run(() => createInvoice(ct.id, "その他"))}>
              ＋ その他の請求書
            </Button>
            <Button variant="ghost" onClick={() => setModal("importInvoice")}>
              📄 外部の請求書を取り込む
            </Button>
            {!b.case.docSkip?.invoice && <DocSkipBar caseId={id} kind="invoice" />}
          </div>
          {b.case.docSkip?.invoice && (
            <div className="mb-3">
              <DocSkipBar caseId={id} kind="invoice" />
            </div>
          )}
          {!invoices.length && <p className="text-sm text-muted">まだ請求書はありません。上のボタンで下書きを作り、内容を確認してから印刷・PDFにしてください。</p>}
          <ul className="space-y-3">
            {invoices.map((inv) => (
              <InvoiceRow key={inv.id} inv={inv} ct={ct} closed={closed} onView={(type) => setView({ type: type === "invoice" && inv.imported ? "invfile" : type, id: inv.id })} onEdit={() => setEditing(inv.id)} run={run} />
            ))}
          </ul>
        </Card>
        <Card title="領収書">
          <div className="mb-3 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setModal("receipt")}>
              ＋ 領収書をつくる
            </Button>
            <Button variant="ghost" onClick={() => setModal("importReceipt")}>
              📄 外部の領収書を取り込む
            </Button>
            {!b.case.docSkip?.receipt && <DocSkipBar caseId={id} kind="receipt" />}
          </div>
          {b.case.docSkip?.receipt && (
            <div className="mb-3">
              <DocSkipBar caseId={id} kind="receipt" />
            </div>
          )}
          <p className="mb-2 text-xs text-muted">請求書から出す領収書は、上の請求書で「入金を記録」→「領収書を発行」。現金でいただいた・請求書なしで入金があったときは「領収書をつくる」で金額と但し書きを入れて作れます。</p>
          <ul className="space-y-2">
            {invoices
              .filter((i) => i.receipt)
              .map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-2 text-sm">
                  <Badge tone="ok">請求書から</Badge>
                  <span className="text-xs text-muted">No.{i.receipt!.number}</span>
                  <span>{i.receipt!.proviso}</span>
                  <span className="num ml-auto font-semibold">¥{yen(i.receipt!.amount)}</span>
                  <Button size="sm" onClick={() => setView({ type: "receipt", id: i.id })}>
                    表示・PDF
                  </Button>
                </li>
              ))}
            {(ct.receipts ?? []).map((r) => (
              <ReceiptRow key={r.id} r={r} ct={ct} onView={() => setView({ type: r.imported ? "rcfile" : "rc", id: r.id })} run={run} />
            ))}
          </ul>
          {!invoices.some((i) => i.receipt) && !(ct.receipts ?? []).length && <p className="text-sm text-muted">まだ領収書はありません。</p>}
        </Card>
        <Additions ct={ct} taxRate={s.settings.taxRate} run={run} />
      </div>
      <div className="space-y-4">
        <Card title="入金の状況">
          <div className="mb-1 flex justify-between text-sm">
            <span>入金済み</span>
            <span className="num font-semibold">
              ¥{yen(paid)} / ¥{yen(total)}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-ok" style={{ width: `${total ? (paid / total) * 100 : 0}%` }} />
          </div>
          <ul className="mt-3 space-y-1 text-sm">
            {ct.payments.map((p) => {
              const late = !p.paidAt && p.dueDate && p.dueDate < todayIso();
              return (
                <li key={p.id} className={cx("flex justify-between rounded-lg px-2 py-1", p.paidAt ? "bg-ok/10 text-ok" : late ? "bg-danger/10 text-danger" : "bg-surface-2")}>
                  <span>
                    {p.label}
                    <span className="ml-1 text-xs">{p.paidAt ? `✓ ${jpDate(p.paidAt)}入金` : p.dueDate ? `期日 ${jpDate(p.dueDate)}${late ? "（超過）" : ""}` : ""}</span>
                  </span>
                  <span className="num">¥{yen(p.amount)}</span>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 text-xs text-muted">
            着手金ルール：税込50万円以上で着工が契約日から1か月以上先なら30%（1万円単位で切り上げ）、契約日から1か月以内。完工金は工事完了から10日以内。期日や金額は契約画面・請求書の「内容を直す」で変えられます。
          </div>
          {stdDiffers && (
            <div className="mt-3 rounded-xl bg-info/10 p-2 text-sm text-info">
              標準ルールだと {std.map((p) => `${p.label} ¥${yen(p.amount)}`).join(" ＋ ")} です。
              <LinkButton size="sm" href={`/cases/${id}/contract`} className="mt-1">
                契約画面の「支払条件」で変える
              </LinkButton>
            </div>
          )}
        </Card>
      </div>
      {editing && <EditInvoice ct={ct} inv={invoices.find((i) => i.id === editing)!} onClose={() => setEditing(null)} />}
      {modal === "importInvoice" && <ImportInvoiceModal ct={ct} onClose={() => setModal(null)} />}
      {(modal === "receipt" || modal === "importReceipt") && <ReceiptModal ct={ct} importing={modal === "importReceipt"} onClose={() => setModal(null)} />}
    </div>
  );
}

function InvoiceRow({ inv, ct, closed, onView, onEdit, run }: { inv: Invoice; ct: Contract; closed: boolean; onView: (t: "invoice" | "receipt") => void; onEdit: () => void; run: (fn: () => void) => void }) {
  const [paidAt, setPaidAt] = useState(todayIso());
  const f = invoiceFigures(ct, inv);
  const paid = invoicePaidAt(ct, inv);
  const late = !paid && inv.dueDate < todayIso();
  return (
    <li className={cx("rounded-2xl border p-3", paid ? "border-ok/40 bg-ok/5" : late ? "border-danger/40 bg-danger/5" : "border-line")}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={inv.kind === "着手金" ? "info" : inv.kind === "完工金" ? "brand" : "neutral"}>{inv.kind}</Badge>
        <span className="text-xs text-muted">No.{inv.number}</span>
        {inv.imported && <Badge tone="info">取り込み</Badge>}
        {paid ? <Badge tone="ok">入金済 {jpDate(paid)}</Badge> : late ? <Badge tone="danger">期日超過</Badge> : <Badge tone="warn">入金待ち</Badge>}
        {inv.receipt && <Badge tone="ok">領収書発行済</Badge>}
        <span className="num ml-auto text-lg font-bold">¥{yen(f.thisTotal)}</span>
      </div>
      <div className="mt-1 text-sm text-muted">
        請求日 {jpDate(inv.issueDate)} ・ お支払期限 {jpDate(inv.dueDate)}
        {inv.lines.length > 1 && ` ・ ${inv.lines.map((l) => l.label).join("／")}`}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={() => onView("invoice")}>
          {inv.imported ? "取り込んだ請求書を見る" : "請求書を表示・PDF"}
        </Button>
        {!paid && (
          <Button size="sm" onClick={onEdit}>
            内容を直す
          </Button>
        )}
        {!paid && closed && inv.paymentIds.length > 0 && (
          <span className="flex items-center gap-1">
            <Input type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className="h-9 w-36" />
            <Button size="sm" onClick={() => run(() => recordInvoicePaid(ct.id, inv.id, paidAt))}>
              入金を記録
            </Button>
          </span>
        )}
        {paid && !inv.receipt && (
          <Button size="sm" variant="primary" onClick={() => run(() => issueReceipt(ct.id, inv.id))}>
            領収書を発行
          </Button>
        )}
        {inv.receipt && (
          <Button size="sm" variant="primary" onClick={() => onView("receipt")}>
            領収書を表示・PDF
          </Button>
        )}
        {paid && (
          <button className="text-xs text-muted underline" onClick={() => confirm("入金の記録を取り消しますか？（領収書も取り消されます）") && run(() => recordInvoicePaid(ct.id, inv.id, undefined))}>
            入金を取消
          </button>
        )}
        {!paid && (
          <button className="ml-auto text-xs text-danger underline" onClick={() => confirm("この請求書を削除しますか？") && run(() => deleteInvoice(ct.id, inv.id))}>
            削除
          </button>
        )}
      </div>
      {!inv.paymentIds.length && <p className="mt-1 text-xs text-warn">この請求書は支払条件と結びついていないので、入金は契約画面で記録してください。</p>}
    </li>
  );
}

function EditInvoice({ ct, inv, onClose }: { ct: Contract; inv: Invoice; onClose: () => void }) {
  const [d, setD] = useState<Invoice>(() => JSON.parse(JSON.stringify(inv)));
  const setLine = (i: number, p: Partial<InvoiceLine>) => setD({ ...d, lines: d.lines.map((l, k) => (k === i ? { ...l, ...p } : l)) });
  const save = () => {
    patchInvoice(ct.id, inv.id, (x) => Object.assign(x, d), `請求書を修正 ${d.number}`);
    // 請求額を変えたら支払条件の金額もそろえる（1つの支払条件に結びつく請求書だけ）
    const sum = d.lines.reduce((n, l) => n + (l.amount || 0), 0);
    if (d.paymentIds.length === 1) {
      const pid = d.paymentIds[0];
      const p = ct.payments.find((x) => x.id === pid);
      if (p && p.amount !== sum && confirm(`支払条件「${p.label}」の金額も ¥${yen(p.amount)} → ¥${yen(sum)} に直しますか？\n（差額は最後の支払に足し引きします）`)) {
        patchContract(
          ct.id,
          (c) => {
            const me = c.payments.find((x) => x.id === pid)!;
            const diff = sum - me.amount;
            me.amount = sum;
            me.dueDate = d.dueDate;
            const last = c.payments[c.payments.length - 1];
            if (last && last.id !== pid && !last.paidAt) last.amount -= diff;
          },
          "請求額に合わせて支払条件を修正",
        );
      }
    }
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`請求書を直す（${inv.kind}）`}
      wide
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button variant="primary" onClick={save}>
            保存
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="請求書No.">
          <Input value={d.number} onChange={(e) => setD({ ...d, number: e.target.value })} />
        </Field>
        <Field label="請求日">
          <Input type="date" value={d.issueDate} onChange={(e) => setD({ ...d, issueDate: e.target.value })} />
        </Field>
        <Field label="お支払期限">
          <Input type="date" value={d.dueDate} onChange={(e) => setD({ ...d, dueDate: e.target.value })} />
        </Field>
      </div>
      <Field label="工事内容（空なら契約のプラン名）" className="mt-3">
        <Input value={d.workContent ?? ""} onChange={(e) => setD({ ...d, workContent: e.target.value || undefined })} />
      </Field>
      <div className="mt-3 text-sm font-semibold">今回請求金額（税込）</div>
      <ul className="mt-1 space-y-2">
        {d.lines.map((l, i) => (
          <li key={i} className="flex gap-2">
            <Input value={l.label} onChange={(e) => setLine(i, { label: e.target.value })} className="min-w-0 flex-1" />
            <NumberInput value={l.amount} onChange={(v) => setLine(i, { amount: v ?? 0 })} className="w-36" />
            <Button variant="ghost" onClick={() => setD({ ...d, lines: d.lines.filter((_, k) => k !== i) })}>
              ×
            </Button>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="ghost" className="mt-2" onClick={() => setD({ ...d, lines: [...d.lines, { label: "", amount: 0 }] })}>
        ＋ 行を足す
      </Button>
      <Field label="備考（請求書の下に載ります）" className="mt-3">
        <Textarea rows={2} value={d.note ?? ""} onChange={(e) => setD({ ...d, note: e.target.value || undefined })} />
      </Field>
    </Modal>
  );
}

function Additions({ ct, taxRate, run }: { ct: Contract; taxRate: number; run: (fn: () => void) => void }) {
  const [name, setName] = useState("");
  const [amt, setAmt] = useState<number | null>(null);
  const [date, setDate] = useState(todayIso());
  const adds = ct.additions ?? [];
  const finalInvoiced = (ct.invoices ?? []).some((i) => i.kind === "完工金");
  return (
    <Card title="追加工事（契約後に増えた工事）">
      <p className="mb-2 text-sm text-muted">ここに入れると完工金に上乗せされ、請求書の「ご契約金額」に内訳が出ます。</p>
      {adds.length > 0 && (
        <ul className="mb-3 divide-y divide-line text-sm">
          {adds.map((a) => (
            <li key={a.id} className="flex items-center gap-2 py-2">
              <span className="flex-1">
                {a.name}
                <span className="ml-2 text-xs text-muted">{jpDate(a.date)}</span>
              </span>
              <span className="num">
                税抜¥{yen(a.subtotal)} → 税込<b>¥{yen(a.total)}</b>
              </span>
              <button className="text-xs text-danger underline" onClick={() => confirm(`「${a.name}」を消しますか？`) && run(() => removeAddition(ct.id, a.id))}>
                削除
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2 sm:grid-cols-[1fr_10rem_10rem_auto]">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例 ベランダ防水" />
        <NumberInput value={amt} onChange={setAmt} placeholder="税抜金額" />
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Button
          disabled={!name.trim() || !amt}
          onClick={() =>
            run(() => {
              addAddition(ct.id, name.trim(), amt!, date);
              setName("");
              setAmt(null);
            })
          }
        >
          追加
        </Button>
      </div>
      {amt ? <p className="mt-1 text-xs text-muted">税込 ¥{yen(amt + Math.floor(amt * taxRate))}</p> : null}
      {finalInvoiced && <p className="mt-2 text-xs text-warn">完工金の請求書はもう作ってあります。追加工事を足したら、その請求書を削除して作り直すか「内容を直す」で行を足してください。</p>}
    </Card>
  );
}

function CopyText({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="ghost"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? "コピーしました" : "LINE用の文面をコピー"}
    </Button>
  );
}

type Co = { brandName: string; bankName?: string; bankBranch?: string; bankAccountType?: string; bankAccountNumber?: string; bankAccountHolder?: string; companyName: string };
function lineInvoiceText(inv: Invoice, ct: Contract, customer: string, co: Co, staff?: string) {
  const f = invoiceFigures(ct, inv);
  const bank = co.bankName ? `\nお振込先：${co.bankName} ${co.bankBranch ?? ""} ${co.bankAccountType || "普通"} ${co.bankAccountNumber ?? ""}\n口座名義：${co.bankAccountHolder || co.companyName}` : "";
  return `${customer}様\nいつもお世話になっております。${co.brandName}${staff ? `の${staff}` : ""}です。\n${inv.kind === "その他" ? "" : inv.kind + "の"}ご請求書をお送りいたします。\n\nご請求額：${yen(f.thisTotal)}円（税込）\nお支払期限：${jpDate(inv.dueDate)}${bank}\n\n※振込手数料はお客様にてご負担をお願いいたします。\nご確認のほど、よろしくお願いいたします。`;
}
function lineReceiptText(inv: Invoice, customer: string, co: Co, staff?: string) {
  return `${customer}様\nこのたびはお振込みいただき、誠にありがとうございました。${co.brandName}${staff ? `の${staff}` : ""}です。\n${inv.kind}（${yen(inv.receipt?.amount ?? 0)}円）の領収書をお送りいたします。\n今後ともどうぞよろしくお願いいたします。`;
}

function ReceiptRow({ r, ct, onView, run }: { r: Receipt; ct: Contract; onView: () => void; run: (fn: () => void) => void }) {
  const p = r.paymentId ? ct.payments.find((x) => x.id === r.paymentId) : undefined;
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-2 text-sm">
      <Badge tone={r.imported ? "info" : "brand"}>{r.imported ? "取り込み" : "単独で作成"}</Badge>
      <span className="text-xs text-muted">No.{r.number}</span>
      <span>
        {r.proviso}
        <span className="ml-1 text-xs text-muted">
          {jpDate(r.paidAt)}受領{r.method ? `・${r.method}` : ""}
          {p ? `・${p.label}` : ""}
        </span>
      </span>
      <span className="num ml-auto font-semibold">¥{yen(r.amount)}</span>
      <Button size="sm" onClick={onView}>
        {r.imported ? "見る" : "表示・PDF"}
      </Button>
      <button className="text-xs text-danger underline" onClick={() => confirm("この領収書を削除しますか？（記録した入金はそのままです）") && run(() => deleteReceipt(ct.id, r.id))}>
        削除
      </button>
    </li>
  );
}

/** 外部で作った請求書を取り込む */
function ImportInvoiceModal({ ct, onClose }: { ct: Contract; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const deposit = ct.payments.length > 1 ? ct.payments[0] : undefined;
  const final = ct.payments[ct.payments.length - 1];
  const [kind, setKind] = useState<Invoice["kind"]>(deposit && !deposit.paidAt ? "着手金" : "完工金");
  const pay = kind === "着手金" ? deposit : kind === "完工金" ? final : undefined;
  const [amount, setAmount] = useState<number | null>(pay?.amount ?? null);
  const [number, setNumber] = useState("");
  const [issueDate, setIssueDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState(pay?.dueDate ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    if (!file) return setErr("ファイルを選んでください");
    if (!amount) return setErr("請求金額（税込）を入れてください");
    setBusy(true);
    try {
      await importInvoiceFile(ct.id, file, { kind, number, issueDate, dueDate: dueDate || undefined, amount });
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
      title="外部の請求書を取り込む"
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
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <FilePick file={file} onFile={setFile} />
        </div>
        <Field label="種類">
          <div className="flex gap-1">
            {(["着手金", "完工金", "その他"] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={cx("h-10 flex-1 rounded-xl border text-sm", kind === k ? "border-brand bg-brand text-white" : "border-line")}
                onClick={() => {
                  setKind(k);
                  const p = k === "着手金" ? deposit : k === "完工金" ? final : undefined;
                  if (p) {
                    setAmount(p.amount);
                    setDueDate(p.dueDate ?? "");
                  }
                }}
              >
                {k}
              </button>
            ))}
          </div>
        </Field>
        <Field label="請求金額（税込）">
          <NumberInput value={amount} onChange={setAmount} min={0} />
        </Field>
        <Field label="請求書No.（任意）">
          <Input value={number} onChange={(e) => setNumber(e.target.value)} />
        </Field>
        <Field label="請求日">
          <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </Field>
        <Field label="お支払期限">
          <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
      </div>
      <p className="mt-2 text-xs text-muted">
        {pay ? `支払条件「${pay.label}」に結びつけるので、この請求書で入金を記録できます。` : "「その他」は支払条件に結びつけません（入金は契約画面で記録）。"} ANDONの「{kind === "その他" ? "—" : `${kind}請求書`}」も完了になります。
      </p>
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
    </Modal>
  );
}

/** 請求書とは別に領収書をつくる（または外部の領収書を取り込む） */
function ReceiptModal({ ct, importing, onClose }: { ct: Contract; importing: boolean; onClose: () => void }) {
  const open = ct.payments.filter((p) => !p.paidAt);
  const [paymentId, setPaymentId] = useState(open[0]?.id ?? "");
  const pay = ct.payments.find((p) => p.id === paymentId);
  const [amount, setAmount] = useState<number | null>(pay?.amount ?? null);
  const [paidAt, setPaidAt] = useState(todayIso());
  const [issueDate, setIssueDate] = useState(todayIso());
  const [method, setMethod] = useState("現金");
  const [proviso, setProviso] = useState(pay ? `${ct.planName ? `${ct.planName} ` : ""}${pay.label}として` : "工事代金として");
  const [number, setNumber] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const pick = (pid: string) => {
    setPaymentId(pid);
    const p = ct.payments.find((x) => x.id === pid);
    if (p) {
      setAmount(p.paidAmount ?? p.amount);
      setProviso(`${ct.planName ? `${ct.planName} ` : ""}${p.label}として`);
      if (p.paidAt) setPaidAt(p.paidAt);
    }
  };
  const save = async () => {
    setErr("");
    if (!amount) return setErr("金額（税込）を入れてください");
    if (importing && !file) return setErr("ファイルを選んでください");
    setBusy(true);
    try {
      const v = { paidAt, amount, proviso, method, paymentId: paymentId || undefined, issueDate, number };
      if (importing && file) await importReceiptFile(ct.id, file, v);
      else createReceipt(ct.id, v);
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
      title={importing ? "外部の領収書を取り込む" : "領収書をつくる"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" disabled={busy} onClick={save}>
            {busy ? "保存中…" : importing ? "取り込む" : "つくる"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {importing && (
          <div className="sm:col-span-2">
            <FilePick file={file} onFile={setFile} />
          </div>
        )}
        <Field label="どの支払いの領収書？">
          <Select value={paymentId} onChange={(e) => pick(e.target.value)}>
            <option value="">（支払条件と結びつけない）</option>
            {ct.payments.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ¥{yen(p.amount)}
                {p.paidAt ? `（${jpDate(p.paidAt)}入金済）` : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="金額（税込）">
          <NumberInput value={amount} onChange={setAmount} min={0} />
        </Field>
        <Field label="受け取った日">
          <Input type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
        </Field>
        <Field label="お支払方法">
          <Select value={method} onChange={(e) => setMethod(e.target.value)}>
            {["現金", "銀行振込", "クレジットカード", "その他"].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Select>
        </Field>
        <Field label="但し書き" className="sm:col-span-2">
          <Input value={proviso} onChange={(e) => setProviso(e.target.value)} />
        </Field>
        <Field label="発行日">
          <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </Field>
        <Field label="領収書No.（空なら自動）">
          <Input value={number} onChange={(e) => setNumber(e.target.value)} />
        </Field>
      </div>
      {pay && !pay.paidAt && <p className="mt-2 text-xs text-info">「{pay.label}」はまだ入金の記録がないので、この日付で入金済みにします。</p>}
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
    </Modal>
  );
}
