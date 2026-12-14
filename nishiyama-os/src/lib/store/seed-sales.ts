/**
 * 営業・契約のサンプルデータ（すべて架空）。ダッシュボードや追客ボードを体験できるようにする。
 */
import type { AppState } from "./state";
import type { Case, ContactLog, Contract, Customer, InquirySource, Property } from "../domain/types";
import { DEFAULT_GOALS, DEFAULT_PAYMENT_PATTERNS, splitPayments } from "../domain/sales";
import { addDays, todayIso } from "../util/id";

const PAST: { name: string; town: string; source: InquirySource; months: number; total: number | null; status: Case["status"]; work: string; staff: string; margin?: number }[] = [
  { name: "小林 健太", town: "富士吉田市サンプル1", source: "チラシ", months: 5, total: 1_980_000, status: "完工", work: "外壁・屋根塗装工事", staff: "u-sales" },
  { name: "渡辺 美和", town: "富士河口湖町サンプル2", source: "紹介", months: 5, total: 2_640_000, status: "完工", work: "外壁・屋根塗装工事", staff: "u-manager" },
  { name: "加藤 誠", town: "都留市サンプル3", source: "ホームページ", months: 4, total: 1_595_000, status: "完工", work: "屋根カバー工法", staff: "u-sales" },
  { name: "中村 由紀", town: "富士吉田市サンプル4", source: "Googleマップ", months: 4, total: null, status: "失注", work: "外壁塗装工事", staff: "u-sales" },
  { name: "伊藤 大輔", town: "忍野村サンプル5", source: "OB客", months: 3, total: 880_000, status: "完工", work: "ベランダ防水・雨樋交換", staff: "u-manager" },
  { name: "山本 恵", town: "富士吉田市サンプル6", source: "チラシ", months: 3, total: 2_310_000, status: "完工", work: "外壁・屋根塗装工事", staff: "u-sales" },
  { name: "松本 浩二", town: "大月市サンプル7", source: "ポータルサイト", months: 3, total: null, status: "失注", work: "外壁塗装工事", staff: "u-sales" },
  { name: "井上 さくら", town: "西桂町サンプル8", source: "ショールーム来店", months: 2, total: 3_080_000, status: "施工中", work: "外壁カバー工法", staff: "u-manager" },
  { name: "木村 隆", town: "富士吉田市サンプル9", source: "看板・現場", months: 2, total: 1_760_000, status: "施工中", work: "外壁・屋根塗装工事", staff: "u-sales" },
  { name: "林 真理子", town: "富士河口湖町サンプル10", source: "チラシ", months: 1, total: 2_090_000, status: "契約", work: "外壁・屋根塗装工事", staff: "u-sales" },
  { name: "清水 拓也", town: "山中湖村サンプル11", source: "ホームページ", months: 1, total: null, status: "失注", work: "屋根塗装工事", staff: "u-sales" },
  { name: "森 陽子", town: "富士吉田市サンプル12", source: "紹介", months: 0, total: 2_420_000, status: "契約", work: "外壁・屋根塗装工事", staff: "u-manager" },
  { name: "池田 修", town: "都留市サンプル13", source: "チラシ", months: 0, total: null, status: "商談中", work: "外壁・屋根塗装工事", staff: "u-sales" },
  { name: "橋本 直美", town: "富士吉田市サンプル14", source: "Googleマップ", months: 0, total: null, status: "提出済", work: "雨漏り修理・屋根カバー工法", staff: "u-sales" },
  { name: "石川 慎也", town: "鳴沢村サンプル15", source: "SNS", months: 0, total: null, status: "現地調査", work: "外壁塗装工事", staff: "u-sales" },
];

/** 見積中の金額（追客ボード・着地見込み用） */
const PIPE_AMOUNT: Record<string, { amount: number; heat: "A" | "B" | "C"; next?: number; nextText?: string }> = {
  "池田 修": { amount: 1_870_000, heat: "A", next: 0, nextText: "ご夫婦そろってプラン説明（再訪問）" },
  "橋本 直美": { amount: 1_430_000, heat: "B" },
  "石川 慎也": { amount: 0, heat: "C", next: 3, nextText: "診断報告書の説明" },
};

