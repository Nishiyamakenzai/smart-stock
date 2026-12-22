"use client";
/**
 * 在庫を「区分 → 塗料 → 色」の順に開いて見る画面（スマートストックと同じ並び）
 * 例）外壁用上塗材（34種・117品目）→ 超低汚染プラチナリファイン2000MF-IR（30品目・17.7缶）→ 色ごとの缶数
 * 色の行から、入庫（＋）・出庫（−）・いまの数に直す（数字を押す）・⚙で艶/単位/在庫数/メモ を直せる。
 */
import { useState } from "react";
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
  const [chip, setChip] = useState("すべて");
  const [rename, setRename] = useState<{ p: ProductBucket; group: string } | null>(null);

  if (search) {
    return (
      <div>
        <div className="mb-2 text-sm text-muted">見つかった色：{search.length}件</div>
        <div className="overflow-hidden rounded-xl border border-line">
          {search.map((it) => (
            <ColorRow key={it.id} it={it} ctx={ctx} showProduct />
          ))}
        </div>
      </div>
    );
  }

  const shown = chip === "すべて" ? groups : groups.filter((g) => g.group === chip);
  return (
    <div>
      {/* 区分のチップ（スマートストックと同じ） */}
      <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="区分">
        {["すべて", ...groups.map((g) => g.group)].map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={chip === c}
            onClick={() => setChip(c)}
            className={cx("shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold", chip === c ? "border-blue-800 bg-blue-800 text-white" : "border-line bg-surface text-muted")}
          >
            {c}
          </button>
        ))}
      </div>
      {shown.map((g, i) => (
        <Section key={`${chip}:${g.group}`} g={g} defaultOpen={i === 0 || chip !== "すべて"} ctx={ctx} onRename={(p) => setRename({ p, group: g.group })} />
      ))}
      {rename && (
        <ProductModal
          p={rename.p}
          group={rename.group}
          onClose={() => setRename(null)}
          onDone={(_name, ng) => {
            if (ng !== rename.group)
              ctx.setGroupMany(
                rename.p.items.map((i) => i.id),
                ng,
              );
            setRename(null);
          }}
        />
      )}
    </div>
  );
}

/** 区分（例：外壁用上塗材 34種・117品目）。押すと開く */
function Section({ g, defaultOpen, ctx, onRename }: { g: GroupBucket; defaultOpen: boolean; ctx: StockCtx; onRename: (p: ProductBucket) => void }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cx("flex min-h-[52px] w-full items-center gap-2.5 px-4 py-3 text-left text-white", open ? "rounded-t-xl bg-gradient-to-br from-blue-800 to-blue-600" : "rounded-xl bg-slate-700")}
      >
        <span className="h-7 w-1.5 shrink-0 rounded-full" style={{ background: TILE_COLOR[g.group] ?? "#cbd5e1" }} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-extrabold">{g.group}</div>
          <div className="mt-0.5 text-[11px] text-white/70">
            {g.products.length}種 · {g.count}品目 · {g.total}
            {g.unit}
            {g.low > 0 && <span className="ml-1.5 font-bold text-amber-300">残りわずか{g.low}</span>}
          </div>
        </div>
        <span className={cx("shrink-0 text-white/80 transition-transform", open && "rotate-180")}>▼</span>
      </button>
      {open && (
        <div className="space-y-2 rounded-b-xl border-[1.5px] border-t-0 border-line bg-surface-2 p-1.5 sm:p-2.5">
          {g.products.map((p) => (
            <ProductRow key={p.name} p={p} ctx={ctx} onRename={() => onRename(p)} group={g.group} />
          ))}
          <Button size="sm" className="w-full" onClick={() => ctx.onAdd({ category: g.products[0]?.items[0]?.category ?? "カスタム", note: "", group: g.group })}>
            ＋ この区分に塗料（色）を追加
          </Button>
        </div>
      )}
    </div>
  );
}

