"use client";
/**
 * 連携（スマートストック・COATEX・ANDON との双方向連携）
 * - つなぐ（ログイン）・最初の突き合わせ・連携のオン/オフ・お知らせ
 */
import { useState } from "react";
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { ConnectCard } from "@/components/stock/ConnectCard";
import { applyAndonMatch, applyMqMatch, clearNotices, connectAndon, connectCoatex, disconnectAndon, disconnectCoatex, prepareAndonMatch, prepareMqMatch, runExtSync, stopLink, useLinkStatus, type AndonMatch, type MqMatch } from "@/lib/store/extsync";
import { useSmartStock } from "@/lib/store/smartstock";
import { AndonDupCard } from "@/components/link/AndonDupCard";
import { fyOf } from "@/lib/domain/mq";
import { Badge, Button, Callout, Card, Field, Input, Modal, PageHeader, Select, cx } from "@/components/ui";
import { jpDate, jpDateTime, todayIso } from "@/lib/util/id";

export default function LinkPage() {
  const s = useAppState();
  const { can } = useMe();
  const st = useLinkStatus();
  const ss = useSmartStock();
  const admin = can("masters.edit") || can("settings.edit");
  const mqOk = can("mq.view");
  const [mq, setMq] = useState<MqMatch | null>(null);
  const [an, setAn] = useState<AndonMatch | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [fy, setFy] = useState(() => fyOf(todayIso()));
  if (!s) return null;
  const link = s.settings.extLink;
  const mainOk = !!ss.status?.connected;
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="mb-24 max-w-4xl">
      <PageHeader title="連携（スマートストック・旧COATEX・ANDON）" subtitle="どちらで入れても・直しても、両方が同じ内容になるようにつなぎます。1分ごと・画面に戻ったとき・こちらで変更したときに自動で突き合わせます。" />
      {s.env === "demo" && (
        <div className="mb-3">
          <Callout tone="warn" title="いまはデモ環境（架空データ）です">
            このまま連携すると、架空の案件が旧COATEX・ANDONに書き込まれるおそれがあります。最初の突き合わせでは、こちらにだけある案件を「あちらに追加しない」にしてください（初めから外してあります）。
          </Callout>
        </div>
      )}

      <h2 className="mt-2 mb-2 font-semibold">① スマートストック（在庫）にログイン</h2>
      <ConnectCard admin={admin} />

      <h2 className="mt-6 mb-2 font-semibold">② 旧COATEX（経営管理）にログイン</h2>
      {mqOk ? <AppConnect kind="coatex" admin={admin} /> : <Card><p className="text-sm text-muted">社長・管理者だけが使えます。</p></Card>}

      <h2 className="mt-6 mb-2 font-semibold">③ ANDON（案件進捗）にログイン</h2>
      <AppConnect kind="andon" admin={admin} />

      <h2 className="mt-6 mb-2 font-semibold">④ 何をつなぐか</h2>
      <div className="grid gap-3 md:grid-cols-3">
        <Card title="在庫（スマートストック）">
          {mainOk ? <Badge tone="ok">● 連携中{ss.snap ? `（全${ss.snap.items.length}品目）` : ""}</Badge> : <Badge tone="neutral">未接続（①でログインすると全品目が自動でつながります）</Badge>}
          <p className="mt-2 text-sm text-muted">在庫画面での入庫・出庫・品目の追加/変更はスマートストックにも入り、スマートストックで変えたものは1分以内にこちらに出ます。</p>
        </Card>
        <Card title="経営管理（旧COATEX）">
          {link?.mq?.on ? <Badge tone="ok">● 連携中（旧COATEXの今期＝{link.mq.fy}年11月期）</Badge> : <Badge tone="neutral">オフ</Badge>}
          {!st.coatex?.connected && <p className="mt-2 text-xs text-warn">先に②で旧COATEXにログインしてください。</p>}
          <p className="mt-2 text-sm text-muted">案件（売上・原価・状況）と、固定費・目標・B/S・前期実績・販促計画をつなぎます。</p>
          {!mqOk ? (
            <p className="mt-2 text-xs text-muted">社長・管理者だけが使えます。</p>
          ) : (
            admin && (
              <div className="mt-3 space-y-2">
                {!link?.mq?.on && (
                  <Field label="旧COATEXの「今期」は">
                    <Select value={fy} onChange={(e) => setFy(Number(e.target.value))}>
                      {[fy - 1, fy, fy + 1].map((y) => (
                        <option key={y} value={y}>
                          {y}年11月期（{y - 1}年12月〜{y}年11月）
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant={link?.mq?.on ? "secondary" : "primary"} disabled={!st.coatex?.connected || !!busy} onClick={() => run("mq", async () => setMq(await prepareMqMatch(link?.mq?.on ? link.mq.fy : fy)))}>
                    {busy === "mq" ? "読み込み中…" : link?.mq?.on ? "突き合わせをやり直す" : "突き合わせて連携を始める"}
                  </Button>
                  {link?.mq?.on && (
                    <Button size="sm" variant="ghost" onClick={() => stopLink("mq")}>
                      止める
                    </Button>
                  )}
                </div>
              </div>
            )
          )}
        </Card>
        <Card title="案件進捗（ANDON）">
          {link?.andon?.on ? <Badge tone="ok">● 連携中</Badge> : <Badge tone="neutral">オフ</Badge>}
          <p className="mt-2 text-sm text-muted">案件（名前・住所・状態・成約/失注）と、工程の完了・不要・保留・問題あり・期限・補足をつなぎます。</p>
          {admin && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant={link?.andon?.on ? "secondary" : "primary"} disabled={!st.andon?.connected || !!busy} onClick={() => run("an", async () => setAn(await prepareAndonMatch()))}>
                {busy === "an" ? "読み込み中…" : link?.andon?.on ? "突き合わせをやり直す" : "突き合わせて連携を始める"}
              </Button>
              {link?.andon?.on && (
                <Button size="sm" variant="ghost" onClick={() => stopLink("andon")}>
                  止める
                </Button>
              )}
            </div>
          )}
        </Card>
      </div>
      {err && (
        <div className="mt-3">
          <Callout tone="danger">{err}</Callout>
        </div>
      )}

      <div className="mt-6 empty:hidden">
        <AndonDupCard admin={admin} />
      </div>
      <Card
        className="mt-6"
        title="連携のようす"
        action={
          <Button size="sm" disabled={st.running || (!link?.mq?.on && !link?.andon?.on)} onClick={() => void runExtSync()}>
            {st.running ? "突き合わせ中…" : "今すぐ突き合わせる"}
          </Button>
        }
      >
        <p className="text-sm text-muted">{st.lastRun ? `最後に突き合わせた時刻：${jpDateTime(st.lastRun)}` : "まだ突き合わせていません"}</p>
        {st.error && (
          <div className="mt-2">
            <Callout tone="danger">{st.error}</Callout>
          </div>
        )}
        <div className="mt-3 flex items-center justify-between">
          <span className="text-sm font-semibold">お知らせ（この端末）</span>
          {st.notices.length > 0 && (
            <button className="text-xs text-muted underline" onClick={clearNotices}>
              消す
            </button>
          )}
        </div>
        {!st.notices.length ? (
          <p className="mt-1 text-sm text-muted">ありません。</p>
        ) : (
          <ul className="mt-1 space-y-1 text-sm">
            {st.notices.map((n, i) => (
              <li key={i} className={cx("rounded-lg px-3 py-1.5", n.tone === "warn" ? "bg-warn/10" : "bg-surface-2")}>
                <span className="mr-2 text-xs text-muted">{jpDateTime(n.at)}</span>
                {n.text}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mt-4" title="知っておいてほしいこと">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>旧COATEX・スマートストックは「開いたときに読み込み、保存のときに全部まとめて上書き」する作りです。旧COATEX・スマートストックの画面を長く開きっぱなしにして入力すると、その間にこちらで変えた分が上書きされることがあります。入力の前に、あちらの画面を読み込み直してください（在庫の入出庫は、消えたことに気づいたら自動で書き直します）。</li>
          <li>両方で同じ項目を同じころに変えたときは、あちら（旧COATEX・ANDON）の内容にそろえ、お知らせに出します。</li>
          <li>あちらで消した案件は、経営管理ではこちらでも消し、案件進捗ではつながりだけを外します（こちらの案件・写真・見積は残します）。</li>
          <li>ANDONの発生源・失注理由にない選択肢は、ANDONには書きません（あちらのマスターを勝手に増やしません）。</li>
          <li>パスワードは保存しません。ログインの有効期限（約30日）が切れたら、もう一度ログインしてください。</li>
        </ul>
      </Card>

      {mq && <MqMatchModal m={mq} demo={s.env === "demo"} names={new Map(s.mqProjects.map((p) => [p.id, `${p.name}（${p.fy}期 ${p.month === 0 ? 12 : p.month}月）`]))} onClose={() => setMq(null)} />}
      {an && (
        <AndonMatchModal
          m={an}
          demo={s.env === "demo"}
          names={new Map(s.cases.map((c) => [c.id, `${s.customers.find((x) => x.id === c.customerId)?.name ?? ""}　${c.title}`]))}
          onClose={() => setAn(null)}
        />
      )}
    </div>
  );
}

const APPS = {
  coatex: { name: "旧COATEX（経営管理）", hint: "旧COATEXをブラウザで開いたときのアドレス（https://〜）。スマートストックとは別のアドレスです", note: "旧COATEXのアドレスと、ログインに使う ID・パスワードを入れてください。つなぐ前に、そのアドレスに旧COATEXの経営データがあるかを確かめます。パスワードは保存しません。", unit: "旧COATEXの案件" },
  andon: { name: "ANDON", hint: "ANDONをブラウザで開いたときのアドレス（https://〜）", note: "ANDON（案件進捗）のアドレスと、ログインに使う ID・パスワードを入れてください。ANDONは①（スマートストック）とは別のアプリなので、アドレスも別です。パスワードは保存しません。", unit: "ANDONの案件" },
} as const;

function AppConnect({ kind, admin }: { kind: keyof typeof APPS; admin: boolean }) {
  const st = useLinkStatus();
  const app = APPS[kind];
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [id, setId] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const a = st[kind];
  const go = async () => {
    setBusy(true);
    setErr("");
    try {
      const n = await (kind === "coatex" ? connectCoatex : connectAndon)(url || a?.url || "", id, pw);
      setMsg(`つながりました（${app.unit} ${n}件）`);
      setPw("");
      setOpen(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        {a?.connected ? <Badge tone="ok">● つながっています</Badge> : <Badge tone="neutral">未接続</Badge>}
        {a?.connected && a.url && <span className="text-xs text-muted">{a.url}</span>}
        {a?.expiresAt && <span className="text-xs text-muted">ログインの有効期限 {jpDate(a.expiresAt)}</span>}
        {msg && <span className="text-sm text-ok">{msg}</span>}
        {admin && (
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant={a?.connected ? "ghost" : "primary"} onClick={() => setOpen(!open)}>
              {a?.connected ? "つなぎ直す" : `${app.name}とつなぐ`}
            </Button>
            {a?.connected && (
              <Button size="sm" variant="ghost" className="text-danger" onClick={() => confirm(`${app.name}との接続を切りますか？（ほかの連携はそのままです）`) && void (kind === "coatex" ? disconnectCoatex : disconnectAndon)()}>
                切る
              </Button>
            )}
          </div>
        )}
      </div>
      {open && (
        <div className="mt-3 rounded-xl border border-line p-3">
          <p className="mb-2 text-sm text-muted">{app.note}</p>
          <Field label={`${app.name}のアドレス`} hint={app.hint}>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={a?.url || "https://〜.vercel.app"} inputMode="url" autoComplete="url" />
          </Field>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <Field label="ID">
              <Input value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" />
            </Field>
            <Field label="パスワード">
              <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
            </Field>
          </div>
          {err && <p className="mt-2 text-sm text-danger">{err}</p>}
          <Button className="mt-3" variant="primary" disabled={!(url || a?.url) || !id || !pw || busy} onClick={go}>
            {busy ? "確かめています…" : "つなぐ"}
          </Button>
        </div>
      )}
    </Card>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-start gap-2 py-1 text-sm">
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}
const toggle = <T,>(arr: T[], v: T, on: boolean) => (on ? [...arr, v] : arr.filter((x) => x !== v));

function MqMatchModal({ m, demo, names, onClose }: { m: MqMatch; demo: boolean; names: Map<string, string>; onClose: () => void }) {
  const ext = new Map(((m.data["mq-projects"] as Record<string, unknown>[]) ?? []).map((x) => [x.id as number, x]));
  const extName = (id: number) => {
    const x = ext.get(id);
    return `${x?.name}（${Number(x?.month) === 0 ? 12 : x?.month}月・${x?.p}万円・${x?.status}${x?.nextYear ? "・来期" : ""}）`;
  };
  const [prefer, setPrefer] = useState<"coatex" | "nos">("coatex");
  const [bookPrefer, setBookPrefer] = useState<"coatex" | "nos">("coatex");
  const [pushNos, setPushNos] = useState<string[]>(demo ? [] : m.nosOnly);
  const [importExt, setImportExt] = useState<number[]>(m.extOnly);
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="旧COATEXと突き合わせる"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              applyMqMatch(m, { prefer, pushNos, importExt, bookPrefer });
              onClose();
              void runExtSync();
            }}
          >
            この内容で連携を始める
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted">旧COATEXの「今期」＝こちらの {m.fy}年11月期（来期施工のものは {m.fy + 1}年11月期）としてつなぎます。</p>
      <Field label={`同じ案件として見つかったもの（${m.pairs.length}件）の内容は`}>
        <Select value={prefer} onChange={(e) => setPrefer(e.target.value as "coatex" | "nos")}>
          <option value="coatex">旧COATEXの内容にそろえる（おすすめ）</option>
          <option value="nos">こちらの内容を旧COATEXに書く</option>
        </Select>
      </Field>
      <ul className="mt-1 max-h-40 overflow-y-auto text-xs text-muted">
        {m.pairs.map((p) => (
          <li key={p.nosId}>
            {names.get(p.nosId)} ⇄ {extName(p.extId)}
          </li>
        ))}
      </ul>
      <Field label="固定費・目標・B/S・前期実績・販促計画は" className="mt-3">
        <Select value={bookPrefer} onChange={(e) => setBookPrefer(e.target.value as "coatex" | "nos")}>
          <option value="coatex">旧COATEXの内容にそろえる（おすすめ）</option>
          <option value="nos">こちらの内容を旧COATEXに書く</option>
        </Select>
      </Field>
      {m.extOnly.length > 0 && (
        <div className="mt-3">
          <div className="text-sm font-semibold">旧COATEXにだけある案件（チェックしたものをこちらに取り込む）</div>
          <div className="max-h-48 overflow-y-auto">
            {m.extOnly.map((id) => (
              <Check key={id} checked={importExt.includes(id)} onChange={(v) => setImportExt(toggle(importExt, id, v))}>
                {extName(id)}
              </Check>
            ))}
          </div>
        </div>
      )}
      {m.nosOnly.length > 0 && (
        <div className="mt-3">
          <div className="text-sm font-semibold">こちらにだけある案件（チェックしたものを旧COATEXに追加する）</div>
          {demo && <p className="text-xs text-warn">デモ環境の架空データなので、初めは外してあります。</p>}
          <div className="max-h-48 overflow-y-auto">
            {m.nosOnly.map((id) => (
              <Check key={id} checked={pushNos.includes(id)} onChange={(v) => setPushNos(toggle(pushNos, id, v))}>
                {names.get(id)}
              </Check>
            ))}
          </div>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">チェックを外したものは、今後もつなぎません（あとで「突き合わせをやり直す」で変えられます）。連携を始めたあとに、どちらかで新しく登録した案件は自動でもう一方にも入ります。</p>
    </Modal>
  );
}

function AndonMatchModal({ m, demo, names, onClose }: { m: AndonMatch; demo: boolean; names: Map<string, string>; onClose: () => void }) {
  const ext = new Map(m.data.projects.map((x) => [String(x.id), x]));
  const extName = (id: string) => {
    const x = ext.get(id);
    return `${x?.name}${x?.customer_name ? `（${x.customer_name}）` : ""}・${x?.status}`;
  };
  const [prefer, setPrefer] = useState<"andon" | "nos">("andon");
  const [pairs, setPairs] = useState(m.pairs.map((p) => p.caseId));
  const [pushNos, setPushNos] = useState<string[]>(demo ? [] : m.nosOnly);
  const [importExt, setImportExt] = useState<string[]>(m.extOnly);
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="ANDONと突き合わせる"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            やめる
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              const chosen = m.pairs.filter((p) => pairs.includes(p.caseId)).map((p) => ({ ...p, prefer }));
              // つながなかった組は、両方とも「片方にだけある」扱いにはしない（二重登録を防ぐ）
              applyAndonMatch({ ...m, extOnly: [...m.extOnly, ...m.pairs.filter((p) => !pairs.includes(p.caseId)).map((p) => p.extId)] }, { pairs: chosen, pushNos, importExt });
              onClose();
              void runExtSync();
            }}
          >
            この内容で連携を始める
          </Button>
        </>
      }
    >
      <Field label="同じ案件として見つかったものの内容（状態・工程など）は">
        <Select value={prefer} onChange={(e) => setPrefer(e.target.value as "andon" | "nos")}>
          <option value="andon">ANDONの内容にそろえる（おすすめ）</option>
          <option value="nos">こちらの内容をANDONに書く</option>
        </Select>
      </Field>
      <div className="mt-2 text-sm font-semibold">同じ案件として見つかったもの（チェックしたものをつなぐ）</div>
      <div className="max-h-56 overflow-y-auto">
        {m.pairs.map((p) => (
          <Check key={p.caseId} checked={pairs.includes(p.caseId)} onChange={(v) => setPairs(toggle(pairs, p.caseId, v))}>
            {names.get(p.caseId)} ⇄ {extName(p.extId)}
          </Check>
        ))}
        {!m.pairs.length && <p className="text-sm text-muted">ありません。</p>}
      </div>
      {m.extOnly.length > 0 && (
        <div className="mt-3">
          <div className="text-sm font-semibold">ANDONにだけある案件（チェックしたものをこちらに取り込む）</div>
          <div className="max-h-48 overflow-y-auto">
            {m.extOnly.map((id) => (
              <Check key={id} checked={importExt.includes(id)} onChange={(v) => setImportExt(toggle(importExt, id, v))}>
                {extName(id)}
              </Check>
            ))}
          </div>
        </div>
      )}
      {m.nosOnly.length > 0 && (
        <div className="mt-3">
          <div className="text-sm font-semibold">こちらにだけある案件（チェックしたものをANDONに追加する）</div>
          {demo && <p className="text-xs text-warn">デモ環境の架空データなので、初めは外してあります。</p>}
          <div className="max-h-48 overflow-y-auto">
            {m.nosOnly.map((id) => (
              <Check key={id} checked={pushNos.includes(id)} onChange={(v) => setPushNos(toggle(pushNos, id, v))}>
                {names.get(id)}
              </Check>
            ))}
          </div>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">チェックを外したものは、今後もつなぎません。連携を始めたあとに、どちらかで新しく登録した案件は自動でもう一方にも入ります。</p>
    </Modal>
  );
}
