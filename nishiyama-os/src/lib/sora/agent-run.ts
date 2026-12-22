"use client";
/**
 * ソラの道具をブラウザで実行する（データは端末の中にある）。
 * 入力はAIが作ったものなので、ここで必ず確かめてから使う。
 */
import { z } from "zod";
import { getState, update } from "../store/state";
import { visibleCases } from "../store/selectors";
import { logContact, runAssistantAction, setCaseStatus, setNextAction } from "../store/actions-sales";
import { addTask, toggleTaskDone } from "../store/actions-tasks";
import { readDailyFor, saveDaily } from "../store/actions-daily";
import { peekSnapshot } from "../store/smartstock";
import { stockMove } from "../store/extsync";
import { pageProposals } from "./page-handlers";
import { computeSalesKpi } from "../domain/sales-kpi";
import { CASE_STATUSES, CONTACT_CHANNELS, INQUIRY_SOURCES } from "../domain/types";
import { nowIso, todayIso } from "../util/id";
import { checkDuplicates } from "@/components/cases/DupCheck";

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s　・\-‐ー_/（）()様邸さん]/g, "");
const kana = (s: string) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

export interface ToolOut {
  /** AIに返す結果 */
  result: string;
  isError?: boolean;
  /** 画面を移動する */
  href?: string;
  /** 人に見せる一言（実行したこと） */
  done?: string;
}

const ok = (v: unknown): ToolOut => ({ result: typeof v === "string" ? v : JSON.stringify(v) });
const ng = (msg: string): ToolOut => ({ result: msg, isError: true });

function caseRow(caseId: string) {
  const s = getState();
  const c = s.cases.find((x) => x.id === caseId);
  if (!c) return null;
  const cu = s.customers.find((x) => x.id === c.customerId);
  return { c, cu, name: cu?.name ?? c.title };
}
function needCase(caseId: unknown) {
  const r = typeof caseId === "string" ? caseRow(caseId) : null;
  if (!r || !visibleCases(getState()).some((x) => x.id === r.c.id)) throw new Error("その案件IDは見つかりません。search_cases で探し直してください");
  return r;
}
const userName = (id?: string) => getState().users.find((u) => u.id === id)?.name ?? "";

const PATH_OK = /^\/(cases(\/new|\/[\w-]+(\/(survey|report|estimates|contract|orders|schedule|site|billing|andon|diagnosis))?)?|customers(\/[\w-]+)?|tasks|follow|stock|andon|mq|dashboard|monthly|daily|after|approvals|files|link|estimates|reports|surveys|import|line|settings|masters|vendors)?$/;

const I = {
  search_cases: z.object({ query: z.string().optional(), status: z.enum(CASE_STATUSES as [string, ...string[]]).optional(), limit: z.number().optional() }),
  get_case: z.object({ caseId: z.string() }),
  list_tasks: z.object({ who: z.enum(["me", "all", "requested"]).optional(), includeDone: z.boolean().optional() }),
  list_followups: z.object({ days: z.number().optional() }),
  search_stock: z.object({ query: z.string().optional() }),
  open_page: z.object({ path: z.string(), label: z.string().optional() }),
  create_inquiry: z.object({ customerName: z.string().min(1), phone: z.string().optional(), address: z.string().optional(), source: z.enum(INQUIRY_SOURCES as [string, ...string[]]).optional(), title: z.string().optional(), note: z.string().optional(), force: z.boolean().optional() }),
  log_contact: z.object({ caseId: z.string(), channel: z.enum(CONTACT_CHANNELS as [string, ...string[]]), note: z.string(), reaction: z.enum(["前向き", "検討中", "保留", "断り"]).optional(), nextActionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), nextAction: z.string().optional() }),
  set_next_action: z.object({ caseId: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), text: z.string() }),
  set_status: z.object({ caseId: z.string(), status: z.enum(CASE_STATUSES as [string, ...string[]]), lostReason: z.string().optional() }),
  set_heat: z.object({ caseId: z.string(), heat: z.enum(["A", "B", "C"]) }),
  add_case_memo: z.object({ caseId: z.string(), text: z.string().min(1) }),
  add_task: z.object({ title: z.string().min(1), due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), assigneeId: z.string().optional(), caseId: z.string().optional(), note: z.string().optional(), priority: z.enum(["高", "普通"]).optional() }),
  complete_task: z.object({ taskId: z.string() }),
  record_site_progress: z.object({ caseId: z.string(), text: z.string().min(1) }),
  stock_move: z.object({ itemId: z.string(), type: z.enum(["in", "out"]), amount: z.number().positive().max(1000), reason: z.string().optional() }),
  current_page_action: z.object({ instruction: z.string().min(1) }),
};
type Name = keyof typeof I | "sales_summary" | "list_staff";

