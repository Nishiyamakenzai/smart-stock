/**
 * ソラ（声・文字での操作）の追加の読み取り：在庫の入出庫と、画面を開く
 * 日報（終わった工程）は lib/domain/daily.ts の readDaily を使う。
 * どれも「提案」を作るだけで、人が実行を押すまでデータは変わらない。
 */
import type { SsItem } from "./stock";

const KANJI: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s・\-_/（）()]/g, "");

/** 「パイオニアの艶あり 半缶使った」「カーボングレー 2缶入荷」→ 入出庫の提案 */
export function findStockMove(text: string, items: SsItem[]): { itemId: string; type: "in" | "out"; amount: number; label: string } | null {
  const t = text.normalize("NFKC");
  const type = /入荷|入庫|届い|仕入|買っ|補充/.test(t) ? "in" : /使っ|使用|出庫|持ち出|持って(いっ|行っ)|減っ/.test(t) ? "out" : null;
  if (!type) return null;
  let amount = 0;
  const m = t.match(/(\d+(?:\.\d+)?)\s*(缶|kg|キロ|L|リットル|セット|本|袋)/i);
  if (m) amount = Number(m[1]);
  else if (/半缶|半分/.test(t)) amount = 0.5;
  else {
    const k = t.match(/([一二三四五六七八九十])\s*(缶|セット|本|袋)/);
    if (k) amount = KANJI[k[1]];
    if (/半/.test(t) && k) amount += 0.5;
  }
  if (!amount) return null;
  const tn = norm(t);
  let best: { it: SsItem; score: number } | null = null;
  for (const it of items) {
    let score = 0;
    const code = norm(it.colorCode);
    if (code.length >= 2 && tn.includes(code)) score += 3;
    const name = norm(it.colorName);
    if (name.length >= 2 && tn.includes(name)) score += 3;
    for (const w of (it.note ?? "").normalize("NFKC").split(/[\s・()（）]/).map(norm).filter((w) => w.length >= 3)) if (tn.includes(w)) score += 1;
    if (/艶有|艶あり|つやあり/.test(t) && /艶有|艶あり/.test(it.note ?? "")) score += 1;
    if (score && (!best || score > best.score)) best = { it, score };
  }
  if (!best) return null;
  return { itemId: best.it.id, type, amount, label: `${best.it.colorCode} ${best.it.colorName}${best.it.note ? `（${best.it.note}）` : ""}` };
}

const PAGES: [RegExp, string, string][] = [
  [/在庫|塗料の残り|缶数/, "/stock", "在庫"],
  [/月次|月報|レポート/, "/monthly", "月次レポート"],
  [/日報/, "/daily", "声で日報"],
  [/承認/, "/approvals", "承認まとめ"],
  [/ファイル|ワンドライブ|OneDrive|共有ドキュメント|書類/i, "/files", "ファイル（OneDrive）"],
  [/連携|スマートストック|コーテックス|旧COATEX|COATEX連携|アンドン|ANDON/i, "/link", "連携"],
  [/アフター|点検|口コミ/, "/after", "アフター"],
  [/経営|MQ|固定費|粗利/i, "/mq", "経営管理"],
  [/案件進捗|進捗/, "/andon", "案件進捗"],
  [/工程表/, "/andon", "案件進捗"],
  [/ホーム|今日やること|朝のひとこと/, "/", "ホーム"],
];
/** 「在庫を見せて」「月次レポート開いて」→ 画面を開く提案 */
export function findPage(text: string): { href: string; label: string } | null {
  const t = text.normalize("NFKC");
  if (!/(開いて|開く|見せて|見たい|表示|出して|に行って|へ移動)/.test(t)) return null;
  const hit = PAGES.find(([re]) => re.test(t));
  return hit ? { href: hit[1], label: `${hit[2]}を開く` } : null;
}
