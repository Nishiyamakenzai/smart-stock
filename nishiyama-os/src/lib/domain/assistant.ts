/**
 * ソラ（話しかけ入力）
 *
 * 「山田様に電話した。来週月曜にもう一度連絡」のような話し言葉を、
 * 実行前に確認できる「操作の提案」に変換する。
 * - ここはAIを使わないルールベースの解析（オフライン・APIキーなしでも動く）
 * - AI接続時は /api/ai/assistant が同じ形式の提案を返す
 * - どちらの場合も、提案は人が「実行」を押すまでデータを変更しない
 */
import type { Case, CaseStatus, ContactChannel, Customer, InquirySource } from "./types";
import { INQUIRY_SOURCES } from "./types";

export type AssistantAction =
  | { kind: "createInquiry"; customerName: string; phone?: string; address?: string; source?: InquirySource; note?: string; title?: string }
  | { kind: "setStatus"; caseId: string; status: CaseStatus; lostReason?: string }
  | { kind: "logContact"; caseId: string; channel: ContactChannel; note: string; reaction?: "前向き" | "検討中" | "保留" | "断り"; nextActionDate?: string; nextAction?: string }
  | { kind: "setNextAction"; caseId: string; date: string; text: string }
  | { kind: "setHeat"; caseId: string; heat: "A" | "B" | "C" }
  | { kind: "navigate"; href: string; label: string };

export interface AssistantResult {
  actions: AssistantAction[];
  /** 質問への回答や補足 */
  answer?: string;
  /** 確認が必要な点 */
  notes: string[];
}

export interface AssistantContext {
  today: string; // YYYY-MM-DD
  cases: Pick<Case, "id" | "customerId" | "title" | "status">[];
  customers: Pick<Customer, "id" | "name">[];
  /** いま開いている案件（「この案件」「このお客様」はこれ。名前が無いときもこれを使う） */
  currentCaseId?: string;
}

const WEEK = ["日", "月", "火", "水", "木", "金", "土"];

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 話し言葉の日付表現を YYYY-MM-DD に変換（見つからなければ null） */
export function parseJpDate(text: string, today: string): { date: string; matched: string } | null {
  const t = text.normalize("NFKC");
  const base = new Date(today + "T00:00:00");
  const add = (n: number) => {
    const d = new Date(base);
    d.setDate(d.getDate() + n);
    return iso(d);
  };
  let m: RegExpMatchArray | null;
  if ((m = t.match(/明後日|あさって/))) return { date: add(2), matched: m[0] };
  if ((m = t.match(/明日|あした/))) return { date: add(1), matched: m[0] };
  if ((m = t.match(/今日|本日/))) return { date: add(0), matched: m[0] };
  if ((m = t.match(/(\d{1,2})日後/))) return { date: add(Number(m[1])), matched: m[0] };
  if ((m = t.match(/(\d{1,2})週間後/))) return { date: add(Number(m[1]) * 7), matched: m[0] };
  if ((m = t.match(/(\d{1,2})[月\/](\d{1,2})日?/))) {
    const mo = Number(m[1]);
    const da = Number(m[2]);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      let y = base.getFullYear();
      const cand = new Date(y, mo - 1, da);
      if (cand < base) y += 1; // 過去日は来年とみなす
      return { date: iso(new Date(y, mo - 1, da)), matched: m[0] };
    }
  }
  if ((m = t.match(/(来週|再来週|今週)?の?([日月火水木金土])曜日?/))) {
    const target = WEEK.indexOf(m[2]);
    const dow = base.getDay();
    let diff: number;
    if (m[1] === "来週" || m[1] === "再来週") {
      // 来週の月曜を起点にする
      const toNextMon = ((8 - dow) % 7) || 7;
      const mondayBased = (target + 6) % 7; // 月=0 … 日=6
      diff = toNextMon + mondayBased + (m[1] === "再来週" ? 7 : 0);
    } else {
      diff = (target - dow + 7) % 7;
      if (diff === 0 && m[1] !== "今週") diff = 7;
    }
    return { date: add(diff), matched: m[0] };
  }
  if ((m = t.match(/来週/))) return { date: add(7), matched: m[0] };
  if ((m = t.match(/来月/))) {
    const d = new Date(base.getFullYear(), base.getMonth() + 1, 1);
    return { date: iso(d), matched: m[0] };
  }
  return null;
}

