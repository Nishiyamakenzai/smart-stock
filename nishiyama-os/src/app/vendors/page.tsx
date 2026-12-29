"use client";
import { readDocumentFile } from "@/lib/client/read-document";
/**
 * 協力業者と単価表
 * - 業者ごとに「発注書の1行の作り方（品名・拾う見積行・単位・単価・数量合計／1式）」を持つ
 * - 過去の発注書PDFを読み込むと、品名・単価・注意事項・支払条件から単価表をつくる
 */
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { VendorSeed } from "@/components/orders/VendorSeed";
import { addSubcontractor, importSubcontractors, moveSubcontractor, patchSubcontractor, type VendorFileEntry } from "@/lib/store/actions-orders";
import { DEFAULT_ORDER_NOTES, MATCH_RULES, guessRule, painterTemplate, scaffoldTemplate } from "@/lib/domain/suborder";
import type { ImportedDoc } from "@/lib/domain/doc-import";
import { TRADES, type MatchRule, type Subcontractor, type Trade } from "@/lib/domain/types";
import { Badge, Button, Callout, Card, Empty, Field, Input, NumberInput, PageHeader, Select, Textarea, Toggle, cx } from "@/components/ui";
import { yen } from "@/lib/domain/estimate-calc";
import { uid } from "@/lib/util/id";

