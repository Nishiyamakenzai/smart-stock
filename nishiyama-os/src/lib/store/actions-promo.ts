"use client";
import { getState, update } from "./state";
import { nowIso, uid } from "../util/id";
import type { PromoEvent } from "../domain/promo";

export type PromoDraft = Omit<PromoEvent, "id" | "createdAt" | "updatedAt" | "orderedAt" | "orderedBy">;

const label = (e: Pick<PromoEvent, "date" | "area" | "flyer" | "method">) => `${e.date} ${e.area} ${e.flyer}（${e.method}）`;

export function addPromo(v: PromoDraft): string {
  const t = nowIso();
  const id = uid("pr");
  const me = getState().currentUserId;
  const e: PromoEvent = { ...v, id, createdAt: t, updatedAt: t, ...(v.ordered ? { orderedAt: t, orderedBy: me } : {}) };
  update((d) => void (d.promos ??= []).push(e), { action: "販促の予定を登録", entity: "promo", entityId: id, detail: label(e) });
  return id;
}

export function savePromoEvent(id: string, v: PromoDraft) {
  const cur = getState().promos?.find((x) => x.id === id);
  if (!cur) return;
  const me = getState().currentUserId;
  update(
    (d) => {
      const e = d.promos.find((x) => x.id === id);
      if (!e) return;
      const orderedNow = !!v.ordered && !e.ordered;
      Object.assign(e, v, { updatedAt: nowIso() });
      if (orderedNow) Object.assign(e, { orderedAt: nowIso(), orderedBy: me });
      if (!v.ordered) Object.assign(e, { orderedAt: undefined, orderedBy: undefined });
    },
    { action: "販促の予定を変更", entity: "promo", entityId: id, detail: label({ ...cur, ...v }) },
  );
}

export function togglePromoOrdered(id: string) {
  const cur = getState().promos?.find((x) => x.id === id);
  if (!cur) return;
  const ordered = !cur.ordered;
  update(
    (d) => {
      const e = d.promos.find((x) => x.id === id);
      if (e) Object.assign(e, { ordered, orderedAt: ordered ? nowIso() : undefined, orderedBy: ordered ? d.currentUserId : undefined, updatedAt: nowIso() });
    },
    { action: ordered ? "チラシ業者へ依頼済みにした" : "チラシ業者への依頼を未完了に戻した", entity: "promo", entityId: id, detail: label(cur) },
  );
}

export function deletePromo(id: string) {
  const cur = getState().promos?.find((x) => x.id === id);
  update((d) => void (d.promos = d.promos.filter((x) => x.id !== id)), { action: "販促の予定を削除", entity: "promo", entityId: id, detail: cur ? label(cur) : undefined });
}

/** エリアの部数・単価を入れる（本番の設定から自動で・または管理者が直す） */
export function setPromoRates(r: import("../domain/promo").PromoRates, audit = "販促のエリア部数・単価を更新") {
  update((d) => void (d.settings.promoRates = r), { action: audit, entity: "settings" });
}
