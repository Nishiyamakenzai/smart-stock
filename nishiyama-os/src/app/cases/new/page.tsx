"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { registerCase } from "@/lib/store/actions";
import { syncAndon } from "@/lib/store/actions-andon";
import { linkMqToCase } from "@/lib/store/actions-mq";
import { INQUIRY_SOURCES, type InquirySource } from "@/lib/domain/types";
import { todayIso } from "@/lib/util/id";
import { Button, Card, Field, Input, NumberInput, PageHeader, Select, Textarea, cx } from "@/components/ui";
import { DupModal, checkDuplicates } from "@/components/cases/DupCheck";
import type { DupHit } from "@/lib/domain/dup-check";

const WALLS = ["窯業系サイディング", "金属サイディング", "モルタル", "ALC", "RC（コンクリート）", "木部", "その他"];
const ROOFS = ["化粧スレート", "金属（ガルバリウム等）", "瓦棒（金属）", "セメント瓦", "日本瓦", "アスファルトシングル", "シート防水", "その他"];
const WORKS = ["外壁・屋根塗装", "外壁塗装", "屋根塗装", "屋根カバー工法", "外壁カバー工法", "防水工事", "雨樋・板金", "水回りリフォーム", "給湯器・エコキュート", "蓄電池・ソーラー", "その他"];

