"use client";
/**
 * 声で日報
 * 現場で話した内容から「どの現場の、どの工程が終わったか」を読み取り、確認してから
 * 現場シートの完了日に入れる（工程表・案件進捗も自動で進む）。話した内容は現場シートの備考に残す。
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe, visibleCases } from "@/lib/store/selectors";
import { ensureSiteSheet, patchSiteSheet } from "@/lib/store/actions-orders";
import { patchCase } from "@/lib/store/actions";
import { readDaily, type DailyRead } from "@/lib/domain/daily";
import { VoiceInput } from "@/components/VoiceInput";
import { Badge, Button, Callout, Card, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { jpDate, todayIso } from "@/lib/util/id";
import { blankSiteSheet } from "@/lib/domain/site-sheet";

const DEFAULT_STEPS = blankSiteSheet("x", "x", "2000-01-01", "2000-01-01T00:00:00Z").steps;

export default function DailyPage() {
  const s = useAppState();
  const { me } = useMe();
  const today = todayIso();
  const [text, setText] = useState("");
  const [caseId, setCaseId] = useState("");
  const [date, setDate] = useState(today);
  const [read, setRead] = useState<DailyRead | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState("");

  const sites = useMemo(() => {
    if (!s) return [];
    return visibleCases(s)
      .filter((c) => s.contracts.some((x) => x.caseId === c.id && x.status === "締結済") && c.status !== "失注")
      .map((c) => {
        const cu = s.customers.find((x) => x.id === c.customerId);
        const full = (cu?.name ?? "").replace(/\s+/g, "");
        const sur = (cu?.name ?? "").split(/\s+/)[0];
        const sheet = s.siteSheets.find((x) => x.caseId === c.id);
        return { c, label: `${cu?.name ?? c.title}様邸`, names: [full, ...(sur && sur.length >= 1 ? [`${sur}様`, `${sur}さん`, `${sur}邸`] : [])].filter(Boolean), sheet, todays: sheet?.steps.filter((x) => x.planned === today && !x.done).length ?? 0 };
      })
      .sort((a, b) => b.todays - a.todays || (a.c.status === "完工" ? 1 : 0) - (b.c.status === "完工" ? 1 : 0));
  }, [s, today]);
  if (!s) return null;

  const current = sites.find((x) => x.c.id === (caseId || read?.caseId)) ?? sites[0];
  const doRead = () => {
    const opts = sites.map((x) => ({ id: x.c.id, names: x.names }));
    const target = sites.find((x) => x.c.id === (caseId || readDaily(text, opts, []).caseId)) ?? sites[0];
    const steps = target?.sheet?.steps ?? DEFAULT_STEPS;
    const r = readDaily(text, opts, steps);
    if (!caseId && target) setCaseId(target.c.id);
    setRead(r);
    setPick(new Set(r.doneSteps.map((x) => x.no)));
    setSaved("");
  };
  const save = () => {
    if (!current) return;
    const sheetId = current.sheet?.id ?? ensureSiteSheet(current.c.id);
    const names: string[] = [];
    patchSiteSheet(sheetId, (sh) => {
      for (const st of sh.steps) if (pick.has(st.no) && !st.done) (st.done = date), names.push(st.name);
      const head = `【日報 ${date.slice(5).replace("-", "/")} ${me?.name ?? ""}】`;
      sh.notes = `${head}${text.trim()}${sh.notes ? `\n${sh.notes}` : ""}`.slice(0, 4000);
      if (sh.steps.find((x) => /自社完了検査/.test(x.name))?.done && !sh.inspectionDate) sh.inspectionDate = sh.steps.find((x) => /自社完了検査/.test(x.name))!.done;
    });
    if (names.length && (current.c.status === "契約" || current.c.status === "商談中")) patchCase(current.c.id, { status: "施工中" }, "日報で工事が始まったため施工中に");
    setSaved(names.length ? `${current.label}：${names.join("・")} を ${jpDate(date)} 完了にしました` : `${current.label} の日報を保存しました`);
    setText("");
    setRead(null);
  };

  return (
    <div className="mb-24 max-w-3xl">
      <PageHeader title="声で日報" subtitle="現場で話すだけで、終わった工程を読み取って現場シート・工程表・案件進捗に反映します（保存の前に確認できます）。" />
      {saved && (
        <div className="mb-3">
          <Callout tone="ok">
            ✓ {saved}
            {current && (
              <Link href={`/cases/${current.c.id}/schedule`} className="ml-2 underline">
                工程表を見る
              </Link>
            )}
          </Callout>
        </div>
      )}
      <Card>
        <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
          <Field label="現場（話の中のお名前からも探します）">
            <Select value={caseId} onChange={(e) => setCaseId(e.target.value)}>
              <option value="">{read?.caseId ? `自動：${sites.find((x) => x.c.id === read.caseId)?.label}` : "話した内容から探す"}</option>
              {sites.map((x) => (
                <option key={x.c.id} value={x.c.id}>
                  {x.label}
                  {x.todays ? `（今日の予定${x.todays}件）` : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="日付">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <div className="mt-3">
          <VoiceInput label="話して記録" onText={(t) => setText((x) => (x ? `${x}。${t}` : t))} />
        </div>
        <Field label="日報（話した内容。手で直せます）" className="mt-3">
          <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="例：森様邸、外壁の中塗りが終わりました。明日は上塗りの予定です。" />
        </Field>
        <Button variant="primary" className="mt-3" disabled={!text.trim() || !sites.length} onClick={doRead}>
          読み取る
        </Button>
        {!sites.length && <p className="mt-2 text-sm text-muted">契約済みの現場がありません。</p>}
      </Card>

      {read && current && (
        <Card title={`${current.label} の日報`} className="mt-4">
          {!current.sheet && <p className="mb-2 text-sm text-muted">この現場の現場シートはまだありません。保存すると作ります。</p>}
          {read.doneSteps.length ? (
            <>
              <div className="mb-1 text-sm font-semibold">終わった工程（チェックしたものを {jpDate(date)} 完了にします）</div>
              <ul className="space-y-1">
                {read.doneSteps.map((d) => (
                  <li key={d.no}>
                    <label className="flex items-start gap-2 rounded-xl bg-ok/10 px-3 py-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-5 w-5"
                        checked={pick.has(d.no)}
                        onChange={(e) => {
                          const n = new Set(pick);
                          if (e.target.checked) n.add(d.no);
                          else n.delete(d.no);
                          setPick(n);
                        }}
                      />
                      <span>
                        <b>{d.name}</b>
                        <span className="block text-xs text-muted">「{d.sentence}」</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted">終わった工程は読み取れませんでした（「外壁の中塗りが終わりました」のように話すと読み取れます）。日報としては保存できます。</p>
          )}
          {read.plans.length > 0 && (
            <div className="mt-3 text-sm">
              <Badge tone="info">予定</Badge> {read.plans.join(" ／ ")}
            </div>
          )}
          <div className="mt-4 flex gap-2">
            <Button variant="primary" onClick={save}>
              確認して保存
            </Button>
            <Button variant="ghost" onClick={() => setRead(null)}>
              やめる
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