/** 塗料（例：超低汚染プラチナリファイン2000MF-IR 30品目・17.7缶）。押すと色ごとの缶数が出る */
function ProductRow({ p, ctx, onRename, group }: { p: ProductBucket; ctx: StockCtx; onRename: () => void; group: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-h-[56px] w-full items-center gap-2.5 px-3 py-2.5 text-left">
        {p.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.image} alt="" className="h-10 w-10 shrink-0 rounded-lg border border-line object-cover" />
        ) : (
          <span className="grid h-10 w-10 shrink-0 grid-cols-2 gap-0.5 overflow-hidden rounded-lg border border-line p-0.5" aria-hidden>
            {p.items.slice(0, 4).map((i) => (
              <span key={i.id} className="rounded-sm" style={{ background: i.colorHex || "#ccc" }} />
            ))}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-extrabold" title={p.name}>
            {p.name}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted">
            <span>
              {p.items.length}品目 · <b className="num text-fg">{p.total}</b>
              {p.unit}
            </span>
            {p.low > 0 && <span className="font-semibold text-warn">残りわずか{p.low}</span>}
          </div>
        </div>
        <span className={cx("shrink-0 text-sm text-muted transition-transform", open && "rotate-180")}>▼</span>
      </button>
      {open && (
        <div className="border-t border-line">
          {p.items.map((it) => (
            <ColorRow key={it.id} it={it} ctx={ctx} />
          ))}
          <div className="flex flex-wrap gap-2 bg-surface-2 p-2">
            <Button size="sm" variant="primary" onClick={() => ctx.onAdd({ category: p.items[0]?.category ?? "カスタム", note: p.name.startsWith("（") ? "" : p.name, group })}>
              ＋ この塗料に色を追加
            </Button>
            {ctx.admin && (
              <Button size="sm" onClick={onRename}>
                塗料名・区分を直す
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** 色1つ分の行（色見本・色名・色番号・艶・缶数・＋・−・⚙） */
function ColorRow({ it, ctx, showProduct }: { it: SsItem; ctx: StockCtx; showProduct?: boolean }) {
  const rs = ctx.reservedOf(it.id);
  const free = r2(it.stock - rs.total);
  const low = isLow(it);
  const pr = productOf(it);
  const memo = it.paintName !== undefined ? it.note?.trim() : "";
  return (
    <div className={cx("flex items-center gap-2 border-b border-line px-2 py-2 last:border-b-0 sm:gap-2.5 sm:px-3", low && "bg-warn/5")}>
      <span className="h-8 w-8 shrink-0 rounded-lg border border-black/10 sm:h-9 sm:w-9" style={{ background: it.colorHex || "#ccc" }} aria-hidden />
      <div className="min-w-0 flex-1">
        {showProduct && <div className="truncate text-[11px] text-muted">{pr.name}</div>}
        <div className="line-clamp-2 break-all text-sm font-bold leading-tight" title={it.colorName}>
          {it.colorName || "（色名なし）"}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
          {it.colorCode && <span className="text-[10px] text-muted">{it.colorCode}</span>}
          {pr.gloss && <span className="whitespace-nowrap rounded-full border border-sky-200 bg-sky-50 px-1.5 text-[10px] font-bold text-sky-700">{pr.gloss}</span>}
          {low && <Badge tone="warn">残りわずか</Badge>}
        </div>
        {memo && (
          <div className="truncate text-[11px] text-muted" title={memo}>
            📝 {memo}
          </div>
        )}
        {rs.total > 0 && (
          <div className="text-[10px] text-muted" title={rs.text}>
            予定 {rs.total} → <b className={free <= 0 ? "text-danger" : "text-ok"}>空き {Math.max(0, free)}</b>
          </div>
        )}
      </div>
      <button type="button" onClick={() => ctx.onMove(it, "set")} className="shrink-0 whitespace-nowrap rounded-lg px-0.5 text-right hover:bg-black/5" title="押すと、いまの数に直せます（棚卸し）">
        <span className="num text-lg font-black text-blue-500 sm:text-xl">{it.stock}</span>
        <span className="ml-0.5 text-[11px] text-muted">{it.unit}</span>
      </button>
      <div className="flex shrink-0 gap-0.5 sm:gap-1">
        <button type="button" onClick={() => ctx.onMove(it, "in")} aria-label={`${it.colorName}を入庫`} className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface sm:h-9 sm:w-9 text-lg font-bold text-ok">
          ＋
        </button>
        <button type="button" onClick={() => ctx.onMove(it, "out")} aria-label={`${it.colorName}を出庫`} className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface sm:h-9 sm:w-9 text-lg font-bold text-danger">
          −
        </button>
        <button type="button" onClick={() => ctx.onEdit(it)} aria-label={`${it.colorName}の編集（メモなど）`} className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface sm:h-9 sm:w-9 text-base text-muted">
          ⚙
        </button>
      </div>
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
            // 新しいスマートストックは「塗料名」の欄を直す（メモはそのまま）
            if (i.paintName !== undefined) return { op: "edit" as const, itemId: i.id, patch: { paintName: n } };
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
        <p className="text-xs text-muted">塗料名はスマートストックにも入ります。区分はこの画面の見せ方だけで、スマートストックの区分は変えません。</p>
        {err && <p className="text-sm text-danger">{err}</p>}
      </div>
    </Modal>
  );
}
