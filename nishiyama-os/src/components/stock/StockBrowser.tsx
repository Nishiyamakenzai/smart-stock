"use client";
/**
 * 在庫を「区分 → 塗料 → 色」の順に開いて見る画面
 * 例）外壁用上塗材 を押す → 在庫にある塗料の一覧 → 塗料を押す → 色ごとに何缶あるか
 * 色のカードから、そのまま入庫・出庫・いまの数に直す（棚卸し）・名前などを直す ができる。
 */
import { useEffect, useRef, useState } from "react";
import type { SsItem } from "@/lib/domain/stock";
import { productOf, STOCK_GROUPS, type GroupBucket, type ProductBucket } from "@/lib/domain/stock-groups";
import { stockItemOps } from "@/lib/store/extsync";
import { Badge, Button, Field, Input, Modal, Select, cx } from "@/components/ui";

export const TILE_COLOR: Record<string, string> = {
  外壁用上塗材: "#3b82f6",
  屋根用上塗材: "#b45309",
  下塗材: "#9ca3af",
  付帯部用塗料: "#7c3aed",
  シーリング材: "#0d9488",
  防水材: "#0284c7",
};

export interface StockCtx {
  /** その品目を「使う予定」の量 */
  reservedOf: (itemId: string) => { total: number; text: string };
  onMove: (item: SsItem, type: "in" | "out" | "set") => void;
  onEdit: (item: SsItem) => void;
  onAdd: (preset: { category: string; note: string; group: string }) => void;
  setGroupMany: (itemIds: string[], group: string) => void;
  admin: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const isLow = (i: SsItem) => i.minStock !== undefined && i.minStock > 0 && i.stock <= i.minStock;

export function StockBrowser({ groups, search, ctx }: { groups: GroupBucket[]; search: SsItem[] | null; ctx: StockCtx }) {
  const [group, setGroup] = useState("");
  const [product, setProduct] = useState("");
  const [rename, setRename] = useState<ProductBucket | null>(null);
  // 開いたら、その中身が見えるところまで動かす
  const top = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    const el = top.current;
    if (el && el.getBoundingClientRect().top < 60) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [group, product]);

  if (search) {
    return (
      <div>
        <div className="mb-2 text-sm text-muted">見つかった色：{search.length}件</div>
        <ColorGrid items={search} ctx={ctx} showProduct />
      </div>
    );
  }

  const g = groups.find((x) => x.group === group);
  const p = g?.products.find((x) => x.name === product);

  return (
    <div ref={top} className="scroll-mt-20">
      {/* パンくず（いまどこを見ているか。押すと戻れる） */}
      <nav className="mb-3 flex flex-wrap items-center gap-1 text-sm" aria-label="在庫の場所">
        <button type="button" onClick={() => (setGroup(""), setProduct(""))} className={cx("rounded-lg px-2 py-1", g ? "text-accent hover:bg-accent/10" : "font-bold")}>
          在庫の区分
        </button>
        {g && (
          <>
            <span className="text-muted">›</span>
            <button type="button" onClick={() => setProduct("")} className={cx("rounded-lg px-2 py-1", p ? "text-accent hover:bg-accent/10" : "font-bold")}>
              {g.group}
            </button>
          </>
        )}
        {p && (
          <>
            <span className="text-muted">›</span>
            <span className="px-2 py-1 font-bold">{p.name}</span>
          </>
        )}
      </nav>

      {/* ① 区分 */}
      {!g && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {groups.map((x) => (
            <button key={x.group} type="button" onClick={() => setGroup(x.group)} className="group rounded-2xl border border-line bg-surface p-3 text-left transition hover:border-accent hover:bg-accent/5 active:scale-[.99]">
              <div className="flex items-center gap-2">
                <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: TILE_COLOR[x.group] ?? "#6b7280" }} />
                <span className="min-w-0 flex-1 truncate font-bold">{x.group}</span>
                <span className="text-muted group-hover:text-accent">›</span>
              </div>
              <div className="mt-2 flex items-baseline gap-1">
                <b className="num text-2xl">{x.total}</b>
                <span className="text-sm text-muted">{x.unit}</span>
              </div>
              <div className="text-xs text-muted">
                塗料{x.products.length}種類・{x.count}色
              </div>
              {x.low > 0 && <div className="mt-1 text-xs font-semibold text-warn">残りわずか {x.low}色</div>}
            </button>
          ))}
        </div>
      )}

      {/* ② 塗料の一覧 */}
      {g && !p && (
        <div className="space-y-2">
          {g.products.map((x) => (
            <button key={x.name} type="button" onClick={() => setProduct(x.name)} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left transition hover:border-accent hover:bg-accent/5">
              <div className="min-w-0 flex-1">
                <div className="font-bold">{x.name}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                  <span>{x.items.length}色</span>
                  {[...new Set(x.items.map((i) => productOf(i).gloss).filter(Boolean))].map((gl) => (
                    <Badge key={gl}>{gl}</Badge>
                  ))}
                  {x.low > 0 && <span className="font-semibold text-warn">残りわずか {x.low}色</span>}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {x.items.slice(0, 16).map((i) => (
                    <span key={i.id} title={`${i.colorCode} ${i.colorName} ${i.stock}${i.unit}`} className="h-4 w-4 rounded-full border border-line" style={{ background: i.colorHex || "#ccc" }} />
                  ))}
                  {x.items.length > 16 && <span className="text-xs text-muted">ほか{x.items.length - 16}色</span>}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <b className="num text-xl">{x.total}</b>
                <span className="text-sm text-muted">{x.unit}</span>
              </div>
              <span className="text-muted">›</span>
            </button>
          ))}
          <Button className="w-full" onClick={() => ctx.onAdd({ category: g.products[0]?.items[0]?.category ?? "カスタム", note: "", group: g.group })}>
            ＋ この区分に塗料（色）を追加
          </Button>
        </div>
      )}

      {/* ③ 色ごとの缶数 */}
      {g && p && (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="text-sm text-muted">
              {p.items.length}色・合計 <b className="num text-base text-fg">{p.total}</b>
              {p.unit}
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => ctx.onAdd({ category: p.items[0]?.category ?? "カスタム", note: p.items[0]?.note ?? p.name, group: g.group })}>
                ＋ 色を追加
              </Button>
              {ctx.admin && (
                <Button size="sm" onClick={() => setRename(p)}>
                  塗料名・区分を直す
                </Button>
              )}
            </div>
          </div>
          <ColorGrid items={p.items} ctx={ctx} />
        </div>
      )}

      {rename && g && (
        <ProductModal
          p={rename}
          group={g.group}
          onClose={() => setRename(null)}
          onDone={(name, ng) => {
            setRename(null);
            if (ng !== g.group) {
              ctx.setGroupMany(
                rename.items.map((i) => i.id),
                ng,
              );
              setGroup(ng);
            }
            setProduct(name);
          }}
        />
      )}
    </div>
  );
}

