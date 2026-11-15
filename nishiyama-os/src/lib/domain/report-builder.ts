/**
 * 診断報告書の下書き生成（テンプレート方式・決定的）
 *
 * - 担当者が確定した所見（承認・修正済）と調査記録のみを根拠に文章を作る
 * - AI（Claude）利用時も、同じ ReportInput を渡し、記載のない事実を作らないよう指示する
 */
import { PARTS, PART_MAP, RATING_DEFS, REPAIR_MAP, partRating } from "./diagnosis";
import type { Case, Customer, Finding, Media, PartKey, Property, Rating, ReportSection, ReportSectionKey, Survey } from "./types";

export interface ReportInput {
  customer: Pick<Customer, "name">;
  property: Pick<Property, "name" | "address" | "structure" | "builtYear" | "floors" | "roofMaterial" | "wallMaterial" | "totalFloorArea" | "paintHistory" | "buildingType">;
  case: Pick<Case, "title" | "surveyDate">;
  survey: Survey;
  findings: Finding[]; // 承認・修正済のみ
  media: Media[]; // 報告書掲載の写真
  surveyorName: string;
  companyName: string;
}

export const SECTION_DEFS: { key: ReportSectionKey; title: string }[] = [
  { key: "cover", title: "表紙" },
  { key: "overview", title: "建物概要" },
  { key: "surveySummary", title: "調査概要" },
  { key: "overall", title: "建物全体の状態" },
  { key: "wall", title: "外壁診断" },
  { key: "roof", title: "屋根診断" },
  { key: "sealing", title: "シーリング診断" },
  { key: "accessories", title: "付帯部診断" },
  { key: "waterproof", title: "防水診断" },
  { key: "photos", title: "劣化箇所の写真と解説" },
  { key: "repairMethods", title: "推奨補修方法" },
  { key: "proposal", title: "工事提案" },
  { key: "conclusion", title: "総合所見" },
];

const ACCESSORY_PARTS: PartKey[] = ["fascia", "soffit", "gutter", "shutter", "drip", "other"];
const WATERPROOF_PARTS: PartKey[] = ["balcony", "waterproof"];

export function ratingsOf(survey: Survey): Partial<Record<PartKey, Rating | null>> {
  const out: Partial<Record<PartKey, Rating | null>> = {};
  for (const p of PARTS) out[p.key] = partRating(survey.parts[p.key]);
  return out;
}

function checkLines(survey: Survey, part: PartKey): string[] {
  const ps = survey.parts[part];
  if (!ps) return [];
  const def = PART_MAP[part];
  const lines: string[] = [];
  for (const ch of def.checks) {
    const r = ps.checks[ch.id];
    if (!r || r.presence !== "有") continue;
    const rv = r.rating ? `評価${r.rating}（${RATING_DEFS[r.rating].short}）` : "評価未入力";
    const val = r.value ? ` 測定値 ${r.value}${ch.measure ?? ""}` : "";
    lines.push(`・${ch.label}：${rv}${val}`);
  }
  return lines;
}

function partParagraph(inp: ReportInput, parts: PartKey[], label: string): string {
  const out: string[] = [];
  let any = false;
  for (const part of parts) {
    const ps = inp.survey.parts[part];
    const fs = inp.findings.filter((f) => f.part === part);
    if (!ps && !fs.length) continue;
    if (ps?.status === "対象外") {
      out.push(`【${PART_MAP[part].label}】対象外`);
      continue;
    }
    any = true;
    const r = partRating(ps);
    out.push(`【${PART_MAP[part].label}】${r ? `総合評価 ${r}（${RATING_DEFS[r].short}）` : "評価未入力"}`);
    const cl = checkLines(inp.survey, part);
    if (cl.length) out.push(...cl);
    for (const f of fs) {
      out.push(`・${f.type}${f.location ? `（${f.location}）` : ""}：${f.evidence}`);
    }
    if (ps?.note) out.push(`所見：${ps.note.replace(/\n+/g, " ")}`);
    if (fs.length) {
      const worst = Math.max(...fs.map((f) => f.severity)) as Rating;
      out.push(explain(fs[0].type, worst));
    } else if (r && r >= 4) {
      out.push("劣化が進行しており、早めのメンテナンスをおすすめします。");
    } else if (r) {
      out.push("現時点で大きな劣化は確認されませんでしたが、定期的な点検をおすすめします。");
    }
  }
  if (!any) return `${label}については、今回の調査で記録された事項はありません。必要に応じて追加調査を行います。`;
  return out.join("\n");
}

function explain(type: Finding["type"], sev: Rating): string {
  const urgency = sev >= 5 ? "早急な対応が必要な状態です。" : sev >= 4 ? "早急ではありませんが修繕が必要な状態です。" : sev >= 3 ? "現時点では注意して経過を見る必要があります。" : "現時点で緊急性は高くありません。";
  const why: Partial<Record<Finding["type"], string>> = {
    チョーキング: "チョーキングは塗膜の樹脂が紫外線で分解され、顔料が粉状になる現象で、塗膜の防水機能が低下しているサインです。",
    ひび割れ: "ひび割れから雨水が浸入すると、外壁材の内部や下地の劣化につながるおそれがあります。",
    シーリング破断: "シーリングは外壁材のすき間をふさぐ防水の要であり、破断部からの雨水浸入が懸念されます。",
    "シーリング硬化・痩せ": "シーリングが硬化すると建物の動きに追従できず、破断やすき間の原因になります。",
    "コケ・藻・カビ": "コケや藻は水分を保持しやすく、建材の劣化を早める原因になります。",
    錆: "錆は放置すると腐食が進行し、穴あきや部材交換が必要になる場合があります。",
    塗膜剥離: "塗膜が剥がれた部分は素地がむき出しになり、劣化が急速に進みます。",
    防水層の劣化: "防水層の劣化は雨漏りに直結するため、計画的なメンテナンスが重要です。",
    屋根材の割れ: "屋根材の割れは雨漏りの原因となるため、補修または改修の検討が必要です。",
  };
  return `${why[type] ?? ""}${urgency}`;
}