/** 「富士見ハイツ管理組合」→「富士見ハイツ」のように、名前の先頭4文字以上が文中にあるか */
function prefixHit(name: string, t: string, min = 4): boolean {
  for (let k = name.length; k >= min; k--) if (t.includes(name.slice(0, k))) return true;
  return false;
}

function compact(s: string) {
  return s.normalize("NFKC").replace(/[\s　]/g, "");
}

/** 文中の顧客名（フルネーム・姓）から案件を特定する。進行中の案件を優先 */
export function findCase(text: string, ctx: AssistantContext): { caseId: string; customerName: string } | { ambiguous: string[] } | null {
  const t = compact(text);
  const hits: { c: AssistantContext["cases"][number]; name: string; score: number }[] = [];
  for (const cu of ctx.customers) {
    const full = compact(cu.name);
    const family = cu.name.normalize("NFKC").split(/[\s　]/)[0];
    let score = 0;
    if (full && t.includes(full)) score = 3;
    else if (family.length >= 2 && family !== cu.name.normalize("NFKC") && t.includes(family)) score = 2;
    else if (prefixHit(full, t)) score = 1;
    if (!score) continue;
    for (const c of ctx.cases.filter((x) => x.customerId === cu.id)) {
      const active = !["完工", "失注"].includes(c.status) ? 1 : 0;
      hits.push({ c, name: cu.name, score: score * 10 + active });
    }
  }
  // 案件名（物件名）での一致
  for (const c of ctx.cases) {
    const head = compact(c.title).split(/様邸|外装|屋根|工事/)[0];
    if (head.length >= 3 && (t.includes(head) || prefixHit(head, t)) && !hits.some((h) => h.c.id === c.id)) {
      hits.push({ c, name: ctx.customers.find((x) => x.id === c.customerId)?.name ?? head, score: 25 });
    }
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b.score - a.score);
  const top = hits.filter((h) => h.score === hits[0].score);
  const uniqueCustomers = new Set(top.map((h) => h.name));
  if (uniqueCustomers.size > 1) return { ambiguous: [...uniqueCustomers] };
  return { caseId: top[0].c.id, customerName: top[0].name };
}

const STATUS_WORDS: [RegExp, CaseStatus][] = [
  [/失注|断られ|他社に決ま|見送り/, "失注"],
  [/完工|工事(が)?終わ|引き?渡し/, "完工"],
  [/着工|工事(を)?開始|施工中/, "施工中"],
  [/契約(に)?(な|決ま|取れ|いただ|でき|し)|成約|受注/, "契約"],
  [/商談中|検討中にして/, "商談中"],
  [/(見積|見積り|見積書)(を)?(提出|渡し|送っ|出し)|提出済/, "提出済"],
  [/調査(日|予定)?(が)?(決ま|入っ)|現地調査にして/, "現地調査"],
];

const CHANNEL_WORDS: [RegExp, ContactChannel][] = [
  [/LINE|ライン/i, "LINE"],
  [/電話|TEL|架電|連絡(が)?(つ|取れ)/i, "電話"],
  [/訪問|伺っ|行って|お邪魔/, "訪問"],
  [/メール/, "メール"],
  [/来店|ショールーム/, "来店"],
];