function ColorGrid({ items, ctx, showProduct }: { items: SsItem[]; ctx: StockCtx; showProduct?: boolean }) {
  if (!items.length) return <p className="text-sm text-muted">色がありません。</p>;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
      {items.map((it) => {
        const rs = ctx.reservedOf(it.id);
        const free = r2(it.stock - rs.total);
        const low = isLow(it);
        const pr = productOf(it);
        return (
          <div key={it.id} className={cx("flex flex-col overflow-hidden rounded-2xl border bg-surface", low ? "border-warn" : "border-line")}>
            <button type="button" onClick={() => ctx.onEdit(it)} className="h-10 w-full border-b border-line" style={{ background: it.colorHex || "#ccc" }} aria-label={`${it.colorCode} ${it.colorName} を直す`} />
            <div className="flex flex-1 flex-col p-2.5">
              {showProduct && <div className="truncate text-[11px] text-muted">{pr.name}</div>}
              <div className="text-xs text-muted">{it.colorCode}</div>
              <div className="truncate font-semibold" title={it.colorName}>
                {it.colorName || "（色名なし）"}
              </div>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {pr.gloss && <Badge>{pr.gloss}</Badge>}
                {low && <Badge tone="warn">残りわずか</Badge>}
              </div>
              <button type="button" onClick={() => ctx.onMove(it, "set")} className="mt-1 flex items-baseline gap-1 self-start rounded-lg px-1 hover:bg-black/5" title="押すと、いまの数に直せます（棚卸し）">
                <b className="num text-3xl leading-tight">{it.stock}</b>
                <span className="text-sm text-muted">{it.unit}</span>
              </button>
              {rs.total > 0 && (
                <div className="text-[11px] text-muted" title={rs.text}>
                  予定 {rs.total} → <b className={free <= 0 ? "text-danger" : "text-ok"}>空き {Math.max(0, free)}</b>
                </div>
              )}
              <div className="mt-auto grid grid-cols-[1fr_1fr_auto] gap-1 pt-2">
                <Button size="sm" onClick={() => ctx.onMove(it, "out")} aria-label={`${it.colorName}を出庫`}>
                  − 使った
                </Button>
                <Button size="sm" onClick={() => ctx.onMove(it, "in")} aria-label={`${it.colorName}を入庫`}>
                  ＋ 入荷
                </Button>
                <Button size="sm" variant="ghost" onClick={() => ctx.onEdit(it)} aria-label={`${it.colorName}を直す`}>
                  ✎
                </Button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** 塗料名（メモ）を全部の色でまとめて直す・区分を移す */
function ProductModal({ p, group, onClose, onDone }: { p: ProductBucket; group: string; onClose: () => void; onDone: (name: string, group: string) => void }) {
  const [name, setName] = useState(p.name.startsWith("（") ? "" : p.name);
  const [g, setG] = useState(group);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      const n = name.trim();
      if (n && n !== p.name) {
        await stockItemOps(
          p.items.map((i) => {
            const gl = productOf(i).gloss;
            return { op: "edit" as const, itemId: i.id, patch: { note: gl ? `${n}(${gl})` : n } };
          }),
        );
      }
      onDone(n || p.name, g);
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
      title="塗料名・区分を直す"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void save()}>
            {busy ? "書き込み中…" : `${p.items.length}色まとめて直す`}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="塗料名（艶はそれぞれの色のまま残します）">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例：プラチナシリコンREVO2000-IR" />
        </Field>
        <Field label="区分">
          <Select value={g} onChange={(e) => setG(e.target.value)}>
            {[...new Set([group, ...STOCK_GROUPS])].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <p className="text-xs text-muted">塗料名はスマートストックの「メモ」にも入ります。区分はこの画面の見せ方だけで、スマートストックの区分は変えません。</p>
        {err && <p className="text-sm text-danger">{err}</p>}
      </div>
    </Modal>
  );
}