export default function NewCasePage() {
  const s = useAppState()!;
  const router = useRouter();
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [existing, setExisting] = useState("");
  const [find, setFind] = useState("");
  const [f, setF] = useState({
    name: "",
    kana: "",
    phone: "",
    email: "",
    address: "",
    work: WORKS[0],
    title: "",
    source: "" as InquirySource | "",
    inquiryDate: todayIso(),
    surveyDate: "",
    salesUserId: s.currentUserId,
    constructionUserId: "",
    memo: "",
    subcontract: false,
    builtYear: null as number | null,
    floors: 2 as number | null,
    wallMaterial: WALLS[0],
    roofMaterial: ROOFS[0],
  });
  const [more, setMore] = useState(false);
  /** 経営管理の工事から案件登録するとき（?mq=経営管理の案件ID） */
  const [mqId, setMqId] = useState("");
  const mq = s.mqProjects.find((p) => p.id === mqId);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("mq");
    const p = id && s.mqProjects.find((x) => x.id === id);
    if (!p) return;
    setMqId(p.id);
    const name = p.name
      .normalize("NFKC")
      .replace(/^(\S{1,4}[都道府県])?\S{1,6}?[市町村区郡]\s+/, "")
      .replace(/^【[^】]*】/, "")
      .replace(/(様邸|邸|様).*$/, "")
      .trim();
    setF((x) => ({ ...x, name, title: p.name, work: WORKS.includes(p.workType ?? "") ? p.workType! : x.work, inquiryDate: "" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const dup = useMemo(() => {
    if (mode !== "new") return [];
    const phone = f.phone.replace(/\D/g, "");
    const name = f.name.replace(/\s/g, "");
    if (!name && phone.length < 6) return [];
    return s.customers.filter((c) => (name.length >= 2 && c.name.replace(/\s/g, "") === name) || (phone.length >= 6 && c.phone?.replace(/\D/g, "") === phone)).slice(0, 3);
  }, [mode, f.name, f.phone, s.customers]);

  const hits = find.trim() ? s.customers.filter((c) => [c.name, c.kana, c.phone, c.address].some((v) => v?.includes(find.trim()))).slice(0, 8) : [];
  const exCust = s.customers.find((c) => c.id === existing);
  const who = mode === "new" ? f.name.trim() : exCust?.name;
  const autoTitle = who ? `${who} 様邸 ${f.work}工事`.replace("工事工事", "工事") : "";
  const ok = mode === "new" ? !!f.name.trim() : !!existing;

  const [dups, setDups] = useState<DupHit[] | null>(null);
  const [checking, setChecking] = useState(false);
  /** 登録前に、ANDON・COATEX・このシステムに同じ案件が無いか確かめる */
  const submit = async () => {
    if (mode === "new") {
      setChecking(true);
      const hits = (await checkDuplicates({ name: f.name, phone: f.phone, address: f.address }).catch(() => [])).filter((h) => !(h.kind === "coatex" && h.mqProjectId === mqId));
      setChecking(false);
      if (hits.length) return setDups(hits);
    }
    register({});
  };
  const register = (opt: { mqProjectId?: string }) => {
    setDups(null);
    const id = registerCase({
      mqProjectId: opt.mqProjectId ?? (mqId || undefined),
      customerId: mode === "existing" ? existing : undefined,
      customer: mode === "new" ? { name: f.name, kana: f.kana, phone: f.phone, email: f.email, address: f.address } : undefined,
      property: { builtYear: f.builtYear ?? undefined, floors: f.floors ?? undefined, wallMaterial: f.wallMaterial, roofMaterial: f.roofMaterial },
      title: f.title.trim() || autoTitle,
      source: f.source || undefined,
      inquiryDate: f.inquiryDate,
      surveyDate: f.surveyDate || undefined,
      salesUserId: f.salesUserId,
      constructionUserId: f.constructionUserId || undefined,
      memo: f.memo.trim() || undefined,
      subcontract: f.subcontract,
    });
    syncAndon();
    router.push(`/cases/${id}?new=1`);
  };

  return (
    <div className="mx-auto max-w-3xl pb-8">
      <PageHeader title="案件登録" subtitle="登録すると案件進捗（ANDON）にも「案件登録」が記録され、次は現地調査に進みます" back={{ href: "/cases", label: "案件一覧" }} />
      {mq && (
        <div className="mb-4 rounded-2xl border border-info/40 bg-info/5 p-3 text-sm">
          経営管理の「<b>{mq.name}</b>」（{mq.p.toLocaleString()}万円）の案件として登録します。あとで見積・契約を入れても、経営管理ではこの工事にまとまります（ダブりません）。
          <div className="mt-1 text-xs text-muted">問合せ日がわからなければ空欄のままにしてください（今月の案件数には数えません）。</div>
        </div>
      )}

      <Card className="mb-4" title="① お客様">
        <div className="mb-3 flex gap-1 rounded-xl bg-surface-2 p-1">
          {(["new", "existing"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={cx("h-10 flex-1 rounded-lg text-sm", mode === m ? "bg-surface font-semibold shadow-sm" : "text-muted")}>
              {m === "new" ? "新しいお客様" : "登録済みのお客様（2件目の工事など）"}
            </button>
          ))}
        </div>
        {mode === "new" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="お名前 *">
              <Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="山田 太郎" autoFocus />
            </Field>
            <Field label="ふりがな">
              <Input value={f.kana} onChange={(e) => set("kana", e.target.value)} placeholder="やまだ たろう" />
            </Field>
            <Field label="電話番号">
              <Input type="tel" inputMode="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="090-0000-0000" />
            </Field>
            <Field label="メール">
              <Input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} />
            </Field>
            <Field label="住所（工事場所）" className="sm:col-span-2">
              <Input value={f.address} onChange={(e) => set("address", e.target.value)} placeholder="山梨県富士吉田市…" />
            </Field>
            {dup.length > 0 && (
              <div className="rounded-xl bg-warn/10 p-3 text-sm text-warn sm:col-span-2">
                同じお客様がすでに登録されているかもしれません：
                {dup.map((c) => (
                  <button
                    key={c.id}
                    className="ml-2 underline"
                    onClick={() => {
                      setMode("existing");
                      setExisting(c.id);
                    }}
                  >
                    {c.name}様（{c.phone || c.address || "―"}）で登録する
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div>
            <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="名前・電話・住所で探す" />
            <div className="mt-2 space-y-1">
              {hits.map((c) => (
                <button key={c.id} onClick={() => setExisting(c.id)} className={cx("block w-full rounded-xl border px-3 py-2 text-left text-sm", existing === c.id ? "border-accent bg-accent/10" : "border-line")}>
                  <b>{c.name} 様</b> <span className="text-muted">{c.phone} {c.address}</span>
                </button>
              ))}
              {exCust && !hits.some((c) => c.id === existing) && (
                <div className="rounded-xl border border-accent bg-accent/10 px-3 py-2 text-sm">
                  <b>{exCust.name} 様</b> を選択中
                </div>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card className="mb-4" title="② 案件">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="工事の種類">
            <Select value={f.work} onChange={(e) => set("work", e.target.value)}>
              {WORKS.map((w) => (
                <option key={w}>{w}</option>
              ))}
            </Select>
          </Field>
          <Field label="反響（どこから問合せ）">
            <Select value={f.source} onChange={(e) => set("source", e.target.value as InquirySource)}>
              <option value="">―</option>
              {INQUIRY_SOURCES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Select>
          </Field>
          <Field label="案件名" hint={!f.title && autoTitle ? `空なら「${autoTitle}」` : undefined} className="sm:col-span-2">
            <Input value={f.title} onChange={(e) => set("title", e.target.value)} placeholder={autoTitle || "○○様邸 外壁・屋根塗装工事"} />
          </Field>
          <Field label="受付日">
            <Input type="date" value={f.inquiryDate} onChange={(e) => set("inquiryDate", e.target.value)} />
          </Field>
          <Field label="現地調査の予定日" hint="決まっていれば">
            <Input type="date" value={f.surveyDate} onChange={(e) => set("surveyDate", e.target.value)} />
          </Field>
          <Field label="営業担当">
            <Select value={f.salesUserId} onChange={(e) => set("salesUserId", e.target.value)}>
              {s.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="施工担当">
            <Select value={f.constructionUserId} onChange={(e) => set("constructionUserId", e.target.value)}>
              <option value="">あとで決める</option>
              {s.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="メモ（ご要望など）" className="sm:col-span-2">
            <Textarea rows={3} value={f.memo} onChange={(e) => set("memo", e.target.value)} placeholder="雨漏りが心配、色は明るめ希望 など" />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={f.subcontract} onChange={(e) => set("subcontract", e.target.checked)} /> 下請け案件（元請けから請けた工事）
          </label>
        </div>
      </Card>

      {mode === "new" && (
        <Card className="mb-4" title={<button onClick={() => setMore(!more)}>③ 建物の情報（わかれば） {more ? "▲" : "▼"}</button>}>
          {more ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="築年（西暦）">
                <NumberInput value={f.builtYear} onChange={(v) => set("builtYear", v)} placeholder="2005" />
              </Field>
              <Field label="階数">
                <NumberInput value={f.floors} onChange={(v) => set("floors", v)} />
              </Field>
              <Field label="外壁">
                <Select value={f.wallMaterial} onChange={(e) => set("wallMaterial", e.target.value)}>
                  {WALLS.map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </Select>
              </Field>
              <Field label="屋根">
                <Select value={f.roofMaterial} onChange={(e) => set("roofMaterial", e.target.value)}>
                  {ROOFS.map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : (
            <p className="text-sm text-muted">現地調査のときに入れても大丈夫です。</p>
          )}
        </Card>
      )}

      <div className="rounded-3xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0 truncate text-sm text-muted">{ok ? `${who}様の案件を登録します` : "お客様のお名前を入れてください"}</span>
          <Button variant="primary" size="lg" disabled={!ok || checking} onClick={() => void submit()}>
            登録する
          </Button>
        </div>
      </div>
      {dups && <DupModal name={f.name} hits={dups} onRegister={register} onClose={() => setDups(null)} onPicked={(cid) => mqId && linkMqToCase(mqId, cid)} />}
    </div>
  );
}
