/**
 * 既存システム（スマートストック・COATEX）へ書き込むときの「差分だけ当てる」処理。
 *
 * あちらの保存の入口は「全部まとめて上書き」なので、サーバーで直前に最新を読み、
 * こちらの変更（差分）だけをそこへ当ててから書き戻す。こうすると、あちらで同じころに
 * 変えた別の内容を消さずに済む。同じ変更を2回当てても1回分にしかならないようにしてある。
 */

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const r2 = (n: number) => Math.round(n * 100) / 100;

// ───────── 在庫（スマートストック） ─────────

export interface InvItem {
  id: string;
  colorCode: string;
  colorName: string;
  colorHex: string;
  isCustom: boolean;
  category: string;
  stock: number;
  unit: string;
  minStock: number;
  note: string;
  addedAt: string;
  updatedAt: string;
  [k: string]: unknown;
}
export interface InvTx {
  id: string;
  itemId: string;
  colorCode: string;
  colorName: string;
  type: "in" | "out";
  amount: number;
  unit: string;
  reason: string;
  date: string;
  createdAt: string;
  [k: string]: unknown;
}
export interface InvData {
  items: InvItem[];
  transactions: InvTx[];
}

export type InvOp =
  /** 入庫・出庫（txId で二重に当たらない） */
  | { op: "move"; txId: string; itemId: string; type: "in" | "out"; amount: number; reason: string; date: string }
  /** 品目を追加（色番号が同じ品目があれば追加しない＝スマートストックと同じ決まり） */
  | { op: "add"; item: { id: string; colorCode: string; colorName: string; colorHex?: string; category: string; unit: string; stock?: number; minStock?: number; note?: string; paintName?: string; gloss?: string } }
  /** 品目の内容を変える（在庫数は move で変える） */
  | { op: "edit"; itemId: string; patch: { colorName?: string; colorHex?: string; minStock?: number; note?: string; unit?: string; category?: string; paintName?: string; gloss?: string } }
  | { op: "delete"; itemId: string };

export interface InvApplyResult {
  data: InvData;
  /** op ごとの結果（applied=当てた / skipped=もう当たっていた・当てる先が無い） */
  results: { op: InvOp["op"]; key: string; status: "applied" | "skipped"; why?: string }[];
}

export function applyInvOps(raw: unknown, ops: InvOp[], now: string): InvApplyResult {
  const src = isObj(raw) ? raw : {};
  const data: InvData = {
    items: (Array.isArray(src.items) ? src.items : []).filter(isObj).map((x) => ({ ...(x as InvItem) })),
    transactions: (Array.isArray(src.transactions) ? src.transactions : []).filter(isObj).map((x) => x as InvTx),
  };
  const results: InvApplyResult["results"] = [];
  for (const o of ops) {
    if (o.op === "move") {
      const it = data.items.find((x) => x.id === o.itemId);
      const amount = r2(Math.abs(Number(o.amount) || 0));
      if (data.transactions.some((t) => t.id === o.txId)) results.push({ op: o.op, key: o.txId, status: "skipped", why: "当て済み" });
      else if (!it) results.push({ op: o.op, key: o.txId, status: "skipped", why: "品目がありません" });
      else if (!amount) results.push({ op: o.op, key: o.txId, status: "skipped", why: "数量が0です" });
      else {
        // スマートストックと同じ計算（出庫で0未満にはしない）
        it.stock = o.type === "in" ? r2(it.stock + amount) : r2(Math.max(0, it.stock - amount));
        it.updatedAt = now;
        data.transactions.unshift({ id: o.txId, itemId: it.id, colorCode: it.colorCode, colorName: it.colorName, type: o.type, amount, unit: it.unit, reason: o.reason, date: o.date, createdAt: now });
        results.push({ op: o.op, key: o.txId, status: "applied" });
      }
    } else if (o.op === "add") {
      const i = o.item;
      // 塗料名のある在庫（新しいスマートストック）は「塗料名＋色番号＋艶」が同じなら同じ品目。古い在庫は色番号だけで見る
      const same = (x: InvItem) =>
        i.paintName !== undefined || typeof x.paintName === "string" ? String(x.paintName ?? "") === (i.paintName ?? "") && x.colorCode === i.colorCode && String(x.gloss ?? "") === (i.gloss ?? "") : x.colorCode === i.colorCode;
      if (data.items.some((x) => x.id === i.id || same(x))) results.push({ op: o.op, key: i.id, status: "skipped", why: "同じ塗料・色番号・艶の品目があります" });
      else {
        data.items.push({
          id: i.id,
          ...(i.paintName !== undefined ? { paintName: i.paintName, gloss: i.gloss ?? "艶有" } : {}),
          colorCode: i.colorCode,
          colorName: i.colorName,
          colorHex: i.colorHex ?? "#9098A0",
          isCustom: true,
          category: i.category || "カスタム",
          stock: r2(Math.max(0, i.stock ?? 0)),
          unit: i.unit || "缶",
          minStock: Math.max(0, i.minStock ?? 0),
          note: i.note ?? "",
          addedAt: now,
          updatedAt: now,
        });
        results.push({ op: o.op, key: i.id, status: "applied" });
      }
    } else if (o.op === "edit") {
      const it = data.items.find((x) => x.id === o.itemId);
      if (!it) results.push({ op: o.op, key: o.itemId, status: "skipped", why: "品目がありません" });
      else {
        for (const [k, v] of Object.entries(o.patch)) if (v !== undefined) (it as Obj)[k] = v;
        it.updatedAt = now;
        results.push({ op: o.op, key: o.itemId, status: "applied" });
      }
    } else if (o.op === "delete") {
      const before = data.items.length;
      data.items = data.items.filter((x) => x.id !== o.itemId);
      // スマートストックと同じく、その品目の履歴も消す
      if (data.items.length !== before) data.transactions = data.transactions.filter((t) => t.itemId !== o.itemId);
      results.push({ op: o.op, key: o.itemId, status: data.items.length !== before ? "applied" : "skipped" });
    }
  }
  data.transactions = data.transactions.slice(0, 500);
  return { data, results };
}

