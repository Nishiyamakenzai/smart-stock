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
import { STOCK_GROUPS, groupStock, productOf, stockGroupOf, type GroupBucket } from "@/lib/domain/stock-groups";
import { Badge, Button, Callout, Card, Empty, Field, Input, Modal, NumberInput, PageHeader, Select, cx } from "@/components/ui";
import { jpDate, todayIso } from "@/lib/util/id";

export default function StockPage() {
  const s = useAppState();
  const { can } = useMe();
  const ss = useSmartStock();
  const admin = can("masters.edit");
  const [q, setQ] = useState("");
  const [copied, setCopied] = useState(false);
  const [move, setMove] = useState<{ item: SsItem; type: "in" | "out" } | null>(null);
  const [edit, setEdit] = useState<SsItem | "new" | null>(null);
  const [group, setGroup] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (k: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const calc = useMemo(() => {
    if (!s || !ss.snap) return null;
    return allocate({ items: ss.snap.items, links: s.settings.stockLinks, contracts: s.contracts, estimates: s.estimates, cases: s.cases, paints: s.paints });
  }, [s, ss.snap]);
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

  const items = (ss.snap?.items ?? []).filter((i) => !q || itemLabel(i).normalize("NFKC").toLowerCase().includes(q.normalize("NFKC").toLowerCase()));
  const groupOv = s.settings.stockGroups ?? {};
  const setGroupOv = (itemId: string, g: string) => {
    const next = { ...groupOv };
    if (g) next[itemId] = g;
    else delete next[itemId];
    patchSettings({ stockGroups: next });
  };
  const groupsAll = groupStock(ss.snap?.items ?? [], groupOv);
  const groups = groupStock(items, groupOv);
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
      <ConnectCard admin={admin} />
      {ss.error && (
        <div className="mt-3">
          <Callout tone="danger">{ss.error}</Callout>
        </div>
      )}
      {ss.snap && (
        <>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card title="注文が必要なもの（進行中の現場）" className="lg:col-span-1">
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
              className="lg:col-span-2"
              action={
                <div className="flex flex-wrap gap-2">
                  {admin && unlinked > 0 && (
                    <Button size="sm" onClick={autoLink}>
                      塗料のひも付けをおまかせ（{unlinked}件）
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setEdit("new")}>
                    ＋ 品目を追加
                  </Button>
                </div>
              }
            >
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="色番号・色名・塗料名で絞り込み" className="mb-3" />
              {!items.length && <p className="text-sm text-muted">品目がありません。</p>}
              <GroupTiles groups={groupsAll} active={group} onPick={(g) => setGroup(g === group ? "" : g)} />
              <div className="mt-4 space-y-5">
                {groups
                  .filter((g) => !group || g.group === group)
                  .map((g) => (
                    <section key={g.group}>
                      <h3 className="mb-2 flex flex-wrap items-baseline gap-2 border-b border-line pb-1">
                        <span className="text-base font-bold">{g.group}</span>
                        <span className="text-xs text-muted">
                          {g.products.length}種類・{g.count}色・合計 {g.total}
                          {g.unit}
                        </span>
                        {g.low > 0 && <Badge tone="warn">残りわずか {g.low}</Badge>}
                      </h3>
                      <div className="space-y-2">
                        {g.products.map((p) => {
                          const key = `${g.group}|${p.name}`;
                          const isOpen = open.has(key) || !!q;
                          return (
                            <div key={key} className="rounded-xl border border-line">
                              <button type="button" className="flex w-full flex-wrap items-center gap-2 px-3 py-2.5 text-left" aria-expanded={isOpen} onClick={() => toggle(key)}>
                                <span className="text-xs text-muted">{isOpen ? "▼" : "▶"}</span>
                                <span className="font-semibold">{p.name}</span>
                                <span className="text-xs text-muted">
                                  {p.items.length}色・{p.total}
                                  {p.unit}
                                </span>
                                {p.low > 0 && <Badge tone="warn">残りわずか {p.low}</Badge>}
                                <span className="flex w-full flex-wrap gap-1.5 sm:ml-auto sm:w-auto">
                                  {p.items.map((it) => (
                                    <span key={it.id} title={`${it.colorCode} ${it.colorName} ${it.stock}${it.unit}`} className="inline-flex items-center gap-1 rounded-full border border-line px-1.5 py-0.5 text-xs">
                                      <span className="h-3.5 w-3.5 rounded-full border border-line" style={{ background: it.colorHex || "#ccc" }} />
                                      <span className="max-w-[7rem] truncate">{it.colorName || it.colorCode}</span>
                                      <b className="num">{it.stock}</b>
                                    </span>
                                  ))}
                                </span>
                              </button>
                              {isOpen && (
                                <ul className="divide-y divide-line border-t border-line px-3">
                                  {p.items.map((it) => {
              const al = calc?.allocations.filter((a) => a.itemId === it.id) ?? [];
                      const reserved = Math.round(al.reduce((n, a) => n + a.cans, 0) * 100) / 100;
                      const free = Math.round((it.stock - reserved) * 100) / 100;
                      const low = it.minStock !== undefined && it.minStock > 0 && it.stock <= it.minStock;
                      return (
                        <li key={it.id} className="py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="h-6 w-6 shrink-0 rounded-md border border-line" style={{ background: it.colorHex || "#ccc" }} />
                            <span className="font-semibold">
                              {it.colorCode} {it.colorName}
                            </span>
                            {productOf(it).gloss && <Badge>{productOf(it).gloss}</Badge>}
                            {it.category && <span className="text-xs text-muted">スマートストックの区分：{it.category}</span>}
                            {low && <Badge tone="warn">残りわずか</Badge>}
                            <span className="num ml-auto text-right">
                              <b className="text-lg">{it.stock}</b>
                              {it.unit}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <Button size="sm" onClick={() => setMove({ item: it, type: "in" })}>
                              ＋ 入庫
                            </Button>
                            <Button size="sm" onClick={() => setMove({ item: it, type: "out" })}>
                              − 出庫
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setEdit(it)}>
                              直す
                            </Button>
                          </div>
                          {al.length > 0 && (
                            <div className="mt-1 text-xs text-muted">
                              使う予定：{al.map((a) => `${caseName(a.caseId)} ${a.cans}${it.unit}`).join("、")} →{" "}
                              <b className={cx(free <= 0 ? "text-danger" : "text-ok")}>
                                空き {Math.max(0, free)}
                                {it.unit}
                              </b>
                            </div>
                          )}
                          <div className="mt-1 flex items-center gap-2 text-xs">
                            <span className="shrink-0 text-muted">この品目の塗料</span>
                            <Select value={links[it.id]?.paintId ?? (links[it.id]?.ignore ? "" : "?")} disabled={!admin} onChange={(e) => setLink(it.id, e.target.value)} className="h-9 max-w-[22rem] text-xs">
                              <option value="?" disabled>
                                （未設定）{guessPaint(it, s.paints) ? ` 候補：${paintLabel(guessPaint(it, s.paints)!)}` : ""}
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
                          </div>
                          {admin && (
                            <div className="mt-1 flex items-center gap-2 text-xs">
                              <span className="shrink-0 text-muted">表示する区分</span>
                              <Select value={groupOv[it.id] ?? ""} onChange={(e) => setGroupOv(it.id, e.target.value)} className="h-9 max-w-[22rem] text-xs">
                                <option value="">自動（{stockGroupOf(it)}）</option>
                                {STOCK_GROUPS.map((g) => (
                                  <option key={g} value={g}>
                                    {g}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          )}
                        </li>
                      );
                                  })}
                                </ul>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
              </div>
            </Card>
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
      {edit && <ItemModal item={edit === "new" ? null : edit} admin={admin} onClose={() => setEdit(null)} />}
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

const TILE_COLOR: Record<string, string> = {
  外壁用上塗材: "#3b82f6",
  屋根用上塗材: "#b45309",
  下塗材: "#9ca3af",
  付帯部用塗料: "#7c3aed",
  シーリング材: "#0d9488",
  防水材: "#0284c7",
};

/** 区分ごとの入口（押すとその区分だけを表示。もう一度押すと全部に戻る） */
function GroupTiles({ groups, active, onPick }: { groups: GroupBucket[]; active: string; onPick: (g: string) => void }) {
  if (!groups.length) return null;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {groups.map((g) => (
        <button
          key={g.group}
          type="button"
          aria-pressed={active === g.group}
          onClick={() => onPick(g.group)}
          className={cx("rounded-xl border px-3 py-2 text-left transition", active === g.group ? "border-accent bg-accent/10 ring-2 ring-accent/30" : "border-line hover:bg-black/5")}
        >
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: TILE_COLOR[g.group] ?? "#6b7280" }} />
            <span className="truncate text-sm font-bold">{g.group}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
            <span>
              <b className="num text-base text-fg">{g.total}</b>
              {g.unit}
            </span>
            <span>
              {g.products.length}種類・{g.count}色
            </span>
          </div>
          {g.low > 0 && <div className="mt-0.5 text-xs font-semibold text-warn">残りわずか {g.low}色</div>}
        </button>
      ))}
      {active && (
        <button type="button" onClick={() => onPick(active)} className="rounded-xl border border-dashed border-line px-3 py-2 text-sm text-muted hover:bg-black/5">
          すべての区分を表示
        </button>
      )}
    </div>
  );
}

function MoveModal({ item, type, cases, onClose }: { item: SsItem; type: "in" | "out"; cases: { id: string; name: string }[]; onClose: () => void }) {
  const [amount, setAmount] = useState<number>(type === "out" ? 0.5 : 1);
  const [reason, setReason] = useState(type === "in" ? "入荷" : "");
  const [date, setDate] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      await stockMove(item.id, type, amount, reason.trim() || (type === "in" ? "入荷" : "使用"), date);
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
      title={`${type === "in" ? "入庫" : "出庫"}：${item.colorCode} ${item.colorName}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" disabled={busy || !(amount > 0)} onClick={save}>
            {busy ? "書き込み中…" : `${type === "in" ? "入庫" : "出庫"}する（スマートストックにも入ります）`}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted">
        いまの在庫 {item.stock}
        {item.unit} → {type === "in" ? Math.round((item.stock + (amount || 0)) * 100) / 100 : Math.max(0, Math.round((item.stock - (amount || 0)) * 100) / 100)}
        {item.unit}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={`数量（${item.unit}）`}>
          <NumberInput value={amount} step={0.1} min={0} onChange={(v) => setAmount(v ?? 0)} />
        </Field>
        <Field label="日付">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label={type === "in" ? "メモ（仕入先など）" : "どこで使ったか"} className="mt-3">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} list="move-cases" placeholder={type === "out" ? "例：〇〇様邸で使用" : "例：入荷"} />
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

function ItemModal({ item, admin, onClose }: { item: SsItem | null; admin: boolean; onClose: () => void }) {
  const [v, setV] = useState({ colorCode: item?.colorCode ?? "", colorName: item?.colorName ?? "", colorHex: item?.colorHex ?? "#9098A0", category: item?.category ?? "カスタム", unit: item?.unit ?? "缶", stock: item?.stock ?? 0, minStock: item?.minStock ?? 0, note: item?.note ?? "" });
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
  const save = () =>
    run(() =>
      item
        ? stockItemOps([{ op: "edit", itemId: item.id, patch: { colorName: v.colorName, colorHex: v.colorHex, category: v.category, unit: v.unit, minStock: v.minStock, note: v.note } }])
        : stockItemOps([{ op: "add", item: { id: `nos${Date.now().toString(36)}`, colorCode: v.colorCode.trim(), colorName: v.colorName.trim(), colorHex: v.colorHex, category: v.category, unit: v.unit, stock: v.stock, minStock: v.minStock, note: v.note } }]),
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={item ? `品目を直す：${item.colorCode}` : "品目を追加"}
      footer={
        <>
          {item && admin && (
            <Button variant="ghost" className="mr-auto text-danger" disabled={busy} onClick={() => confirm(`「${item.colorCode} ${item.colorName}」をスマートストックからも削除します。この品目の入出庫の履歴も消えます。よろしいですか？`) && void run(() => stockItemOps([{ op: "delete", itemId: item.id }]))}>
              削除
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" disabled={busy || !v.colorCode.trim() || !v.colorName.trim()} onClick={save}>
            {busy ? "書き込み中…" : "保存（スマートストックにも入ります）"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="色番号">
          <Input value={v.colorCode} disabled={!!item} onChange={(e) => setV({ ...v, colorCode: e.target.value })} placeholder="例：9111 / CUST-001" />
        </Field>
        <Field label="色名">
          <Input value={v.colorName} onChange={(e) => setV({ ...v, colorName: e.target.value })} />
        </Field>
        <Field label="区分">
          <Input value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} list="ss-cats" />
          <datalist id="ss-cats">
            {["外壁・屋根用", "屋根専用", "カスタム", "下塗"].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="単位">
          <Select value={v.unit} onChange={(e) => setV({ ...v, unit: e.target.value })}>
            {["缶", "kg", "L", "セット"].map((u) => (
              <option key={u}>{u}</option>
            ))}
          </Select>
        </Field>
        {!item && (
          <Field label="いまの在庫">
            <NumberInput value={v.stock} step={0.1} min={0} onChange={(x) => setV({ ...v, stock: x ?? 0 })} />
          </Field>
        )}
        <Field label="これを下回ったら知らせる">
          <NumberInput value={v.minStock} step={0.5} min={0} onChange={(x) => setV({ ...v, minStock: x ?? 0 })} />
        </Field>
        <Field label="色見本">
          <Input type="color" value={v.colorHex} onChange={(e) => setV({ ...v, colorHex: e.target.value })} className="h-11 p-1" />
        </Field>
        <Field label="メモ（塗料名・艶など）" className="sm:col-span-2">
          <Input value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="例：プラチナシリコンREVO2000-IR(艶有)" />
        </Field>
      </div>
      {item && <p className="mt-2 text-xs text-muted">在庫数は「入庫」「出庫」で変えてください（履歴が残ります）。</p>}
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
    </Modal>
  );
}
