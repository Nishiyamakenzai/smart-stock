"use client";
import { readDocumentFile } from "@/lib/client/read-document";
/**
 * 外部の見積書を取り込む（ペイントブレイン等で作ったPDF）
 * PDFを選ぶ → 読み取り結果を確認・修正 → 見積として登録 → そのまま契約 → 外注発注・現場シートへ
 */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAppState } from "@/lib/store/state";
import { useMe, visibleCases } from "@/lib/store/selectors";
import { importEstimate, quickContract } from "@/lib/store/actions-orders";
import { markAsAddition } from "@/lib/store/actions-additions";
import { additionFigures } from "@/lib/domain/additions";
import { saveToCaseFolder } from "@/lib/store/onedrive";
import { logAiUsage } from "@/lib/store/actions";
import { UNREADABLE, importedSum, type ImportedDoc } from "@/lib/domain/doc-import";
import { DEFAULT_PAYMENT_PATTERNS } from "@/lib/domain/sales";
import { yen } from "@/lib/domain/estimate-calc";
import { WORK_CATEGORIES, type WorkCategory } from "@/lib/domain/types";
import { Badge, Button, Callout, Card, Field, Input, LinkButton, NumberInput, PageHeader, Select, cx } from "@/components/ui";
import { addDays, todayIso } from "@/lib/util/id";

export default function ImportPage() {
  return (
    <Suspense>
      <ImportInner />
    </Suspense>
  );
}

type Done = { caseId: string; estimateId: string; planId: string };