function sourceOf(t: string): InquirySource | undefined {
  const n = t.normalize("NFKC");
  // 選択肢の名前がそのまま入っていればそれ（長い名前から）
  const exact = [...INQUIRY_SOURCES].sort((a, b) => b.length - a.length).find((s) => s !== "その他" && n.includes(s.normalize("NFKC")));
  if (exact) return exact;
  if (/キャンペーン.*チラシ/.test(n)) return "キャンペーンチラシ";
  if (/チラシ|折込|ポスティング/.test(n)) return "定番チラシ";
  if (/LP|ランディング/i.test(n)) return "ランディングページ（LP）";
  if (/広告/.test(n) && /WEB|ウェブ|ネット|グーグル|Google|リスティング/i.test(n)) return "WEB広告";
  if (/ポータル|ヌリカエ|外壁塗装の窓口|ホームプロ/.test(n)) return "ポータルサイト";
  if (/ホームページ|HP|ウェブサイト|検索/i.test(n)) return "ホームページ";
  if (/インスタ|Instagram/i.test(n)) return "Instagram";
  if (/ユーチューブ|YouTube/i.test(n)) return "YouTube";
  if (/OB|以前の(お客|施主)|リピート/i.test(n)) return "OB顧客";
  if (/社員.*紹介/.test(n)) return "社員からの紹介";
  if (/(お客|顧客|施主).*紹介/.test(n)) return "顧客からの紹介";
  if (/紹介/.test(n)) return "知人からの紹介";
  if (/来店|ショールーム/.test(n)) return "来店";
  if (/看板/.test(n)) return "野立て看板";
  if (/現場(を)?見て|足場|近所で工事/.test(n)) return "現場近隣";
  if (/見学会/.test(n)) return "現場見学会";
  if (/相談会/.test(n)) return "リフォーム相談会";
  if (/テレアポ/.test(n)) return "自社テレアポ";
  return undefined;
}

function reactionOf(t: string): "前向き" | "検討中" | "保留" | "断り" | undefined {
  if (/断ら|お断り|今回は(見送|やめ)|他社に決/.test(t)) return "断り";
  if (/前向き|やる方向|乗り気|決めたい|お願いしたい|好感触/.test(t)) return "前向き";
  if (/保留|先延ばし|来年|資金|ローン(が|の)審査/.test(t)) return "保留";
  if (/検討|考え|相談して|家族と/.test(t)) return "検討中";
  return undefined;
}

const NAV_WORDS: [RegExp, (id: string) => string, string][] = [
  [/見積/, (id) => `/cases/${id}/estimates`, "見積"],
  [/報告書|診断書/, (id) => `/cases/${id}/report`, "診断報告書"],
  [/調査|写真/, (id) => `/cases/${id}/survey`, "現地調査"],
  [/契約|入金|発注/, (id) => `/cases/${id}/contract`, "契約・入金"],
  [/履歴|追客|連絡/, (id) => `/cases/${id}`, "案件概要"],
];

/**
 * ルールベース解析。文を「。」や改行で区切り、まとめて解釈する。
 */