export default function VendorsPage() {
  const s = useAppState()!;
  const { can } = useMe();
  const list = [...s.subcontractors].sort((a, b) => a.sortOrder - b.sortOrder);
  const [sel, setSel] = useState<string | null>(list[0]?.id ?? null);
  const v = list.find((x) => x.id === sel);
  if (!can("order.view")) return <Empty title="協力業者を見る権限がありません">施工管理・店長・管理者が使えます。</Empty>;

  const add = (kind: "painter" | "scaffold" | "blank", from?: Subcontractor) => {
    const name = prompt(from ? `「${from.name}」の単価表をコピーして、新しい業者をつくります。業者名を入力してください` : "業者名を入力してください");
    if (!name) return;
    // 塗装業者は、登録済みの塗装業者の単価表をひな形にする（あとで単価だけ直せばよい）
    const base = from ?? (kind === "painter" ? list.find((x) => x.active && x.trades.includes("塗装") && x.priceList.some((p) => p.unitPrice > 0)) : undefined);
    const id = addSubcontractor({
      name,
      trades: base ? [...base.trades] : kind === "painter" ? ["塗装", "シーリング", "防水"] : kind === "scaffold" ? ["足場"] : [],
      paymentTerms: base?.paymentTerms ?? "月末締め　翌月末払い",
      rate: base?.rate ?? 0,
      priceList: base ? base.priceList.map((p) => ({ ...p, id: uid("vp"), keywords: [...p.keywords] })) : kind === "painter" ? painterTemplate(uid) : kind === "scaffold" ? scaffoldTemplate(uid) : [],
      standardNotes: base ? [...base.standardNotes] : kind === "scaffold" ? [] : [...DEFAULT_ORDER_NOTES],
      active: true,
    });
    setSel(id);
    if (base && !from) alert(`「${base.name}」の単価表をひな形にしました。単価が違うところだけ直してください。`);
  };

  const exportFile = () => {
    const data = { kind: "nishiyama-os/vendors", version: 1, exportedAt: new Date().toISOString(), vendors: list.map(({ id: _id, ...v }) => v) };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = `協力業者_単価表_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const importFile = async (f: File) => {
    try {
      const j = JSON.parse(await f.text()) as { kind?: string; vendors?: VendorFileEntry[] };
      if (j.kind !== "nishiyama-os/vendors" || !Array.isArray(j.vendors)) throw new Error("協力業者のファイルではありません");
      const names = j.vendors.map((v) => v.name).join("、");
      if (!confirm(`${j.vendors.length}社（${names}）を登録します。同じ名前の業者は単価表・注意事項・支払条件を置き換えます。よろしいですか？`)) return;
      const r = importSubcontractors(j.vendors);
      alert(`登録しました（新規 ${r.added}社・更新 ${r.updated}社）`);
    } catch (e) {
      alert(`読み込めませんでした：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <PageHeader title="協力業者・単価表" subtitle="業者ごとの単価表に沿って、見積から外注発注書を自動でつくります" />
      <VendorSeed manual />
      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <Card title={`業者（${list.length}）`} pad={false}>
          <ul className="divide-y divide-line">
            {list.map((x, i) => (
              <li key={x.id} className={cx("flex items-center gap-2 px-4 py-3", sel === x.id && "bg-surface-2")}>
                <button className="min-w-0 flex-1 text-left" onClick={() => setSel(x.id)}>
                  <div className={cx("truncate font-semibold", !x.active && "text-muted line-through")}>{x.name}</div>
                  <div className="text-xs text-muted">{x.trades.join("・") || "工種未設定"}</div>
                </button>
                <div className="flex flex-col">
                  <button className="text-xs text-muted disabled:opacity-30" disabled={i === 0} onClick={() => moveSubcontractor(x.id, -1)} aria-label="上へ">
                    ▲
                  </button>
                  <button className="text-xs text-muted disabled:opacity-30" disabled={i === list.length - 1} onClick={() => moveSubcontractor(x.id, 1)} aria-label="下へ">
                    ▼
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="space-y-2 p-4">
            <Button className="w-full" variant="primary" onClick={() => add("painter")}>
              ＋ 塗装業者を追加
            </Button>
            <Button className="w-full" onClick={() => add("scaffold")}>
              ＋ 足場業者を追加
            </Button>
            <Button className="w-full" variant="ghost" onClick={() => add("blank")}>
              ＋ その他の業者
            </Button>
            <p className="text-xs text-muted">並び順が上の業者が、その工種の標準の発注先になります。発注書をつくる画面で、業者は毎回選び直せます。</p>
            <div className="flex gap-2 border-t border-line pt-3">
              <label className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center rounded-xl border border-line px-2 text-xs hover:bg-surface-2">
                ファイルから登録
                <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => {
                    const input = e.target;
                    const f = input.files?.[0];
                    // 同じファイルをもう一度選べるように、読み終わってから空にする
                    if (f) void importFile(f).finally(() => (input.value = ""));
                  }}
                />
              </label>
              <Button size="sm" variant="ghost" className="flex-1 text-xs" disabled={!list.length} onClick={exportFile}>
                ファイルに保存
              </Button>
            </div>
          </div>
        </Card>
        {v ? <VendorEditor key={v.id} v={v} onCopy={() => add("blank", v)} /> : <Empty title="業者を追加してください">過去の発注書PDFを読み込むと、単価表が自動でできます。</Empty>}
      </div>
    </div>
  );
}

function VendorEditor({ v, onCopy }: { v: Subcontractor; onCopy: () => void }) {
  const set = (fn: (x: Subcontractor) => void, audit?: string) => patchSubcontractor(v.id, fn, audit);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);

  const learn = async (f: File) => {
    setBusy(true);
    setMsg(null);
    try {
      const j = await readDocumentFile(f);
      const d = j.doc;
      if (!d.lines.length) throw new Error("発注書の明細が読み取れませんでした");
      if (!confirm(`${d.vendorName || "この業者"}の発注書から、単価表${d.lines.length}行・注意事項${d.notes.length}件を読み込みます。今の単価表は置き換わります。よろしいですか？`)) return;
      set((x) => {
        x.priceList = d.lines.map((l) => ({
          id: uid("vp"),
          name: l.name.replace(/※.*$/, "").trim(),
          rule: guessRule(l.name),
          keywords: [],
          unit: l.unit || "式",
          unitPrice: l.unitPrice ?? 0,
          mode: l.unit === "式" ? "lump" : "sum",
        }));
        // 現場ごとの注意書き（屋根は高圧洗浄のみ など）は毎回自動で付けるので、標準からは外す
        if (d.notes.length) x.standardNotes = d.notes.filter((n) => !/^屋根は高圧洗浄のみ/.test(n));
        if (d.paymentTerms) x.paymentTerms = d.paymentTerms;
        if (d.vendorName && /^(新しい業者|業者)$/.test(x.name)) x.name = d.vendorName;
      }, "発注書PDFから単価表を読み込み");
      setMsg({ tone: "ok", text: `単価表を${d.lines.length}行読み込みました。「拾う見積の行」が合っているか確認してください。` });
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card title="基本情報" action={<div className="flex items-center gap-3"><Button size="sm" variant="ghost" onClick={onCopy}>この業者をコピーして新規</Button><Toggle checked={v.active} onChange={(x) => set((y) => void (y.active = x), x ? "業者を有効化" : "業者を無効化")} label={v.active ? "使用中" : "使用停止"} /></div>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="業者名（発注書の宛名）">
            <Input value={v.name} onChange={(e) => set((x) => void (x.name = e.target.value))} />
          </Field>
          <Field label="支払条件">
            <Input value={v.paymentTerms} onChange={(e) => set((x) => void (x.paymentTerms = e.target.value))} />
          </Field>
          <Field label="担当者">
            <Input value={v.person ?? ""} onChange={(e) => set((x) => void (x.person = e.target.value))} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="電話">
              <Input value={v.phone ?? ""} onChange={(e) => set((x) => void (x.phone = e.target.value))} />
            </Field>
            <Field label="FAX">
              <Input value={v.fax ?? ""} onChange={(e) => set((x) => void (x.fax = e.target.value))} />
            </Field>
          </div>
        </div>
        <div className="mt-3">
          <div className="mb-1 text-sm font-semibold">担当する工種</div>
          <div className="flex flex-wrap gap-2">
            {TRADES.map((t) => {
              const on = v.trades.includes(t);
              return (
                <button key={t} onClick={() => set((x) => void (x.trades = on ? x.trades.filter((y) => y !== t) : [...x.trades, t as Trade]))} className={cx("h-10 rounded-xl border px-3 text-sm", on ? "border-accent bg-accent text-accent-fg" : "border-line")}>
                  {t}
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      <Card
        title="単価表（発注書の行の作り方）"
        action={
          <label className={cx("inline-flex h-9 cursor-pointer items-center rounded-xl border border-line px-3 text-sm hover:bg-surface-2", busy && "opacity-50")}>
            {busy ? "読み取り中…" : "過去の発注書PDFから読み込む"}
            <input type="file" accept="application/pdf" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && learn(e.target.files[0])} />
          </label>
        }
      >
        {msg && (
          <div className="mb-3">
            <Callout tone={msg.tone}>{msg.text}</Callout>
          </div>
        )}
        <p className="mb-3 text-xs text-muted">上から順に、見積の行を拾います。「数量合計」は拾った行の数量を足します（例：外壁と屋根の高圧洗浄 → 合計㎡）。「1式」は金額固定です。「毎回載せる」は見積に関係なく毎回入ります。</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="text-left font-normal">発注書の品名・工事内容</th>
                <th className="w-56 text-left font-normal">拾う見積の行</th>
                <th className="w-20 font-normal">単位</th>
                <th className="w-28 text-right font-normal">単価</th>
                <th className="w-28 font-normal">数量</th>
                <th className="w-16" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {v.priceList.map((p, i) => (
                <tr key={p.id}>
                  <td className="py-1.5 pr-1">
                    <Input className="h-9 text-sm" value={p.name} onChange={(e) => set((x) => void (x.priceList[i].name = e.target.value))} />
                  </td>
                  <td className="pr-1">
                    <Select className="h-9 text-sm" value={p.rule} onChange={(e) => set((x) => void (x.priceList[i].rule = e.target.value as MatchRule))}>
                      {(Object.keys(MATCH_RULES) as MatchRule[]).map((r) => (
                        <option key={r} value={r}>
                          {MATCH_RULES[r].label}
                        </option>
                      ))}
                    </Select>
                    {(p.rule === "wall-paint" || p.rule === "roof-paint") && (
                      <Select className="mt-1 h-9 text-sm" value={String(p.coats ?? "")} onChange={(e) => set((x) => void (x.priceList[i].coats = e.target.value ? (Number(e.target.value) as 2 | 3 | 4) : undefined))}>
                        <option value="">何回塗りでも</option>
                        <option value="2">2回塗りのとき</option>
                        <option value="3">3回塗り（標準）のとき</option>
                        <option value="4">4回塗りのとき</option>
                      </Select>
                    )}
                    {p.rule === "keywords" && <Input className="mt-1 h-9 text-sm" placeholder="拾う言葉（、区切り）例：雨戸、戸袋" value={p.keywords.join("、")} onChange={(e) => set((x) => void (x.priceList[i].keywords = e.target.value.split(/[、,]/).map((k) => k.trim())))} />}
                  </td>
                  <td className="pr-1">
                    <Input className="h-9 text-center text-sm" value={p.unit} onChange={(e) => set((x) => void (x.priceList[i].unit = e.target.value))} />
                  </td>
                  <td className="pr-1">
                    <NumberInput className="h-9 text-right text-sm" value={p.unitPrice} onChange={(n) => set((x) => void (x.priceList[i].unitPrice = n ?? 0))} />
                    {p.rule === "wall-prep" && <div className="text-[11px] text-muted">発注書は全社の単価（見積の原価の設定）を使います</div>}
                    {p.rule === "keywords" && p.keywords.some((k) => /雨戸|戸袋/.test(k)) && <div className="text-[11px] text-muted">発注書は全社の1枚単価を使います</div>}
                  </td>
                  <td className="pr-1">
                    <Select className="h-9 text-sm" value={p.mode} disabled={p.rule === "always"} onChange={(e) => set((x) => void (x.priceList[i].mode = e.target.value as "sum" | "lump"))}>
                      <option value="sum">数量合計</option>
                      <option value="lump">1式（固定）</option>
                    </Select>
                  </td>
                  <td className="text-center whitespace-nowrap">
                    <button className="px-1 text-muted disabled:opacity-30" disabled={i === 0} onClick={() => set((x) => void x.priceList.splice(i - 1, 2, x.priceList[i], x.priceList[i - 1]))} aria-label="上へ">
                      ▲
                    </button>
                    <button className="px-1 text-muted hover:text-danger" onClick={() => set((x) => void x.priceList.splice(i, 1))} aria-label="削除">
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Button size="sm" className="mt-2" onClick={() => set((x) => void x.priceList.push({ id: uid("vp"), name: "", rule: "keywords", keywords: [], unit: "式", unitPrice: 0, mode: "lump" }))}>
          ＋ 行を追加
        </Button>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="単価表にない見積の行" hint="0%なら発注書に載せません。入れると「販売単価×掛け率」で仮に載せ、要確認にします。">
            <div className="flex items-center gap-2">
              <NumberInput className="w-24 text-right" value={Math.round(v.rate * 100)} onChange={(n) => set((x) => void (x.rate = Math.max(0, Math.min(100, n ?? 0)) / 100))} />
              <span className="text-sm">%（販売単価に対する掛け率）</span>
            </div>
          </Field>
          <div className="text-xs text-muted">
            例：単価表の合計 {v.priceList.filter((p) => p.mode === "lump").length ? `（1式の行 ¥${yen(v.priceList.filter((p) => p.mode === "lump").reduce((a, p) => a + p.unitPrice, 0))}）` : ""}
          </div>
        </div>
      </Card>

      <Card title="発注書の注意事項（毎回載せる文・1行に1つ）">
        <Textarea rows={8} value={v.standardNotes.join("\n")} onChange={(e) => set((x) => void (x.standardNotes = e.target.value.split("\n")))} />
        <p className="mt-2 text-xs text-muted">「屋根は高圧洗浄のみ（屋根面積〇㎡）。屋根塗装は含まない。」は、屋根の塗装がない現場で自動で付きます。</p>
        {v.trades.length === 0 && (
          <div className="mt-2">
            <Badge tone="warn">担当する工種を選んでください</Badge>
          </div>
        )}
      </Card>
    </div>
  );
}
