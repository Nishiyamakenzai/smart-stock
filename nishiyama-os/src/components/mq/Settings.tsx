"use client";
import { useRef, useState } from "react";
import { CoatexImport } from "./CoatexImport";
import { Button, Toggle } from "@/components/ui";
import { exportMq, importMq, recalcPrev, syncMqFromContracts, updateBook } from "@/lib/store/actions-mq";
import { fmt1, type MqBook, type PrevPeriod, type Targets } from "@/lib/domain/mq";
import { todayIso } from "@/lib/util/id";
import { ManInput, Section } from "./common";

const T: { k: keyof Targets; l: string; u: string }[] = [
  { k: "pq", l: "PQ 売上目標", u: "万" },
  { k: "mq", l: "MQ 粗利目標", u: "万" },
  { k: "g", l: "G 利益目標", u: "万" },
  { k: "q", l: "Q 件数目標", u: "件" },
  { k: "avgP", l: "平均単価目標", u: "万" },
  { k: "mRate", l: "粗利率目標", u: "%" },
];
const P: { k: keyof PrevPeriod; l: string }[] = [
  { k: "pq", l: "PQ 売上" },
  { k: "vq", l: "VQ 原価" },
  { k: "mq", l: "MQ 粗利" },
  { k: "f", l: "F 固定費" },
  { k: "g", l: "G 利益" },
  { k: "q", l: "Q 件数" },
  { k: "avgP", l: "平均単価" },
];

