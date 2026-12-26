"use client";
/**
 * 現場管理マスターシート（A3横で印刷。画面はA4横の大きさで、印刷のときに1.41倍に広げる）。画面でそのまま書き込め、そのまま印刷・PDF保存できる。
 * 自動で入れた欄はうっすら色が付く（印刷には出ない）。
 */
import type { ReactNode } from "react";
import { SITE_FLAGS, type SiteSheet, type SiteStep } from "@/lib/domain/types";
import { patchSiteSheet } from "@/lib/store/actions-orders";
import { cx } from "@/components/ui";

const B = "border border-black/70";
const cell = "bg-transparent outline-none focus:bg-yellow-50 print:focus:bg-transparent print:placeholder:text-transparent w-full";

/** 印刷では、入力欄ではなく文字そのものを出す（長くても折り返して全部出る） */
function P({ v, className }: { v: string; className?: string }) {
  return <span className={cx("hidden whitespace-pre-wrap break-words px-1 leading-tight print:block", !className?.includes("text-[") && "text-[9px]", className?.replace(/\bh-\S+/g, ""))}>{v}</span>;
}
function T({ v, on, auto, className, placeholder }: { v: string; on: (v: string) => void; auto?: boolean; className?: string; placeholder?: string }) {
  return (
    <>
      <input value={v} placeholder={placeholder} onChange={(e) => on(e.target.value)} className={cx(cell, "h-full px-1 print:hidden", !className?.includes("text-[") && "text-[9px]", auto && "bg-sky-50", className)} />
      <P v={v} className={className} />
    </>
  );
}
/** 複数行。文字が増えたら欄も広がる（画面でも全部見える） */
function A({ v, on, auto, rows = 2, className }: { v: string; on: (v: string) => void; auto?: boolean; rows?: number; className?: string }) {
  return (
    <>
      <textarea value={v} rows={rows} onChange={(e) => on(e.target.value)} className={cx(cell, "resize-none px-1 leading-tight [field-sizing:content] print:hidden", !className?.includes("text-[") && "text-[9px]", auto && "bg-sky-50", className)} style={{ minHeight: `${rows * 1.25}em` }} />
      <P v={v} className={className} />
    </>
  );
}
/** 日付欄：表示は「4/7」の短い形。空欄は印刷で空白のまま（手書き用）。タップでカレンダー */
function D({ v, on, auto, full }: { v?: string; on: (v: string | undefined) => void; auto?: boolean; full?: boolean }) {
  const [y, m, d] = (v ?? "").split("-").map(Number);
  const text = v ? (full ? `${y}/${m}/${d}` : `${m}/${d}`) : "";
  return (
    <span className={cx("relative block h-full min-h-[1.2em] w-full px-0.5 leading-[1.6]", auto && "bg-sky-50 print:bg-transparent")}>
      {text}
      <input
        type="date"
        value={v ?? ""}
        aria-label="日付"
        onChange={(e) => on(e.target.value || undefined)}
        onClick={(e) => {
          try {
            (e.target as HTMLInputElement).showPicker?.();
          } catch {}
        }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 print:hidden"
      />
    </span>
  );
}
function C({ v, on, label }: { v: boolean; on: (v: boolean) => void; label?: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-0.5">
      <input type="checkbox" checked={v} onChange={(e) => on(e.target.checked)} className="h-3 w-3 accent-black" />
      {label}
    </label>
  );
}
function H({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("text-[8.5px] font-bold leading-tight", className)}>{children}</div>;
}

/** 前の区分名を今の呼び方に */
const groupLabel = (g: string) => (g === "付帯防水" ? "付帯部" : g);

export function SiteSheetView({ sheet }: { sheet: SiteSheet }) {
  const set = (fn: (s: SiteSheet) => void) => patchSiteSheet(sheet.id, fn);
  const auto = (k: string) => sheet.auto.includes(k);
  const stepRow = (st: SiteStep, i: number, extra: boolean) => {
    const key = extra ? "extraSteps" : "steps";
    const up = (fn: (x: SiteStep) => void) => set((s) => fn(s[key][i]));
    const off = st.excluded;
    return (
      <tr key={st.no} className={cx("h-[5mm]", off && "text-black/35")} style={off ? { background: "linear-gradient(to top right, transparent calc(50% - .5px), rgba(0,0,0,.45) 50%, transparent calc(50% + .5px))" } : undefined}>
        <td className={cx(B, "text-center")}>{st.no}</td>
        <td className={B}>
          <A v={groupLabel(st.group)} on={(v) => up((x) => void (x.group = v))} rows={1} className="text-center text-[8px]" />
        </td>
        <td className={cx(B, "px-0.5")}>
          <A v={st.name} on={(v) => up((x) => void (x.name = v))} rows={1} className={cx("text-[9px]", off && "line-through")} />
        </td>
        <td className={cx(B, "text-center", auto("excluded") && !extra && "bg-sky-50 print:bg-transparent")}>{!extra && <C v={st.excluded} on={(v) => up((x) => void (x.excluded = v))} />}</td>
        <td className={B}>
          <D v={st.planned} on={(v) => up((x) => void (x.planned = v))} />
        </td>
        <td className={B}>
          <D v={st.done} on={(v) => up((x) => void (x.done = v))} />
        </td>
        {[0, 1, 2].map((k) => (
          <td key={k} className={cx(B, "text-center")}>
            <C v={st.photo[k]} on={(v) => up((x) => void (x.photo[k] = v))} />
          </td>
        ))}
        <td className={cx(B, "text-center")}>
          <C v={st.ok} on={(v) => up((x) => void (x.ok = v))} />
        </td>
        <td className={cx(B, "text-center")}>
          <C v={st.fix} on={(v) => up((x) => void (x.fix = v))} />
        </td>
        <td className={B}>
          <T v={st.checker} on={(v) => up((x) => void (x.checker = v))} />
        </td>
        <td className={B}>
          <T v={st.note} on={(v) => up((x) => void (x.note = v))} />
        </td>
      </tr>
    );
  };

  return (
    <div className="a4-landscape site-sheet-a3 mx-auto bg-white p-[6mm] text-[9px] leading-tight text-black shadow-lg print:shadow-none" style={{ width: "297mm", minHeight: "209mm", fontFamily: "'Noto Sans JP', 'Hiragino Sans', sans-serif" }}>
      {/* 1行目 */}
      <div className="grid grid-cols-[50mm_38mm_1fr_30mm_80mm_22mm] items-stretch">
        <div className={cx(B, "flex items-center px-2 text-[15px] font-bold")}>現場管理マスターシート</div>
        <div className={cx(B, "flex items-center px-2 text-[10px] font-semibold")}>株式会社西山建材工業</div>
        <div className={cx(B, "flex items-center gap-1 px-1")}>
          <span className="whitespace-nowrap">現場No.</span>
          <T v={sheet.siteNo} on={(v) => set((s) => void (s.siteNo = v))} auto={auto("siteNo")} />
        </div>
        <div className={cx(B, "flex items-center gap-1 px-1")}>
          <span className="whitespace-nowrap">作成日</span>
          <D full v={sheet.createdDate} on={(v) => set((s) => void (s.createdDate = v ?? ""))} />
        </div>
        <div className={cx(B, "flex items-center gap-1 px-1")}>
          <span className="whitespace-nowrap">保証年数</span>
          <A v={sheet.warranty} on={(v) => set((s) => void (s.warranty = v))} auto={auto("warranty")} rows={1} className="text-[8.5px]" />
        </div>
        <div className={cx(B, "flex items-center justify-center px-1 text-center")}>
          <C v={sheet.pocketDone} on={(v) => set((s) => void (s.pocketDone = v))} label={<span>現場ポケット<br />入力済</span>} />
        </div>
      </div>
      {/* 2行目 */}
      <div className="grid grid-cols-[62mm_1fr_58mm_34mm_34mm]">
        <div className={cx(B, "p-1")}>
          <H>【施主名、電話番号】</H>
          <T v={sheet.customer} on={(v) => set((s) => void (s.customer = v))} auto={auto("customer")} className="h-5 text-[10px]" />
        </div>
        <div className={cx(B, "p-1")}>
          <H>【現場住所】</H>
          <T v={sheet.siteAddress} on={(v) => set((s) => void (s.siteAddress = v))} auto={auto("siteAddress")} className="h-5 text-[10px]" />
        </div>
        <div className={cx(B, "p-1")}>
          <H>工期</H>
          <div className="flex items-center gap-0.5">
            <D full v={sheet.startDate} on={(v) => set((s) => void (s.startDate = v))} auto={auto("startDate")} />
            <span>～</span>
            <D full v={sheet.endDate} on={(v) => set((s) => void (s.endDate = v))} auto={auto("endDate")} />
          </div>
        </div>
        <div className={cx(B, "p-1")}>
          <H>【現場責任者】</H>
          <T v={sheet.manager} on={(v) => set((s) => void (s.manager = v))} auto={auto("manager")} className="h-5 text-[10px]" />
        </div>
        <div className={cx(B, "p-1")}>
          <H>【職長】</H>
          <T v={sheet.foreman} on={(v) => set((s) => void (s.foreman = v))} className="h-5 text-[10px]" />
        </div>
      </div>
      {/* 3行目：色 */}
      <div className="grid grid-cols-[1fr_62mm_1.3fr]">
        <div className={cx(B, "p-1")}>
          <H>【外壁の色（ベランダ・2色の場合は場所ごとに）】</H>
          <A v={sheet.wallColor} on={(v) => set((s) => void (s.wallColor = v))} auto={auto("wallColor")} />
        </div>
        <div className={cx(B, "p-1")}>
          <H className="flex flex-wrap items-center gap-1">
            【屋根の色（屋根なし
            <C
              v={sheet.noRoof}
              on={(v) =>
                set((s) => {
                  s.noRoof = v;
                  for (const st of s.steps) if (["8", "9", "10"].includes(st.no)) st.excluded = v;
                })
              }
            />
            →No.8〜10は対象外）】
          </H>
          <A v={sheet.roofColor} on={(v) => set((s) => void (s.roofColor = v))} auto={auto("roofColor")} />
        </div>
        <div className={cx(B, "p-1")}>
          <H>【付帯部の色（破風・軒天・雨樋・水切りなど）】</H>
          <A v={sheet.accessoryColor} on={(v) => set((s) => void (s.accessoryColor = v))} auto={auto("accessoryColor")} />
        </div>
      </div>

      {/* 本体 */}
      <div className="mt-[2mm] grid grid-cols-[157mm_1fr] gap-[2mm]">
        <div>
          <table className="w-full table-fixed border-collapse">
            <colgroup>
              <col className="w-[6mm]" />
              <col className="w-[11mm]" />
              <col className="w-[38mm]" />
              <col className="w-[7mm]" />
              <col className="w-[17mm]" />
              <col className="w-[17mm]" />
              <col className="w-[4.5mm]" />
              <col className="w-[4.5mm]" />
              <col className="w-[4.5mm]" />
              <col className="w-[5.5mm]" />
              <col className="w-[5.5mm]" />
              <col className="w-[11mm]" />
              <col />
            </colgroup>
            <thead className="bg-black/5 text-[8px]">
              <tr>
                <th className={B}>No.</th>
                <th className={B}>区分</th>
                <th className={B}>工程名</th>
                <th className={B}>対象外</th>
                <th className={B}>予定日</th>
                <th className={B}>完了日</th>
                <th className={B} colSpan={3}>
                  写真
                  <br />
                  前 中 後
                </th>
                <th className={B} colSpan={2}>
                  品質確認
                  <br />
                  OK 是正
                </th>
                <th className={B}>確認者</th>
                <th className={B}>備考（是正内容など）</th>
              </tr>
            </thead>
            <tbody>
              {sheet.steps.map((st, i) => stepRow(st, i, false))}
              <tr>
                <td colSpan={13} className={cx(B, "bg-black/5 px-1 text-[8px] font-bold")}>
                  追加工程（この現場だけの工程。完了日・写真・品質確認・確認者は標準工程と同じ）
                </td>
              </tr>
              {sheet.extraSteps.map((st, i) => stepRow(st, i, true))}
            </tbody>
          </table>
          <button
            className="no-print mt-0.5 text-[9px] text-accent"
            onClick={() =>
              set((s) => {
                const last = s.extraSteps.at(-1)?.no ?? "@";
                const no = /^[A-Z]$/.test(last) && last < "Z" ? String.fromCharCode(last.charCodeAt(0) + 1) : String(s.extraSteps.length + 1);
                s.extraSteps.push({ no, group: "", name: "", excluded: false, photo: [false, false, false], ok: false, fix: false, checker: "", note: "" });
              })
            }
          >
            ＋ 追加工程を増やす
          </button>
          <div className="mt-0.5 text-[7.5px] text-black/70">□に✓／対象外は予定日〜備考を斜線1本で消す／是正は備考に内容を書き、手直し後にOKへ✓／写真は現場ポケットに保存してから✓</div>
        </div>

        <div className="flex flex-col gap-[1.5mm]">
          <div className={cx(B, "p-1")}>
            <H>① 現場固有の注意事項（飛散・駐車・近隣・お客様の要望など）</H>
            <div className="my-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
              {SITE_FLAGS.map((f) => (
                <C key={f} v={sheet.flags[f]} on={(v) => set((s) => void (s.flags[f] = v))} label={f} />
              ))}
            </div>
            <A v={sheet.notes} on={(v) => set((s) => void (s.notes = v))} rows={6} auto={sheet.notes.includes("光触媒") && sheet.auto.length > 0} />
          </div>
          <div className={cx(B, "p-1")}>
            <H>② 特殊施工・仕様変更（文字・略図どちらも可）</H>
            <table className="mt-0.5 w-full table-fixed border-collapse">
              <colgroup>
                <col className="w-[13mm]" />
                <col />
                <col className="w-[13mm]" />
                <col className="w-[12mm]" />
              </colgroup>
              <thead className="text-[8px]">
                <tr>
                  <th className={B}>日付</th>
                  <th className={B}>変更内容</th>
                  <th className={B}>指示者</th>
                  <th className={B}>お客様了承</th>
                </tr>
              </thead>
              <tbody>
                {sheet.changes.map((c, i) => (
                  <tr key={i} className="h-[5.2mm]">
                    <td className={B}>
                      <T v={c.date} on={(v) => set((s) => void (s.changes[i].date = v))} placeholder=" /" />
                    </td>
                    <td className={B}>
                      <T v={c.content} on={(v) => set((s) => void (s.changes[i].content = v))} />
                    </td>
                    <td className={B}>
                      <T v={c.by} on={(v) => set((s) => void (s.changes[i].by = v))} />
                    </td>
                    <td className={cx(B, "text-center")}>
                      <C v={c.customerOk} on={(v) => set((s) => void (s.changes[i].customerOk = v))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="no-print mt-0.5 text-[9px] text-accent" onClick={() => set((s) => void s.changes.push({ date: "", content: "", by: "", customerOk: false }))}>
              ＋ 行を追加
            </button>
          </div>
          <div className={cx(B, "p-1")}>
            <H>③ 塗料管理（必要缶数 → 搬入✓ → ロットNo. → 使用後の空缶✓）</H>
            <table className="mt-0.5 w-full table-fixed border-collapse">
              <colgroup>
                <col className="w-[13mm]" />
                <col />
                <col className="w-[11mm]" />
                <col className="w-[9mm]" />
                <col className="w-[9mm]" />
                <col className="w-[14mm]" />
                <col className="w-[10mm]" />
              </colgroup>
              <thead className="text-[8px]">
                <tr>
                  <th className={B}>区分</th>
                  <th className={B}>塗料名</th>
                  <th className={B}>必要缶数</th>
                  <th className={B}>搬入数</th>
                  <th className={B}>空缶数</th>
                  <th className={B}>ロットNo.</th>
                  <th className={B}>確認者</th>
                </tr>
              </thead>
              <tbody>
                {sheet.paints.map((p, i) => {
                  const a = auto(`paint:${p.part}`);
                  return (
                    <tr key={i} className="h-[7mm]">
                      <td className={B}>
                        <A v={p.part} on={(v) => set((s) => void (s.paints[i].part = v))} rows={1} className="text-center text-[8px]" />
                      </td>
                      <td className={B}>
                        <A v={p.product} on={(v) => set((s) => void (s.paints[i].product = v))} auto={a} className="text-[8.5px]" />
                      </td>
                      <td className={B}>
                        <T v={p.cans} on={(v) => set((s) => void (s.paints[i].cans = v))} auto={a} className="text-center" />
                      </td>
                      <td className={B}>
                        <T v={p.delivered} on={(v) => set((s) => void (s.paints[i].delivered = v))} className="text-center" />
                      </td>
                      <td className={B}>
                        <T v={p.empties} on={(v) => set((s) => void (s.paints[i].empties = v))} className="text-center" />
                      </td>
                      <td className={B}>
                        <T v={p.lot} on={(v) => set((s) => void (s.paints[i].lot = v))} />
                      </td>
                      <td className={B}>
                        <T v={p.checker} on={(v) => set((s) => void (s.paints[i].checker = v))} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <button className="no-print mt-0.5 text-[9px] text-accent" onClick={() => set((s) => void s.paints.push({ part: "", product: "", cans: "", delivered: "", empties: "", lot: "", checker: "" }))}>
              ＋ 塗料を追加
            </button>
          </div>
          <div className={cx(B, "flex-1 p-1")}>
            <H>④ 追加指示・申し送り（日付｜指示者｜内容｜受けた人のサイン）</H>
            {sheet.handover.map((h, i) => (
              <div key={i} className="h-[5mm] border-b border-black/30">
                <T v={h} on={(v) => set((s) => void (s.handover[i] = v))} placeholder=" /" />
              </div>
            ))}
            <button className="no-print mt-0.5 text-[9px] text-accent" onClick={() => set((s) => void s.handover.push(""))}>
              ＋ 行を追加
            </button>
          </div>
          <div className="text-[7.5px] text-black/70">※②で工程が増えたら左の追加工程A〜Gにも転記／ロットが複数ならすべて記入</div>
        </div>
      </div>

      {/* フッター */}
      <div className="mt-[2mm] grid grid-cols-[38mm_38mm_1fr_1fr_1.2fr_1fr_22mm] text-[8.5px]">
        <div className={cx(B, "flex items-center gap-1 p-1")}>
          <span className="whitespace-nowrap">自社完了検査日</span>
          <D full v={sheet.inspectionDate} on={(v) => set((s) => void (s.inspectionDate = v))} />
        </div>
        <div className={cx(B, "flex items-center gap-1 p-1")}>
          <span className="whitespace-nowrap">お客様検査日</span>
          <D full v={sheet.customerInspectionDate} on={(v) => set((s) => void (s.customerInspectionDate = v))} />
        </div>
        {["現場責任者", "職長", "事務確認（完了報告書）", "代表"].map((k) => (
          <div key={k} className={cx(B, "flex h-[8mm] items-start justify-between p-1")}>
            <span>{k}</span>
            <span className="self-end">印</span>
          </div>
        ))}
        <div className={cx(B, "flex items-center justify-center p-1 text-center text-[8px]")}>
          NKK-現場-01
          <br />
          第6版
        </div>
      </div>
    </div>
  );
}