function monthDate(today: string, monthsAgo: number, day: number): string {
  const [y, m] = today.split("-").map(Number);
  const d = new Date(y, m - 1 - monthsAgo, 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const dd = Math.min(day, last, monthsAgo === 0 ? Number(today.slice(8, 10)) : last);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

export function addSalesSamples(s: AppState): void {
  const today = todayIso();
  const storeId = s.stores[0]?.id ?? "st-fujiyoshida";
  s.goals ??= { ...DEFAULT_GOALS };
  s.contacts ??= [];
  s.contracts ??= [];
  s.orders ??= [];
  s.stock ??= {};

  // 既存のサンプル案件に営業情報を追加
  const patch: Record<string, Partial<Case>> = {
    "cs-1": { source: "チラシ", heat: "A", nextActionDate: addDays(today, 2), nextAction: "診断報告書と見積のご説明（訪問）" },
    "cs-2": { source: "Googleマップ", heat: "B" },
    "cs-3": { source: "紹介", heat: "B", nextActionDate: addDays(today, -1), nextAction: "管理組合の理事会向け資料を送付" },
  };
  for (const c of s.cases) {
    const p = patch[c.id];
    if (!p) continue;
    for (const [k, v] of Object.entries(p)) if ((c as unknown as Record<string, unknown>)[k] === undefined) (c as unknown as Record<string, unknown>)[k] = v;
  }
  if (s.cases.some((c) => c.id === "cs-1") && !s.contacts.some((l) => l.caseId === "cs-1")) {
    s.contacts.push({ id: "ct-log-1", caseId: "cs-1", at: addDays(today, -3) + "T15:00:00.000Z", userId: "u-sales", channel: "訪問", note: "現地調査を実施。奥様立会い。外壁の色あせを気にされている。", reaction: "前向き" });
  }

  if (s.cases.some((c) => c.id.startsWith("cs-h"))) return; // 追加済み

  PAST.forEach((p, i) => {
    const n = i + 1;
    const id = `cs-h${n}`;
    const t = monthDate(today, p.months, 3 + ((i * 7) % 20)) + "T09:00:00.000Z";
    const inquiry = monthDate(today, p.months, 1 + ((i * 5) % 12));
    const customer: Customer = { id: `cu-h${n}`, storeId, name: p.name, address: `山梨県${p.town}`, phone: `090-0000-${String(100 + n).padStart(4, "0")}`, note: "【架空のサンプル顧客】", createdAt: t, updatedAt: t };
    const property: Property = { id: `pr-h${n}`, customerId: customer.id, name: `${p.name} 様邸`, address: customer.address!, buildingType: "戸建", structure: "木造", quantities: {}, drawingMediaIds: [], createdAt: t, updatedAt: t };
    const pipe = PIPE_AMOUNT[p.name];
    const c: Case = {
      id,
      storeId,
      customerId: customer.id,
      propertyId: property.id,
      title: `${p.name} 様邸 ${p.work}`,
      status: p.status,
      salesUserId: p.staff,
      inquiryDate: inquiry,
      source: p.source,
      heat: pipe?.heat,
      nextActionDate: pipe?.next !== undefined ? addDays(today, pipe.next) : undefined,
      nextAction: pipe?.nextText,
      lostReason: p.status === "失注" ? ["他社の方が安かった", "今回は見送り（予算）", "時期を延期"][i % 3] : undefined,
      expectedAmount: pipe?.amount || undefined,
      createdAt: t,
      updatedAt: t,
    };
    s.customers.push(customer);
    s.properties.push(property);
    s.cases.push(c);

    const logs: ContactLog[] = [
      { id: `lg-h${n}a`, caseId: id, at: inquiry + "T10:00:00.000Z", userId: p.staff, channel: "電話", note: `${p.source}を見てお問合せ。${p.work}の相談。`, reaction: "検討中" },
    ];
    if (p.name === "橋本 直美") logs.push({ id: `lg-h${n}b`, caseId: id, at: addDays(today, -9) + "T16:00:00.000Z", userId: p.staff, channel: "訪問", note: "見積を提出。ご主人の帰宅後に検討とのこと。", reaction: "検討中" });
    if (p.name === "池田 修") logs.push({ id: `lg-h${n}b`, caseId: id, at: addDays(today, -2) + "T18:00:00.000Z", userId: p.staff, channel: "LINE", note: "プラチナプランとゴールドプランで迷っている。週末に家族で決めるとのこと。", reaction: "前向き" });
    s.contacts.push(...logs);

    if (p.total) {
      const total = p.total;
      const subtotal = Math.round(total / 1.1);
      const margin = 0.3 + ((i * 37) % 13) / 100; // 30〜42%
      const date = monthDate(today, p.months, 10 + ((i * 3) % 15));
      const ct: Contract = {
        id: `ctr-h${n}`,
        caseId: id,
        estimateId: "",
        planId: "",
        number: `KY-${date.replace(/-/g, "").slice(2, 6)}-${String(n).padStart(3, "0")}`,
        status: "締結済",
        planName: total > 2_500_000 ? "プラチナプラン" : total > 2_000_000 ? "ゴールドプラン" : "シルバープラン",
        contractDate: date,
        startDate: addDays(date, 21),
        endDate: addDays(date, 35),
        subtotal,
        tax: total - subtotal,
        total,
        cost: Math.round(subtotal * (1 - margin)),
        payments: splitPayments(total, DEFAULT_PAYMENT_PATTERNS["2回（着手金30%）"]).map((x, k) => {
          const due = k === 0 ? addDays(date, 7) : addDays(date, 40);
          const paid = due <= today && p.status !== "契約" ? due : undefined;
          return { ...x, id: `pay-h${n}-${k}`, dueDate: due, paidAt: paid, paidAmount: paid ? x.amount : undefined };
        }),
        colors: [],
        specialNote: "",
        createdBy: p.staff,
        createdAt: date + "T09:00:00.000Z",
        updatedAt: date + "T09:00:00.000Z",
        approvedBy: "u-president",
        approvedAt: date + "T12:00:00.000Z",
      };
      s.contracts.push(ct);
    }
  });
}