export function buildReportSections(inp: ReportInput): ReportSection[] {
  const p = inp.property;
  const age = p.builtYear ? new Date().getFullYear() - p.builtYear : null;
  const ratings = ratingsOf(inp.survey);
  const rated = (Object.entries(ratings) as [PartKey, Rating | null][]).filter(([, r]) => r);
  const high = rated.filter(([, r]) => (r ?? 0) >= 4).map(([k]) => PART_MAP[k].label);
  const types = [...new Set(inp.findings.map((f) => f.type))];
  const photoIds = (parts: PartKey[]) => inp.media.filter((m) => m.part && parts.includes(m.part)).map((m) => m.id);

  const body: Record<ReportSectionKey, string> = {
    cover: `${inp.customer.name} 様邸\n外装劣化診断報告書`,
    overview: [
      `建物名称：${p.name}`,
      `所在地：${p.address}`,
      `建物種別：${p.buildingType}`,
      `構造：${p.structure}${p.floors ? `・地上${p.floors}階` : ""}`,
      `建築年：${p.builtYear ? `${p.builtYear}年（築${age}年）` : "不明"}`,
      p.totalFloorArea ? `延床面積：${p.totalFloorArea}㎡` : "",
      `外壁仕上げ材：${p.wallMaterial ?? "未確認"}`,
      `屋根仕上げ材：${p.roofMaterial ?? "未確認"}`,
      `過去の塗装履歴：${p.paintHistory || "未確認"}`,
    ]
      .filter(Boolean)
      .join("\n"),
    surveySummary: [
      `調査日：${inp.survey.surveyDate}${inp.survey.weather ? `（天候：${inp.survey.weather}）` : ""}`,
      `調査会社：${inp.companyName}`,
      `調査担当：${inp.surveyorName}`,
      "調査方法：目視・触診・打診・計測器（クラックスケール等）による外装部位の調査",
      `調査部位：${PARTS.filter((x) => inp.survey.parts[x.key] && inp.survey.parts[x.key]!.status !== "未調査").map((x) => x.label).join("、") || "—"}`,
    ].join("\n"),
    overall:
      `${age !== null ? `築${age}年が経過しており、` : ""}` +
      (high.length
        ? `${high.join("・")}に修繕が必要な劣化が確認されました。`
        : rated.length
          ? "全体として大きな劣化は確認されませんでしたが、一部に経年による変化が見られます。"
          : "調査記録をもとに状態を評価しています。") +
      (types.length ? `\n主な劣化事象：${types.join("、")}` : "") +
      (inp.survey.overallNote ? `\n${inp.survey.overallNote}` : ""),
    wall: partParagraph(inp, ["wall"], "外壁"),
    roof: partParagraph(inp, ["roof"], "屋根"),
    sealing: partParagraph(inp, ["sealing"], "シーリング"),
    accessories: partParagraph(inp, ACCESSORY_PARTS, "付帯部"),
    waterproof: partParagraph(inp, [...WATERPROOF_PARTS, "foundation"], "防水"),
    photos: "以下の写真は今回の調査で確認した主な劣化箇所です。各写真の解説は担当者が確認したものです。",
    repairMethods: types.length ? types.map((t) => `■ ${t}\n${REPAIR_MAP[t].method}`).join("\n\n") : "確認された劣化事象に応じて補修方法をご提案します。",
    proposal:
      (high.length ? `${high.join("・")}の劣化が進行しているため、` : "") +
      "足場を設置する機会に外壁・屋根・付帯部をまとめてメンテナンスすることで、足場費用を一度で済ませ、建物全体の保護機能を回復できます。" +
      "\n塗料は耐用年数とご予算に応じて複数のプランをご用意しています（別紙お見積書をご参照ください）。",
    conclusion:
      (high.length
        ? `今回の診断では、${high.join("・")}について修繕が必要と判断しました。劣化が進むと補修範囲が広がり、費用も大きくなる傾向があるため、早めのメンテナンスをおすすめします。`
        : "今回の診断では、緊急性の高い劣化は確認されませんでした。今後も定期的な点検により、建物の状態を把握していくことをおすすめします。") +
      "\n本報告書の内容について、ご不明な点はお気軽に担当者までお問い合わせください。",
  };

  return SECTION_DEFS.map((d) => ({
    key: d.key,
    title: d.title,
    body: body[d.key],
    include: true,
    photoIds:
      d.key === "cover"
        ? inp.media.filter((m) => m.part === "other" || m.direction === "全景" || m.direction === "上空").slice(0, 1).map((m) => m.id)
        : d.key === "wall"
          ? photoIds(["wall"]).slice(0, 4)
          : d.key === "roof"
            ? photoIds(["roof"]).slice(0, 4)
            : d.key === "sealing"
              ? photoIds(["sealing"]).slice(0, 4)
              : d.key === "accessories"
                ? photoIds(ACCESSORY_PARTS).filter((id) => !inp.media.find((m) => m.id === id && m.part === "other")).slice(0, 4)
                : d.key === "waterproof"
                  ? photoIds([...WATERPROOF_PARTS, "foundation"]).slice(0, 4)
                  : d.key === "photos"
                    ? inp.media.filter((m) => m.deteriorationTypes.length > 0).map((m) => m.id)
                    : [],
  }));
}
