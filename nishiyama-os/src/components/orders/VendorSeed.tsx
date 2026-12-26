"use client";
/**
 * 本番に置いてある協力業者の単価表（7社など）を、まだ入っていなければ自動で登録する。
 * - 入っていない業者だけ足す（同じ名前の業者があれば触らない＝画面で直した単価を消さない）
 * - 管理者が一度登録したら、その後は自動では入れない（消した業者が勝手に戻らないように）
 * - 新しい版（例：基礎塗装の単価を追加）が来たときは、今いる業者に「足りない単価の行」だけを足す
 * - 協力業者の画面では「入れ直す」ボタンも出す（同じ名前の業者は単価表を置き換える）
 */
import { useEffect, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { isCloud, sessionReady } from "@/lib/store/cloud";
import { patchSettings } from "@/lib/store/actions";
import { importSubcontractors, patchSubcontractor, type VendorFileEntry } from "@/lib/store/actions-orders";
import { uid } from "@/lib/util/id";
import { patchPaint } from "@/lib/store/actions";
import { apCostFor, type ApRow } from "@/lib/domain/cost-auto";
import { Button, Callout } from "@/components/ui";

const norm = (x: string) => x.replace(/[\s　]+/g, "").replace(/株式会社|有限会社|\(株\)|（株）/g, "");

/** 版ごとの変更（今いる業者の単価を直す・業者を足す）。その版をまだ入れていないときに1回だけ */
export type SeedChange = { version: number; prices?: { rule: string; keyword?: string; unitPrice: number; name?: string }[]; vendors?: string[] };
type Seed = { vendors: VendorFileEntry[]; version: number; changes?: SeedChange[]; paintCosts?: { fetchedAt?: string; rows?: ApRow[] }; costDefaults?: { version: number; values: Record<string, number | string> } };
let cache: Promise<Seed> | null = null;
let apRowsLoaded: ApRow[] = [];
/** 読み込み済みの AP ONLINE の価格表（粗利の塗料代の計算に使う） */
export const apRowsNow = (): ApRow[] => apRowsLoaded;
/** AP ONLINE の価格表を読み込む（読めたら true） */
export async function warmApRows(): Promise<boolean> {
  const rows = (await loadSeed()).paintCosts?.rows ?? [];
  const changed = rows.length !== apRowsLoaded.length;
  apRowsLoaded = rows;
  return changed;
}
function loadSeed(): Promise<Seed> {
  cache ??= (async () => {
    await sessionReady();
    if (!isCloud()) return { vendors: [], version: 0 };
    const r = await fetch("/api/vendor-seed", { cache: "no-store" });
    if (!r.ok) return { vendors: [], version: 0 };
    const j = (await r.json().catch(() => ({}))) as Partial<Seed>;
    return { vendors: Array.isArray(j.vendors) ? j.vendors : [], version: j.version ?? 1, changes: Array.isArray(j.changes) ? j.changes : [], paintCosts: j.paintCosts, costDefaults: j.costDefaults };
  })().catch(() => {
    cache = null;
    return { vendors: [], version: 0 };
  });
  return cache;
}

export function VendorSeed({ manual = false }: { manual?: boolean }) {
  const s = useAppState();
  const { me, can } = useMe();
  const [seed, setSeed] = useState<VendorFileEntry[]>([]);
  const [ver, setVer] = useState(0);
  const [changes, setChanges] = useState<SeedChange[]>([]);
  const [pc, setPc] = useState<Seed["paintCosts"]>();
  const [cd, setCd] = useState<Seed["costDefaults"]>();
  const [msg, setMsg] = useState("");
  const allowed = can("order.view") || can("estimate.viewProfit");
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void loadSeed().then((v) => {
      if (!live) return;
      setSeed(v.vendors);
      setVer(v.version);
      setChanges(v.changes ?? []);
      setPc(v.paintCosts);
      setCd(v.costDefaults);
    });
    return () => {
      live = false;
    };
  }, [allowed]);
  const admin = can("masters.edit");
  const flag = s?.settings.vendorSeedAt;
  const doneVer = s?.settings.vendorSeedVer ?? (flag ? 1 : 0);
  const subsLen = s?.subcontractors.length ?? -1;
  useEffect(() => {
    if (!s || !seed.length || doneVer >= ver) return;
    const have = new Map(s.subcontractors.map((v) => [norm(v.name), v]));
    const out: string[] = [];
    // まだ自動登録していないときだけ、業者そのものを足す（消した業者が戻らないように）
    if (!flag) {
      const missing = seed.filter((v) => v?.name && !have.has(norm(v.name)));
      if (missing.length) {
        const r = importSubcontractors(missing);
        out.push(`協力業者 ${r.added}社（${missing.map((v) => v.name).join("・")}）の単価表を登録しました。`);
      }
    }
    // 版ごとの変更：単価を直す・業者を足す（その版をまだ入れていないときだけ）
    for (const ch of changes.filter((c) => c.version > doneVer)) {
      let fixed = 0;
      for (const sub of s.subcontractors)
        for (const pr of ch.prices ?? []) {
          const rows = sub.priceList.filter((x) => x.rule === pr.rule && (!pr.keyword || x.keywords.some((k) => k.includes(pr.keyword!)) || x.name.includes(pr.keyword)));
          if (!rows.length || rows.every((x) => x.unitPrice === pr.unitPrice && (!pr.name || x.name === pr.name))) continue;
          fixed += rows.length;
          patchSubcontractor(sub.id, (x) => {
            for (const r of x.priceList) if (rows.some((y) => y.id === r.id)) Object.assign(r, { unitPrice: pr.unitPrice }, pr.name ? { name: pr.name } : {});
          }, `単価表を更新：${pr.name ?? pr.rule} ${pr.unitPrice.toLocaleString()}円`);
        }
      if (fixed) out.push(`単価表を更新しました（${(ch.prices ?? []).map((p) => `${p.name ?? p.rule} ${p.unitPrice.toLocaleString()}円`).join("・")}）。`);
      const add = seed.filter((v) => ch.vendors?.some((n) => norm(n) === norm(v.name ?? "")) && !have.has(norm(v.name ?? "")));
      if (add.length) {
        importSubcontractors(add);
        add.forEach((v) => have.set(norm(v.name), v as never));
        out.push(`協力業者 ${add.map((v) => v.name).join("・")} を追加しました（単価は協力業者の画面で入れてください）。`);
      }
    }
    // 今いる業者に、新しい版で増えた単価の行だけを足す（画面で直した単価はそのまま）
    let addedRows = 0;
    for (const v of seed) {
      const cur = have.get(norm(v.name ?? ""));
      if (!cur || !Array.isArray(v.priceList)) continue;
      const lack = v.priceList.filter((p) => !cur.priceList.some((x) => x.rule === p.rule && (p.rule !== "keywords" || norm(x.name) === norm(p.name)) && (x.coats ?? 0) === (p.coats ?? 0)));
      if (!lack.length) continue;
      addedRows += lack.length;
      patchSubcontractor(cur.id, (x) => void x.priceList.push(...lack.map((p) => ({ ...p, id: uid("vp"), keywords: p.keywords ?? [] }))), "単価表に新しい項目を追加");
    }
    if (addedRows) out.push(`単価表に新しい項目（${[...new Set(seed.flatMap((v) => v.priceList ?? []).filter((p) => p.rule === "foundation").map((p) => p.name))].join("・") || "追加分"}など）を足しました。`);
    if (out.length) setMsg(out.join(" "));
    if (admin) patchSettings({ vendorSeedAt: flag ?? new Date().toISOString(), vendorSeedVer: ver });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed.length, ver, doneVer, flag, admin, subsLen, changes.length]);

  // 塗料マスターの仕入原価を AP ONLINE の価格に合わせる（管理者・取得日ごとに1回）
  const pcVer = pc?.fetchedAt ?? "";
  useEffect(() => {
    if (!s || !admin || !pc?.rows?.length || s.settings.paintCostVer === pcVer) return;
    const changed: string[] = [];
    for (const p of s.paints) {
      const hit = apCostFor(p, pc.rows);
      if (!hit || hit.price === p.costPerCan) continue;
      patchPaint(p.id, { costPerCan: hit.price }, `仕入原価をAP ONLINEの価格（${pcVer}）に合わせる：${hit.label}`);
      changed.push(`${p.name.normalize("NFKC")} ${hit.price.toLocaleString()}円`);
    }
    patchSettings({ paintCostVer: pcVer });
    if (changed.length) setMsg((m) => `${m ? `${m} ` : ""}塗料${changed.length}品の仕入原価をAP ONLINEの価格（${pcVer}取得）に合わせました。`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pcVer, admin, s?.settings.paintCostVer, s?.paints.length]);

  // 原価の標準値（例：シール材の商品と1箱の値段）を本番の設定から入れる（管理者・版ごとに1回）
  useEffect(() => {
    if (!s || !admin || !cd?.values || (s.settings.costSeedVer ?? 0) >= cd.version) return;
    const cur = s.settings.costDefaults ?? { iekarte: 6500, scaffoldPerM2: 550 };
    patchSettings({ costDefaults: { ...cur, ...cd.values } as typeof cur, costSeedVer: cd.version });
    const label = typeof cd.values.sealLabel === "string" ? cd.values.sealLabel : "";
    if (label) setMsg((m) => `${m ? `${m} ` : ""}シール材の原価を「${label}」1箱${Number(cd.values.sealBox).toLocaleString()}円にしました。`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cd?.version, admin, s?.settings.costSeedVer]);

  if (!s || !allowed) return null;
  return (
    <>
      {msg && (
        <div className="mb-3">
          <Callout tone="ok">{msg}</Callout>
        </div>
      )}
      {manual && seed.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">登録済みの単価表：{seed.map((v) => v.name).join("・")}</span>
          <Button
            size="sm"
            onClick={() => {
              if (!confirm(`${seed.length}社の単価表を入れ直します。同じ名前の業者は、単価表がこの内容に置き換わります。よろしいですか？`)) return;
              const r = importSubcontractors(seed);
              setMsg(`単価表を入れ直しました（新規 ${r.added}社・更新 ${r.updated}社）。`);
            }}
          >
            単価表（{seed.length}社）を入れ直す
          </Button>
        </div>
      )}
    </>
  );
}

/** AP ONLINE の価格表（原価を見られる人だけ。取り込んだ見積の塗料の原価に使う） */
export function useApRows(enabled = true): ApRow[] {
  const [rows, setRows] = useState<ApRow[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void loadSeed().then((v) => alive && setRows(v.paintCosts?.rows ?? []));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return rows;
}