export function parseInput(name: string, input: unknown): { ok: true; v: Record<string, unknown> } | { ok: false; error: string } {
  if (name === "sales_summary" || name === "list_staff") return { ok: true, v: {} };
  const sch = I[name as keyof typeof I];
  if (!sch) return { ok: false, error: `知らない道具です：${name}` };
  const r = sch.safeParse(input ?? {});
  return r.success ? { ok: true, v: r.data as Record<string, unknown> } : { ok: false, error: `入力が正しくありません：${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(" / ")}` };
}

/** 確認カードに出す説明（人が読む） */
export function describeCall(name: string, v: Record<string, unknown>): { title: string; lines: string[] } {
  const nm = (id: unknown) => (typeof id === "string" ? caseRow(id)?.name ?? "（見つからない案件）" : "");
  const sama = (id: unknown) => `${nm(id)}様`;
  switch (name as Name) {
    case "create_inquiry":
      return { title: `新規問合せを登録：${v.customerName}様`, lines: [v.title, v.source && `反響：${v.source}`, v.phone && `電話：${v.phone}`, v.address && `住所：${v.address}`, v.note].filter(Boolean) as string[] };
    case "log_contact":
      return { title: `${sama(v.caseId)}：連絡を記録（${v.channel}${v.reaction ? `・${v.reaction}` : ""}）`, lines: [v.note, v.nextActionDate && `次回 ${v.nextActionDate} ${v.nextAction ?? ""}`].filter(Boolean) as string[] };
    case "set_next_action":
      return { title: `${sama(v.caseId)}：次回予定 ${v.date}`, lines: [String(v.text)] };
    case "set_status":
      return { title: `${sama(v.caseId)}：ステータスを「${v.status}」に`, lines: v.lostReason ? [`理由：${v.lostReason}`] : [] };
    case "set_heat":
      return { title: `${sama(v.caseId)}：見込み度を ${v.heat} に`, lines: [] };
    case "add_case_memo":
      return { title: `${sama(v.caseId)}：メモに書き足す`, lines: [String(v.text)] };
    case "add_task":
      return { title: `タスクを作る：${v.title}`, lines: [v.due && `期限 ${v.due}`, v.assigneeId && v.assigneeId !== getState().currentUserId && `${userName(String(v.assigneeId))}さんに依頼`, v.caseId && `案件：${nm(v.caseId)}`, v.note].filter(Boolean) as string[] };
    case "complete_task":
      return { title: `タスクを完了：${getState().tasks.find((t) => t.id === v.taskId)?.title ?? v.taskId}`, lines: [] };
    case "record_site_progress": {
      const d = readDailyFor(getState(), String(v.text), todayIso(), String(v.caseId));
      return { title: `日報：${nm(v.caseId)}様邸の工程を今日の日付で完了に`, lines: [d?.read.doneSteps.length ? d.read.doneSteps.map((x) => x.name).join("・") : String(v.text)] };
    }
    case "stock_move": {
      const it = peekSnapshot()?.items.find((x) => x.id === v.itemId);
      return { title: `在庫を${v.type === "in" ? "入庫" : "出庫"}：${it ? `${it.colorCode} ${it.colorName}` : v.itemId} を ${v.amount}`, lines: [v.reason ? String(v.reason) : "", "スマートストックにも入ります"].filter(Boolean) };
    }
    case "current_page_action": {
      const p = pageProposals(String(v.instruction));
      return { title: "いまの画面を直す", lines: p.proposals.length ? p.proposals.map((x) => `${x.title}${x.lines.length ? `（${x.lines.join(" / ")}）` : ""}`) : [String(v.instruction)] };
    }
    default:
      return { title: name, lines: [] };
  }
}