function ImportInner() {
  const params = useSearchParams();
  const fixedCase = params.get("caseId") ?? undefined;
  // 契約後の追加見積として取り込む（案件の「＋追加見積」から来たとき）
  const asAddition = params.get("addition") === "1" && !!fixedCase;
  const s = useAppState()!;
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [docs, setDocs] = useState<ImportedDoc[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const doc = sel !== null ? (docs[sel] ?? null) : null;
  // お客様名・工事名・住所の修正は、全部のプランにそろえる
  const setDoc = (d: ImportedDoc) =>
    setDocs((ds) => ds.map((x, i) => (i === sel ? d : { ...x, customerName: d.customerName, title: d.title, siteAddress: d.siteAddress })));
  const [mode, setMode] = useState<"claude" | "rule">("rule");
  const [target, setTarget] = useState<string>(fixedCase ?? "new");
  const [done, setDone] = useState<Done | null>(null);
  const cases = visibleCases(s);
  const fixed = fixedCase ? s.cases.find((c) => c.id === fixedCase) : undefined;

  const read = async (f: File) => {
    setFile(f);
    setErr(null);
    setDocs([]);
    setSel(null);
    setBusy(true);
    try {
      const j = await readDocumentFile(f);
      if (j.usage) logAiUsage({ feature: "estimate-import", mode: "claude", ...j.usage });
      setMode(j.mode);
      setDocs(j.docs);
      setSel(j.docs.length > 1 ? null : 0);
      if (!fixedCase) {
        // 同じお名前のお客様がいれば候補にする
        const name = j.doc.customerName.replace(/[\s〓]/g, "");
        const hit = name.length >= 2 ? cases.find((c) => s.customers.find((cu) => cu.id === c.customerId)?.name.replace(/\s/g, "").includes(name.slice(-2))) : undefined;
        setTarget(hit ? hit.id : "new");
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (done) return asAddition ? <AfterAddition done={done} file={file} /> : <AfterImport done={done} doc={doc!} />;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader
        title={asAddition ? "追加見積を取り込む" : "外部の見積書を取り込む"}
        subtitle={asAddition ? "追加工事の見積書PDFから明細・金額を読み取り、この案件の追加見積として登録します（承認済みにすると契約金額に加算）" : "ペイントブレイン等で作った見積書のPDFから、明細・金額・お客様情報を読み取って見積として登録します"} back={fixed ? { href: `/cases/${fixed.id}/estimates`, label: "案件に戻る" } : undefined} />
      <Card>
        <label className={cx("flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line p-8 text-center hover:bg-surface-2", busy && "opacity-60")}>
          <span className="text-3xl">⇪</span>
          <span className="font-semibold">{file ? file.name : "見積書のPDFを選ぶ"}</span>
          <span className="text-xs text-muted">PDFは設定なしで読み取れます。写真・スキャンしたPDFはAIの設定が必要です。</span>
          <input type="file" accept="application/pdf,image/*" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
        </label>
        {busy && <p className="mt-3 text-center text-sm text-muted">読み取り中…</p>}
        {err && (
          <div className="mt-3">
            <Callout tone="danger">{err}</Callout>
          </div>
        )}
      </Card>
      {docs.length > 1 && <PlanChooser docs={docs} sel={sel} onSelect={setSel} taxRate={s.settings.taxRate} />}
      {doc && file && <Review key={sel ?? 0} doc={doc} allPlans={docs} setDoc={setDoc} mode={mode} file={file} target={target} setTarget={setTarget} fixed={fixed} cases={cases} onDone={(d) => {
            if (asAddition) markAsAddition(d.estimateId);
            setDone(d);
          }} />}
    </div>
  );
}

/** 1つの見積書に複数のプランがあるとき、進めるプランを選ぶ */
function PlanChooser({ docs, sel, onSelect, taxRate }: { docs: ImportedDoc[]; sel: number | null; onSelect: (i: number) => void; taxRate: number }) {
  const totalOf = (d: ImportedDoc) => {
    if (d.total !== null) return d.total;
    const sub = importedSum(d) - (d.discount ?? 0);
    return sub + Math.floor(sub * taxRate);
  };
  return (
    <Card title={`この見積書には ${docs.length} つのプランがあります。どのプランで進めますか？`}>
      <p className="mb-3 text-sm text-muted">選んだプランで契約・外注発注書・現場管理シートをつくります。ほかのプランも見積の中に残るので、あとから変えられます。</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {docs.map((d, i) => (
          <button
            key={i}
            onClick={() => onSelect(i)}
            className={cx("rounded-2xl border-2 p-4 text-left transition", sel === i ? "border-accent bg-accent/5 ring-2 ring-accent/20" : "border-line hover:bg-surface-2")}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">{d.planName || `プラン${i + 1}`}</span>
              {sel === i && <Badge tone="ok">このプランで進める</Badge>}
            </div>
            <div className="num mt-1 text-xl font-bold">¥{yen(totalOf(d))}</div>
            <div className="text-xs text-muted">
              税込 ・ {d.lines.length}行{d.warranty.length ? ` ・ 保証 ${d.warranty.map((w) => `${w.label.replace(/工事$/, "")}${w.years}年`).join("/")}` : ""}
            </div>
            <div className="mt-1 line-clamp-2 text-xs text-muted">
              {d.lines
                .filter((l) => l.unit === "缶")
                .map((l) => l.name)
                .join("、")}
            </div>
          </button>
        ))}
      </div>
      {sel === null && <p className="mt-3 text-center text-sm font-semibold text-warn">プランを1つ選ぶと、中身の確認に進みます</p>}
    </Card>
  );
}

function Review({
  doc,
  allPlans,
  setDoc,
  mode,
  file,
  target,
  setTarget,
  fixed,
  cases,
  onDone,
}: {
  doc: ImportedDoc;
  allPlans: ImportedDoc[];
  setDoc: (d: ImportedDoc) => void;
  mode: "claude" | "rule";
  file: File;
  target: string;
  setTarget: (t: string) => void;
  fixed?: { id: string; title: string };
  cases: { id: string; title: string; customerId: string }[];
  onDone: (d: Done) => void;
}) {
  const s = useAppState()!;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (fn: (d: ImportedDoc) => void) => {
    const d = structuredClone(doc);
    fn(d);
    for (const l of d.lines) {
      l.amount = l.qty !== null && l.unitPrice !== null ? Math.floor(l.qty * l.unitPrice + 1e-9) : l.amount;
      l.ok = true;
    }
    setDoc(d);
  };
  const sum = importedSum(doc);
  const subtotalCalc = sum - (doc.discount ?? 0);
  const totalCalc = subtotalCalc + Math.floor(subtotalCalc * s.settings.taxRate);
  const matches = doc.total !== null ? doc.total === totalCalc : null;
  // 既存の案件に取り込むときはお名前を使わないので止めない
  const badName = target === "new" && doc.customerName.includes(UNREADABLE);

  if (doc.kind === "order") {
    return (
      <Callout tone="warn" title="これは発注書のようです">
        協力業者の発注書は「協力業者」の画面で読み込むと、その業者の単価表として登録できます。{" "}
        <Link href="/vendors" className="text-accent underline">
          協力業者へ →
        </Link>
      </Callout>
    );
  }

  return (
    <>
      <Card title={<span className="flex items-center gap-2">読み取り結果{mode === "claude" ? <Badge tone="ai">AIで読み取り</Badge> : <Badge tone="ok">PDFの文字をそのまま読み取り</Badge>}</span>}>
        {doc.warnings.map((w, i) => (
          <div key={i} className="mb-2">
            <Callout tone="warn">{w}</Callout>
          </div>
        ))}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="お客様名" hint={badName ? <span className="text-danger">読めない文字（{UNREADABLE}）を正しい字に直してください（例：「𠮷」「髙」「﨑」などの字）</span> : undefined}>
            <Input value={doc.customerName} onChange={(e) => set((d) => {
                  // 読めなかった名前を直したら、工事名の中の同じ名前もそろえる
                  const before = d.customerName.replace(/[\s　]+/g, "");
                  const after = e.target.value.replace(/[\s　]+/g, "");
                  if (before && after && d.title.includes(before)) d.title = d.title.split(before).join(after);
                  else if (d.customerName && d.title.includes(d.customerName)) d.title = d.title.split(d.customerName).join(e.target.value);
                  d.customerName = e.target.value;
                })} className={cx(badName && "border-danger ring-2 ring-danger/30")} />
          </Field>
          <Field label="工事名">
            <Input value={doc.title} onChange={(e) => set((d) => void (d.title = e.target.value))} className={cx(doc.title.includes(UNREADABLE) && "border-danger")} />
          </Field>
          <Field label="現場住所">
            <Input value={doc.siteAddress} onChange={(e) => set((d) => void (d.siteAddress = e.target.value))} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="見積番号">
              <Input value={doc.number} onChange={(e) => set((d) => void (d.number = e.target.value))} />
            </Field>
            <Field label="プラン名">
              <Input value={doc.planName} onChange={(e) => set((d) => void (d.planName = e.target.value))} />
            </Field>
          </div>
        </div>
        <div className="mt-4 grid gap-2 rounded-2xl bg-surface-2 p-3 text-sm sm:grid-cols-4">
          <div>
            <div className="text-xs text-muted">明細の合計</div>
            <div className="num font-semibold">¥{yen(sum)}</div>
          </div>
          <div>
            <div className="text-xs text-muted">値引き</div>
            <NumberInput value={doc.discount} onChange={(v) => set((d) => void (d.discount = v))} className="h-9" />
          </div>
          <div>
            <div className="text-xs text-muted">税込（計算）</div>
            <div className="num font-semibold">¥{yen(totalCalc)}</div>
          </div>
          <div>
            <div className="text-xs text-muted">書類の税込金額</div>
            <div className="num font-semibold">
              {doc.total === null ? "—" : `¥${yen(doc.total)}`} {matches === true && <Badge tone="ok">一致</Badge>}
              {matches === false && <Badge tone="danger">不一致</Badge>}
            </div>
          </div>
        </div>
      </Card>

      <Card title={`明細（${doc.lines.length}行）`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="w-32 text-left font-normal">区分</th>
                <th className="text-left font-normal">工事名称・備考</th>
                <th className="w-24 text-right font-normal">数量</th>
                <th className="w-16 font-normal">単位</th>
                <th className="w-28 text-right font-normal">単価</th>
                <th className="w-28 text-right font-normal">金額</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {doc.lines.map((l, i) => (
                <tr key={i} className={cx(!l.ok && "bg-danger/5")}>
                  <td className="py-1.5 pr-1 align-top">
                    <Select className="h-9 text-xs" value={l.category} onChange={(e) => set((d) => void (d.lines[i].category = e.target.value as WorkCategory))}>
                      {WORK_CATEGORIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </Select>
                  </td>
                  <td className="pr-1 align-top">
                    <Input className="h-9 text-sm" value={l.name} onChange={(e) => set((d) => void (d.lines[i].name = e.target.value))} />
                    {l.spec.length > 0 && <div className="mt-0.5 text-[11px] text-muted">{l.spec.join(" ／ ")}</div>}
                  </td>
                  <td className="pr-1 align-top">
                    <NumberInput className="h-9 text-right text-sm" value={l.qty} onChange={(v) => set((d) => void (d.lines[i].qty = v))} />
                  </td>
                  <td className="pr-1 align-top">
                    <Input className="h-9 text-center text-sm" value={l.unit} onChange={(e) => set((d) => void (d.lines[i].unit = e.target.value))} />
                  </td>
                  <td className="pr-1 align-top">
                    <NumberInput className="h-9 text-right text-sm" value={l.unitPrice} onChange={(v) => set((d) => void (d.lines[i].unitPrice = v))} />
                  </td>
                  <td className="num pt-2 text-right align-top">{l.amount === null ? "—" : yen(l.amount)}</td>
                  <td className="pt-2 text-center align-top">
                    <button className="text-muted hover:text-danger" aria-label="行を削除" onClick={() => set((d) => void d.lines.splice(i, 1))}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="どの案件に登録しますか">
        {fixed ? (
          <p className="text-sm">
            この案件に登録します：<span className="font-semibold">{fixed.title}</span>
          </p>
        ) : (
          <Select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="new">新しいお客様・案件として登録（{doc.customerName || "お名前未入力"} 様）</option>
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                既存：{s.customers.find((cu) => cu.id === c.customerId)?.name} 様 ／ {c.title}
              </option>
            ))}
          </Select>
        )}
        {err && (
          <div className="mt-3">
            <Callout tone="danger">{err}</Callout>
          </div>
        )}
        <Button
          variant="primary"
          size="lg"
          className="mt-4 w-full"
          disabled={busy || !doc.lines.length || badName}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            try {
              const r = await importEstimate({
                doc,
                allPlans,
                file,
                mode,
                caseId: target === "new" ? undefined : target,
                newCustomer: target === "new" ? { name: doc.customerName, address: doc.siteAddress } : undefined,
              });
              onDone(r);
            } catch (e) {
              setErr(e instanceof Error ? e.message : String(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {badName ? "お名前の読めない文字を直してください" : "見積として登録する"}
        </Button>
        <p className="mt-2 text-center text-xs text-muted">元のPDFも案件に保存されます。金額はPDFの数字をそのまま使い、システムで計算し直して照合しています。</p>
      </Card>
    </>
  );
}

function AfterAddition({ done, file }: { done: Done; file: File | null }) {
  const s = useAppState()!;
  const e = s.estimates.find((x) => x.id === done.estimateId);
  const cs = s.cases.find((x) => x.id === done.caseId);
  const [od, setOd] = useState<string>(file ? "OneDriveに保存しています…" : "");
  useEffect(() => {
    if (!file) return;
    let alive = true;
    const name = `${e?.addition ? `追加見積${e.addition.no}_` : ""}${file.name}`;
    saveToCaseFolder(cs?.driveFolder, "見積書", file, name)
      .then((r) => alive && setOd(r.ok ? `OneDriveの「${r.path}」に保存しました` : `OneDriveには保存していません：${r.reason}`))
      .catch((x) => alive && setOd(`OneDriveに保存できませんでした：${x instanceof Error ? x.message : x}`));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const amount = e ? additionFigures(e, s.settings).total : 0;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Callout tone="ok" title={`追加見積${e?.addition?.no ?? ""}として登録しました`}>
        金額 ¥{amount.toLocaleString("ja-JP")}（税込）・状態「提出済み」。お客様の了承が取れたら「承認済み」にすると、契約金額（売上）・請求・経営管理・ANDONに加算されます。
        <br />
        元のPDFは案件のファイルに保存しました。{od && <span className="block">{od}</span>}
      </Callout>
      <div className="grid gap-2 sm:grid-cols-2">
        <LinkButton variant="primary" href={`/cases/${done.caseId}/estimates/${done.estimateId}`}>
          追加見積を確認する
        </LinkButton>
        <LinkButton href={`/cases/${done.caseId}`}>案件に戻る（内訳を見る）</LinkButton>
      </div>
    </div>
  );
}

function AfterImport({ done, doc }: { done: Done; doc: ImportedDoc }) {
  const s = useAppState()!;
  const { can } = useMe();
  const [pattern, setPattern] = useState("標準（着手金ルール）");
  const [cdate, setCdate] = useState(todayIso());
  const [start, setStart] = useState(addDays(todayIso(), 21));
  const [end, setEnd] = useState(addDays(todayIso(), 42));
  const [result, setResult] = useState<{ closed: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const contracted = useMemo(() => s.contracts.some((c) => c.estimateId === done.estimateId && c.status !== "取消"), [s.contracts, done.estimateId]);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Callout tone="ok" title="見積として登録しました">
        {doc.customerName} 様 ／ {doc.planName || "取込プラン"} ／ {doc.lines.length}行
      </Callout>
      {!result && !contracted ? (
        <Card title="このまま契約しますか？">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="支払条件" className="sm:col-span-3">
              <div className="flex flex-wrap gap-2">
                {Object.keys(DEFAULT_PAYMENT_PATTERNS).map((k) => (
                  <button key={k} onClick={() => setPattern(k)} className={cx("h-10 rounded-xl border px-3 text-sm", pattern === k ? "border-accent bg-accent text-accent-fg" : "border-line")}>
                    {k}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="契約日">
              <Input type="date" value={cdate} onChange={(e) => setCdate(e.target.value)} />
            </Field>
            <Field label="着工予定日">
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="完工予定日">
              <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          {err && <Callout tone="danger">{err}</Callout>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="lg"
              onClick={() => {
                setErr(null);
                try {
                  setResult(quickContract(done.caseId, done.estimateId, done.planId, DEFAULT_PAYMENT_PATTERNS[pattern], { start, end, contract: cdate }));
                } catch (e) {
                  setErr(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              {can("estimate.approve") ? "契約する（締結まで）" : "契約して承認を依頼する"}
            </Button>
            <LinkButton size="lg" href={`/cases/${done.caseId}/estimates/${done.estimateId}`}>
              あとで（見積を見る）
            </LinkButton>
          </div>
        </Card>
      ) : (
        <Card title="次にやること">
          {result && <p className="mb-3 text-sm">{result.closed ? "契約を締結しました。" : "契約をつくり、店長・管理者に承認を依頼しました。"}</p>}
          <div className="grid gap-2 sm:grid-cols-3">
            <LinkButton variant="primary" href={`/cases/${done.caseId}/orders`}>
              外注の発注書をつくる
            </LinkButton>
            <LinkButton href={`/cases/${done.caseId}/site`}>現場管理シート</LinkButton>
            <LinkButton href={`/cases/${done.caseId}/contract`}>契約書・入金</LinkButton>
          </div>
        </Card>
      )}
    </div>
  );
}
