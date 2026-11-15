"use client";
/**
 * 診断報告書 A4 レイアウト（自動改ページ）
 * 1. 各ブロック（見出し・段落・写真行・表）を不可視コンテナで実寸計測
 * 2. ページの内容高さに収まるよう貪欲法で詰める（見出しは次ブロックと同じページに保持）
 * 3. 写真は行単位で分割しないため、写真と文章が重なったり途中で切れたりしない
 */
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CompanyProfile, Media, PartKey, Rating, Report } from "@/lib/domain/types";
import { PART_MAP, RATING_DEFS } from "@/lib/domain/diagnosis";
import { MediaThumb } from "./MediaThumb";
import { jpDate } from "@/lib/util/id";

const MM = 96 / 25.4;

interface Block {
  key: string;
  keepWithNext?: boolean;
  node: ReactNode;
}

function Radar({ ratings }: { ratings: Partial<Record<PartKey, Rating | null>> }) {
  const axes: { label: string; keys: PartKey[] }[] = [
    { label: "屋根", keys: ["roof"] },
    { label: "外壁", keys: ["wall"] },
    { label: "シーリング", keys: ["sealing"] },
    { label: "付帯部", keys: ["fascia", "soffit", "gutter", "shutter", "drip", "other"] },
    { label: "防水", keys: ["balcony", "waterproof"] },
    { label: "基礎", keys: ["foundation"] },
  ];
  const vals = axes.map((a) => Math.max(0, ...a.keys.map((k) => ratings[k] ?? 0)));
  const cx = 110,
    cy = 105,
    R = 78;
  const pt = (i: number, r: number) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / axes.length;
    return [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r];
  };
  return (
    <svg viewBox="0 0 220 210" className="h-[52mm] w-auto">
      {[1, 2, 3, 4, 5].map((l) => (
        <polygon key={l} points={axes.map((_, i) => pt(i, (R * l) / 5).join(",")).join(" ")} fill={l === 5 ? "#f3f4f6" : "none"} stroke="#d1d5db" strokeWidth={0.6} />
      ))}
      {axes.map((a, i) => {
        const [x, y] = pt(i, R);
        const [lx, ly] = pt(i, R + 16);
        return (
          <Fragment key={a.label}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke="#9ca3af" strokeWidth={0.6} />
            <text x={lx} y={ly + 3} fontSize={9} textAnchor="middle" fill="#0f2c4c">
              {a.label}
            </text>
          </Fragment>
        );
      })}
      <polygon points={vals.map((v, i) => pt(i, (R * v) / 5).join(",")).join(" ")} fill="rgba(232,100,27,.18)" stroke="#e8641b" strokeWidth={1.6} />
      {vals.map((v, i) => {
        const [x, y] = pt(i, (R * v) / 5);
        return <circle key={i} cx={x} cy={y} r={2.4} fill="#e8641b" />;
      })}
    </svg>
  );
}

