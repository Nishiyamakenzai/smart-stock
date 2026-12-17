"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, Button, Field, Input, Modal, Select, Textarea, cx } from "@/components/ui";
import { addMqProject, deleteMqProject, resetMqProject, saveMqProject } from "@/lib/store/actions-mq";
import { todayIso } from "@/lib/util/id";
import { areaName, fmt1, monthIndexOf, hintsProject, MQ_STATUSES, MS, r1, royaltyOf, type AutoRules, totalV, VK, VL, WORK_TYPES, YAMANASHI, type MqProject, type MqStatus, type Targets, type VBreak, type WorkType } from "@/lib/domain/mq";
import { Hints, Man, ManInput, STATUS_COLOR } from "./common";

export function Projects({ fy, projects, targets, rules, focusMonth }: { fy: number; projects: MqProject[]; targets: Targets; rules: AutoRules; focusMonth?: number | null }) {
  const [status, setStatus] = useState<MqStatus | "all">("all");
  const [q, setQ] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const list = useMemo(
    () => projects.filter((p) => (status === "all" || p.status === status) && (!q || p.name.includes(q) || (areaName(p.area) ?? "").includes(q) || (p.workType ?? "").includes(q))),
    [projects, status, q],
  );
  const byMonth = MS.map((_, i) => list.filter((p) => p.month === i));
  const editing = projects.find((p) => p.id === editId) ?? null;

  return (
    <div className="space-y-3">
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
        <Button variant="primary" className="ml-auto" onClick={() => setEditId(addMqProject(fy, focusMonth ?? monthIndexOf(todayIso())))}>
          ＋ 案件を追加
        </Button>
      </div>
      <p className="text-xs text-muted">契約（締結済）になった案件は自動で入ります。金額は万円・税抜。発注書を作ると外注費（足場・塗装・その他外注）が自動で入り、手で直した項目はそのまま残ります。</p>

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
                          {p.contractId && <Badge tone="info">契約から自動</Badge>}
                          {p.provisional && <Badge tone="warn">仮計上</Badge>}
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
    </div>
  );
}

function ProjectEditor({ p, targets, rules, onClose }: { p: MqProject; targets: Targets; rules: AutoRules; onClose: () => void }) {
  const [d, setD] = useState<MqProject>(p);
  // ロイヤリティを手で触っていなければ、売価・工事種別に合わせて自動で計算し直す
  const [royTouched, setRoyTouched] = useState(!!p.manual?.varRoy);
  const set = (patch: Partial<MqProject>) =>
    setD((x) => {
      const n = { ...x, ...patch };
      if (!royTouched && ("p" in patch || "workType" in patch)) n.v = { ...n.v, varRoy: royaltyOf(n.p, n.workType, rules.varRoyRate) };
      return n;
    });
  const setV = (k: keyof VBreak, v: number) => {
    if (k === "varRoy") setRoyTouched(true);
    setD((x) => ({ ...x, v: { ...x.v, [k]: v } }));
  };
  const tv = totalV(d.v);
  const m = d.p - tv;
  const save = () => {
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
      title={p.name ? "案件を編集" : "案件を追加"}
      footer={
        <>
          <Button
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
          </Button>
          <Button onClick={onClose}>やめる</Button>
          <Button variant="primary" onClick={save}>
            保存
          </Button>
        </>
      }
    >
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
        <Field label="エリア（市町村）">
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