// ───────── COATEX（MQ会計） ─────────

/** COATEXの案件の形（こちらから書く項目） */
export interface CoatexProjectIn {
  name: string;
  month: number;
  p: number;
  v: Record<string, number>;
  status: string;
  area?: string;
  contractDate?: string;
  nextYear?: boolean;
}

export type MqOp =
  /** id が無ければ新しく作る。nosId（こちらの案件ID）を目印に、二重に作らない */
  | { op: "upsert"; id?: number; nosId: string; project: CoatexProjectIn }
  | { op: "delete"; id: number };

export interface MqApplyResult {
  projects: Obj[];
  /** nosId → COATEXの案件ID */
  ids: Record<string, number>;
  changed: boolean;
}

export function applyMqOps(raw: unknown, ops: MqOp[], newId: () => number): MqApplyResult {
  const projects = (Array.isArray(raw) ? raw : []).filter(isObj).map((x) => ({ ...x }));
  const ids: Record<string, number> = {};
  let changed = false;
  for (const o of ops) {
    if (o.op === "delete") {
      const n = projects.length;
      const i = projects.findIndex((p) => p.id === o.id);
      if (i >= 0) projects.splice(i, 1);
      changed ||= projects.length !== n;
      continue;
    }
    let i = o.id != null ? projects.findIndex((p) => p.id === o.id) : -1;
    if (i < 0) i = projects.findIndex((p) => p.nosId === o.nosId);
    const body: Obj = { ...o.project };
    const drop = (x: Obj) => {
      if (o.project.area === undefined) delete x.area;
      if (o.project.contractDate === undefined) delete x.contractDate;
      if (!o.project.nextYear) delete x.nextYear;
      return x;
    };
    if (i >= 0) {
      const cur = projects[i];
      // あちらにだけある項目は残す。v も項目ごとに重ねる
      projects[i] = drop({ ...cur, ...body, v: { ...(isObj(cur.v) ? cur.v : {}), ...o.project.v }, nosId: o.nosId });
      ids[o.nosId] = cur.id as number;
    } else {
      drop(body);
      let id = newId();
      while (projects.some((p) => p.id === id)) id++;
      projects.push({ id, ...body, nosId: o.nosId });
      ids[o.nosId] = id;
    }
    changed = true;
  }
  return { projects, ids, changed };
}

/** あちらの値に、こちらの値を重ねる（あちらにだけある項目は残す） */
export function mergeDeep(base: unknown, over: unknown): unknown {
  if (!isObj(base) || !isObj(over)) return over;
  const out: Obj = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = mergeDeep(base[k], v);
  return out;
}
