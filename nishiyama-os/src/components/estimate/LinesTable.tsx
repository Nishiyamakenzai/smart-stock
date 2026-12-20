"use client";
import { Fragment, useState } from "react";
import { UNITS, type EstimateLine, type EstimatePlan, type EstimateSettings, type Paint, type Unit, type WorkCategory, type WorkItem } from "@/lib/domain/types";
import { WORK_CATEGORIES } from "@/lib/domain/types";
import { lineAmount, lineCost, qtyFmt, yen } from "@/lib/domain/estimate-calc";
import { lineFromPaint, lineFromWorkItem } from "@/lib/domain/estimate-builder";
import { Badge, Button, Input, NumberInput, Select, cx } from "../ui";
import { uid } from "@/lib/util/id";


export function LinesTable({
  plan,
  settings,
  locked,
  costLocked = false,
  showCost,
  workItems,
  paints,
  onChange,
}: {
  plan: EstimatePlan;
  settings: EstimateSettings;
  locked: boolean;
  /** 原価欄を直せないか（標準：直せる） */
  costLocked?: boolean;
  showCost: boolean;
  workItems: WorkItem[];
  paints: Paint[];
  onChange: (fn: (p: EstimatePlan) => void, audit?: string) => void;
}) {
  const [addCat, setAddCat] = useState<WorkCategory | null>(null);
  const setLine = (id: string, patch: Partial<EstimateLine>) =>
    onChange((p) => {
      const l = p.lines.find((x) => x.id === id);
      if (!l) return;
      // 数量・単価を変更したら担当者確認済みとみなす（自分で入力した値）
      Object.assign(l, patch);
      if ("qty" in patch || "unitPrice" in patch) l.confirmed = true;
      if ("qty" in patch) l.qtySource = patch.qty === null ? "未確定" : "実測";
    });
  const remove = (id: string) => onChange((p) => void (p.lines = p.lines.filter((l) => l.id !== id)), "見積明細を削除");
  const move = (id: string, d: -1 | 1) =>
    onChange((p) => {
      const i = p.lines.findIndex((l) => l.id === id);
      const j = i + d;
      if (j < 0 || j >= p.lines.length) return;
      [p.lines[i], p.lines[j]] = [p.lines[j], p.lines[i]];
    });

  const cats = WORK_CATEGORIES.filter((c) => plan.lines.some((l) => l.category === c) || addCat === c);
  let catNo = 0;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[56rem] border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10 bg-surface text-left text-xs text-muted">
          <tr>
            <th className="w-8 border-b border-line py-2" />
            <th className="border-b border-line py-2">工事名称</th>
            <th className="border-b border-line py-2">備考・仕様</th>
            <th className="w-28 border-b border-line py-2 text-right">数量</th>
            <th className="w-20 border-b border-line py-2">単位</th>
            <th className="w-28 border-b border-line py-2 text-right">単価(円)</th>
            <th className="w-28 border-b border-line py-2 text-right">金額(円)</th>
            {showCost && <th className="w-24 border-b border-line py-2 text-right text-warn">原価</th>}
            <th className="w-16 border-b border-line py-2 text-center">確認</th>
            {!locked && <th className="w-16 border-b border-line" />}
          </tr>
        </thead>
        <tbody>
          {cats.map((cat) => {
            const lines = plan.lines.filter((l) => l.category === cat);
            const sub = lines.reduce((s, l) => s + (lineAmount(l, settings.lineRounding) ?? 0), 0);
            catNo++;
            return (
              <Fragment key={cat}>
                <tr>
                  <td colSpan={showCost ? 10 : 9} className="bg-surface-2 px-2 py-1.5 font-semibold">
                    {"①②③④⑤⑥⑦⑧"[catNo - 1]} {cat}
                  </td>
                </tr>
                {lines.map((l) => {
                  const amt = lineAmount(l, settings.lineRounding);
                  const cost = lineCost(l, settings.lineRounding);
                  const unresolved = amt === null;
                  return (
                    <tr key={l.id} className={cx("align-top", unresolved && "bg-warn/5", !l.confirmed && !unresolved && "bg-ai/[.04]")}>
                      <td className="border-b border-line py-1.5 pl-1">
                        {!locked && (
                          <div className="flex flex-col text-[10px] text-muted">
                            <button onClick={() => move(l.id, -1)}>▲</button>
                            <button onClick={() => move(l.id, 1)}>▼</button>
                          </div>
                        )}
                      </td>
                      <td className="border-b border-line py-1.5 pr-2">
                        {locked ? <div className="font-medium">{l.name}</div> : <Input value={l.name} onChange={(e) => setLine(l.id, { name: e.target.value })} className="h-9 text-sm" />}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {l.origin === "診断連携" && <Badge tone="ai">診断連携の提案</Badge>}
                          {l.origin === "AI提案" && <Badge tone="ai">AI提案</Badge>}
                          {l.origin === "手入力" && <Badge>手入力</Badge>}
                          {l.qtySource && <Badge tone={l.qtySource === "未確定" ? "warn" : "neutral"}>数量:{l.qtySource}</Badge>}
                        </div>
                      </td>
                      <td className="border-b border-line py-1.5 pr-2 text-xs text-muted">
                        {locked ? (
                          l.spec.map((sp, i) => <div key={i}>{sp}</div>)
                        ) : (
                          <textarea
                            value={l.spec.join("\n")}
                            onChange={(e) => setLine(l.id, { spec: e.target.value.split("\n") })}
                            rows={Math.max(1, l.spec.length)}
                            className="w-full resize-y rounded-lg border border-transparent bg-transparent p-1 text-xs hover:border-line focus:border-accent focus:outline-none"
                          />
                        )}
                        {l.note && <div className="mt-0.5 text-[11px] text-muted/80">※ {l.note}</div>}
                      </td>
                      <td className="border-b border-line py-1.5 text-right">
                        {locked ? <span className="num">{qtyFmt(l.qty)}</span> : <NumberInput value={l.qty} onChange={(v) => setLine(l.id, { qty: v })} className={cx("h-9 text-sm", l.qty === null && "border-warn")} />}
                      </td>
                      <td className="border-b border-line py-1.5 pl-1">
                        {locked ? (
                          l.unit
                        ) : (
                          <Select value={l.unit} onChange={(e) => setLine(l.id, { unit: e.target.value as Unit })} className="h-9 px-2 text-sm">
                            {UNITS.map((u) => (
                              <option key={u}>{u}</option>
                            ))}
                          </Select>
                        )}
                      </td>
                      <td className="border-b border-line py-1.5 text-right">
                        {locked ? <span className="num">{yen(l.unitPrice)}</span> : <NumberInput value={l.unitPrice} onChange={(v) => setLine(l.id, { unitPrice: v })} className={cx("h-9 text-sm", l.unitPrice === null && "border-warn")} />}
                      </td>
                      <td className="num border-b border-line py-1.5 text-right font-medium">{unresolved ? <span className="text-warn">未確定</span> : yen(amt)}</td>
                      {showCost && (
                        <td className="num border-b border-line py-1.5 text-right text-xs text-warn">
                          {/* 原価は社内だけの数字なので、提出済・取込の見積でも直せる */}
                          {costLocked ? yen(cost) : <NumberInput value={l.costUnitPrice} onChange={(v) => onChange((p) => void ((p.lines.find((x) => x.id === l.id)!.costUnitPrice = v), delete p.lines.find((x) => x.id === l.id)!.costAuto))} className={cx("h-9 text-xs", l.costUnitPrice === null && (l.unitPrice ?? 0) > 0 && "border-danger")} title={l.costAuto ? `自動：${l.costAuto}` : "原価単価"} />}
                          {l.unit === "缶" && l.qty !== null && l.qty % 1 !== 0 && <div className="mt-0.5 whitespace-nowrap text-[10px]">原価は{Math.ceil(l.qty)}缶分</div>}
                          {l.costAuto && <div className="mt-0.5 max-w-[7rem] truncate text-[10px] text-muted" title={l.costAuto}>自動：{l.costAuto}</div>}
                          {l.costUnitPrice !== null && <div className="mt-0.5 text-[10px] text-muted">計 {yen(cost)}</div>}
                        </td>
                      )}
                      <td className="border-b border-line py-1.5 text-center">
                        <input type="checkbox" checked={l.confirmed} disabled={locked} onChange={(e) => onChange((p) => void (p.lines.find((x) => x.id === l.id)!.confirmed = e.target.checked), e.target.checked ? "明細を確認済にした" : undefined)} className="h-6 w-6 accent-[var(--ok)]" aria-label="確認済" />
                      </td>
                      {!locked && (
                        <td className="border-b border-line py-1.5 text-center">
                          <button onClick={() => remove(l.id)} className="h-8 w-8 rounded-lg text-muted hover:bg-danger/10 hover:text-danger" aria-label="削除">
                            ✕
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
                <tr>
                  <td colSpan={6} className="py-1.5 text-right text-xs text-muted">
                    {!locked && (
                      <span className="float-left">
                        <AddLine
                          cat={cat}
                          workItems={workItems}
                          paints={paints}
                          onAdd={(line) => onChange((p) => {
                            const lastIdx = p.lines.map((x) => x.category).lastIndexOf(cat);
                            p.lines.splice(lastIdx + 1, 0, line);
                          }, `明細を追加：${line.name}`)}
                        />
                      </span>
                    )}
                    小計
                  </td>
                  <td className="num py-1.5 text-right font-semibold">{yen(sub)}</td>
                  <td colSpan={showCost ? 3 : 2} />
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {!locked && (
        <div className="mt-3 flex items-center gap-2">
          <span className="text-sm text-muted">工事区分を追加：</span>
          <Select value="" onChange={(e) => setAddCat(e.target.value as WorkCategory)} className="h-9 w-48 text-sm">
            <option value="">選択…</option>
            {WORK_CATEGORIES.filter((c) => !cats.includes(c)).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </div>
      )}
    </div>
  );
}

function AddLine({ cat, workItems, paints, onAdd }: { cat: WorkCategory; workItems: WorkItem[]; paints: Paint[]; onAdd: (l: EstimateLine) => void }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        ＋ 明細を追加
      </Button>
    );
  const items = workItems.filter((w) => w.active && w.category === cat);
  const ps = paints.filter((p) => p.active && (cat === "外壁工事" ? p.target === "外壁" : cat === "屋根工事" ? p.target === "屋根" : p.target === "付帯"));
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Select
        value=""
        onChange={(e) => {
          const v = e.target.value;
          if (v === "manual") onAdd({ id: uid("ln"), category: cat, name: "", spec: [], qty: null, unit: "式", unitPrice: null, costUnitPrice: null, origin: "手入力", confirmed: false, qtySource: "未確定" });
          else if (v.startsWith("wi:")) onAdd(lineFromWorkItem(workItems.find((w) => w.id === v.slice(3))!, {}));
          else if (v.startsWith("pt:")) onAdd(lineFromPaint(paints.find((p) => p.id === v.slice(3))!, null, cat, 2));
          setOpen(false);
        }}
        className="h-9 w-64 text-sm"
      >
        <option value="">マスターから選択…</option>
        <option value="manual">（手入力の行）</option>
        {items.map((w) => (
          <option key={w.id} value={`wi:${w.id}`}>
            {w.name}（{yen(w.unitPrice)}円/{w.unit}）
          </option>
        ))}
        {ps.map((p) => (
          <option key={p.id} value={`pt:${p.id}`}>
            塗料：{p.name}
          </option>
        ))}
      </Select>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
        取消
      </Button>
    </span>
  );
}
