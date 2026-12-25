"use client";
/**
 * 在庫（スマートストック連動）
 * スマートストックの在庫をそのまま読み込み、進行中の現場で使う予定の量を差し引いて
 * 「本当に使える在庫」と「注文が必要なもの」を出す。
 * ここでの入庫・出庫・品目の追加/変更は、その場でスマートストックにも書き込む（どちらで変えても同じ在庫になる）。
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe, visibleCases } from "@/lib/store/selectors";
import { patchSettings } from "@/lib/store/actions";
import { useSmartStock } from "@/lib/store/smartstock";
import { stockItemOps, stockMove } from "@/lib/store/extsync";
import { ConnectCard } from "@/components/stock/ConnectCard";
import type { SsItem } from "@/lib/domain/stock";
import { allocate, guessPaint, itemLabel, orderList, paintLabel } from "@/lib/domain/stock";
import { STOCK_GROUPS, groupStock, modernize, productOf, stockGroupOf } from "@/lib/domain/stock-groups";
import { StockBrowser } from "@/components/stock/StockBrowser";
import { Badge, Button, Callout, Card, Empty, Field, Input, Modal, NumberInput, PageHeader, Select, cx } from "@/components/ui";
import { jpDate, todayIso } from "@/lib/util/id";

export default function StockPage() {
  const s = useAppState();
  const { can } = useMe();
  const ss = useSmartStock();
  const admin = can("masters.edit");
  const [q, setQ] = useState("");
  const [copied, setCopied] = useState(false);
  const [move, setMove] = useState<{ item: SsItem; type: "in" | "out" | "set" } | null>(null);
  const [edit, setEdit] = useState<SsItem | { preset: { category: string; note: string; group: string } } | "new" | null>(null);

  const calc = useMemo(() => {
    if (!s || !ss.snap) return null;
    return allocate({ items: ss.snap.items, links: s.settings.stockLinks, contracts: s.contracts, estimates: s.estimates, cases: s.cases, paints: s.paints });
  }, [s, ss.snap]);
  const allItems = useMemo(() => modernize(ss.snap?.items ?? []), [ss.snap]);
  if (!s) return null;

  const caseName = (id: string) => {
    const c = s.cases.find((x) => x.id === id);
    return `${s.customers.find((x) => x.id === c?.customerId)?.name ?? c?.title ?? ""}様邸`;
  };
  const links = s.settings.stockLinks ?? {};
  const setLink = (itemId: string, paintId: string) => patchSettings({ stockLinks: { ...links, [itemId]: paintId ? { paintId } : { ignore: true } } });
  const autoLink = () => {
    const next = { ...links };
    for (const it of ss.snap?.items ?? []) {
      if (next[it.id]) continue;
      const p = guessPaint(it, s.paints);
      if (p) next[it.id] = { paintId: p.id };
    }
    patchSettings({ stockLinks: next });
  };

  const items = allItems.filter((i) => !q || itemLabel(i).normalize("NFKC").toLowerCase().includes(q.normalize("NFKC").toLowerCase()));
  const groupOv = s.settings.stockGroups ?? {};
  const setGroupOv = (itemId: string, g: string) => {
    const next = { ...groupOv };
    if (g) next[itemId] = g;
    else delete next[itemId];
    patchSettings({ stockGroups: next });
  };
  const groupsAll = groupStock(allItems, groupOv, ss.snap?.catalog);
  // 新しいスマートストック（塗料名・艶の欄がある）かどうか
  const modern = (ss.snap?.items ?? []).some((i) => i.paintName !== undefined) || !!ss.snap?.catalog;
  const paintNames = [...new Set([...(ss.snap?.catalog?.products.map((p) => p.name) ?? []), ...(ss.snap?.items ?? []).map((i) => i.paintName ?? "").filter(Boolean)])];
  const live = visibleCases(s)
    .filter((c) => s.contracts.some((x) => x.caseId === c.id && x.status === "締結済") && !["完工", "失注"].includes(c.status))
    .map((c) => c.id);
  const orders = calc ? orderList(live, calc.needs, ss.snap!.items, links, calc.allocations) : [];
  const orderText = orders.map((o) => `${o.paintName}${o.color ? ` ${o.color}` : ""}　${o.cans}缶（${o.cases.map(caseName).join("・")}）`).join("\n");
  const unlinked = (ss.snap?.items ?? []).filter((i) => !links[i.id]).length;

  return (
    <div className="mb-24">
      <PageHeader title="在庫（スマートストック連動）" subtitle="スマートストックの在庫と連動しています。ここで入庫・出庫・品目の追加をするとスマートストックにも入り、スマートストックで変えたものもここに出ます。ほかの現場で使う予定の分を差し引いた「使える在庫」と「注文が必要なもの」も出します。" />
      {ss.snap && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-ok/30 bg-ok/5 px-3 py-2 text-sm">
          <Badge tone="ok">● 連動中</Badge>
          <span>
            スマートストックの<b>全{ss.snap.items.length}品目</b>をすべて紐付けています（最終読み込み {new Date(ss.snap.fetchedAt).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}・1分ごとに自動更新）
          </span>
        </div>
      )}
      {!ss.snap && <ConnectCard admin={admin} />}
      {ss.error && (
        <div className="mt-3">
          <Callout tone="danger">{ss.error}</Callout>
        </div>
      )}
      {ss.snap && (
        <>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card title="注文が必要なもの（進行中の現場）" className="order-2 lg:order-1 lg:col-span-1">
              {!orders.length ? (
                <p className="text-sm text-muted">いまの在庫で足りています（または塗料のひも付けがまだです）。</p>
              ) : (
                <>
                  <ul className="space-y-2 text-sm">
                    {orders.map((o, i) => (
                      <li key={i} className="rounded-xl bg-danger/10 px-3 py-2">
                        <div className="flex justify-between gap-2 font-semibold text-danger">
                          <span>
                            {o.paintName}
                            {o.color && <span className="ml-1 font-normal">{o.color}</span>}
                          </span>
                          <span className="shrink-0">{o.cans}缶</span>
                        </div>
                        <div className="text-xs text-muted">{o.cases.map(caseName).join("・")}</div>
                      </li>
                    ))}
                  </ul>
                  <Button
                    className="mt-3 w-full"
                    onClick={() =>
                      navigator.clipboard?.writeText(orderText).then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      })
                    }
                  >
                    {copied ? "コピーしました" : "注文リストをコピー（AP ONLINE等に貼る）"}
                  </Button>
                  <p className="mt-2 text-xs text-muted">自動では注文しません。AP ONLINE で注文して入荷したら、下の一覧の「入庫」で入れてください（スマートストックにも入ります）。</p>
                </>
              )}
            </Card>
            <Card
              title={`在庫一覧（${ss.snap.items.length}品目）`}
              className="order-1 lg:order-2 lg:col-span-2"
              action={
                <div className="flex flex-wrap gap-2">
                  {admin && unlinked > 0 && (
                    <Button size="sm" onClick={autoLink}>
                      塗料のひも付けをおまかせ（{unlinked}件）
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setEdit("new")}>
                    ＋ 塗料（色）を追加
                  </Button>
                </div>
              }
            >
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 塗料名・色名・色番号・メモでさがす" className="mb-3" />
              {!(ss.snap?.items.length) && <p className="text-sm text-muted">品目がありません。</p>}
              <StockBrowser
                groups={groupsAll}
                search={q ? items : null}
                ctx={{
                  admin,
                  reservedOf: (id) => {
                    const al = calc?.allocations.filter((a) => a.itemId === id) ?? [];
                    return { total: Math.round(al.reduce((n, a) => n + a.cans, 0) * 100) / 100, text: al.map((a) => `${caseName(a.caseId)} ${a.cans}`).join("、") };
                  },
                  onMove: (item, type) => setMove({ item, type }),
                  onEdit: (item) => setEdit(item),
                  onAdd: (preset) => setEdit({ preset }),
                  setGroupMany: (ids, g) => {
                    const next = { ...groupOv };
                    for (const id of ids) next[id] = g;
                    patchSettings({ stockGroups: next });
                  },
                }}
              />
            </Card>
          </div>
          <div className="mt-4">
            <ConnectCard admin={admin} />
          </div>
          <Card title="最近の入出庫（スマートストック）" className="mt-4">
            {!ss.snap.transactions.length && <p className="text-sm text-muted">履歴はありません。</p>}
            <ul className="divide-y divide-line text-sm">
              {ss.snap.transactions.slice(0, 15).map((t) => (
                <li key={t.id} className="flex flex-wrap gap-2 py-2">
                  <span className="text-xs text-muted">{jpDate(t.date)}</span>
                  <Badge tone={t.type === "in" ? "ok" : "info"}>{t.type === "in" ? "入庫" : "出庫"}</Badge>
                  <span>
                    {t.colorCode} {t.colorName}
                  </span>
                  <span className="num">
                    {t.amount}
                    {t.unit}
                  </span>
                  <span className="text-xs text-muted">{t.reason}</span>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
      {move && <MoveModal item={move.item} type={move.type} cases={live.map((id) => ({ id, name: caseName(id) }))} onClose={() => setMove(null)} />}
      {edit && (
        <ItemModal
          item={edit === "new" || "preset" in edit ? null : edit}
          preset={edit !== "new" && "preset" in edit ? edit.preset : undefined}
          admin={admin}
          modern={modern}
          paintNames={paintNames}
          onClose={() => setEdit(null)}
          onAdded={(it, g) => {
            if (g && stockGroupOf(it) !== g) setGroupOv(it.id, g);
          }}
          extra={
            edit !== "new" && !("preset" in edit) ? (
              <div className="mt-4 space-y-2 border-t border-line pt-3 text-sm">
                <Field label="現場の必要缶数の計算に使う塗料">
                  <Select value={links[edit.id]?.paintId ?? (links[edit.id]?.ignore ? "" : "?")} disabled={!admin} onChange={(e) => setLink(edit.id, e.target.value)}>
                    <option value="?" disabled>
                      （未設定）{guessPaint(edit, s.paints) ? ` 候補：${paintLabel(guessPaint(edit, s.paints)!)}` : ""}
                    </option>
                    <option value="">現場の計算に使わない</option>
                    {s.paints
                      .filter((p) => p.active)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {paintLabel(p)}（{p.target}・{p.canKg}kg）
                        </option>
                      ))}
                  </Select>
                </Field>
                {admin && (
                  <Field label="この画面で入れる区分">
                    <Select value={groupOv[edit.id] ?? ""} onChange={(e) => setGroupOv(edit.id, e.target.value)}>
                      <option value="">自動（{stockGroupOf(edit)}）</option>
                      {STOCK_GROUPS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                {edit.category && <p className="text-xs text-muted">スマートストックの区分：{edit.category}</p>}
              </div>
            ) : null
          }
        />
      )}
      {!ss.snap && ss.status && !ss.status.connected && (
        <div className="mt-4">
          <Empty icon="▦" title="スマートストックとまだつながっていません">
            {admin ? "上の欄から、スマートストックの ID・パスワードでつないでください。" : "管理者がつなぐと、ここに在庫が表示されます。"}
          </Empty>
        </div>
      )}
      <p className="mt-4 text-xs text-muted">
        ※「使う予定」は、契約が締結済みで完工していない現場の見積（契約プラン）から、ロス率込みの缶数を着工の早い順に割り当てて計算しています。現場ごとの内訳は各案件の
        <Link href="/andon" className="text-accent underline">
          契約・入金
        </Link>
        画面の「必要材料」に出ます。
      </p>
    </div>
  );
}

function MoveModal({ item, type: initial, cases, onClose }: { item: SsItem; type: "in" | "out" | "set"; cases: { id: string; name: string }[]; onClose: () => void }) {
  const [mode, setMode] = useState(initial);
  const [amount, setAmount] = useState<number>(initial === "out" ? 1 : 1);
  const [count, setCount] = useState<number>(item.stock);
  const [reason, setReason] = useState(initial === "in" ? "入荷" : "");
  // 「いまの数に直す」は、差の分を入庫・出庫として記録する（履歴が残る）
  const diff = Math.round((count - item.stock) * 100) / 100;
  const type: "in" | "out" = mode === "set" ? (diff >= 0 ? "in" : "out") : mode;
  const qty = mode === "set" ? Math.abs(diff) : amount;
  const [date, setDate] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      if (qty > 0) await stockMove(item.id, type, qty, reason.trim() || (mode === "set" ? "棚卸しで数を直した" : type === "in" ? "入荷" : "使用"), date);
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
      title={`${item.colorCode} ${item.colorName}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" disabled={busy || !(qty > 0)} onClick={save}>
            {busy ? "書き込み中…" : mode === "set" ? `${count}${item.unit}に直す` : `${type === "in" ? "入荷" : "使った分"}を記録する`}
          </Button>
        </>
      }
    >
      <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1 text-sm">
        {([["out", "− 使った"], ["in", "＋ 入荷"], ["set", "いまの数に直す"]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setMode(k)} className={cx("rounded-lg py-2 font-semibold", mode === k ? "bg-surface shadow" : "text-muted")}>
            {l}
          </button>
        ))}
      </div>
      <p className="mb-3 text-sm text-muted">
        いまの在庫 <b className="text-fg">{item.stock}{item.unit}</b> →{" "}
        <b className="text-fg">
          {mode === "set" ? count : type === "in" ? Math.round((item.stock + (amount || 0)) * 100) / 100 : Math.max(0, Math.round((item.stock - (amount || 0)) * 100) / 100)}
          {item.unit}
        </b>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {mode === "set" ? (
          <Field label={`数えた数（${item.unit}）`}>
            <NumberInput value={count} step={0.1} min={0} onChange={(v) => setCount(v ?? 0)} />
          </Field>
        ) : (
          <Field label={`数量（${item.unit}）`}>
            <div className="flex gap-1">
              <NumberInput value={amount} step={0.1} min={0} onChange={(v) => setAmount(v ?? 0)} />
              {[0.1, 0.2, 0.5, 1].map((n) => (
                <Button key={n} size="sm" variant={amount === n ? "primary" : "secondary"} className="h-11 shrink-0 px-2.5" onClick={() => setAmount(n)}>
                  {n}
                </Button>
              ))}
            </div>
          </Field>
        )}
        <Field label="日付">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label={mode === "set" ? "メモ" : type === "in" ? "メモ（仕入先など）" : "どこで使ったか"} className="mt-3">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} list="move-cases" placeholder={mode === "set" ? "例：棚卸し" : type === "out" ? "例：〇〇様邸で使用" : "例：入荷"} />
        <datalist id="move-cases">
          {cases.map((c) => (
            <option key={c.id} value={`${c.name}で使用`} />
          ))}
        </datalist>
      </Field>
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
    </Modal>
  );
}

const GLOSSES = ["艶有", "7分艶", "5分艶", "3分艶", "艶消"];
const UNITS = ["缶", "本", "個", "袋", "箱"];

function Chips({ value, options, onChange, label }: { value: string; options: string[]; onChange: (v: string) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)} className={cx("rounded-full border-[1.5px] px-3.5 py-1.5 text-xs font-bold", value === o ? "border-blue-500 bg-blue-500 text-white" : "border-line bg-surface text-muted")}>
          {o}
        </button>
      ))}
    </div>
  );
}

/** ⚙ 編集（スマートストックの編集と同じ：艶・単位・在庫数・メモ） */
function ItemModal({
  item,
  preset,
  admin,
  modern,
  paintNames,
  onClose,
  onAdded,
  extra,
}: {
  item: SsItem | null;
  preset?: { category: string; note: string; group: string };
  admin: boolean;
  modern: boolean;
  paintNames: string[];
  onClose: () => void;
  onAdded?: (it: SsItem, group?: string) => void;
  extra?: React.ReactNode;
}) {
  const pr = item ? productOf(item) : null;
  // 塗料名の欄がある在庫は、メモはメモ。古い在庫はメモに塗料名が入っている
  const hasPaintField = item ? item.paintName !== undefined : modern;
  const [v, setV] = useState({
    paintName: item?.paintName ?? (hasPaintField ? (preset?.note ?? "") : ""),
    gloss: item?.gloss ?? pr?.gloss ?? "艶有",
    colorCode: item?.colorCode ?? "",
    colorName: item?.colorName ?? "",
    colorHex: item?.colorHex ?? "#9098A0",
    category: item?.category ?? preset?.category ?? "カスタム",
    unit: item?.unit ?? "缶",
    stock: item?.stock ?? 0,
    minStock: item?.minStock ?? 0,
    note: item?.note ?? (hasPaintField ? "" : (preset?.note ?? "")),
  });
  const [more, setMore] = useState(!item);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const bump = (d: number) => setV((x) => ({ ...x, stock: Math.max(0, r2(x.stock + d)) }));
  const save = () =>
    run(async () => {
      if (item) {
        const patch = {
          colorName: v.colorName,
          colorHex: v.colorHex,
          category: v.category,
          unit: v.unit,
          minStock: v.minStock,
          note: v.note,
          ...(hasPaintField ? { paintName: v.paintName.trim(), gloss: v.gloss } : {}),
        };
        await stockItemOps([{ op: "edit", itemId: item.id, patch }]);
        // 在庫数の変更は、差の分を入出庫として記録する（履歴が残る）
        const diff = r2(v.stock - item.stock);
        if (diff) await stockMove(item.id, diff > 0 ? "in" : "out", Math.abs(diff), "編集で在庫数を直した", todayIso());
      } else {
        const it = {
          id: `nos${Date.now().toString(36)}`,
          colorCode: v.colorCode.trim(),
          colorName: v.colorName.trim(),
          colorHex: v.colorHex,
          category: v.category,
          unit: v.unit,
          stock: v.stock,
          minStock: v.minStock,
          note: v.note,
          ...(hasPaintField ? { paintName: v.paintName.trim(), gloss: v.gloss } : {}),
        };
        await stockItemOps([{ op: "add", item: it }]);
        onAdded?.(it, preset?.group);
      }
    });
  const title = item ? "編集" : "塗料（色）を追加";
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            閉じる
          </Button>
          {item && admin && (
            <Button variant="ghost" className="text-danger" disabled={busy} onClick={() => confirm(`「${pr?.name ?? ""} ${item.colorName}」をスマートストックからも削除します。この品目の入出庫の履歴も消えます。よろしいですか？`) && void run(() => stockItemOps([{ op: "delete", itemId: item.id }]))}>
              削除
            </Button>
          )}
          <Button variant="primary" disabled={busy || (!item && !v.colorCode.trim() && !v.colorName.trim()) || (hasPaintField && !v.paintName.trim())} onClick={save}>
            {busy ? "書き込み中…" : "保存する"}
          </Button>
        </>
      }
    >
      {item && (
        <div className="mb-4 flex items-center gap-3 rounded-xl bg-surface-2 p-3">
          <span className="h-11 w-11 shrink-0 rounded-lg border border-black/10" style={{ background: v.colorHex }} />
          <div className="min-w-0">
            <div className="truncate font-extrabold">{hasPaintField ? v.paintName || "（塗料名なし）" : pr?.name}</div>
            <div className="truncate text-sm text-muted">
              {item.colorName || "色指定なし"}
              {item.colorCode && <span className="ml-1.5 text-xs">{item.colorCode}</span>}
            </div>
          </div>
        </div>
      )}
      <div className="space-y-4">
        {hasPaintField && (!item || more) && (
          <Field label="塗料名">
            <Input value={v.paintName} onChange={(e) => setV({ ...v, paintName: e.target.value })} list="ss-paints" placeholder="例：超低汚染プラチナリファイン2000MF-IR" />
            <datalist id="ss-paints">
              {paintNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </Field>
        )}
        {!item && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="色番号">
              <Input value={v.colorCode} onChange={(e) => setV({ ...v, colorCode: e.target.value })} placeholder="例：RF-120" />
            </Field>
            <Field label="色名">
              <Input value={v.colorName} onChange={(e) => setV({ ...v, colorName: e.target.value })} />
            </Field>
          </div>
        )}
        {hasPaintField && (
          <Field label="艶">
            <Chips label="艶" value={v.gloss} options={GLOSSES} onChange={(gloss) => setV({ ...v, gloss })} />
          </Field>
        )}
        <Field label="単位">
          <Chips label="単位" value={v.unit} options={UNITS.includes(v.unit) ? UNITS : [...UNITS, v.unit]} onChange={(unit) => setV({ ...v, unit })} />
        </Field>
        <Field label={item ? `在庫数（いま ${item.stock}${item.unit}）` : "在庫数"}>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => bump(-1)} className="grid h-11 w-11 place-items-center rounded-xl border border-line text-xl font-bold" aria-label="1減らす">
              −
            </button>
            <button type="button" onClick={() => bump(-0.1)} className="grid h-11 w-12 place-items-center rounded-xl border border-line text-sm font-bold" aria-label="0.1減らす">
              −0.1
            </button>
            <div className="w-24">
              <NumberInput value={v.stock} step={0.1} min={0} onChange={(x) => setV({ ...v, stock: x ?? 0 })} />
            </div>
            <span className="text-sm text-muted">{v.unit}</span>
            <button type="button" onClick={() => bump(0.1)} className="grid h-11 w-12 place-items-center rounded-xl border border-line text-sm font-bold" aria-label="0.1増やす">
              ＋0.1
            </button>
            <button type="button" onClick={() => bump(1)} className="grid h-11 w-11 place-items-center rounded-xl border border-line text-xl font-bold" aria-label="1増やす">
              ＋
            </button>
          </div>
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={() => bump(-0.5)}>
              −0.5{v.unit}
            </Button>
            <Button size="sm" onClick={() => bump(0.5)}>
              ＋0.5{v.unit}
            </Button>
          </div>
          {item && v.stock !== item.stock && <p className="mt-1 text-xs text-muted">保存すると、差の {r2(v.stock - item.stock)}{v.unit} を入出庫の履歴に残します。</p>}
        </Field>
        <Field label={hasPaintField ? "メモ（置き場所など）" : "メモ（塗料名・艶も入れるとわかりやすい）"}>
          <textarea
            value={v.note}
            onChange={(e) => setV({ ...v, note: e.target.value })}
            rows={2}
            className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-base"
            placeholder={hasPaintField ? "例：ショールーム2・倉庫の棚A" : "例：プラチナシリコンREVO2000-IR(艶有)"}
          />
        </Field>
        {item && (
          <button type="button" className="text-sm text-accent underline" onClick={() => setMore((m) => !m)}>
            {more ? "▲ 詳しい項目を閉じる" : "▼ 塗料名・色名・色見本・お知らせの数も直す"}
          </button>
        )}
        {more && (
          <div className="grid gap-3 sm:grid-cols-2">
            {item && (
              <Field label="色名">
                <Input value={v.colorName} onChange={(e) => setV({ ...v, colorName: e.target.value })} />
              </Field>
            )}
            <Field label="色見本">
              <Input type="color" value={v.colorHex} onChange={(e) => setV({ ...v, colorHex: e.target.value })} className="h-11 p-1" />
            </Field>
            <Field label="これを下回ったら知らせる">
              <NumberInput value={v.minStock} step={0.1} min={0} onChange={(x) => setV({ ...v, minStock: x ?? 0 })} />
            </Field>
            {!hasPaintField && (
              <Field label="区分">
                <Input value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} list="ss-cats" />
                <datalist id="ss-cats">
                  {["外壁・屋根用", "屋根専用", "カスタム", "下塗"].map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
            )}
          </div>
        )}
      </div>
      {extra}
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
    </Modal>
  );
}
