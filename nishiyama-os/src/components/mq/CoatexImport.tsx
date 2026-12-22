"use client";
/**
 * COATEX から写す：COATEX にログインした状態で開いた /api/data の中身を貼り付け（またはファイル）、
 * 中身を確認してから取り込む。COATEX 側には何もしない。
 */
import { useMemo, useRef, useState } from "react";
import { Button, Field, Input, Modal, Select, Textarea, cx } from "@/components/ui";
import { useAppState } from "@/lib/store/state";
import { applyCoatexImport, bookOf } from "@/lib/store/actions-mq";
import { guessCoatexFy, planCoatexImport, readCoatex, sameCustomer, type CoatexData } from "@/lib/domain/mq-coatex";
import { computeData, fmt1, fyLabel, fyOf, monthIndexOf, MS, totalF, totalV } from "@/lib/domain/mq";
import { nowIso, todayIso } from "@/lib/util/id";

const PARTS: { k: "mf" | "ab" | "targets" | "bs" | "prev" | "prev2" | "promo" | "favorites"; l: string }[] = [
  { k: "mf", l: "月ごとの固定費（F1〜F5）" },
  { k: "ab", l: "年間の固定費予算" },
  { k: "targets", l: "目標" },
  { k: "bs", l: "B/S（貸借対照表）" },
  { k: "prev", l: "前期の実績" },
  { k: "prev2", l: "前々期の実績" },
  { k: "promo", l: "販促計画" },
  { k: "favorites", l: "シェア率のお気に入り市町村" },
];