export async function runTool(name: string, v: Record<string, unknown>, ctx: { currentPath: string }): Promise<ToolOut> {
  const s = getState();
  const me = s.users.find((u) => u.id === s.currentUserId);
  try {
    switch (name as Name) {
      case "search_cases": {
        const q = norm(String(v.query ?? ""));
        const qk = kana(q);
        const rows = visibleCases(s)
          .filter((c) => !v.status || c.status === v.status)
          .map((c) => {
            const cu = s.customers.find((x) => x.id === c.customerId);
            const hay = norm([cu?.name, cu?.kana, c.title, cu?.phone, cu?.address].filter(Boolean).join(" "));
            const score = !q ? 1 : hay.includes(q) || kana(hay).includes(qk) ? 2 : q.length >= 2 && [...q].filter((ch) => hay.includes(ch)).length >= Math.ceil(q.length * 0.7) ? 1 : 0;
            return { c, cu, score };
          })
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score || b.c.updatedAt.localeCompare(a.c.updatedAt))
          .slice(0, Math.min(Number(v.limit ?? 15), 40));
        if (!rows.length) return ok("見つかりませんでした。名字だけ・ひらがな・電話番号などで探し直してください。");
        return ok(rows.map(({ c, cu, score }) => ({ caseId: c.id, customer: cu?.name, kana: cu?.kana, title: c.title, status: c.status, phone: cu?.phone, address: cu?.address, nextAction: c.nextActionDate ? `${c.nextActionDate} ${c.nextAction ?? ""}` : undefined, heat: c.heat, match: score === 2 ? "一致" : "似ている" })));
      }
      case "get_case": {
        const { c, cu } = needCase(v.caseId);
        const ests = s.estimates.filter((e) => e.caseId === c.id);
        const con = s.contracts.find((x) => x.caseId === c.id);
        const sheet = s.siteSheets.find((x) => x.caseId === c.id);
        return ok({
          caseId: c.id,
          customer: cu?.name,
          phone: cu?.phone,
          address: cu?.address,
          title: c.title,
          status: c.status,
          source: c.source,
          inquiryDate: c.inquiryDate,
          sales: userName(c.salesUserId),
          heat: c.heat,
          nextAction: c.nextActionDate ? `${c.nextActionDate} ${c.nextAction ?? ""}` : undefined,
          memo: c.memo,
          contacts: s.contacts
            .filter((x) => x.caseId === c.id)
            .sort((a, b) => b.at.localeCompare(a.at))
            .slice(0, 8)
            .map((x) => ({ at: x.at.slice(0, 10), channel: x.channel, note: x.note, reaction: x.reaction, by: userName(x.userId) })),
          estimates: ests.map((e) => ({ title: e.title, status: e.status })),
          contract: con ? { status: con.status, start: con.startDate, end: con.endDate, totalTaxIncluded: con.total } : undefined,
          siteSteps: sheet ? sheet.steps.filter((x) => !x.excluded).map((x) => `${x.name}${x.done ? `（完了 ${x.done}）` : x.planned ? `（予定 ${x.planned}）` : ""}`) : undefined,
          tasks: s.tasks.filter((t) => t.caseId === c.id && !t.done).map((t) => ({ taskId: t.id, title: t.title, due: t.due, who: userName(t.assigneeId) })),
        });
      }
      case "list_tasks": {
        const who = v.who ?? "me";
        const list = s.tasks
          .filter((t) => (v.includeDone ? true : !t.done))
          .filter((t) => (who === "all" ? true : who === "requested" ? t.requestedById === s.currentUserId && t.assigneeId !== s.currentUserId : t.assigneeId === s.currentUserId))
          .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"))
          .slice(0, 40);
        return ok(list.length ? list.map((t) => ({ taskId: t.id, title: t.title, due: t.due, who: userName(t.assigneeId), from: userName(t.requestedById), case: t.caseId ? caseRow(t.caseId)?.name : undefined, done: t.done || undefined, priority: t.priority })) : "タスクはありません");
      }
      case "list_followups": {
        const today = todayIso();
        const lim = new Date(Date.now() + Number(v.days ?? 7) * 864e5).toISOString().slice(0, 10);
        const list = visibleCases(s)
          .filter((c) => c.nextActionDate && c.nextActionDate <= lim && !["失注", "完工"].includes(c.status))
          .sort((a, b) => a.nextActionDate!.localeCompare(b.nextActionDate!))
          .slice(0, 30)
          .map((c) => ({ caseId: c.id, customer: caseRow(c.id)?.name, date: c.nextActionDate, todo: c.nextAction, status: c.status, overdue: c.nextActionDate! < today || undefined }));
        return ok(list.length ? list : "予定のある追客はありません");
      }
      case "sales_summary": {
        const k = computeSalesKpi({ cases: visibleCases(s), contracts: s.contracts, estimates: s.estimates, andonTracks: s.andonTracks, customers: s.customers });
        const n = (c: { ids: string[] }) => c.ids.length;
        return ok({
          month: k.month,
          thisMonth: { inquiries: n(k.flash.cases.cur), estimates: n(k.flash.estimates.cur), contracts: n(k.flash.contracts.cur), contractRate: k.rate.cur, contractAmountTaxExcluded: k.results.contracts.amount, completions: n(k.results.completions), completionAmountTaxExcluded: k.results.completions.amount },
          past3MonthsTotal: { inquiries: n(k.flash.cases.past), estimates: n(k.flash.estimates.past), contracts: n(k.flash.contracts.past), contractRate: k.rate.past },
        });
      }
      case "list_staff":
        return ok(s.users.map((u) => ({ id: u.id, name: u.name, role: u.role, me: u.id === s.currentUserId || undefined })));
      case "search_stock": {
        const snap = peekSnapshot();
        if (!snap) return ng("在庫（スマートストック）を読み込めていません。在庫の画面を一度開いてください");
        const q = norm(String(v.query ?? ""));
        const items = snap.items
          .filter((it) => !q || norm([it.colorCode, it.colorName, it.paintName, it.category, it.note].filter(Boolean).join(" ")).includes(q))
          .sort((a, b) => a.stock - (a.minStock ?? 0) - (b.stock - (b.minStock ?? 0)))
          .slice(0, 25);
        return ok(items.length ? items.map((it) => ({ itemId: it.id, code: it.colorCode, name: it.colorName, paint: it.paintName, stock: it.stock, unit: it.unit, min: it.minStock, place: it.note })) : "見つかりませんでした");
      }
      case "open_page": {
        const p = String(v.path).trim();
        if (!PATH_OK.test(p)) return ng("その画面は開けません。説明にあるパスを使ってください");
        const m = p.match(/^\/cases\/([\w-]+)/);
        if (m && m[1] !== "new") needCase(m[1]);
        return { result: `${v.label ?? p} を開きました`, href: p, done: `${v.label ?? "画面"}を開きました` };
      }
      // ───── 変える ─────
      case "create_inquiry": {
        if (!v.force) {
          const hits = await checkDuplicates({ name: String(v.customerName), phone: v.phone as string | undefined, address: v.address as string | undefined }).catch(() => []);
          if (hits.length)
            return ng(
              `同じ人と思われる案件がすでにあるので、登録していません：${hits
                .map((h) => `${h.label}（${h.kind === "nos" ? `このシステム caseId=${h.caseId}` : h.kind === "andon" ? "ANDON" : "旧COATEX"}・${h.detail}）`)
                .join(" / ")}。既存の案件を使うか、別人なので新しく登録するか（force=true）を人に聞いてください。`,
            );
        }
        const r = runAssistantAction({ kind: "createInquiry", customerName: String(v.customerName), phone: v.phone as string, address: v.address as string, source: v.source as never, note: v.note as string, title: v.title as string });
        return { result: `${r.message}（${r.href}）`, done: r.message };
      }
      case "log_contact": {
        const { c, name: nm } = needCase(v.caseId);
        logContact(c.id, { channel: v.channel as never, note: String(v.note), reaction: v.reaction as never, nextActionDate: v.nextActionDate as string, nextAction: v.nextAction as string });
        const msg = `${nm}様の連絡を記録しました${v.nextActionDate ? `（次回 ${v.nextActionDate}）` : ""}`;
        return { result: msg, done: msg };
      }
      case "set_next_action": {
        const { c, name: nm } = needCase(v.caseId);
        setNextAction(c.id, String(v.date), String(v.text));
        return { result: "設定しました", done: `${nm}様の次回予定を ${v.date} にしました` };
      }
      case "set_status": {
        const { c, name: nm } = needCase(v.caseId);
        setCaseStatus(c.id, v.status as never, v.lostReason as string);
        return { result: `ステータスを${v.status}にしました${v.status === "契約" ? "。契約の手続き（契約日・金額）は契約の画面で人が行います" : ""}`, done: `${nm}様を「${v.status}」にしました` };
      }
      case "set_heat": {
        const { c, name: nm } = needCase(v.caseId);
        update((d) => {
          const x = d.cases.find((y) => y.id === c.id);
          if (x) x.heat = v.heat as "A" | "B" | "C";
        });
        return { result: "変えました", done: `${nm}様の見込み度を ${v.heat} にしました` };
      }
      case "add_case_memo": {
        const { c, name: nm } = needCase(v.caseId);
        const stamp = `【${todayIso()} ${me?.name ?? ""}】${String(v.text).trim()}`;
        update(
          (d) => {
            const x = d.cases.find((y) => y.id === c.id);
            if (x) Object.assign(x, { memo: x.memo ? `${x.memo}\n${stamp}` : stamp, updatedAt: nowIso() });
          },
          { action: "ソラでメモを追加", entity: "case", entityId: c.id, detail: String(v.text).slice(0, 80) },
        );
        return { result: "書き足しました", done: `${nm}様のメモに書き足しました` };
      }
      case "add_task": {
        if (v.assigneeId && !s.users.some((u) => u.id === v.assigneeId)) return ng("その社員IDはいません。list_staff で調べてください");
        if (v.caseId) needCase(v.caseId);
        addTask({ title: String(v.title), due: v.due as string, assigneeId: v.assigneeId as string, caseId: v.caseId as string, note: v.note as string, priority: v.priority as never });
        const who = v.assigneeId && v.assigneeId !== s.currentUserId ? `${userName(String(v.assigneeId))}さんに` : "";
        return { result: "作りました", done: `${who}タスク「${v.title}」を作りました${v.due ? `（期限 ${v.due}）` : ""}` };
      }
      case "complete_task": {
        const t = s.tasks.find((x) => x.id === v.taskId);
        if (!t) return ng("そのタスクは見つかりません。list_tasks で調べてください");
        if (!t.done) toggleTaskDone(t.id);
        return { result: "完了にしました", done: `タスク「${t.title}」を完了にしました` };
      }
      case "record_site_progress": {
        const { c, name: nm } = needCase(v.caseId);
        const d = readDailyFor(s, String(v.text), todayIso(), c.id);
        if (!d) return ng("この案件は日報の対象（契約済みの現場）ではありません");
        if (!d.read.doneSteps.length) return ng(`どの工程か読み取れませんでした。この現場の工程：${(d.site.sheet?.steps ?? []).filter((x) => !x.excluded).map((x) => x.name).join("、")}。工程名を使って text を言い直してください`);
        const names = saveDaily(c.id, d.read.doneSteps.map((x) => x.no), todayIso(), String(v.text), me?.name ?? "");
        return { result: `完了にした工程：${names.join("・") || "（なし）"}`, done: `${nm}様邸：${names.join("・")} を今日の日付で完了にしました` };
      }
      case "stock_move": {
        const it = peekSnapshot()?.items.find((x) => x.id === v.itemId);
        if (!it) return ng("その品目IDは見つかりません。search_stock で調べてください");
        await stockMove(it.id, v.type as "in" | "out", Number(v.amount), String(v.reason ?? "ソラで記録"));
        const msg = `${it.colorCode} ${it.colorName} を ${v.amount}${it.unit} ${v.type === "in" ? "入庫" : "出庫"}しました`;
        return { result: msg, done: msg };
      }
      case "current_page_action": {
        const p = pageProposals(String(v.instruction));
        if (!p.proposals.length) return ng(p.notes.join(" ") || `いまの画面（${ctx.currentPath}）では、その操作はできません`);
        const msgs = p.proposals.filter((x) => x.checked !== false).map((x) => x.run());
        return { result: msgs.join(" / "), done: msgs.join(" / ") };
      }
    }
    return ng(`知らない道具です：${name}`);
  } catch (e) {
    return ng(e instanceof Error ? e.message : String(e));
  }
}

/** AIに渡す「いまの状況」（毎回変わる部分） */
export function agentContext(currentPath: string): string {
  const s = getState();
  const me = s.users.find((u) => u.id === s.currentUserId);
  const d = new Date();
  const wd = "日月火水木金土"[d.getDay()];
  const m = currentPath.match(/^\/cases\/([\w-]+)/);
  const cur = m ? caseRow(m[1]) : null;
  return [
    `今日：${todayIso()}（${wd}曜日）`,
    `話している人：${me?.name ?? "不明"}（社員ID ${s.currentUserId}）`,
    `会社：${s.company.companyName ?? ""}`,
    `いま開いている画面：${currentPath}`,
    cur ? `いま開いている案件：caseId=${cur.c.id} ${cur.name}様 「${cur.c.title}」 ${cur.c.status}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
