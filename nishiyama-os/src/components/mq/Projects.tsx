"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Field, Input, Modal, Select, Textarea, cx } from "@/components/ui";
import { caseOfMq, createMqProjects, deleteMqProject, linkMqToCase, resetMqProject, saveMqProject, unlinkMqCase } from "@/lib/store/actions-mq";
import { useAppState } from "@/lib/store/state";
import { sameName } from "@/lib/domain/extsync";
import { todayIso } from "@/lib/util/id";
import { areaFromAddress, areaName, autoCosts, blankDraft, BULK_HEADER, fyLabel, parseMqBulk, type MqDraft, fmt1, monthIndexOf, hintsProject, MQ_STATUSES, MS, r1, royaltyOf, type AutoRules, totalV, VK, VL, WORK_TYPES, YAMANASHI, type MqProject, type MqStatus, type Targets, type VBreak, type WorkType } from "@/lib/domain/mq";
import { Hints, Man, ManInput, STATUS_COLOR } from "./common";
import { CoatexImport } from "./CoatexImport";
import { MqDupCard } from "./MqDupCard";

type Src = "all" | "auto" | "manual" | "nocase";
export function Projects({ fy, projects, targets, rules, focusMonth, addSignal, onAddHandled, openId }: { fy: number; projects: MqProject[]; targets: Targets; rules: AutoRules; focusMonth?: number | null; addSignal?: number; onAddHandled?: () => void; openId?: string | null }) {
  const [status, setStatus] = useState<MqStatus | "all">("all");
  const [src, setSrc] = useState<Src>("all");
  const app = useAppState()!;
  const hasCase = (p: MqProject) => !!caseOfMq(app, p);
  const [q, setQ] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<MqDraft | null>(null);
  const [bulk, setBulk] = useState(false);
  const [coatex, setCoatex] = useState(false);
  const newDraft = () => setDraft(blankDraft(fy, focusMonth ?? (fy === fyOfToday() ? monthIndexOf(todayIso()) : 0), rules));
  useEffect(() => {
    if (openId) setEditId(openId);
  }, [openId]);
  useEffect(() => {
    if (!addSignal) return;
    newDraft();
    onAddHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addSignal]);
  const isManual = (p: MqProject) => !p.contractId;
  const list = useMemo(
    () =>
      projects.filter(
        (p) =>
          (status === "all" || p.status === status) &&
          (src === "all" || (src === "nocase" ? !hasCase(p) : (src === "manual") === isManual(p))) &&
          (!q || p.name.includes(q) || (areaName(p.area) ?? "").includes(q) || (p.workType ?? "").includes(q)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects, status, src, q, app.cases],
  );
  const manualCount = projects.filter(isManual).length;
  const byMonth = MS.map((_, i) => list.filter((p) => p.month === i));
  const editing = projects.find((p) => p.id === editId) ?? null;

  return (
    <div className="space-y-3">
      <MqDupCard />
      <div className="flex flex-wrap items-center gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="お客様名・エリア・工事種別で検索" className="h-10 max-w-xs" />
        <div className="flex flex-wrap gap-1">
          {(["all", ...MQ_STATUSES] as const).map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={cx("h-9 rounded-full border px-3 text-sm", status === s ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface text-muted")}
            >
              {s === "all" ? `すべて ${projects.length}` : `${s} ${projects.filter((p) => p.status === s).length}`}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3">
        <div className="flex gap-1">
          {(
            [
              ["all", `すべて ${projects.length}`],
              ["auto", `システム連動 ${projects.length - manualCount}`],
              ["manual", `手入力 ${manualCount}`],
              ["nocase", `案件未登録 ${projects.filter((p) => !hasCase(p)).length}`],
            ] as [Src, string][]
          ).map(([k, l]) => (
            <button key={k} onClick={() => setSrc(k)} className={cx("h-9 rounded-full border px-3 text-sm", src === k ? "border-fg bg-fg text-bg" : "border-line text-muted")}>
              {l}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button onClick={() => setCoatex(true)}>旧COATEXから写す</Button>
          <Button onClick={() => setBulk(true)}>⇪ まとめて入力（Excel貼り付け）</Button>
          <Button variant="primary" onClick={newDraft}>
            ＋ 手入力で案件を追加
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted">
        このシステム（旧COATEX）で契約（締結済）になった案件は自動で入ります。それ以外の工事（他のシステムで見積した案件、過去の案件、紹介・下請けの工事など）は「手入力で案件を追加」か「まとめて入力」で入れてください。金額は万円・税抜。
      </p>

      {byMonth.map((ps, i) =>
        ps.length === 0 ? null : (
          <section key={i} className={cx("rounded-3xl border bg-surface", focusMonth === i ? "border-accent" : "border-line")}>
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <h3 className="font-semibold">{MS[i]}</h3>
              <span className="num text-xs text-muted">
                {ps.length}件 ・ PQ {fmt1(ps.reduce((s, p) => s + p.p, 0))}万 ・ MQ {fmt1(ps.reduce((s, p) => s + p.p - totalV(p.v), 0))}万
              </span>
            </div>
            <ul className="divide-y divide-line">
              {ps.map((p) => {
                const m = p.p - totalV(p.v);
                const mr = p.p > 0 ? (m / p.p) * 100 : 0;
                return (
                  <li key={p.id}>
                    <button onClick={() => setEditId(p.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2">
                      <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: STATUS_COLOR[p.status] }} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium">{p.name || "（名前なし）"}</span>
                          {p.contractId ? <Badge tone="info">契約から自動</Badge> : p.id.startsWith("coatex-") ? <Badge tone="brand">旧COATEX</Badge> : <Badge>手入力</Badge>}
                          {p.provisional && <Badge tone="warn">仮計上</Badge>}
                          {!hasCase(p) && <Badge tone="warn">案件なし</Badge>}
                        </div>
                        <div className="text-xs text-muted">
                          {p.status} ・ {p.workType ?? "工事種別なし"} ・ {areaName(p.area) ?? "エリア未設定"}
                          {p.contractDate && ` ・ 契約 ${p.contractDate.replace("-", "年")}月`}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <Man v={p.p} className="font-semibold" />
                        <div className={cx("num text-xs", mr >= targets.mRate ? "text-ok" : mr >= 40 ? "text-warn" : "text-danger")}>
                          粗利 {fmt1(m)}万・{mr.toFixed(1)}%
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ),
      )}
      {list.length === 0 && <p className="rounded-2xl border border-dashed border-line py-10 text-center text-sm text-muted">該当する案件がありません</p>}
      {editing && <ProjectEditor key={editing.id} p={editing} targets={targets} rules={rules} onClose={() => setEditId(null)} />}
      {draft && <ProjectEditor key="new" p={{ ...draft, id: "", createdAt: "", updatedAt: "" }} isNew targets={targets} rules={rules} onClose={() => setDraft(null)} />}
      {coatex && <CoatexImport onClose={() => setCoatex(false)} onDone={(f, n) => (setCoatex(false), alert(`${f}年11月期に旧COATEXの案件${n}件と固定費などを写しました。${f !== fy ? "上の期の切り替えで見られます。" : ""}`))} />}
      {bulk && <BulkInput fy={fy} rules={rules} onClose={() => setBulk(false)} />}
    </div>
  );
}

function fyOfToday() {
  const t = todayIso();
  const m = Number(t.slice(5, 7));
  return m === 12 ? Number(t.slice(0, 4)) + 1 : Number(t.slice(0, 4));
}

function ProjectEditor({ p, targets, rules, onClose, isNew }: { p: MqProject; targets: Targets; rules: AutoRules; onClose: () => void; isNew?: boolean }) {
  const [d, setD] = useState<MqProject>(p);
  const [addr, setAddr] = useState("");
  // ロイヤリティ・手数料を手で触っていなければ、売価・工事種別に合わせて自動で計算し直す
  const [royTouched, setRoyTouched] = useState(!!p.manual?.varRoy);
  const [feeTouched, setFeeTouched] = useState(!isNew);
  const set = (patch: Partial<MqProject>) =>
    setD((x) => {
      const n = { ...x, ...patch };
      if ("p" in patch || "workType" in patch) {
        const a = autoCosts(n.p, n.workType, rules);
        n.v = { ...n.v, ...(royTouched ? {} : { varRoy: a.varRoy }), ...(feeTouched ? {} : { fee: a.fee }) };
      }
      return n;
    });
  const setV = (k: keyof VBreak, v: number) => {
    if (k === "varRoy") setRoyTouched(true);
    if (k === "fee") setFeeTouched(true);
    setD((x) => ({ ...x, v: { ...x.v, [k]: v } }));
  };
  const tv = totalV(d.v);
  const m = d.p - tv;
  const save = () => {
    if (isNew) {
      const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = d;
      void _i;
      void _c;
      void _u;
      createMqProjects([{ ...rest, name: rest.name.trim(), v: Object.fromEntries(VK.map((k) => [k, r1(rest.v[k])])) as VBreak }]);
      onClose();
      return;
    }
    const patch: Parameters<typeof saveMqProject>[1] = {};
    for (const k of ["name", "fy", "month", "p", "status", "area", "contractDate", "workType", "memo"] as const) {
      if (JSON.stringify(d[k]) !== JSON.stringify(p[k])) (patch as Record<string, unknown>)[k] = d[k];
    }
    const v: Partial<VBreak> = {};
    for (const k of VK) if (d.v[k] !== p.v[k]) v[k] = r1(d.v[k]);
    if (Object.keys(v).length) patch.v = v;
    if (Object.keys(patch).length) saveMqProject(p.id, patch);
    onClose();
  };
  const manual = Object.keys(p.manual ?? {}).length;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={isNew ? "手入力で案件を追加" : "案件を編集"}
      footer={
        <>
          {!isNew && <Button
            variant="ghost"
            className="mr-auto text-danger"
            onClick={() => {
              if (confirm(p.contractId ? "この案件を経営管理から外しますか？（契約が締結済のままだと、次に開いたとき自動で戻ります）" : "この案件を削除しますか？")) {
                deleteMqProject(p.id);
                onClose();
              }
            }}
          >
            削除
          </Button>}
          <Button onClick={onClose}>やめる</Button>
          <Button variant="primary" onClick={save} disabled={isNew && !d.name.trim()}>
            {isNew ? "追加する" : "保存"}
          </Button>
        </>
      }
    >
      {!isNew && <CaseLinkBox p={p} />}
      {p.contractId && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-info/10 px-3 py-2 text-sm text-info">
          <span>契約から自動で入った案件です。</span>
          {p.caseId && (
            <Link href={`/cases/${p.caseId}`} className="underline">
              案件を開く
            </Link>
          )}
          {p.caseId && (
            <Link href={`/cases/${p.caseId}/orders`} className="underline">
              発注書
            </Link>
          )}
          {manual > 0 && (
            <button
              className="ml-auto rounded-lg bg-surface px-2 py-1 text-xs text-fg"
              onClick={() => {
                if (confirm("手で直した値を捨てて、契約・発注書からの自動の値に戻しますか？")) {
                  resetMqProject(p.id);
                  onClose();
                }
              }}
            >
              手で直した {manual}項目を自動の値に戻す
            </button>
          )}
        </div>
      )}
      {isNew && (
        <div className="mb-4 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
          このシステムの見積・契約に無い工事も入れられます。変動ロイヤリティと手数料は、売価と工事種別から自動で計算します（手で直すこともできます）。
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="案件名" className="sm:col-span-2">
          <Input value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="例：〇〇様邸 外壁・屋根塗装" />
        </Field>
        <Field label="売上計上月" hint="完工（引き渡し）の月">
          <div className="flex gap-2">
            <Select value={d.fy} onChange={(e) => set({ fy: Number(e.target.value) })} className="w-36" aria-label="期">
              {[d.fy - 1, d.fy, d.fy + 1].map((y) => (
                <option key={y} value={y}>
                  {y}年11月期
                </option>
              ))}
            </Select>
            <Select value={d.month} onChange={(e) => set({ month: Number(e.target.value) })} aria-label="月">
              {MS.map((l, i) => (
                <option key={i} value={i}>
                  {l}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label="状況">
          <div className="flex flex-wrap gap-1">
            {MQ_STATUSES.map((s) => (
              <button key={s} type="button" onClick={() => set({ status: s })} className={cx("h-10 flex-1 rounded-xl border text-sm", d.status === s ? "border-transparent text-white" : "border-line text-muted")} style={d.status === s ? { background: STATUS_COLOR[s] } : undefined}>
                {s}
              </button>
            ))}
          </div>
        </Field>
        <Field label="工事種別">
          <Select value={d.workType ?? ""} onChange={(e) => set({ workType: (e.target.value || undefined) as WorkType | undefined })}>
            <option value="">（未設定）</option>
            {WORK_TYPES.map((w) => (
              <option key={w}>{w}</option>
            ))}
          </Select>
        </Field>
        <Field label="エリア（市町村）" hint={
            <input
              value={addr}
              onChange={(e) => {
                setAddr(e.target.value);
                const a = areaFromAddress(e.target.value);
                if (a) set({ area: a });
              }}
              placeholder="住所を入れると自動で選びます"
              className="mt-1 h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs"
              aria-label="住所からエリア"
            />
          }>
          <Select value={d.area ?? ""} onChange={(e) => set({ area: e.target.value || undefined })}>
            <option value="">（未設定）</option>
            {YAMANASHI.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="契約年月">
          <Input type="month" value={d.contractDate ?? ""} onChange={(e) => set({ contractDate: e.target.value || undefined })} />
        </Field>
        <Field label="P 売価（万円・税抜）">
          <ManInput value={d.p} onChange={(v) => set({ p: v })} className="h-11 text-base" ariaLabel="売価" />
        </Field>
      </div>

      <h4 className="mt-5 mb-2 text-sm font-semibold">V 変動費（原価）</h4>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {VK.map((k) => (
          <label key={k} className="block">
            <span className="mb-1 flex items-center gap-1 text-xs text-muted">
              {VL[k]}
              {p.manual?.[k] && <span className="text-[10px] text-warn">手入力</span>}
              {k === "varRoy" && !royTouched && <span className="text-[10px] text-info">自動</span>}
            </span>
            <ManInput value={d.v[k]} onChange={(v) => setV(k, v)} ariaLabel={VL[k]} />
          </label>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-surface-2 p-3 text-center">
        <div>
          <div className="text-xs text-muted">V 合計</div>
          <Man v={tv} className="text-lg font-bold" />
        </div>
        <div>
          <div className="text-xs text-muted">M 粗利</div>
          <Man v={m} className={cx("text-lg font-bold", m < 0 && "text-danger")} />
        </div>
        <div>
          <div className="text-xs text-muted">粗利率</div>
          <div className="num text-lg font-bold">{d.p > 0 ? ((m / d.p) * 100).toFixed(1) : "0.0"}%</div>
        </div>
      </div>
      <Hints items={hintsProject(d, targets.mRate)} className="mt-3" />
      <Field label="メモ" className="mt-4">
        <Textarea value={d.memo ?? ""} onChange={(e) => set({ memo: e.target.value })} className="min-h-16" />
      </Field>
    </Modal>
  );
}

const BULK_EXAMPLE = `${BULK_HEADER}
2027-03\t架空 様邸 外壁・屋根塗装\t180\t18\t60\t0\t22\t3\t外壁・屋根塗装\t富士吉田市\t完了
4月\t架空 様邸 エコキュート交換\t55\t0\t0\t30\t0\t0\tエコキュート・給湯器\t都留市\t契約済`;

function BulkInput({ fy, rules, onClose }: { fy: number; rules: AutoRules; onClose: () => void }) {
  const [text, setText] = useState("");
  const { rows, errors } = useMemo(() => parseMqBulk(text, fy, rules), [text, fy, rules]);
  const sum = rows.reduce((a, r) => a + r.p, 0);
  const msum = rows.reduce((a, r) => a + r.p - totalV(r.v), 0);
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="まとめて入力（Excel・スプレッドシートから貼り付け）"
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button
            variant="primary"
            disabled={!rows.length}
            onClick={() => {
              createMqProjects(rows);
              onClose();
            }}
          >
            {rows.length}件を追加する
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          Excelで表を選んでコピーし、下に貼り付けてください。1行目が見出しなら列の並びは自由です（見出しが無い場合は下の並び）。売上・原価は万円（1650000のように円で入れても万円に直します）。計上月は「2027-03」や「3月」。変動ロイヤリティ・手数料は自動で計算します。
        </p>
        <div className="overflow-x-auto rounded-xl bg-surface-2 px-3 py-2 text-xs whitespace-nowrap text-muted">{BULK_HEADER.split("\t").join(" ｜ ")}</div>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => setText(BULK_EXAMPLE)}>
            例を入れてみる
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard?.writeText(BULK_HEADER)}>
            見出し行をコピー
          </Button>
        </div>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder="ここに貼り付け" className="font-mono text-xs" aria-label="貼り付け欄" />
        {errors.length > 0 && (
          <ul className="rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">
            {errors.map((e) => (
              <li key={e}>⚠ {e}（この行は追加しません）</li>
            ))}
          </ul>
        )}
        {rows.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-xs">
              <thead className="bg-surface-2 text-muted">
                <tr>
                  <th className="px-2 py-1.5 text-left">計上月</th>
                  <th className="px-2 py-1.5 text-left">案件名</th>
                  <th className="px-2 py-1.5 text-left">工事種別</th>
                  <th className="px-2 py-1.5 text-left">エリア</th>
                  <th className="px-2 py-1.5 text-right">P</th>
                  <th className="px-2 py-1.5 text-right">V</th>
                  <th className="px-2 py-1.5 text-right">うちロイ</th>
                  <th className="px-2 py-1.5 text-right">M 粗利</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {r.fy !== fy && <span className="text-warn">{fyLabel(r.fy)} </span>}
                      {MS[r.month]}
                    </td>
                    <td className="px-2 py-1.5">{r.name}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{r.workType ?? "―"}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{areaName(r.area) ?? "―"}</td>
                    <td className="num px-2 py-1.5 text-right">{fmt1(r.p)}</td>
                    <td className="num px-2 py-1.5 text-right">{fmt1(totalV(r.v))}</td>
                    <td className="num px-2 py-1.5 text-right">{fmt1(r.v.varRoy)}</td>
                    <td className="num px-2 py-1.5 text-right font-semibold">{fmt1(r.p - totalV(r.v))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-line bg-surface-2 font-semibold">
                <tr>
                  <td className="px-2 py-1.5" colSpan={4}>
                    合計 {rows.length}件
                  </td>
                  <td className="num px-2 py-1.5 text-right">{fmt1(sum)}</td>
                  <td />
                  <td />
                  <td className="num px-2 py-1.5 text-right">{fmt1(msum)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** この経営管理の案件の「案件」（お客様・見積・契約・工程）へ行く／まだ無ければ登録する */
function CaseLinkBox({ p }: { p: MqProject }) {
  const s = useAppState()!;
  const [pick, setPick] = useState(false);
  const cs = caseOfMq(s, p);
  if (cs) {
    const cu = s.customers.find((c) => c.id === cs.customerId);
    return (
      <div className="mb-4 rounded-2xl border border-ok/40 bg-ok/5 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="ok">案件あり</Badge>
          <b>{cs.title}</b>
          <span className="text-muted">（{cs.status}）</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link href={`/cases/${cs.id}`} className="inline-flex h-9 items-center rounded-xl bg-accent px-3 text-accent-fg">
            案件を開く・編集する →
          </Link>
          {cu && (
            <Link href={`/customers/${cu.id}`} className="inline-flex h-9 items-center rounded-xl border border-line px-3">
              お客様情報を編集
            </Link>
          )}
          <Link href={`/cases/${cs.id}/estimates`} className="inline-flex h-9 items-center rounded-xl border border-line px-3">
            見積
          </Link>
          <Link href={`/cases/${cs.id}/profit`} className="inline-flex h-9 items-center rounded-xl border border-line px-3">
            案件の粗利ページ
          </Link>
          <Link href={`/cases/${cs.id}/contract`} className="inline-flex h-9 items-center rounded-xl border border-line px-3">
            契約
          </Link>
          {!p.contractId && (
            <button className="ml-auto text-xs text-muted underline" onClick={() => confirm("この案件とのつながりを外しますか？（案件・経営管理の数字は消えません）") && unlinkMqCase(p.id)}>
              つながりを外す
            </button>
          )}
        </div>
      </div>
    );
  }
  // 同じお客様の案件（ANDONから取り込んだものなど）
  const cands = s.cases.filter((c) => {
    const cu = s.customers.find((x) => x.id === c.customerId);
    return sameName(cu?.name, p.name) || sameName(c.title, p.name);
  });
  return (
    <div className="mb-4 rounded-2xl border border-warn/50 bg-warn/5 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="warn">案件なし</Badge>
        <span>この工事は、まだ案件（お客様・見積・契約）が登録されていません。</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link href={`/cases/new?mq=${encodeURIComponent(p.id)}`} className="inline-flex h-9 items-center rounded-xl bg-accent px-3 text-accent-fg">
          ＋ この工事を案件登録する →
        </Link>
        <Button size="sm" onClick={() => setPick((v) => !v)}>
          すでにある案件とつなぐ{cands.length ? `（候補${cands.length}件）` : ""}
        </Button>
      </div>
      {pick && <CasePicker p={p} cands={cands} />}
      <p className="mt-2 text-xs text-muted">登録・つないだ案件は、あとで見積・契約を入れても経営管理でダブりません（この工事にまとまります）。</p>
    </div>
  );
}

function CasePicker({ p, cands }: { p: MqProject; cands: { id: string; title: string; status: string }[] }) {
  const s = useAppState()!;
  const [q, setQ] = useState("");
  const list = q.trim() ? s.cases.filter((c) => c.title.includes(q.trim()) || (s.customers.find((x) => x.id === c.customerId)?.name ?? "").includes(q.trim())).slice(0, 10) : cands;
  return (
    <div className="mt-3 rounded-xl border border-line bg-surface p-2">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="お客様名・案件名で探す" className="h-9" />
      <ul className="mt-2 space-y-1">
        {list.map((c) => (
          <li key={c.id} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">
              {c.title} <span className="text-muted">（{c.status}）</span>
            </span>
            <Button size="sm" onClick={() => confirm(`「${p.name}」を「${c.title}」とつなぎますか？`) && linkMqToCase(p.id, c.id)}>
              つなぐ
            </Button>
          </li>
        ))}
        {!list.length && <li className="text-xs text-muted">{q.trim() ? "見つかりません" : "同じお名前の案件は見つかりませんでした。上で探すか、案件登録してください。"}</li>}
      </ul>
    </div>
  );
}
