/**
 * 声の日報を読み取る（AIを使わない決まった読み方）
 * 例：「森様邸、外壁の中塗りが終わりました。明日は上塗りの予定です。」
 *   → 森様の現場 ／ 「外壁 中塗り」を完了にする候補（「明日」「予定」の文は完了にしない）
 * 読み取った結果は必ず人が確認してから保存する。
 */
import type { SiteStep } from "./types";

const DONE = /(終わ|おわ|完了|済み|済ませ|やった|しました|できた|出来た|終了|仕上が|片付|かたづ|組んだ|組みました|ばらし|はらった|払った)/;
const FUTURE = /(明日|あした|明後日|あさって|来週|予定|これから|今度|次は|つぎは|まだ)/;

/** 工程名ごとの言い方（どれか1組が全部含まれていれば、その工程の話とみなす） */
function keysOf(name: string): RegExp[][] {
  const n = name.replace(/[（(].*?[）)]/g, "");
  const part = /屋根/.test(n) ? /屋根/ : /外壁/.test(n) ? /外壁|壁/ : null;
  const coat = /下塗/.test(n) ? /下塗|したぬり|シーラー|プライマー/ : /中塗/.test(n) ? /中塗|なかぬり/ : /上塗/.test(n) ? /上塗|うわぬり/ : null;
  if (part && coat) return [[part, coat]];
  if (/足場架設|足場組/.test(n)) return [[/足場(?![^。]*(解体|ばらし|払))/, /架設|組|建て|立て|完了|終わ|でき/]];
  if (/足場解体/.test(n)) return [[/足場/, /解体|ばらし|払|はら/]];
  if (/高圧洗浄/.test(n)) return [[/洗浄|洗い|高圧/]];
  if (/ケレン/.test(n)) return [[/ケレン|目荒/]];
  if (/下地補修/.test(n)) return [[/下地補修|クラック|補修/]];
  if (/シーリング/.test(n)) return [[/シーリング|コーキング|シール/]];
  if (/養生撤去/.test(n)) return [[/養生/, /撤去|はが|剥が|外し|とっ|取っ/]];
  if (/^養生$/.test(n)) return [[/養生/]];
  if (/付帯/.test(n)) return [[/付帯|破風|軒天|雨樋|雨どい|とい/]];
  if (/防水/.test(n)) return [[/防水/]];
  if (/自社完了検査|完了検査/.test(n)) return [[/(自社|社内)?検査/, /^(?!.*立会)/]];
  if (/立会/.test(n)) return [[/立会|立ち会/]];
  if (/光触媒/.test(n)) return [[/光触媒/]];
  if (/近隣挨拶/.test(n)) return [[/挨拶|あいさつ/]];
  if (/清掃|完工写真/.test(n)) return [[/清掃|掃除|完工写真/]];
  return [[new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))]];
}

export function sentences(text: string): string[] {
  return text
    .split(/[。．.！!？?\n]|、(?=(明日|あした|明後日|来週|次は|それから|あと))/)
    .map((x) => (x ?? "").trim())
    .filter(Boolean);
}

export interface DailyRead {
  caseId?: string;
  doneSteps: { no: string; name: string; sentence: string }[];
  plans: string[];
}

/** 文の中に出てくる工程（未完了のもの）と「終わった」を読み取る */
export function readDaily(text: string, cases: { id: string; names: string[] }[], steps: Pick<SiteStep, "no" | "name" | "excluded" | "done">[]): DailyRead {
  const t = text.normalize("NFKC");
  const caseId = cases.find((c) => c.names.some((n) => n.length >= 2 && t.includes(n)))?.id;
  const doneSteps: DailyRead["doneSteps"] = [];
  const plans: string[] = [];
  for (const sen of sentences(t)) {
    const future = FUTURE.test(sen) && !/(今日|本日|きょう)/.test(sen);
    if (future) {
      plans.push(sen);
      continue;
    }
    if (!DONE.test(sen)) continue;
    for (const st of steps) {
      if (st.excluded || st.done || doneSteps.some((d) => d.no === st.no)) continue;
      if (keysOf(st.name).some((set) => set.every((re) => re.test(sen)))) doneSteps.push({ no: st.no, name: st.name, sentence: sen });
    }
  }
  return { caseId, doneSteps, plans };
}
