/** ANDONの案件から、契約日・着工日・完工日を読み取る（契約書を作るときに自動で入れる。最後は人が確かめる） */
import type { AndonTrack } from "./andon";
import { jstDate } from "./sales-kpi";

export interface AndonDates {
  contractDate?: string;
  startDate?: string;
  endDate?: string;
  /** 日まで分からず月だけ分かる完工（YYYY-MM） */
  endMonth?: string;
  /** どこから読んだか（画面に出す） */
  from: string[];
}

const pad = (n: number) => String(n).padStart(2, "0");
const ok = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100;

type Part = { y?: number; m: number; d?: number };
/** 「2026/3/1」「2026年3月1日」「3/1」「3月中旬」「2026年3月」などを読む */
export function readDatePart(text: string): Part | null {
  const t = text.normalize("NFKC");
  let x = t.match(/(\d{4})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})/);
  if (x) return { y: +x[1], m: +x[2], d: +x[3] };
  x = t.match(/(\d{4})\s*[年/.-]\s*(\d{1,2})\s*月?/);
  if (x) return { y: +x[1], m: +x[2] };
  x = t.match(/(\d{1,2})\s*[月/]\s*(\d{1,2})\s*日?/);
  if (x) return { m: +x[1], d: +x[2] };
  x = t.match(/(\d{1,2})\s*月/);
  if (x) return { m: +x[1] };
  return null;
}

/** 工期の文字（例「2026/3/1〜2026/3/20」「3/1～3/20」「3月上旬〜3月下旬」）を読む */
export function parsePeriod(period: string | undefined, baseDate?: string): { start?: Part & { y: number }; end?: Part & { y: number } } {
  if (!period || /未定|契約後/.test(period) && !/\d/.test(period)) return {};
  const parts = period.normalize("NFKC").split(/[〜~～]|から|\s-\s|ー(?=\s*\d)/);
  const base = baseDate ? new Date(`${baseDate}T00:00:00`) : new Date();
  let yy = base.getFullYear();
  let baseM = base.getMonth() + 1;
  const withYear = (p: Part | null) => {
    if (!p) return undefined;
    let y = p.y;
    if (!y) {
      // 年が無ければ、もとの日付（契約日など）より後になる年
      y = p.m < baseM ? yy + 1 : yy;
    }
    yy = y;
    baseM = p.m;
    return { ...p, y };
  };
  const start = withYear(readDatePart(parts[0] ?? ""));
  const end = parts.length > 1 ? withYear(readDatePart(parts.slice(1).join(" "))) : undefined;
  return { start, end };
}

const procDate = (t: AndonTrack, names: string[]) => {
  for (const n of names) {
    const p = t.processes.find((x) => x.name === n && x.status === "完了");
    if (p?.completedAt) return jstDate(p.completedAt);
  }
  return undefined;
};

export function andonDates(t: AndonTrack | undefined): AndonDates {
  const out: AndonDates = { from: [] };
  if (!t) return out;
  const won = jstDate(t.wonAt);
  if (won) (out.contractDate = won), out.from.push("ANDONの成約日");
  else {
    const p = procDate(t, ["契約", "契約処理"]);
    if (p) (out.contractDate = p), out.from.push("ANDONの「契約」完了日");
  }
  const per = parsePeriod(t.constructionPeriod, out.contractDate);
  if (per.start?.d && ok(per.start.y, per.start.m, per.start.d)) out.startDate = `${per.start.y}-${pad(per.start.m)}-${pad(per.start.d)}`;
  const e = per.end ?? (per.start && !per.start.d ? per.start : undefined);
  if (e && ok(e.y, e.m, e.d ?? 1)) {
    if (e.d) out.endDate = `${e.y}-${pad(e.m)}-${pad(e.d)}`;
    else out.endMonth = `${e.y}-${pad(e.m)}`;
  }
  if (out.startDate || out.endDate || out.endMonth) out.from.push(`ANDONの工期「${t.constructionPeriod}」`);
  if (!out.endDate && !out.endMonth) {
    const done = procDate(t, ["完工処理", "完了検査", "完工・近隣挨拶"]);
    if (done) (out.endDate = done), out.from.push("ANDONの完工の工程の完了日");
  }
  return out;
}