function RatingTable({ ratings }: { ratings: Partial<Record<PartKey, Rating | null>> }) {
  const rows = (Object.entries(ratings) as [PartKey, Rating | null][]).filter(([, r]) => r);
  return (
    <table className="w-full border-collapse text-[9pt]">
      <thead>
        <tr className="bg-[#fdf3ea]">
          <th className="border border-[#e5d5c5] px-2 py-1 text-left font-medium">部位</th>
          <th className="border border-[#e5d5c5] px-2 py-1 font-medium">評価</th>
          <th className="border border-[#e5d5c5] px-2 py-1 text-left font-medium">区分</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([k, r]) => (
          <tr key={k}>
            <td className="border border-[#e5d5c5] px-2 py-1">{PART_MAP[k].label}</td>
            <td className="border border-[#e5d5c5] px-2 py-1 text-center font-semibold">{r}</td>
            <td className="border border-[#e5d5c5] px-2 py-1">{RATING_DEFS[r!].short}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ReportDocument({ report, media, company, customerName, surveyorName }: { report: Report; media: Media[]; company: CompanyProfile; customerName: string; surveyorName: string }) {
  const portrait = report.orientation === "portrait";
  const pageW = (portrait ? 210 : 297) * MM;
  const pageH = (portrait ? 297 : 210) * MM;
  const padX = 16 * MM;
  const headerH = 22 * MM;
  const footerH = 14 * MM;
  const contentW = pageW - padX * 2;
  const contentH = pageH - headerH - footerH - 12 * MM; // 安全マージン込み
  const mediaById = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);
  const photoCols = portrait ? 2 : 3;

  const blocks: Block[] = useMemo(() => {
    const out: Block[] = [];
    for (const s of report.sections) {
      if (!s.include || s.key === "cover") continue;
      out.push({
        key: `${s.key}-h`,
        keepWithNext: true,
        node: (
          <h2 className="mt-3 mb-1.5 border-l-[5px] border-[#e8641b] pl-2 text-[13pt] font-bold text-[#0f2c4c]">{s.title}</h2>
        ),
      });
      if (s.key === "overall") {
        out.push({
          key: `${s.key}-radar`,
          node: (
            <div className="mb-2 flex items-start gap-4">
              <Radar ratings={report.ratings} />
              <div className="flex-1">
                <RatingTable ratings={report.ratings} />
                <div className="mt-1 text-[7.5pt] leading-snug text-gray-500">評価 1異常なし／2修繕歴あり／3注意／4要修繕／5早急修繕</div>
              </div>
            </div>
          ),
        });
      }
      s.body
        .split(/\n/)
        .filter((l) => l.trim())
        .forEach((line, i) =>
          out.push({
            key: `${s.key}-p${i}`,
            node: <p className={`text-[10pt] leading-[1.75] ${line.startsWith("【") || line.startsWith("■") ? "mt-1.5 font-semibold text-[#0f2c4c]" : ""}`}>{line}</p>,
          }),
        );
      const ps = s.photoIds.map((id) => mediaById.get(id)).filter((m): m is Media => !!m);
      for (let i = 0; i < ps.length; i += photoCols) {
        const row = ps.slice(i, i + photoCols);
        out.push({
          key: `${s.key}-ph${i}`,
          node: (
            <div className="grid gap-3 py-1.5" style={{ gridTemplateColumns: `repeat(${photoCols}, minmax(0,1fr))` }}>
              {row.map((m) => (
                <figure key={m.id} className="avoid-break">
                  <MediaThumb media={m} className="aspect-[4/3] w-full !rounded-sm" />
                  <figcaption className="mt-1 border-l-2 border-[#e8641b] pl-1.5 text-[8.5pt] leading-snug">
                    <span className="font-semibold">
                      {m.part ? PART_MAP[m.part].label : ""}
                      {m.direction && m.direction !== "-" ? `（${m.direction}）` : ""}
                      {m.deteriorationTypes.length ? `：${m.deteriorationTypes.join("・")}` : ""}
                    </span>
                    <br />
                    {m.caption}
                  </figcaption>
                </figure>
              ))}
            </div>
          ),
        });
      }
    }
    return out;
  }, [report, mediaById, photoCols]);

  const measureRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<Block[][]>([]);

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const run = () => {
      const heights = Array.from(el.children).map((c) => (c as HTMLElement).offsetHeight);
      const result: Block[][] = [];
      let cur: Block[] = [];
      let h = 0;
      for (let i = 0; i < blocks.length; i++) {
        const bh = heights[i] ?? 0;
        // 見出しは次のブロックと一緒に収まらなければ改ページ
        const need = blocks[i].keepWithNext ? bh + (heights[i + 1] ?? 0) : bh;
        if (cur.length && h + need > contentH) {
          result.push(cur);
          cur = [];
          h = 0;
        }
        cur.push(blocks[i]);
        h += bh;
      }
      if (cur.length) result.push(cur);
      setPages(result);
    };
    run();
    // 画像の読み込み後に再計測
    const imgs = Array.from(el.querySelectorAll("img"));
    imgs.forEach((im) => im.addEventListener("load", run));
    const t = setTimeout(run, 400);
    return () => {
      clearTimeout(t);
      imgs.forEach((im) => im.removeEventListener("load", run));
    };
  }, [blocks, contentH]);

  const cover = report.sections.find((s) => s.key === "cover");
  const coverPhoto = cover?.photoIds.map((id) => mediaById.get(id)).find(Boolean);
  const total = pages.length + 1;
  const title = report.title || "外装劣化診断報告書";

  const Header = ({ text }: { text: string }) => (
    <div className="flex items-end justify-between border-b-2 border-[#e8641b] pb-2" style={{ height: headerH - 6 * MM }}>
      <div className="flex items-center gap-2">
        {company.logoDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={company.logoDataUrl} alt="" className="h-[12mm] w-auto object-contain" />
        ) : (
          <div className="text-[9pt] font-bold tracking-wider text-[#e8641b]">{company.brandName}</div>
        )}
      </div>
      <div className="text-[16pt] font-bold tracking-wide text-[#111]">{text}</div>
      <div className="w-[30mm]" />
    </div>
  );
  const Footer = ({ n }: { n: number }) => (
    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between border-t border-[#e8641b] text-[8pt] text-gray-600" style={{ height: footerH, marginLeft: padX, marginRight: padX }}>
      <span>
        {customerName}様邸 {title}
      </span>
      <span>
        {n}/{total}
      </span>
    </div>
  );

  const pageStyle = { width: pageW, height: pageH, padding: `${8 * MM}px ${padX}px 0` };
  const pageCls = "a4-page relative mx-auto mb-6 overflow-hidden bg-white text-[#111] shadow-[0_4px_24px_rgba(0,0,0,.12)]";

  return (
    <div>
      <style>{`@media print { @page { size: A4 ${portrait ? "portrait" : "landscape"}; margin: 0; } }`}</style>
      {/* 計測用（不可視） */}
      <div aria-hidden ref={measureRef} style={{ position: "absolute", visibility: "hidden", left: -10000, top: 0, width: contentW }} className="text-[#111]">
        {blocks.map((b) => (
          <div key={b.key} className="flow-root">
            {b.node}
          </div>
        ))}
      </div>

      {/* 表紙 */}
      <div className={pageCls} style={pageStyle}>
        <Header text={title} />
        <div className="flex flex-col items-center text-center" style={{ marginTop: portrait ? 22 * MM : 8 * MM }}>
          {coverPhoto && <MediaThumb media={coverPhoto} className={`${portrait ? "w-[140mm]" : "w-[120mm]"} aspect-[4/3] !rounded-sm`} />}
          <div className="mt-[10mm] text-[22pt] font-semibold tracking-wider">{customerName} 様邸</div>
          <div className="mt-[6mm] space-y-1 text-[11pt]">
            <div>診断日　{jpDate(reportSurveyDate(report))}</div>
            <div>作成日　{jpDate(report.reportDate)}</div>
            <div>調査担当　{surveyorName}</div>
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-[14mm] border-y-2 border-[#e8641b] py-[4mm]" style={{ marginLeft: padX, marginRight: padX }}>
          <div className="flex items-center justify-between">
            <div className="text-[15pt] font-bold text-[#e8641b]">{company.brandName}</div>
            <div className="text-right text-[8.5pt] leading-relaxed">
              {company.companyName}
              <br />〒{company.postalCode} {company.address}
              <br />
              Tel:{company.tel}　FAX:{company.fax}
            </div>
          </div>
        </div>
      </div>

      {pages.map((pg, i) => (
        <div key={i} className={pageCls} style={pageStyle}>
          <Header text={title} />
          <div style={{ height: contentH, marginTop: 3 * MM }}>
            {pg.map((b) => (
              <div key={b.key} className="flow-root">
                {b.node}
              </div>
            ))}
          </div>
          <Footer n={i + 2} />
        </div>
      ))}
      {report.status !== "確定" && <div className="no-print text-center text-xs text-muted">※ 承認・確定前の下書きです</div>}
    </div>
  );
}

/** 調査概要セクションに記載された調査日（担当者が編集した内容を優先） */
function reportSurveyDate(r: Report): string | undefined {
  const s = r.sections.find((x) => x.key === "surveySummary")?.body.match(/調査日：(\d{4}-\d{2}-\d{2})/);
  return s?.[1];
}
