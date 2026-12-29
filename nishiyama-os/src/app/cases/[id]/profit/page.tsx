"use client";
/** 案件の粗利（契約前の試算〜契約後）。経営管理の案件と同じデータなので、どちらで直しても同じ */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { bookOf, ctxOf, ensureBook, estimateToMq, mqOfCase, saveMqProject, syncMqFromContracts } from "@/lib/store/actions-mq";
import { deriveFromEstimate, fyLabel, fyOf, hintsProject, monthIndexOf, MQ_STATUSES, totalV, VK, VL, WORK_TYPES, ymOf, type VKey, type WorkType } from "@/lib/domain/mq";
import { Badge, Button, Callout, Card, Field, Input, LinkButton, Select, cx } from "@/components/ui";
import { Hints, Man, ManInput, STATUS_COLOR } from "@/components/mq/common";
import { recalcProfit, sourceOf, type RecalcResult } from "@/lib/store/actions-recalc";

export default function CaseProfitPage() {
  const { id } = useParams<{ id: string }>();
  const s = useAppState();
  const { can } = useMe();
  const ests = useMemo(() => (s ? s.estimates.filter((e) => e.caseId === id && e.status !== "失効") : []), [s, id]);
  const mq = s ? mqOfCase(s, id) : undefined;
  const [estId, setEstId] = useState("");
  const [planId, setPlanId] = useState("");
  const [ym, setYm] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const est = ests.find((e) => e.id === estId) ?? ests[0];
  const plan = est?.plans.find((p) => p.id === planId) ?? est?.plans.find((p) => p.id === est.chosenPlanId) ?? est?.plans[0];
  useEffect(() => {
    if (mq) ensureBook(mq.fy);
  }, [mq]);
  // 見積・発注書・契約が変わったら自動で入れ直す（手で直した項目はそのまま）
  useEffect(() => {
    if (can("mq.view")) syncMqFromContracts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.estimates, s?.subOrders, s?.contracts, s?.cases]);
  if (!s) return null;
  if (!can("mq.view")) return <Callout tone="warn">粗利（経営管理）は社長・管理者だけが見られます。</Callout>;

  const book = bookOf(s, mq?.fy ?? fyOf(`${ym}-01`));
  const preview = est ? deriveFromEstimate(est, plan?.id, ctxOf(s), book.rules) : null;

  const picker = ests.length > 0 && (
    <div className="flex flex-wrap items-end gap-2">
      <Field label="もとにする見積">
        <Select value={est?.id} onChange={(e) => (setEstId(e.target.value), setPlanId(""))} className="min-w-56">
          {ests.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title || e.number || "見積"}（{e.status}）
            </option>
          ))}
        </Select>
      </Field>
      {est && est.plans.length > 1 && (
        <Field label="プラン">
          <Select value={plan?.id} onChange={(e) => setPlanId(e.target.value)}>
            {est.plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </div>
  );

  if (!mq) {
    return (
      <div className="space-y-4">
        {ests.length > 0 && <RecalcBar caseId={id} />}
        <Card title="粗利の試算（契約前に確かめる）">
          <p className="mb-3 text-sm text-muted">見積の売価と原価から、経営管理と同じ計算（変動費・ロイヤリティ・手数料こみ）で粗利を出します。登録すると経営管理の「見積中」に入り、契約するとそのまま同じ案件にまとまります（ダブりません）。</p>
          {!ests.length ? (
            <Callout tone="warn">
              まだ見積がありません。<Link href={`/cases/${id}/estimates`} className="underline">見積をつくる・取り込む</Link>と試算できます。
            </Callout>
          ) : (
            <div className="space-y-3">
              {picker}
              {preview && <Summary p={preview.p} v={totalV(preview.v)} target={book.targets.mRate} />}
              {preview && <BreakdownList items={preview.materialItems} missing={preview.materialMissing} />}
              {preview && (!preview.costKnown || preview.materialMissing.length > 0) && <CostWarn caseId={id} estId={est!.id} missing={preview.materialMissing} />}
              <div className="flex flex-wrap items-end gap-2">
                <Field label="売上の予定月（完工予定）">
                  <Input type="month" value={ym} onChange={(e) => setYm(e.target.value)} className="w-44" />
                </Field>
                <Button variant="primary" size="lg" onClick={() => estimateToMq(id, est!.id, plan?.id, { month: ym })}>
                  この見積で粗利を試算して経営管理に入れる
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    );
  }

  const set = (patch: Parameters<typeof saveMqProject>[1]) => saveMqProject(mq.id, patch);
  const setV = (k: VKey, n: number) => set({ v: { [k]: n } });
  const manual = mq.manual ?? {};
  const ymCur = ymOf(mq.fy, mq.month);
  return (
    <div className="space-y-4">
      {ests.length > 0 && <RecalcBar caseId={id} />}
      <Card
        title={
          <span className="flex flex-wrap items-center gap-2">
            粗利（経営管理）
            <span className="rounded-full px-2 py-0.5 text-xs text-white" style={{ background: STATUS_COLOR[mq.status] }}>
              {mq.status}
            </span>
            {mq.provisional && <Badge tone="warn">見積の原価で試算中</Badge>}
            {mq.contractId && <Badge tone="info">契約から自動で入っています</Badge>}
          </span>
        }
        action={
          <LinkButton size="sm" href={`/mq?tab=proj&fy=${mq.fy}&edit=${mq.id}`}>
            経営管理で開く →
          </LinkButton>
        }
      >
        <p className="mb-3 text-xs text-muted">ここで直すと経営管理にもそのまま入ります（経営管理で直してもここに出ます）。金額は万円・税抜。直した所は「手入力」になり、見積を直しても上書きしません。</p>
        <Summary p={mq.p} v={totalV(mq.v)} target={book.targets.mRate} big />
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={"P 売価（万円）" + (manual.p ? "（手入力）" : "")}>
            <ManInput value={mq.p} onChange={(n) => set({ p: n })} className="h-11 text-base" ariaLabel="売価" />
          </Field>
          <Field label={"売上の月（完工予定）" + (manual.month || manual.fy ? "（手入力）" : "")}>
            <Input type="month" value={ymCur} onChange={(e) => e.target.value && set({ fy: fyOf(`${e.target.value}-01`), month: monthIndexOf(`${e.target.value}-01`) })} className="h-11" />
            <span className="mt-0.5 block text-[11px] text-muted">{fyLabel(mq.fy)}</span>
          </Field>
          <Field label={"工事種別" + (manual.workType ? "（手入力）" : "")}>
            <Select value={mq.workType ?? ""} onChange={(e) => set({ workType: (e.target.value || undefined) as WorkType | undefined })} className="h-11">
              <option value="">（未設定）</option>
              {WORK_TYPES.map((w) => (
                <option key={w}>{w}</option>
              ))}
            </Select>
          </Field>
          <Field label="状況">
            <div className="flex gap-1">
              {MQ_STATUSES.map((st) => (
                <button key={st} type="button" onClick={() => set({ status: st })} className={cx("h-11 flex-1 rounded-xl border text-xs", mq.status === st ? "border-transparent text-white" : "border-line text-muted")} style={mq.status === st ? { background: STATUS_COLOR[st] } : undefined}>
                  {st}
                </button>
              ))}
            </div>
          </Field>
        </div>
        <h4 className="mt-5 mb-2 text-sm font-semibold">V 変動費（原価）</h4>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {VK.map((k) => (
            <label key={k} className="block">
              <Lbl t={VL[k]} m={manual[k]} />
              <ManInput value={mq.v[k]} onChange={(n) => setV(k, n)} ariaLabel={VL[k]} className="h-10 text-base" />
            </label>
          ))}
        </div>
        <Hints items={hintsProject(mq, book.targets.mRate)} className="mt-3" />
        <MaterialBreakdown caseId={id} />
      </Card>

      {!mq.contractId && ests.length > 0 && (
        <Card title="見積の数字で入れ直す">
          <p className="mb-3 text-sm text-muted">見積の金額・原価を直すと自動で入れ直します（手で直した項目はそのまま）。別の見積・プランに替えたいときはここで選んで押してください。</p>
          {picker}
          {preview && (
            <div className="mt-2 text-sm text-muted">
              この見積だと：売価 <Man v={preview.p} /> ／ 変動費 <Man v={totalV(preview.v)} /> ／ 粗利 <Man v={preview.p - totalV(preview.v)} />
            </div>
          )}
          {preview && (!preview.costKnown || preview.materialMissing.length > 0) && <CostWarn caseId={id} estId={est!.id} missing={preview.materialMissing} />}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => estimateToMq(id, est!.id, plan?.id)}>
              見積の数字で入れ直す
            </Button>
            {Object.keys(manual).length > 0 && (
              <Button onClick={() => confirm("手で直した項目も、見積の数字に戻しますか？") && estimateToMq(id, est!.id, plan?.id, { reset: true, month: ymCur })}>
                手で直した分も見積の数字に戻す
              </Button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

function Lbl({ t, m }: { t: string; m?: boolean }) {
  return (
    <span className="mb-1 flex items-center gap-1 text-xs text-muted">
      {t}
      {m && <span className="text-[10px] text-warn">手入力</span>}
    </span>
  );
}

function Summary({ p, v, target, big }: { p: number; v: number; target: number; big?: boolean }) {
  const m = p - v;
  const rate = p > 0 ? (m / p) * 100 : 0;
  const ok = rate >= target;
  return (
    <div className={cx("grid grid-cols-2 gap-2 rounded-2xl bg-surface-2 p-3 text-center sm:grid-cols-4", big && "sm:p-4")}>
      <div>
        <div className="text-xs text-muted">P 売価</div>
        <Man v={p} className="text-lg font-bold" />
      </div>
      <div>
        <div className="text-xs text-muted">V 変動費</div>
        <Man v={v} className="text-lg font-bold" />
      </div>
      <div>
        <div className="text-xs text-muted">M 粗利</div>
        <Man v={m} className={cx("text-xl font-bold", m < 0 ? "text-danger" : "text-ok")} />
      </div>
      <div>
        <div className="text-xs text-muted">粗利率（目標 {target}%）</div>
        <div className={cx("num text-xl font-bold", ok ? "text-ok" : "text-warn")}>{rate.toFixed(1)}%</div>
      </div>
    </div>
  );
}

function CostWarn({ caseId, estId, missing }: { caseId: string; estId: string; missing: string[] }) {
  return (
    <div className="mt-2 rounded-xl bg-warn/10 px-3 py-2 text-sm text-warn">
      {missing.length > 0 && (
        <div className="mb-1 font-semibold">
          塗料の仕入値が分からない行があります（塗料代に入っていません）：{missing.slice(0, 5).join("、")}
          {missing.length > 5 ? ` ほか${missing.length - 5}行` : ""}。塗料マスターに仕入値を登録するか、見積の原価欄に入れてください。
        </div>
      )}
      見積に原価が入っていない行があります。粗利が実際より多く出ています。{" "}
      <Link href={`/cases/${caseId}/estimates/${estId}`} className="underline">
        見積で原価を入れる →
      </Link>
    </div>
  );
}

/** 見積から材料代・足場代などをもう一度計算し直すボタン */
function RecalcBar({ caseId }: { caseId: string }) {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<RecalcResult | null>(null);
  const [err, setErr] = useState("");
  const run = async (resetManual: boolean) => {
    if (resetManual && !confirm("手で直した原価・粗利の項目も、見積から計算した数字に戻します。よろしいですか？")) return;
    setBusy(true);
    setErr("");
    setRes(null);
    try {
      setRes(await recalcProfit(caseId, { resetManual }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-2xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="lg" disabled={busy} onClick={() => run(false)}>
          {busy ? "計算し直しています…" : "🔄 見積からもう一度計算し直す"}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(true)}>
          手で直した分も含めて計算し直す
        </Button>
        <span className="text-xs text-muted">材料代（塗料）・足場代・外注費などが入っていない・おかしいときに押してください。見積の原価を入れ直してから、粗利を計算し直します（手で直した項目はそのまま）。</span>
      </div>
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
      {res && (
        <div className="mt-2 rounded-xl bg-ok/10 p-2 text-sm" role="status">
          <div className="font-semibold">
            計算し直しました（{res.estimateLabel}）
            {res.after && (
              <>
                ：売価 <Man v={res.after.p} /> ／ 変動費 <Man v={res.after.v} /> ／ 粗利 <Man v={res.after.p - res.after.v} />
              </>
            )}
          </div>
          <div className="mt-0.5 text-xs">
            見積の原価を入れ直した行：{res.filled}行
            {res.changes.length > 0 ? (
              <>
                ／ 変わった項目：
                {res.changes.map((c, i) => (
                  <span key={c.label}>
                    {i > 0 && "、"}
                    {c.label} <Man v={c.before} /> → <b><Man v={c.after} /></b>
                  </span>
                ))}
              </>
            ) : (
              res.before && "／ 粗利の数字は変わりませんでした（すでに正しく入っていました）"
            )}
          </div>
          {res.missing.length > 0 && (
            <div className="mt-1 text-xs text-warn">
              原価が分からず入れられなかった行：{res.missing.slice(0, 8).join("、")}
              {res.missing.length > 8 ? ` ほか${res.missing.length - 8}行` : ""}。塗料マスターに仕入値を登録するか、見積の原価欄に入れてからもう一度押してください。
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** 材料代（塗料代）の内訳：見積のどの行から、何缶・いくらで入れたか */
function MaterialBreakdown({ caseId }: { caseId: string }) {
  const s = useAppState()!;
  const { est, plan } = sourceOf(caseId);
  if (!est || !plan) return null;
  const mq = mqOfCase(s, caseId);
  const d = deriveFromEstimate(est, plan.id, ctxOf(s), bookOf(s, mq?.fy ?? fyOf(new Date().toISOString().slice(0, 10))).rules);
  return <BreakdownList items={d.materialItems} missing={d.materialMissing} manual={!!mq?.manual?.material} />;
}

function BreakdownList({ items, missing, manual }: { items: { label: string; detail: string; cost: number }[]; missing: string[]; manual?: boolean }) {
  if (!items.length && !missing.length) return null;
  const total = items.reduce((n, i) => n + i.cost, 0);
  return (
    <details className="mt-3 rounded-xl border border-line p-2 text-sm" open={missing.length > 0}>
      <summary className="cursor-pointer font-semibold">
        材料代（塗料代）の内訳：{Math.round(total).toLocaleString()}円（{items.length}品）
        {missing.length > 0 && <span className="ml-2 text-warn">分からない塗料 {missing.length}件</span>}
        {manual && <span className="ml-2 text-xs font-normal text-muted">※材料代は手入力の数字を使っています</span>}
      </summary>
      <ul className="mt-2 space-y-1">
        {items.map((i, k) => (
          <li key={k} className="flex flex-wrap justify-between gap-x-3 border-b border-line/60 pb-1">
            <span className="min-w-0">
              <b>{i.label}</b>
              <span className="block text-xs text-muted">{i.detail}</span>
            </span>
            <span className="tabular-nums">{Math.round(i.cost).toLocaleString()}円</span>
          </li>
        ))}
      </ul>
      {missing.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-xs text-warn">
          {missing.map((m, k) => (
            <li key={k}>{m}</li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-muted">屋根・付帯部の塗料は、見積の説明の「塗料名 ◯回塗り」「錆止め塗装」と数量から計算しています（m・枚は目安の幅・面積で㎡にし、塗布量は塗料マスター、無ければ1回0.12kg/㎡。缶はいちばん安くなる荷姿で切り上げ）。</p>
    </details>
  );
}
