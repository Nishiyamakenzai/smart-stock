/** 塗料の仕入値の上書き（AP ONLINE の価格表に、社長から聞いた値段を重ねる） */
type Row = [string, string, string, string, number];
const baseName = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/侯/g, "候")
    .replace(/アステックペイント|アステック/g, "")
    .replace(/[(（][^)）]*[)）]/g, "")
    .replace(/[\s・]/g, "")
    .toLowerCase();

/**
 * 仕入値の上書き（本番の環境変数 NOS_PAINT_COST_OVERRIDES。リポジトリには置かない）
 * 形：{"version":1,"items":[{"name":"商品名","price":1缶の税抜,"size":"16kgセット"}]}
 * 同じ商品（荷姿を書いたときはその荷姿だけ）の値段を置き換え、無ければ行を足す。
 */
export function withOverrides(pc: { fetchedAt?: string; rows?: unknown[] } | undefined, raw = process.env.NOS_PAINT_COST_OVERRIDES) {
  if (!raw) return pc;
  try {
    const o = JSON.parse(raw) as { version?: number; items?: { name: string; price: number; size?: string; category?: string }[] };
    if (!Array.isArray(o.items) || !o.items.length) return pc;
    const rows = ((pc?.rows ?? []) as Row[]).map((r) => [...r] as Row);
    for (const it of o.items) {
      if (!it?.name || !(it.price > 0)) continue;
      const b = baseName(it.name);
      const size = it.size?.normalize("NFKC");
      const kg = size ? parseFloat(size) : NaN;
      // 荷姿は kg の数字で比べる（「16kg」と「16kgセット」は同じ）
      const hit = rows.filter((r) => baseName(r[0]) === b && (!size || parseFloat(r[2].normalize("NFKC")) === kg));
      if (hit.length) hit.forEach((r) => (r[4] = it.price));
      else rows.push([it.name.replace(/侯/g, "候"), it.category ?? "", size ?? "16kgセット", "", it.price]);
    }
    return { fetchedAt: `${pc?.fetchedAt ?? ""}+上書き${o.version ?? 1}`, rows };
  } catch {
    return pc;
  }
}
