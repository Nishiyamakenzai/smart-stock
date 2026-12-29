"use client";
/**
 * 外注発注（案件ごと）
 * 契約した見積プラン → 行を工種に振り分け → 工種ごとに業者を選ぶ → 業者の単価表で発注書（案）を自動作成
 * → 画面で直す → 承認 → 印刷・PDF保存 → 「発注した」
 */
import { PdfSaveButton } from "@/components/docs/PdfSave";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useCaseBundle, useMe } from "@/lib/store/selectors";
import { approveSubOrder, createSubOrders, deleteSubOrder, ensureSiteSheet, patchSubOrder, chooseEstimatePlan, orderSource, refreshSubOrder } from "@/lib/store/actions-orders";
import { PAINT_ORDER_TRADES, SPECIAL_WORK, refreshOrderLines, buildDrafts, classifyLine, initialAssignment, normalizeJa, subLineAmount, subOrderTotals, type Assignment } from "@/lib/domain/suborder";
import { lineAmount, yen } from "@/lib/domain/estimate-calc";
import { TRADES, type SubOrder, type Trade } from "@/lib/domain/types";
import { Badge, Button, Callout, Card, Empty, Field, Input, LinkButton, Modal, NumberInput, Select, Textarea, Toggle, cx } from "@/components/ui";
import { VendorSeed } from "@/components/orders/VendorSeed";
import { SubOrderDocument } from "@/components/orders/SubOrderDocument";
import { DocSkipBar, FilePick, ImportedFileView } from "@/components/docs/DocImport";
import { importSubOrderFile } from "@/lib/store/actions-docs";
import { jpDate, todayIso, uid } from "@/lib/util/id";
import { useSoraHandler, lineEditProposals } from "@/lib/sora/page-handlers";
import { areasFrom, parseLineEdit } from "@/lib/domain/line-voice";

const TONE = { 案: "neutral", 承認待ち: "warn", 承認済: "info", 発注済: "ok", 取消: "danger" } as const;

