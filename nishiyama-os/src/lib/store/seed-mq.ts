/**
 * 経営管理（MQ会計）のサンプルデータ（すべて架空）
 * 前期は1年分の実績、今期は見込みを含む案件を入れる。
 */
import type { AppState } from "./state";
import { royaltyOf, applyPromoToF3, computeData, defaultPromoItem, fyOf, newBook, toPrev, type FixedCosts, type MqProject, type MqStatus, type VBreak, type WorkType } from "../domain/mq";
import { nowIso, todayIso } from "../util/id";

const NAMES = ["青木", "石川", "上田", "江藤", "大野", "加藤", "木村", "久保", "小松", "斉藤", "清水", "高田", "千葉", "土屋", "中村", "野口", "橋本", "藤井", "松本", "宮田", "村上", "森", "山口", "吉村"];
const AREAS = ["fujiyoshida", "fujiyoshida", "fujikawaguchiko", "tsuru", "fujiyoshida", "otsuki", "nishikatsura", "oshino", "yamanakako", "fujikawaguchiko", "narusawa", "tsuru"];
const TYPES: { t: WorkType; p: number }[] = [
  { t: "外壁・屋根塗装", p: 168 },
  { t: "外壁塗装", p: 128 },
  { t: "屋根塗装", p: 62 },
  { t: "屋根カバー工法", p: 185 },
  { t: "外壁・屋根塗装", p: 215 },
  { t: "防水工事", p: 38 },
  { t: "エコキュート・給湯器", p: 58 },
];

function v(p: number, k: number): VBreak {
  const r = (x: number) => Math.round(p * x * 10) / 10;
  return { scaffold: r(0.1 + (k % 3) * 0.01), paint: r(0.22 + (k % 4) * 0.01), sub: r(0.04), material: r(0.08), fee: 0, fixRoy: 0, varRoy: 0, other: k % 5 === 0 ? 1 : 0 };
}

const FIXED: FixedCosts = {
  f1: { exec: 50, salary: 85, bonus: 12, social: 20, welfare: 3 },
  f2: { rent: 18, repair: 3, fuel: 6 },
  f3: { adWeb: 10, adFlyer: 12, adPortal: 6, adSign: 2, adYoutube: 2, system: 4, telecom: 2, travel: 1, training: 1, supplies: 2, other: 1 },
  f4: { interest: 3 },
  f5: { insurance: 4, advisor: 5, membership: 2, misc: 1 },
};

export function addMqSamples(s: AppState) {
  const now = nowIso();
  const fy = fyOf(todayIso());
  const projects: MqProject[] = [];
  let n = 0;
  const add = (pfy: number, month: number, status: MqStatus) => {
    const k = n++;
    const ty = TYPES[k % TYPES.length];
    const p = ty.p + ((k * 7) % 30);
    const cm = Math.max(0, month - 1);
    const cy = cm === 0 ? pfy - 1 : pfy;
    projects.push({
      id: `mq-s${k}`,
      fy: pfy,
      name: `【サンプル】${NAMES[k % NAMES.length]}様邸 ${ty.t}`,
      month,
      p,
      v: { ...v(p, k), varRoy: royaltyOf(p, ty.t, 1.2) },
      status,
      area: AREAS[k % AREAS.length],
      contractDate: `${cy}-${String(cm === 0 ? 12 : cm).padStart(2, "0")}`,
      workType: ty.t,
      createdAt: now,
      updatedAt: now,
    });
  };
  // 前期：12か月分の完工実績（春・秋に多い）
  const perMonth = [3, 2, 2, 5, 7, 6, 4, 4, 5, 7, 6, 4];
  perMonth.forEach((c, m) => {
    for (let i = 0; i < c; i++) add(fy - 1, m, "完了");
  });
  // 今期：契約済・施工中・見積中の見込み
  const now0 = [2, 3, 3, 4, 6, 5, 4, 4, 5, 6, 5, 4];
  now0.forEach((cnt, m) => {
    for (let i = 0; i < cnt; i++) add(fy, m, m === 0 ? (i ? "契約済" : "施工中") : m <= 2 ? "契約済" : m <= 4 && i < 2 ? "契約済" : "見積中");
  });

  const prevBook = newBook(fy - 1);
  for (let i = 0; i < 12; i++) prevBook.mf[i] = structuredClone(FIXED);
  for (const g of Object.keys(FIXED) as (keyof FixedCosts)[]) for (const [k, v] of Object.entries(FIXED[g])) (prevBook.ab[g] as unknown as Record<string, number>)[k] = v * 12;
  prevBook.targets = { pq: 7500, mq: 3700, g: 900, q: 55, avgP: 140, mRate: 48 };
  prevBook.prev = { pq: 6200, vq: 3250, mq: 2950, f: 2500, g: 450, q: 46, avgP: 135 };
  prevBook.prev2 = { pq: 5100, vq: 2750, mq: 2350, f: 2200, g: 150, q: 40, avgP: 128 };
  prevBook.bs = { cash: 1200, receivable: 420, inventory: 60, fixedAsset: 650, otherAsset: 90, payable: 310, shortLoan: 200, longLoan: 900, otherDebt: 60 };

  const book = newBook(fy, prevBook);
  book.prev = toPrev(computeData(projects.filter((p) => p.fy === fy - 1), prevBook.mf));
  book.prev2 = { ...prevBook.prev };
  book.targets = { pq: 9000, mq: 4400, g: 1200, q: 62, avgP: 145, mRate: 49 };
  for (let i = 0; i < 12; i++) {
    const it = defaultPromoItem();
    it.adWeb = 10;
    it.adFlyer = [2, 3, 4, 8, 6, 5].includes(i) ? 18 : 8;
    it.adPortal = 6;
    it.adSign = 2;
    it.adYoutube = 2;
    it.event = [4, 9].includes(i) ? 15 : 0;
    it.other = 1;
    book.promo.monthly[i] = it;
  }
  book.promo.annualTarget = 600;
  book.mf = applyPromoToF3(book.mf, book.promo);

  s.mqProjects = projects;
  s.mqBooks = [book, prevBook];
}
