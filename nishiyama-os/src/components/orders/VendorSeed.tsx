"use client";
/**
 * 本番に置いてある協力業者の単価表（7社など）を、まだ入っていなければ自動で登録する。
 * - 入っていない業者だけ足す（同じ名前の業者があれば触らない＝画面で直した単価を消さない）
 * - 管理者が一度登録したら、その後は自動では入れない（消した業者が勝手に戻らないように）
 * - 協力業者の画面では「入れ直す」ボタンも出す（同じ名前の業者は単価表を置き換える）
 */
import { useEffect, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { isCloud, sessionReady } from "@/lib/store/cloud";
import { patchSettings } from "@/lib/store/actions";
import { importSubcontractors, type VendorFileEntry } from "@/lib/store/actions-orders";
import { Button, Callout } from "@/components/ui";

const norm = (x: string) => x.replace(/[\s　]+/g, "").replace(/株式会社|有限会社|\(株\)|（株）/g, "");

let cache: Promise<VendorFileEntry[]> | null = null;
function loadSeed(): Promise<VendorFileEntry[]> {
  cache ??= (async () => {
    await sessionReady();
    if (!isCloud()) return [];
    const r = await fetch("/api/vendor-seed", { cache: "no-store" });
    if (!r.ok) return [];
    const j = (await r.json().catch(() => ({}))) as { vendors?: VendorFileEntry[] };
    return Array.isArray(j.vendors) ? j.vendors : [];
  })().catch(() => {
    cache = null;
    return [];
  });
  return cache;
}

export function VendorSeed({ manual = false }: { manual?: boolean }) {
  const s = useAppState();
  const { me, can } = useMe();
  const [seed, setSeed] = useState<VendorFileEntry[]>([]);
  const [msg, setMsg] = useState("");
  const allowed = can("order.view");
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void loadSeed().then((v) => live && setSeed(v));
    return () => {
      live = false;
    };
  }, [allowed]);
  const admin = me?.role === "admin";
  const flag = s?.settings.vendorSeedAt;
  const subsLen = s?.subcontractors.length ?? -1;
  useEffect(() => {
    if (!s || !seed.length || flag) return;
    const have = new Set(s.subcontractors.map((v) => norm(v.name)));
    const missing = seed.filter((v) => v?.name && !have.has(norm(v.name)));
    if (missing.length) {
      const r = importSubcontractors(missing);
      setMsg(`協力業者 ${r.added}社（${missing.map((v) => v.name).join("・")}）の単価表を登録しました。`);
    }
    if (admin) patchSettings({ vendorSeedAt: new Date().toISOString() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed.length, flag, admin, subsLen]);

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