export default function OrdersPage() {
  const { id } = useParams<{ id: string }>();
  const s = useAppState()!;
  const b = useCaseBundle(id)!;
  const { can } = useMe();
  const [printIds, setPrintIds] = useState<string[] | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [fileOf, setFileOf] = useState<string | null>(null);

  const contract = s.contracts.filter((c) => c.caseId === id && c.status !== "取消").sort((a, z) => z.createdAt.localeCompare(a.createdAt))[0];
  const ests = s.estimates.filter((e) => e.caseId === id && e.status !== "失効").sort((a, z) => z.createdAt.localeCompare(a.createdAt));
  const isContractPlan = (e: { id: string }, p: { id: string }) => !!contract && contract.estimateId === e.id && contract.planId === p.id;
  const options = ests.flatMap((e) =>
    e.plans.map((p) => ({
      key: `${e.id}|${p.id}`,
      label: `${e.number} ${p.name}${isContractPlan(e, p) ? "（契約したプラン）" : !contract && e.chosenPlanId === p.id && e.plans.length > 1 ? "（進めるプラン）" : ""}`,
      est: e,
      plan: p,
    })),
  );
  const chosen = ests.find((e) => e.chosenPlanId && e.plans.some((p) => p.id === e.chosenPlanId));
  const defKey = contract ? `${contract.estimateId}|${contract.planId}` : chosen ? `${chosen.id}|${chosen.chosenPlanId}` : (options[0]?.key ?? "");
  const [srcKey, setSrcKeyRaw] = useState(defKey);
  const setSrcKey = (k: string) => {
    setSrcKeyRaw(k);
    // 契約前は、選んだプランを「進めるプラン」として覚えておく（現場シートもこのプランで作る）
    const [eid, pid] = k.split("|");
    if (!contract && eid && pid) chooseEstimatePlan(eid, pid);
  };
  const src = options.find((o) => o.key === srcKey) ?? options.find((o) => o.key === defKey);
  const orders = s.subOrders.filter((o) => o.caseId === id).sort((a, z) => z.createdAt.localeCompare(a.createdAt));
  // ソラ：つくった発注書（案・承認待ち）の数量・単価を声で直す
  useSoraHandler((text) => {
    const editable = orders.filter((o) => o.status === "案" || o.status === "承認待ち");
    if (!editable.length || !b) return null;
    const lines = editable.flatMap((o) => o.lines.map((l) => ({ key: `${o.id}|${l.id}`, name: l.name, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice, group: o.subcontractorName })));
    const areas = areasFrom(b.property.quantities, src?.plan.lines ?? []);
    return lineEditProposals(parseLineEdit(text, lines, areas), "発注書", (e) => {
      const [oid, lid] = e.key.split("|");
      patchSubOrder(
        oid,
        (x) => {
          const l = x.lines.find((y) => y.id === lid);
          if (!l) return;
          if (e.field === "qty") l.qty = e.to;
          else {
            l.unitPrice = e.to;
            l.needsCheck = false;
          }
          x.status = "案";
        },
        `ソラ：発注書の${e.name}を${e.to}に（${e.reason}）`,
      );
    });
  });

  if (!can("order.view")) return <Empty title="発注書を見る権限がありません">施工管理・店長・管理者が使えます。</Empty>;

  const fileOrder = fileOf ? orders.find((o) => o.id === fileOf) : undefined;
  if (fileOrder?.imported) return <ImportedFileView file={fileOrder.imported} title={`発注書 ${fileOrder.subcontractorName} No.${fileOrder.number}`} onBack={() => setFileOf(null)} />;

  if (printIds) {
    const list = orders.filter((o) => printIds.includes(o.id) && !o.imported);
    return (
      <div>
        <div className="no-print mb-4 flex flex-wrap items-center gap-2">
          <Button onClick={() => setPrintIds(null)}>← 戻る</Button>
          <Button variant="primary" onClick={() => window.print()}>
            印刷
          </Button>
<PdfSaveButton name="発注書" />
          <span className="text-sm text-muted">パソコンは「印刷」→「PDFに保存」、iPad・スマホは「📤 PDFを保存・共有」でPDFにできます（{list.length}枚）。スマホでは発注書を左右にスクロールして確認できます。</span>
        </div>
        <div className="print-area space-y-6">
          {list.map((o) => (
            <div key={o.id} className="overflow-x-auto print:overflow-visible">
              <SubOrderDocument order={o} company={s.company} taxRate={s.settings.taxRate} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <VendorSeed />
      {!options.length ? (
        <Empty icon="⚒" title="見積がありません">
          <div className="space-y-3">
            <div>発注書は、見積（自社で作った見積・取り込んだ見積のどちらでも）からつくります。</div>
            <div className="flex flex-wrap justify-center gap-2">
              <LinkButton href={`/import?caseId=${id}`} variant="primary">
                外部の見積書を取り込む
              </LinkButton>
              <LinkButton href={`/cases/${id}/estimates`}>見積をつくる</LinkButton>
            </div>
          </div>
        </Empty>
      ) : (
        src && <Builder key={src.key} caseId={id} est={src.est} plan={src.plan} contractId={contract && contract.estimateId === src.est.id && contract.planId === src.plan.id ? contract.id : undefined} options={options} srcKey={src.key} setSrcKey={setSrcKey} />
      )}

      <Card
        title={`発注書（${orders.length}）`}
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setImporting(true)}>
              📄 外部の発注書を取り込む
            </Button>
            <DocSkipBar caseId={id} kind="order" />
          {orders.length > 0 && (
            <>
              <Button size="sm" onClick={() => setPrintIds(orders.filter((o) => o.status !== "取消" && !o.imported).map((o) => o.id))}>
                まとめて印刷
              </Button>
              <LinkButton size="sm" href={`/cases/${id}/site`}>
                現場管理シートへ
              </LinkButton>
            </>
          )}
          </div>
        }
      >
        {b.case.docSkip?.order && (
          <div className="mb-3">
            <DocSkipBar caseId={id} kind="order" />
          </div>
        )}
        {!orders.length && <p className="text-sm text-muted">まだ発注書はありません。上の「発注書（案）をつくる」で業者ごとに自動でつくれます。</p>}
        <div className="space-y-3">
          {orders.map((o) => (
            <OrderCard key={o.id} o={o} editing={editId === o.id} onEdit={() => setEditId(editId === o.id ? null : o.id)} onPrint={() => (o.imported ? setFileOf(o.id) : setPrintIds([o.id]))} taxRate={s.settings.taxRate} canApprove={can("order.approve")} />
          ))}
        </div>
      </Card>
      {importing && <ImportOrderModal caseId={id} onClose={() => setImporting(false)} />}
      <p className="text-center text-xs text-muted">
        このシステムから業者へ自動で送ることはしません。承認後に印刷・PDFで業者へ渡し、「発注した」を押してください。お客様：{b.customer.name} 様
      </p>
    </div>
  );
}

function Builder({
  caseId,
  est,
  plan,
  contractId,
  options,
  srcKey,
  setSrcKey,
}: {
  caseId: string;
  est: import("@/lib/domain/types").Estimate;
  plan: import("@/lib/domain/types").EstimatePlan;
  contractId?: string;
  options: { key: string; label: string }[];
  srcKey: string;
  setSrcKey: (k: string) => void;
}) {
  const s = useAppState()!;
  const b = useCaseBundle(caseId)!;
  const subs = s.subcontractors.filter((v) => v.active).sort((a, z) => a.sortOrder - z.sortOrder);
  const [a, setA] = useState<Assignment>(() => initialAssignment(plan, subs));
  const [open, setOpen] = useState(false);
  const contract = contractId ? s.contracts.find((c) => c.id === contractId) : undefined;
  const caseContract = s.contracts.find((c) => c.caseId === caseId && c.status !== "取消");
  const [issueDate, setIssueDate] = useState(todayIso());
  const [start, setStart] = useState(contract?.startDate ?? "");
  const [end, setEnd] = useState(contract?.endDate ?? "");
  const roofOnlyOverhead = s.settings.costDefaults?.roofOnlyOverhead;
  const amadoPerSheet = s.settings.costDefaults?.amadoPerSheet;
  const wallPrepPerM2 = s.settings.costDefaults?.wallPrepPerM2;
  const raw = useMemo(() => buildDrafts(plan, { ...a, roofOnlyOverhead, amadoPerSheet, wallPrepPerM2 }, subs), [plan, a, subs, roofOnlyOverhead, amadoPerSheet, wallPrepPerM2]);
  // 下書きの段階で直した単価・数量（業者ID|行ID → 値）。業者を変えても同じ業者に戻れば残る
  // lump：「一式」にした行（金額は lumpPrice。未入力なら 数量×単価 の金額）
  type Ov = { qty?: number | null; unitPrice?: number | null; lump?: boolean; lumpPrice?: number | null };
  const [ov, setOv] = useState<Record<string, Ov>>({});
  const result = useMemo(
    () => ({
      ...raw,
      drafts: raw.drafts.map((d) => ({
        ...d,
        lines: d.lines.map((l) => {
          const o = ov[`${d.vendor.id}|${l.id}`];
          if (!o) return l;
          const next = { ...l };
          if (o.qty !== undefined) next.qty = o.qty;
          if (o.unitPrice !== undefined) next.unitPrice = o.unitPrice;
          if (o.unitPrice !== undefined && o.unitPrice !== null) next.needsCheck = false;
          if (o.lump) {
            const amt = subLineAmount(next);
            const price = o.lumpPrice !== undefined ? o.lumpPrice : amt;
            return { ...next, lumpFrom: { qty: next.qty, unit: next.unit, unitPrice: next.unitPrice }, qty: 1, unit: "式", unitPrice: price, needsCheck: price === null ? next.needsCheck : false };
          }
          return next;
        }),
      })),
    }),
    [raw, ov],
  );
  const setLine = (vid: string, lid: string, patch: Ov) =>
    setOv((cur) => {
      const k = `${vid}|${lid}`;
      const c = cur[k] ?? {};
      // 一式の行で単価を直したら、一式の金額として持つ
      const p = c.lump && patch.unitPrice !== undefined && patch.lump === undefined ? { lumpPrice: patch.unitPrice } : patch;
      return { ...cur, [k]: { ...c, ...p } };
    });
  // ソラ：つくる前の発注書（案）の数量・単価を声で直す（例：屋根の高圧洗浄の分を足して）
  const hasOrders = s.subOrders.some((o) => o.caseId === caseId && o.planId === plan.id && (o.status === "案" || o.status === "承認待ち"));
  useSoraHandler((text) => {
    const lines = result.drafts.flatMap((d) => d.lines.map((l) => ({ key: `${d.vendor.id}|${l.id}`, name: l.name, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice, group: d.vendor.name })));
    const areas = areasFrom(b.property.quantities, plan.lines);
    return lineEditProposals(parseLineEdit(text, lines, areas), "発注書の下書き", (e) => {
      const [vid, lid] = e.key.split("|");
      setLine(vid, lid, e.field === "qty" ? { qty: e.to } : { unitPrice: e.to });
    }, !hasOrders);
  });
  const missing = result.drafts.flatMap((d) => d.lines.filter((l) => l.unitPrice === null || l.qty === null).map((l) => `${d.vendor.name}：${l.name}`));
  const special = plan.lines.filter((l) => (l.unitPrice ?? 0) > 0 && ((SPECIAL_WORK.test(normalizeJa(l.name)) && !/下地/.test(normalizeJa(l.name))) || /シート防水|塩ビ/.test(normalizeJa(l.name)))).map((l) => normalizeJa(l.name));
  const trades = TRADES.filter((t) => plan.lines.some((l) => a.lineTrade[l.id] === t));
  const [done, setDone] = useState<string | null>(null);
  // 協力業者があとから届いた（クラウドの読み込みが後になった・単価表を登録した）ときも、未定の工種に既定の業者を入れる
  const subsKey = subs.map((v) => v.id).join(",");
  useEffect(() => {
    if (!subs.length) return;
    setA((cur) => {
      let changed = false;
      const tv = { ...cur.tradeVendor };
      for (const t of Object.keys(tv) as Trade[]) {
        if (tv[t] && subs.some((v) => v.id === tv[t])) continue;
        const v = subs.find((x) => x.trades.includes(t));
        if (v && tv[t] !== v.id) {
          tv[t] = v.id;
          changed = true;
        }
      }
      return changed ? { ...cur, tradeVendor: tv } : cur;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subsKey]);
  const paintVendors = [...subs.filter((v) => v.trades.includes("塗装")), ...subs.filter((v) => !v.trades.includes("塗装"))];
  /** 業者を選ぶ：その業者が受け持つ工種をまとめて切り替える（工種が決まっていない見積の行は、その業者の主な工種に振り分ける） */
  const pickVendor = (vid: string) => {
    const v = subs.find((x) => x.id === vid);
    if (!v) return;
    const main = (v.trades[0] ?? "塗装") as Trade;
    const lt = { ...a.lineTrade };
    if (!trades.length) for (const l of plan.lines) if (!lt[l.id] && !classifyLine(l).material && (lineAmount(l, s.settings.lineRounding) ?? 0) > 0) lt[l.id] = main;
    const used = new Set(plan.lines.map((l) => lt[l.id]).filter(Boolean) as Trade[]);
    const tv = { ...a.tradeVendor };
    for (const t of used) if (v.trades.includes(t) || used.size === 1) tv[t] = v.id;
    // 選んだ業者が受け持つ工種は「作らない」から外す（例：足場屋を選んだら足場の発注書をつくる）
    setA({ ...a, lineTrade: lt, tradeVendor: tv, noOrder: (a.noOrder ?? []).filter((t) => !v.trades.includes(t)) });
  };
  const currentVendor = trades.length && trades.every((t) => a.tradeVendor[t] === a.tradeVendor[trades[0]]) ? (a.tradeVendor[trades[0]] ?? "") : (a.tradeVendor["塗装"] ?? "");

  return (
    <Card title="発注書（案）を自動でつくる" action={contract ? <Badge tone={contract.status === "締結済" ? "ok" : "warn"}>契約 {contract.status}</Badge> : <Badge tone="warn">契約前</Badge>}>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="元にする見積" className="sm:col-span-2">
          <Select value={srcKey} onChange={(e) => setSrcKey(e.target.value)}>
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="発注日">
          <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="工期 開始">
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="終了">
            <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
      </div>
      {!caseContract && <Callout tone="warn">まだ契約していない見積です。通常は契約後に発注します。</Callout>}
      {caseContract && !contract && <Callout tone="warn">契約したプランとは別のプランを選んでいます。発注内容が契約と合っているか確認してください。</Callout>}

      <div className="mt-4">
        <div className="mb-2 text-sm font-semibold">工種ごとの発注先</div>
        {!subs.length && (
          <Callout tone="warn" title="協力業者が登録されていません">
            「協力業者」で業者と単価表を登録すると、自動で発注書がつくれます。過去の発注書PDFから単価表を読み込めます。{" "}
            <a href="/vendors" className="text-accent underline">
              協力業者を登録する →
            </a>
          </Callout>
        )}
        {subs.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 p-3">
            <span className="text-sm font-semibold">協力業者を選ぶ</span>
            <Select className="h-10 w-auto min-w-[14rem]" value={subs.some((v) => v.id === currentVendor) ? currentVendor : ""} onChange={(e) => pickVendor(e.target.value)} aria-label="協力業者を選ぶ">
              <option value="">選んでください（{subs.length}社）</option>
              {paintVendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.trades.length ? `（${v.trades.join("・")}）` : ""}
                </option>
              ))}
            </Select>
            <span className="text-xs text-muted">選ぶと、その業者の単価表の単価が自動で入ります。業者が受け持つ工種（塗装・シーリング・防水など）をまとめて切り替えます。</span>
          </div>
        )}
        {subs.length > 0 && !trades.length && (
          <Callout tone="warn">この見積には、外注に出す行（施工費）が見つかりませんでした。上で業者を選ぶと施工の行をその業者に振り分けます。うまくいかないときは下の「見積の行の振り分け」で工種を選んでください。</Callout>
        )}
        {trades.some((t) => !PAINT_ORDER_TRADES.includes(t)) && (
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <Toggle
              checked={trades.filter((t) => !PAINT_ORDER_TRADES.includes(t)).every((t) => a.noOrder?.includes(t))}
              onChange={(on) => setA({ ...a, noOrder: on ? trades.filter((t) => !PAINT_ORDER_TRADES.includes(t)) : [] })}
              label="塗装の発注書だけつくる（足場・板金などは作らない）"
            />
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {trades.map((t) => (
            <Field key={t} label={`${t}（${plan.lines.filter((l) => a.lineTrade[l.id] === t).length}行）`}>
              <Select
                value={a.noOrder?.includes(t) ? "-" : (a.tradeVendor[t] ?? "")}
                onChange={(e) => {
                  const v = e.target.value;
                  const no = (a.noOrder ?? []).filter((x) => x !== t);
                  setA({ ...a, noOrder: v === "-" ? [...no, t] : no, tradeVendor: v === "-" ? a.tradeVendor : { ...a.tradeVendor, [t]: v } });
                }}
              >
                <option value="-">発注書を作らない</option>
                <option value="">未定</option>
                {subs.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.trades.includes(t) ? "" : "（担当外）"}
                  </option>
                ))}
              </Select>
            </Field>
          ))}
        </div>
        {trades.includes("塗装") && (
          <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl bg-surface-2 p-3">
            {(["wall", "roof"] as const).map((k) => (
              <Field key={k} label={k === "wall" ? "外壁の塗り回数" : "屋根の塗り回数"} className="w-48">
                <Select
                  value={a.coats?.[k] ?? ""}
                  onChange={(e) => setA({ ...a, coats: { ...a.coats, [k]: e.target.value ? (Number(e.target.value) as 2 | 3 | 4) : undefined } })}
                >
                  <option value="">見積どおり（標準3回）</option>
                  <option value="2">2回塗り</option>
                  <option value="3">3回塗り</option>
                  <option value="4">4回塗り</option>
                </Select>
              </Field>
            ))}
            <span className="pb-2 text-xs text-muted">選んだ回数の単価（業者の単価表）に自動で入れ替わります。金額は発注書をつくった後にその場で直せます。</span>
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button className="text-sm text-accent underline" onClick={() => setOpen(!open)}>
            {open ? "見積の行の振り分けを閉じる" : "見積の行の振り分けを確認・変更する"}
          </button>
          <Button
            size="sm"
            onClick={() => {
              // 見積の今の行で振り分けをやり直す（選んだ業者・塗り回数・作らない工種はそのまま）
              const fresh = initialAssignment(plan, subs);
              setA((cur) => ({ ...fresh, tradeVendor: { ...fresh.tradeVendor, ...cur.tradeVendor }, noOrder: cur.noOrder ?? fresh.noOrder, coats: cur.coats }));
            }}
          >
            🔄 見積から取り込み直す
          </Button>
          <span className="text-xs text-muted">見積を直したあとに押すと、今の見積の行と今のきまり（雨戸・戸袋は1枚{(amadoPerSheet ?? 1000).toLocaleString()}円、外壁下地処理は1㎡{wallPrepPerM2 ?? 50}円など）で下の案を作り直します。</span>
        </div>
        {open && (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 text-left font-normal">見積の行</th>
                  <th className="text-right font-normal">数量</th>
                  <th className="text-right font-normal">見積金額</th>
                  <th className="w-44 text-left font-normal">工種</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {plan.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-1.5">
                      <div>{l.name}</div>
                      <div className="text-xs text-muted">{l.category}</div>
                    </td>
                    <td className="num text-right">
                      {l.qty ?? "—"}
                      {l.unit}
                    </td>
                    <td className="num text-right">¥{yen(lineAmount(l, s.settings.lineRounding))}</td>
                    <td className="pl-2">
                      <Select
                        className="h-9 text-sm"
                        value={a.lineTrade[l.id] ?? ""}
                        onChange={(e) => {
                          const t = (e.target.value || null) as Trade | null;
                          setA({ ...a, lineTrade: { ...a.lineTrade, [l.id]: t }, tradeVendor: t && a.tradeVendor[t] === undefined ? { ...a.tradeVendor, [t]: subs.find((v) => v.trades.includes(t))?.id ?? "" } : a.tradeVendor });
                        }}
                      >
                        <option value="">発注しない（自社・材料）</option>
                        {TRADES.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-4 space-y-3">
        {result.drafts.map((d) => {
          const t = subOrderTotals(d.lines, s.settings.taxRate);
          return (
            <div key={d.vendor.id} className="rounded-2xl border border-line p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="font-semibold">{d.vendor.name}</span>
                <span className="text-xs text-muted">{d.trades.join("・")}</span>
                <span className="num ml-auto font-semibold">税込 ¥{yen(t.total)}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="num w-full min-w-[520px] text-sm">
                  <tbody className="divide-y divide-line">
                    {d.lines.map((l) => (
                      <tr key={l.id} className={cx((l.needsCheck || l.unitPrice === null) && "bg-warn/10")}>
                        <td className="py-1 pr-2">
                          {l.name}
                          <div className={cx("text-[11px]", l.unitPrice === null ? "font-semibold text-danger" : "text-muted")}>
                            {l.lumpFrom ? `一式（元：${l.lumpFrom.qty ?? "—"}${l.lumpFrom.unit} × ${l.lumpFrom.unitPrice ?? "—"}円）` : l.basis}
                          </div>
                          <LumpToggle lump={!!l.lumpFrom} onClick={() => setLine(d.vendor.id, l.id, l.lumpFrom ? { lump: false, lumpPrice: undefined } : { lump: true })} />
                        </td>
                        <td className="w-24 pr-1 text-right">
                          {l.lumpFrom ? (
                            <span className="whitespace-nowrap">1式</span>
                          ) : l.qty === null || ov[`${d.vendor.id}|${l.id}`]?.qty !== undefined ? (
                            <NumberInput aria-label={`${l.name}の数量`} className="h-9 text-right text-sm" value={l.qty} onChange={(v) => setLine(d.vendor.id, l.id, { qty: v })} />
                          ) : (
                            <span className="whitespace-nowrap">
                              {l.qty}
                              {l.unit}
                            </span>
                          )}
                        </td>
                        <td className="w-28 pr-1">
                          <NumberInput aria-label={`${l.name}の${l.lumpFrom ? "一式の金額" : "単価"}`} className={cx("h-9 text-right text-sm", l.unitPrice === null && "border-danger")} value={l.unitPrice} placeholder={l.lumpFrom ? "一式の金額" : "単価"} onChange={(v) => setLine(d.vendor.id, l.id, { unitPrice: v })} />
                        </td>
                        <td className="w-24 text-right whitespace-nowrap">{subLineAmount(l) === null ? "—" : `¥${yen(subLineAmount(l))}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {d.lines.some((l) => l.needsCheck) && <p className="mt-1 text-xs text-warn">黄色の行は単価表にない項目です。発注書をつくった後に確認・修正してください。</p>}
              {d.skipped.length > 0 && (
                <div className="mt-2 rounded-xl bg-warn/10 p-2 text-xs">
                  <span className="font-semibold">この業者の単価表にないため載せなかった見積の行：</span>
                  {d.skipped.map((x) => x.name).join("、")}
                  <div className="mt-1 text-muted">
                    発注する場合は、
                    <a href="/vendors" className="text-accent underline">
                      協力業者・単価表
                    </a>
                    で「{d.vendor.name}」に行を追加してください（例：屋根塗装の単価）。作った後の発注書を直接直すこともできます。
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {result.unassigned.map((u) => (
          <Callout key={u.trade} tone="warn">
            {u.trade}（{u.lines.map((l) => l.name).join("・")}）の発注先が未定です。発注する場合は上で業者を選んでください。
          </Callout>
        ))}
        <p className="text-xs text-muted">発注しない行：{result.excluded.map((x) => `${x.line.name}（${x.reason}）`).join("、") || "なし"}</p>
      </div>

      {special.length > 0 && (
        <Callout tone="warn" title="普段ない工事・補修が多そうな工事があります">
          {special.join("、")}。単価表の単価で良いか、上の単価欄で確認してください。
        </Callout>
      )}
      {missing.length > 0 && (
        <Callout tone="danger" title={`単価が入っていない行が${missing.length}行あります（入れ忘れ注意）`}>
          {missing.join("、")}。上の単価欄に入れてください（発注書をつくった後でも直せますが、承認はできません）。
        </Callout>
      )}
      {done && <Callout tone="ok">{done}</Callout>}
      <Button
        variant="primary"
        size="lg"
        className="mt-3 w-full"
        disabled={!result.drafts.length}
        onClick={() => {
          const ids = createSubOrders({
            caseId,
            contractId,
            estimateId: est.id,
            planId: plan.id,
            drafts: result.drafts,
            issueDate,
            customerName: b.customer.name,
            siteAddress: b.property.address || b.customer.address || "",
            startDate: start || undefined,
            endDate: end || undefined,
          });
          ensureSiteSheet(caseId);
          setDone(`${ids.length}社分の発注書（案）をつくりました。下で確認・修正して、承認・印刷してください。`);
          setOv({});
        }}
      >
        {result.drafts.length ? `${result.drafts.length}社分の発注書（案）をつくる` : "発注できる行がありません"}
      </Button>
    </Card>
  );
}

function OrderCard({ o, editing, onEdit, onPrint, taxRate, canApprove }: { o: SubOrder; editing: boolean; onEdit: () => void; onPrint: () => void; taxRate: number; canApprove: boolean }) {
  const t = subOrderTotals(o.lines, taxRate);
  const locked = o.status === "発注済" || o.status === "取消";
  const set = (fn: (x: SubOrder) => void) => patchSubOrder(o.id, fn);
  const [refresh, setRefresh] = useState(false);
  return (
    <div className="rounded-2xl border border-line p-3">
      {refresh && <RefreshModal o={o} onClose={() => setRefresh(false)} />}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{o.subcontractorName}</span>
        <Badge tone={TONE[o.status]}>{o.status}</Badge>
        {o.imported && <Badge tone="info">取り込み</Badge>}
        <span className="text-xs text-muted">
          No.{o.number} ・ {jpDate(o.issueDate)}
        </span>
        <span className="num ml-auto text-lg font-bold">¥{yen(t.total)}</span>
      </div>
      <div className="text-sm text-muted">{o.workName}</div>
      {t.unresolved > 0 && <p className="text-xs text-danger">数量・単価が空の行が{t.unresolved}行あります</p>}
      {o.lines.some((l) => l.needsCheck) && <p className="text-xs text-warn">単価表にない行があります（要確認）</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={onPrint}>
          {o.imported ? "取り込んだ発注書を見る" : "表示・印刷・PDF"}
        </Button>
        {o.imported && o.status !== "取消" && (
          <Button size="sm" variant="ghost" className="text-danger" onClick={() => confirm("取り込んだこの発注書を取り消しますか？") && patchSubOrder(o.id, (x) => void (x.status = "取消"), "取り込んだ発注書を取消")}>
            取消
          </Button>
        )}
        {!locked && <Button size="sm" onClick={onEdit}>{editing ? "編集を閉じる" : "内容を直す"}</Button>}
        {!o.imported && o.estimateId && o.status !== "取消" && (
          <Button size="sm" onClick={() => setRefresh(true)}>
            🔄 見積から取り込み直す
          </Button>
        )}
        {locked && !o.imported && (
          <Button
            size="sm"
            onClick={() => {
              if (!confirm(`この発注書を「案」に戻して、内容を直せるようにしますか？\n（${o.status === "発注済" ? "直したあと、もう一度承認して渡し直してください。" : "取り消した発注書を、もう一度使えるようにします。"}発注書の番号はそのままです）`)) return;
              patchSubOrder(
                o.id,
                (x) => {
                  x.status = "案";
                  x.approvedBy = undefined;
                  x.approvedAt = undefined;
                  x.orderedAt = undefined;
                },
                `${o.status}の発注書をやり直し（案に戻す）`,
              );
              if (!editing) onEdit();
            }}
          >
            やり直す（内容を直す）
          </Button>
        )}
        {o.imported && o.status === "取消" && (
          <Button size="sm" variant="ghost" onClick={() => confirm("取り消した、取り込みの発注書を元に戻しますか？") && patchSubOrder(o.id, (x) => void (x.status = "発注済"), "取り込んだ発注書の取消を戻す")}>
            取消を戻す
          </Button>
        )}
        {o.status === "案" && <Button size="sm" onClick={() => patchSubOrder(o.id, (x) => void (x.status = "承認待ち"), "外注発注の承認を依頼")}>承認を依頼</Button>}
        {(o.status === "案" || o.status === "承認待ち") && canApprove && (
          <Button size="sm" variant="primary" disabled={t.unresolved > 0} onClick={() => approveSubOrder(o.id)}>
            承認する
          </Button>
        )}
        {o.status === "承認待ち" && !canApprove && <span className="self-center text-sm text-warn">店長・管理者の承認待ち</span>}
        {o.status === "承認済" && (
          <Button size="sm" variant="primary" onClick={() => patchSubOrder(o.id, (x) => void ((x.status = "発注済"), (x.orderedAt = new Date().toISOString())), "外注発注済")}>
            発注した（渡した）
          </Button>
        )}
        {o.status === "案" && (
          <Button size="sm" variant="ghost" className="text-danger" onClick={() => confirm("この発注書（案）を削除しますか？") && deleteSubOrder(o.id)}>
            削除
          </Button>
        )}
        {(o.status === "承認待ち" || o.status === "承認済") && (
          <Button size="sm" variant="ghost" className="text-danger" onClick={() => confirm("この発注を取り消しますか？") && patchSubOrder(o.id, (x) => void (x.status = "取消"), "外注発注を取消")}>
            取消
          </Button>
        )}
      </div>

      {editing && !locked && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          {o.status !== "案" && <Callout tone="warn">内容を直すと「案」に戻り、もう一度承認が必要になります。</Callout>}
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="発注先">
              <Input value={o.subcontractorName} onChange={(e) => set((x) => void ((x.subcontractorName = e.target.value), (x.status = "案")))} />
            </Field>
            <Field label="工事名">
              <Input value={o.workName} onChange={(e) => set((x) => void ((x.workName = e.target.value), (x.status = "案")))} />
            </Field>
            <Field label="現場住所">
              <Input value={o.siteAddress} onChange={(e) => set((x) => void ((x.siteAddress = e.target.value), (x.status = "案")))} />
            </Field>
            <Field label="支払条件">
              <Input value={o.paymentTerms} onChange={(e) => set((x) => void ((x.paymentTerms = e.target.value), (x.status = "案")))} />
            </Field>
            <Field label="発注日">
              <Input type="date" value={o.issueDate} onChange={(e) => set((x) => void ((x.issueDate = e.target.value), (x.status = "案")))} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="工期 開始">
                <Input type="date" value={o.startDate ?? ""} onChange={(e) => set((x) => void ((x.startDate = e.target.value || undefined), (x.status = "案")))} />
              </Field>
              <Field label="終了">
                <Input type="date" value={o.endDate ?? ""} onChange={(e) => set((x) => void ((x.endDate = e.target.value || undefined), (x.status = "案")))} />
              </Field>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="text-left font-normal">品名・工事内容</th>
                  <th className="w-24 text-right font-normal">数量</th>
                  <th className="w-20 font-normal">単位</th>
                  <th className="w-28 text-right font-normal">単価</th>
                  <th className="w-28 text-right font-normal">金額</th>
                  <th className="w-56 pl-2 text-left font-normal">備考（発注書の右の欄）</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {o.lines.map((l, i) => (
                  <tr key={l.id}>
                    <td className="py-1 pr-1">
                      <Input className="h-9 text-sm" value={l.name} onChange={(e) => set((x) => void ((x.lines[i].name = e.target.value), (x.status = "案")))} />
                      <LumpToggle
                        lump={l.unit === "式" && !!l.lumpFrom}
                        onClick={() =>
                          set((x) => {
                            const y = x.lines[i];
                            if (y.lumpFrom && y.unit === "式") {
                              Object.assign(y, y.lumpFrom);
                              delete y.lumpFrom;
                            } else {
                              y.lumpFrom = { qty: y.qty, unit: y.unit, unitPrice: y.unitPrice };
                              const amt = subLineAmount(y);
                              y.qty = 1;
                              y.unit = "式";
                              y.unitPrice = amt;
                            }
                            x.status = "案";
                          })
                        }
                      />
                    </td>
                    <td className="pr-1">
                      <NumberInput className="h-9 text-right text-sm" value={l.qty} onChange={(v) => set((x) => void ((x.lines[i].qty = v), (x.status = "案")))} />
                    </td>
                    <td className="pr-1">
                      <Input className="h-9 text-center text-sm" value={l.unit} onChange={(e) => set((x) => void ((x.lines[i].unit = e.target.value), (x.status = "案")))} />
                    </td>
                    <td className="pr-1">
                      <NumberInput className="h-9 text-right text-sm" value={l.unitPrice} onChange={(v) => set((x) => void ((x.lines[i].unitPrice = v), (x.lines[i].needsCheck = false), (x.status = "案")))} />
                    </td>
                    <td className="num text-right">{subLineAmount(l) === null ? "—" : yen(subLineAmount(l))}</td>
                    <td className="pl-2">
                      <Input className="h-9 text-sm" placeholder="例：2回塗り・色番号など" value={l.remark ?? ""} onChange={(e) => set((x) => void ((x.lines[i].remark = e.target.value || undefined), (x.status = "案")))} />
                    </td>
                    <td className="text-center">
                      <button className="text-muted hover:text-danger" aria-label="行を削除" onClick={() => set((x) => void (x.lines.splice(i, 1), (x.status = "案")))}>
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Button size="sm" className="mt-2" onClick={() => set((x) => void (x.lines.push({ id: uid("sol"), name: "", qty: 1, unit: "式", unitPrice: null, basis: "手入力" }), (x.status = "案")))}>
              ＋ 行を追加
            </Button>
          </div>
          <Field label="注意事項（1行に1つ）">
            <Textarea rows={7} value={o.notes.join("\n")} onChange={(e) => set((x) => void ((x.notes = e.target.value.split("\n")), (x.status = "案")))} />
          </Field>
        </div>
      )}
    </div>
  );
}

/** 「数量×単価」と「一式いくら」を切り替える */
function LumpToggle({ lump, onClick }: { lump: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-0.5 text-[11px] font-semibold text-accent underline">
      {lump ? "↩ 数量×単価に戻す" : "一式いくらにする"}
    </button>
  );
}

/** 外部で作った発注書（業者の書式・手書きなど）を取り込む */
function ImportOrderModal({ caseId, onClose }: { caseId: string; onClose: () => void }) {
  const s = useAppState()!;
  const subs = s.subcontractors.filter((v) => v.active).sort((a, z) => a.sortOrder - z.sortOrder);
  const [file, setFile] = useState<File | null>(null);
  const [subId, setSubId] = useState("");
  const [vendor, setVendor] = useState("");
  const [number, setNumber] = useState("");
  const [issueDate, setIssueDate] = useState(todayIso());
  const [amount, setAmount] = useState<number | null>(null);
  const [scaffold, setScaffold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    if (!file) return setErr("ファイルを選んでください");
    setBusy(true);
    try {
      const sid = await importSubOrderFile(caseId, file, { vendor: vendor || subs.find((x) => x.id === subId)?.name || "", subcontractorId: subId || undefined, number, issueDate, amount });
      if (scaffold) patchSubOrder(sid, (x) => void (x.trades = ["足場"]));
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="外部の発注書を取り込む"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" disabled={busy || !file} onClick={save}>
            {busy ? "取り込み中…" : "取り込む"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <FilePick file={file} onFile={setFile} />
        </div>
        <Field label="発注先（協力業者）">
          <Select
            value={subId}
            onChange={(e) => {
              setSubId(e.target.value);
              setVendor(subs.find((x) => x.id === e.target.value)?.name ?? "");
            }}
          >
            <option value="">（一覧にない・手で入れる）</option>
            {subs.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="発注先の名前">
          <Input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="例：○○塗装" />
        </Field>
        <Field label="発注No.（空なら自動）">
          <Input value={number} onChange={(e) => setNumber(e.target.value)} />
        </Field>
        <Field label="発注日">
          <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </Field>
        <Field label="発注金額（税抜・任意。原価の目安になります）">
          <NumberInput value={amount} onChange={setAmount} min={0} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-3 text-sm">
          <input type="checkbox" checked={scaffold} onChange={(e) => setScaffold(e.target.checked)} className="h-5 w-5" />
          足場の発注書
        </label>
      </div>
      <p className="mt-2 text-xs text-muted">取り込んだ発注書は「発注済」になり、ANDONの「発注書作成」「{scaffold ? "足場手配" : "協力業者手配"}」も完了になります。ファイルは社内だけで見られる場所に保存します。</p>
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
    </Modal>
  );
}

/** 見積から取り込み直す前に、何が変わるかを見せる */
function RefreshModal({ o, onClose }: { o: SubOrder; onClose: () => void }) {
  const s = useAppState()!;
  const [keep, setKeep] = useState(true);
  const [err, setErr] = useState("");
  const src = orderSource(o.id);
  const d = s.settings.costDefaults;
  const pv = src.plan && src.vendor ? refreshOrderLines(o, src.plan, src.vendor, { keepManual: keep, roofOnlyOverhead: d?.roofOnlyOverhead, amadoPerSheet: d?.amadoPerSheet, wallPrepPerM2: d?.wallPrepPerM2 }) : null;
  const before = subOrderTotals(o.lines, s.settings.taxRate).total;
  const after = pv ? subOrderTotals(pv.lines, s.settings.taxRate).total : 0;
  const same = pv && !pv.added.length && !pv.removed.length && !pv.changed.length;
  return (
    <Modal
      open
      onClose={onClose}
      title={`見積から取り込み直す（${o.subcontractorName} No.${o.number}）`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button
            variant="primary"
            disabled={!pv}
            onClick={() => {
              try {
                refreshSubOrder(o.id, keep);
                onClose();
              } catch (e) {
                setErr(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            この内容で更新する
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-sm">
        <p className="text-muted">
          見積{src.est ? `（${src.est.number} ${src.plan?.name ?? ""}）` : ""}の今の内容と、{o.subcontractorName}の今の単価表で発注書の行を作り直します。見積を途中で直したときや、単価・きまり（雨戸・戸袋は1枚{(d?.amadoPerSheet ?? 1000).toLocaleString()}円、外壁下地処理は1㎡{d?.wallPrepPerM2 ?? 50}円など）が変わったときに使ってください。
        </p>
        {!src.plan && <Callout tone="warn">この発注書の元の見積が見つかりません。</Callout>}
        {!src.vendor && <Callout tone="warn">発注先の業者が協力業者に登録されていません。</Callout>}
        {pv && (
          <>
            <div className="rounded-xl bg-surface-2 p-2">
              合計（税込）：¥{yen(before)} → <b>¥{yen(after)}</b>
            </div>
            {same && <p>変わるところはありません。</p>}
            {pv.added.length > 0 && <p className="text-ok">増える行：{pv.added.join("、")}</p>}
            {pv.removed.length > 0 && <p className="text-danger">なくなる行：{pv.removed.join("、")}</p>}
            {pv.changed.length > 0 && (
              <ul className="list-disc pl-5">
                {pv.changed.map((c) => (
                  <li key={c.name}>
                    {c.name}：{c.from} → <b>{c.to}</b>
                  </li>
                ))}
              </ul>
            )}
            <Toggle checked={keep} onChange={setKeep} label="発注書で手で足した行は残す" />
            <p className="text-xs text-muted">発注書で直した数量・単価は、見積の内容で入れ直されます（あとでまた直せます）。注意事項はそのまま残します。{o.status !== "案" ? `「${o.status}」の発注書は「案」に戻るので、もう一度承認してください（発注No.はそのまま）。` : ""}</p>
          </>
        )}
        {err && <p className="text-danger">{err}</p>}
      </div>
    </Modal>
  );
}
