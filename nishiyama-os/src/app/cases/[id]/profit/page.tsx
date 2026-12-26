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