export function MqSettings({ book, onExcel, onFy }: { book: MqBook; onExcel: () => void; onFy?: (fy: number) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [coatex, setCoatex] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const upd = (fn: (b: MqBook) => void) => updateBook(book.fy, fn);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Section title="旧COATEXから写す" className="border-accent/40 lg:col-span-2">
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-60 flex-1 text-sm text-muted">旧COATEXに入っている今期の案件・固定費・目標・B/S・前期実績・販促計画を、そのままこちらに写します。旧COATEXには何もしません（読むだけ）。</p>
          <Button variant="primary" onClick={() => setCoatex(true)}>
            旧COATEXから写す
          </Button>
        </div>
        {done && <div className="mt-3 rounded-xl bg-ok/10 px-3 py-2 text-sm text-ok">{done}</div>}
        {coatex && (
          <CoatexImport
            onClose={() => setCoatex(false)}
            onDone={(fy, n) => {
              setCoatex(false);
              setDone(`✓ ${fy}年11月期に、旧COATEXの案件${n}件と固定費などを写しました。`);
              onFy?.(fy);
            }}
          />
        )}
      </Section>
      <Section title="今期の目標">
        <div className="grid grid-cols-2 gap-3">
          {T.map((t) => (
            <label key={t.k} className="block">
              <span className="mb-1 block text-xs text-muted">
                {t.l}（{t.u}）
              </span>
              <ManInput value={book.targets[t.k]} onChange={(v) => upd((b) => void (b.targets[t.k] = v))} ariaLabel={t.l} />
            </label>
          ))}
        </div>
        <Button
          size="sm"
          className="mt-3"
          onClick={() =>
            upd((b) => {
              b.targets.mq = Math.round((b.targets.pq * b.targets.mRate) / 100);
              b.targets.q = b.targets.avgP > 0 ? Math.round(b.targets.pq / b.targets.avgP) : b.targets.q;
            })
          }
        >
          売上目標と粗利率・単価から、粗利目標と件数目標を計算
        </Button>
      </Section>

      <Section title="契約からの自動計上">
        <p className="text-sm text-muted">
          契約が「締結済」になると、売価（税抜）・契約月・エリア（物件の住所）・工事種別が自動で入ります。外注費は発注書（足場→足場代、塗装→塗装工事、その他→その他外注）、材料代は見積の塗料の缶数×仕入値から入ります。
        </p>
        <div className="mt-3 grid grid-cols-3 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs text-muted">手数料（売価の%）</span>
            <ManInput value={book.rules.feeRate} onChange={(v) => upd((b) => void (b.rules.feeRate = v))} ariaLabel="手数料率" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted">固定ロイ（万円/件）</span>
            <ManInput value={book.rules.fixRoy} onChange={(v) => upd((b) => void (b.rules.fixRoy = v))} ariaLabel="固定ロイヤリティ" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted">変動ロイ（税抜売上の%）</span>
            <ManInput value={book.rules.varRoyRate} onChange={(v) => upd((b) => void (b.rules.varRoyRate = v))} ariaLabel="変動ロイヤリティ率" />
          </label>
        </div>
        <p className="mt-2 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
          ロイヤリティがかかるのは、塗装・屋根・外壁・カバー工法・葺き替え・防水・付帯などの外装工事だけです。外構工事・給湯器（エコキュート）・電気工事・ユニットバスなどの水回り・内装の工事には入れません（案件の「工事種別」で判定）。
        </p>
        <div className="mt-3">
          <Toggle checked={book.rules.provisionalFromEstimate} onChange={(v) => upd((b) => void (b.rules.provisionalFromEstimate = v))} label="発注書がまだ無い案件は、見積の原価で仮計上する" />
        </div>
        <Button
          size="sm"
          className="mt-3"
          onClick={() => {
            const r = syncMqFromContracts();
            alert(`契約から反映しました（追加 ${r.added}件・更新 ${r.updated}件・除外 ${r.removed}件）`);
          }}
        >
          今すぐ契約から反映する
        </Button>
      </Section>

      <Section
        title="前期・前々期の実績（万円）"
        action={
          <Button size="sm" onClick={() => (recalcPrev(book.fy) ? alert("前期の案件と固定費から計算しました") : alert("前期のデータがこのシステムにありません。手で入力してください"))}>
            前期の案件から計算
          </Button>
        }
        className="lg:col-span-2"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 text-left font-medium" />
                {P.map((p) => (
                  <th key={p.k} className="px-1 py-1 text-right font-medium">
                    {p.l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(["prev", "prev2"] as const).map((key) => (
                <tr key={key}>
                  <td className="py-1 pr-2 text-xs whitespace-nowrap">{key === "prev" ? `前期（${book.fy - 1}年11月期）` : `前々期（${book.fy - 2}年11月期）`}</td>
                  {P.map((p) => (
                    <td key={p.k} className="px-0.5 py-1">
                      <ManInput value={book[key][p.k]} onChange={(v) => upd((b) => void (b[key][p.k] = v))} ariaLabel={`${key} ${p.l}`} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">前期の利益G：{fmt1(book.prev.g)}万 ・ 前期の粗利率：{book.prev.pq ? ((book.prev.mq / book.prev.pq) * 100).toFixed(1) : "—"}%</p>
      </Section>

      <Section title="出力・バックアップ" className="lg:col-span-2">
        <div className="flex flex-wrap gap-2">
          <Button onClick={onExcel}>Excelに出力</Button>
          <Button onClick={() => window.print()}>印刷・PDF保存</Button>
          <Button
            onClick={() => {
              const blob = new Blob([JSON.stringify(exportMq(), null, 2)], { type: "application/json" });
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = `経営管理_バックアップ_${todayIso()}.json`;
              document.body.appendChild(a);
  a.click();
  a.remove();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            }}
          >
            バックアップを保存
          </Button>
          <Button onClick={() => file.current?.click()}>バックアップから戻す</Button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              try {
                if (!f) return;
                const r = importMq(JSON.parse(await f.text()));
                alert(`読み込みました（案件 ${r.projects}件・${r.books}期分）`);
              } catch (err) {
                alert(err instanceof Error ? err.message : "読み込めませんでした");
              } finally {
                e.target.value = "";
              }
            }}
          />
        </div>
        <p className="mt-2 text-xs text-muted">データはクラウドに自動で保存されます（社長・管理者のみ閲覧できます）。バックアップは念のための控えです。</p>
      </Section>
    </div>
  );
}