export function CoatexImport({ onClose, onDone }: { onClose: () => void; onDone: (fy: number, n: number) => void }) {
  const s = useAppState()!;
  const today = todayIso();
  const curFy = fyOf(today);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [fy, setFy] = useState<number | null>(null);
  const [excluded, setExcluded] = useState<Set<string> | null>(null);
  const [parts, setParts] = useState<Record<string, boolean>>(Object.fromEntries(PARTS.map((p) => [p.k, true])));
  const [removeOther, setRemoveOther] = useState(false);
  const [url, setUrl] = useState(() => {
    try {
      return localStorage.getItem("nos-coatex-url") ?? "";
    } catch {
      return "";
    }
  });
  const [cid, setCid] = useState("");
  const [cpw, setCpw] = useState("");
  const [busy, setBusy] = useState(false);
  const [fetchErr, setFetchErr] = useState<string | null>(null);
  const fetchCoatex = async () => {
    setBusy(true);
    setFetchErr(null);
    try {
      const r = await fetch("/api/coatex", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, id: cid, pw: cpw }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `読み込めませんでした（${r.status}）`);
      try {
        localStorage.setItem("nos-coatex-url", url.trim());
      } catch {}
      setCpw("");
      setText(JSON.stringify(j.data));
      setExcluded(null);
      setFy(null);
    } catch (e) {
      setFetchErr(e instanceof Error ? e.message : "読み込めませんでした");
    } finally {
      setBusy(false);
    }
  };

  const parsed = useMemo((): { data?: CoatexData; error?: string } => {
    if (!text.trim()) return {};
    try {
      return { data: readCoatex(JSON.parse(text)) };
    } catch (e) {
      return { error: e instanceof SyntaxError ? "貼り付けた内容がデータ（JSON）として読めません。/api/data のページの文字を全部選んでコピーしてください。" : e instanceof Error ? e.message : "読めませんでした" };
    }
  }, [text]);
  const data = parsed.data;
  const targetFy = fy ?? (data ? guessCoatexFy(data, curFy, monthIndexOf(today)) : curFy);
  const book = bookOf(s, targetFy);
  const plan = useMemo(() => (data ? planCoatexImport(data, targetFy, book.targets, nowIso()) : null), [data, targetFy, book.targets]);

  // システム連動（契約から自動）の案件と同じお客様らしいものは、最初から外しておく
  const linked = s.mqProjects.filter((p) => p.contractId && (p.fy === targetFy || p.fy === targetFy + 1));
  const dupOf = (name: string) => linked.find((l) => sameCustomer(l.name, name));
  const ex = excluded ?? new Set(plan?.projects.filter((p) => dupOf(p.name)).map((p) => p.id) ?? []);
  const chosen = plan?.projects.filter((p) => !ex.has(p.id)) ?? [];
  const otherManual = s.mqProjects.filter((p) => p.fy === targetFy && !p.contractId && !p.id.startsWith(`coatex-${targetFy}-`));

  const own = useMemo(() => (plan ? computeData(chosen.filter((p) => p.fy === targetFy), parts.mf ? plan.book.mf : book.mf) : null), [plan, chosen, targetFy, parts.mf, book.mf]);
  const after = useMemo(() => {
    if (!plan) return null;
    const keep = s.mqProjects.filter((p) => p.fy === targetFy && !p.id.startsWith(`coatex-${targetFy}-`) && !(removeOther && !p.contractId));
    const mine = chosen.filter((p) => p.fy === targetFy);
    return computeData([...keep, ...mine], parts.mf ? plan.book.mf : book.mf);
  }, [plan, s.mqProjects, targetFy, removeOther, chosen, parts.mf, book.mf]);

  const toggle = (id: string) => {
    const n = new Set(ex);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setExcluded(n);
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="旧COATEXから写す"
      footer={
        <>
          <Button onClick={onClose}>やめる</Button>
          <Button
            variant="primary"
            disabled={!plan}
            onClick={() => {
              if (!plan) return;
              const n = applyCoatexImport(plan, { projectIds: new Set(chosen.map((p) => p.id)), parts, removeOtherManual: removeOther });
              onDone(targetFy, n);
            }}
          >
            {plan ? `${fyLabel(targetFy)}に取り込む（案件${chosen.length}件）` : "取り込む"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        {!plan && (
          <div className="space-y-3 rounded-2xl border border-accent/30 bg-accent/5 p-4">
            <div className="font-semibold">旧COATEXのログイン情報で読み込む</div>
            <Field label="旧COATEXのアドレス">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="例 https://〇〇〇.vercel.app" inputMode="url" autoCapitalize="none" autoCorrect="off" aria-label="旧COATEXのアドレス" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="旧COATEXのID">
                <Input value={cid} onChange={(e) => setCid(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="off" aria-label="旧COATEXのID" />
              </Field>
              <Field label="旧COATEXのパスワード">
                <Input type="password" value={cpw} onChange={(e) => setCpw(e.target.value)} autoComplete="off" aria-label="旧COATEXのパスワード" />
              </Field>
            </div>
            <Button variant="primary" className="w-full" disabled={busy || !url.trim() || !cid || !cpw} onClick={fetchCoatex}>
              {busy ? "旧COATEXから読んでいます…" : "旧COATEXから読み込む"}
            </Button>
            {fetchErr && <div className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-danger">{fetchErr}</div>}
            <p className="text-xs text-muted">旧COATEXには何も書き込みません（読むだけ）。パスワードは保存しません。アドレスはこの端末に覚えておきます。</p>
          </div>
        )}
        <details className="rounded-2xl border border-line px-4 py-2" open={!!text && !plan}>
          <summary className="cursor-pointer py-1 text-sm text-muted">うまくいかないとき：旧COATEXのデータを貼り付けて読む</summary>
          <div className="space-y-3 pt-2">
        <ol className="list-decimal space-y-1 rounded-2xl bg-surface-2 py-3 pr-3 pl-8 text-[13px]">
          <li>いつものように旧COATEXを開いて、ログインします。</li>
          <li>
            アドレスの最後を <code className="rounded bg-surface px-1">/api/data</code> に変えて開きます（例：<span className="text-muted">https://（旧COATEXのアドレス）/api/data</span>）。
          </li>
          <li>文字がたくさん出るので、全部選んで（⌘A / Ctrl+A）コピーし、下に貼り付けます。</li>
        </ol>
        <Textarea value={text} onChange={(e) => (setText(e.target.value), setExcluded(null), setFy(null))} rows={5} placeholder="ここに貼り付け" className="font-mono text-xs" aria-label="旧COATEXのデータ" />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
            ファイルから読む（.json）
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json,.txt"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) {
                setText(await f.text());
                setExcluded(null);
                setFy(null);
              }
              e.target.value = "";
            }}
          />
        </div>
          </div>
        </details>
        {parsed.error && <div className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-danger">{parsed.error}</div>}

        {plan && after && own && (
          <>
            <div className="rounded-xl bg-ok/10 px-3 py-2 text-ok">✓ 旧COATEXのデータを読みました。中身を確かめて、下の「取り込む」を押してください。</div>
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-accent/30 bg-accent/5 p-3">
              <span>旧COATEXの「今期」を</span>
              <Select value={targetFy} onChange={(e) => (setFy(Number(e.target.value)), setExcluded(null))} className="h-10 w-auto" aria-label="取り込む期">
                {[curFy - 2, curFy - 1, curFy, curFy + 1].map((y) => (
                  <option key={y} value={y}>
                    {fyLabel(y)}
                    {y === curFy ? "（今期）" : y === curFy - 1 ? "（前期）" : ""}
                  </option>
                ))}
              </Select>
              <span>として取り込む</span>
              {data?.ts && <span className="ml-auto text-xs text-muted">データの日時 {new Date(data.ts).toLocaleString("ja-JP")}</span>}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {[
                ["案件", `${own.totalQ}件`],
                ["PQ 売上", `${fmt1(own.totalPQ)}万`],
                ["MQ 粗利", `${fmt1(own.totalMQ)}万`],
                ["F 固定費", `${fmt1(own.totalF)}万`],
                ["G 利益", `${fmt1(own.totalG)}万`],
              ].map(([l, v]) => (
                <div key={l} className="rounded-xl bg-surface-2 px-3 py-2">
                  <div className="text-xs text-muted">{l}</div>
                  <div className="num font-bold">{v}</div>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted">
              ↑ 旧COATEXから写す分の数字です（旧COATEXの画面の今期の数字と同じになるはずです）。
              {after.totalQ !== own.totalQ && ` 取り込んだ後の${fyLabel(targetFy)}全体は、ほかの案件も含めて ${after.totalQ}件・PQ ${fmt1(after.totalPQ)}万・G ${fmt1(after.totalG)}万 になります。`}
              {plan.nextYear > 0 && ` 「来期施工」の${plan.nextYear}件は${fyLabel(targetFy + 1)}に入ります。`}
            </p>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <h4 className="font-semibold">案件（{plan.projects.length}件）</h4>
                <div className="flex gap-2 text-xs">
                  <button className="text-accent" onClick={() => setExcluded(new Set())}>
                    全部選ぶ
                  </button>
                  <button className="text-muted" onClick={() => setExcluded(new Set(plan.projects.map((p) => p.id)))}>
                    全部外す
                  </button>
                </div>
              </div>
              <div className="max-h-72 overflow-auto rounded-xl border border-line">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-surface-2 text-muted">
                    <tr>
                      <th className="w-8 px-2 py-1.5" />
                      <th className="px-2 py-1.5 text-left">月</th>
                      <th className="px-2 py-1.5 text-left">案件名</th>
                      <th className="px-2 py-1.5 text-left">状況</th>
                      <th className="px-2 py-1.5 text-right">P</th>
                      <th className="px-2 py-1.5 text-right">V</th>
                      <th className="px-2 py-1.5 text-right">M</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.projects.map((p) => {
                      const dup = dupOf(p.name);
                      const on = !ex.has(p.id);
                      return (
                        <tr key={p.id} className={cx("border-t border-line", !on && "opacity-45")}>
                          <td className="px-2 py-1.5 text-center">
                            <input type="checkbox" checked={on} onChange={() => toggle(p.id)} aria-label={`${p.name}を取り込む`} />
                          </td>
                          <td className="px-2 py-1.5 whitespace-nowrap">
                            {MS[p.month]}
                            {p.fy !== targetFy && <span className="ml-1 text-warn">来期</span>}
                          </td>
                          <td className="px-2 py-1.5">
                            {p.name}
                            {dup && <div className="text-[11px] text-warn">⚠ 契約から自動で入っている「{dup.name}」と同じお客様かもしれません（二重計上を防ぐため外しています）</div>}
                          </td>
                          <td className="px-2 py-1.5 whitespace-nowrap">{p.status}</td>
                          <td className="num px-2 py-1.5 text-right">{fmt1(p.p)}</td>
                          <td className="num px-2 py-1.5 text-right">{fmt1(totalV(p.v))}</td>
                          <td className="num px-2 py-1.5 text-right font-semibold">{fmt1(p.p - totalV(p.v))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4 className="mb-1 font-semibold">一緒に写すもの</h4>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {PARTS.map((pt) => {
                  const avail = pt.k === "favorites" ? !!plan.book.favorites?.length : plan.has[pt.k];
                  return (
                    <label key={pt.k} className={cx("flex items-center gap-2 rounded-lg px-2 py-1.5", avail ? "bg-surface-2" : "opacity-40")}>
                      <input type="checkbox" disabled={!avail} checked={avail && !!parts[pt.k]} onChange={(e) => setParts((x) => ({ ...x, [pt.k]: e.target.checked }))} />
                      {pt.l}
                      {pt.k === "mf" && avail && <span className="ml-auto text-xs text-muted">年 {fmt1(Object.values(plan.book.mf).reduce((a, f) => a + totalF(f), 0))}万</span>}
                      {!avail && <span className="ml-auto text-xs">データなし</span>}
                    </label>
                  );
                })}
              </div>
            </div>

            {otherManual.length > 0 && (
              <label className="flex items-start gap-2 rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-warn">
                <input type="checkbox" className="mt-1" checked={removeOther} onChange={(e) => setRemoveOther(e.target.checked)} />
                <span>
                  {fyLabel(targetFy)}にすでに手入力の案件が{otherManual.length}件あります。消してから旧COATEXの内容に置き換える
                  <span className="block text-xs opacity-80">（契約から自動で入った案件は消しません）</span>
                </span>
              </label>
            )}
            <p className="text-xs text-muted">もう一度取り込むと、前に取り込んだ旧COATEXの案件は新しい内容に置き換わります（二重にはなりません）。金額・原価・ロイヤリティは旧COATEXの値のまま写します。</p>
          </>
        )}
      </div>
    </Modal>
  );
}