export function parseAssistant(input: string, ctx: AssistantContext): AssistantResult {
  const text = input.normalize("NFKC").trim();
  const res: AssistantResult = { actions: [], notes: [] };
  if (!text) return res;

  // ── 画面を開く ──
  const wantsOpen = /(開いて|見せて|表示|開く)$|(を)?開いて/.test(text);

  // ── 集計の質問（データから回答を作るのは画面側。ここでは移動を提案） ──
  if (/(今月|先月).*(契約|売上|数字)|目標.*(達成|進捗)|ダッシュボード/.test(text) && !findCase(text, ctx)) {
    res.actions.push({ kind: "navigate", href: "/dashboard", label: "社長ダッシュボードを開く" });
    res.answer = "ダッシュボードで今月の契約額・目標達成率を確認できます。";
    return res;
  }
  if (/追客|フォロー|連絡(して|が)?(ない|してない)|誰に連絡/.test(text) && !findCase(text, ctx)) {
    res.actions.push({ kind: "navigate", href: "/follow", label: "追客ボードを開く" });
    res.answer = "追客ボードに、連絡が必要なお客様を優先順で並べています。";
    return res;
  }

  // ── 新規問合せ ──
  const isNew = /新規|新しい(お客|問)|反響(が|あ)|(問い?合わ?せ|問合せ)(が)?(あ|入|来)|登録して/.test(text);
  let found = findCase(text, ctx);
  if (!found && ctx.currentCaseId && !isNew) {
    const c = ctx.cases.find((x) => x.id === ctx.currentCaseId);
    if (c) found = { caseId: c.id, customerName: ctx.customers.find((x) => x.id === c.customerId)?.name ?? c.title };
  }
  if (isNew && (!found || "ambiguous" in found || /新規/.test(text))) {
    const nameM = text.match(/([^\s、。,]{1,12}?)\s?(様|さん)/);
    const phone = text.match(/0\d{1,4}-?\d{1,4}-?\d{3,4}/)?.[0];
    const addr = text.match(/((山梨県)?(富士吉田市|富士河口湖町|河口湖|都留市|大月市|忍野村|山中湖村|西桂町|鳴沢村|上野原市|甲府市|南都留郡)[^\s、。,]*)/)?.[1];
    const what = text.match(/(外壁|屋根|雨漏り|防水|カバー工法|塗装|雨樋|給湯器|エコキュート|ユニットバス)[^\s、。,]{0,10}/)?.[0];
    const name = nameM?.[1]?.replace(/^(新規で?|新しく|今日|さっき)/, "");
    if (!name) {
      res.notes.push("お客様のお名前が読み取れませんでした。「〇〇様」の形で教えてください。");
      return res;
    }
    res.actions.push({ kind: "createInquiry", customerName: name, phone, address: addr, source: sourceOf(text), note: text, title: what ? `${name} 様邸 ${what.replace(/(したい|の相談|について).*/, "")}` : undefined });
    if (!sourceOf(text)) res.notes.push("反響媒体（チラシ・HPなど）が分かれば追加してください。");
    return res;
  }

  if (!found) {
    res.notes.push("どのお客様のことか分かりませんでした。お名前（例：山田様）を入れるか、その案件の画面を開いてから話してください。");
    return res;
  }
  if ("ambiguous" in found) {
    res.notes.push(`同じ名前のお客様が複数います：${found.ambiguous.join("、")}。フルネームで教えてください。`);
    return res;
  }
  const caseId = found.caseId;

  if (wantsOpen) {
    const nav = NAV_WORDS.find(([re]) => re.test(text));
    res.actions.push(nav ? { kind: "navigate", href: nav[1](caseId), label: `${found.customerName}様の${nav[2]}を開く` } : { kind: "navigate", href: `/cases/${caseId}`, label: `${found.customerName}様の案件を開く` });
    return res;
  }

  // ── ステータス ──
  const st = STATUS_WORDS.find(([re]) => re.test(text));
  if (st) {
    const lostReason = st[1] === "失注" ? text.match(/(理由は|原因は)?([^。]*?(価格|金額|他社|予算|時期|家族|延期)[^。]*)/)?.[2] : undefined;
    res.actions.push({ kind: "setStatus", caseId, status: st[1], lostReason });
    if (st[1] === "契約") res.notes.push("契約書の作成と入金予定の登録は「契約・入金」画面で行えます（承認が必要です）。");
  }

  // ── 連絡記録 ──
  const ch = CHANNEL_WORDS.find(([re]) => re.test(text));
  const date = parseJpDate(text, ctx.today);
  const reaction = reactionOf(text);
  if (ch || reaction) {
    const next = date && date.date > ctx.today ? date : null;
    const nextText = next ? text.slice(text.indexOf(next.matched)).replace(/^[^にで]*[にで]?/, "").replace(/[。、]$/, "") || "再連絡" : undefined;
    res.actions.push({ kind: "logContact", caseId, channel: ch?.[1] ?? "その他", note: text, reaction, nextActionDate: next?.date, nextAction: next ? nextText : undefined });
  } else if (date && date.date >= ctx.today) {
    const what = text.replace(found.customerName, "").replace(/^[\s様さん、。,]+/, "").replace(/[。、]$/, "");
    res.actions.push({ kind: "setNextAction", caseId, date: date.date, text: what || "次回アクション" });
  }

  // ── 見込み度 ──
  const heat = text.match(/見込み?(度)?\s?([ABCabc])|([ABC])ランク/);
  if (heat) res.actions.push({ kind: "setHeat", caseId, heat: (heat[2] ?? heat[3]).toUpperCase() as "A" | "B" | "C" });
  else if (reaction === "前向き" && !st) res.actions.push({ kind: "setHeat", caseId, heat: "A" });

  if (!res.actions.length) {
    res.actions.push({ kind: "navigate", href: `/cases/${caseId}`, label: `${found.customerName}様の案件を開く` });
    res.notes.push("何をすればよいか読み取れなかったため、案件を開く提案にしています。");
  }
  return res;
}
