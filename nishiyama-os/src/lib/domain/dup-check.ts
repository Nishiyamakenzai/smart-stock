/**
 * 案件を新しく登録する前に、同じお客様の案件がすでに無いかを探す（NOS・ANDON・COATEX）
 * ダブって登録すると ANDON・COATEX にも同じ案件が2つできてしまうため、登録前に知らせる。
 */
import { sameName } from "./extsync";

export type DupHit =
  | { kind: "nos"; caseId: string; label: string; detail: string; fromAndon: boolean }
  | { kind: "andon"; extId: string; label: string; detail: string }
  | { kind: "coatex"; mqProjectId: string; label: string; detail: string };

export interface DupInput {
  name: string;
  phone?: string;
  address?: string;
}

interface Ctx {
  cases: { id: string; customerId: string; title: string; status: string }[];
  customers: { id: string; name: string; phone?: string; address?: string }[];
  /** ANDONの案件（つながっていれば）。null＝読めなかった */
  andon?: { id: string | number; name?: unknown; customer_name?: unknown; address?: unknown; status?: unknown }[] | null;
  /** すでにこちらの案件とつながっている ANDON の案件ID */
  andonLinked?: Set<string>;
  mqProjects: { id: string; name: string; fy: number; month: number; p: number; contractId?: string; caseId?: string; ext?: { id: number } }[];
}

const digits = (s?: string) => (s ?? "").replace(/\D/g, "");
const addrKey = (s?: string) => (s ?? "").normalize("NFKC").replace(/[\s　]/g, "").replace(/^山梨県/, "").replace(/[-ー－‐]/g, "-");

export function findDuplicates(input: DupInput, ctx: Ctx): DupHit[] {
  const name = input.name.trim();
  const phone = digits(input.phone);
  const addr = addrKey(input.address);
  const out: DupHit[] = [];
  const sameAddr = (a?: string) => addr.length >= 8 && !!a && addrKey(a).length >= 8 && (addrKey(a).startsWith(addr) || addr.startsWith(addrKey(a)));

  // NOS（ANDONから取り込んだ案件もここに入っている）
  for (const cu of ctx.customers) {
    const hit = sameName(cu.name, name) || (phone.length >= 6 && digits(cu.phone) === phone) || sameAddr(cu.address);
    if (!hit) continue;
    for (const c of ctx.cases.filter((x) => x.customerId === cu.id)) {
      const fromAndon = c.id.startsWith("cs-ax-");
      out.push({ kind: "nos", caseId: c.id, label: c.title, detail: `${fromAndon ? "ANDONから取り込んだ案件" : "このシステムの案件"}・${c.status}${cu.phone ? `・${cu.phone}` : ""}`, fromAndon });
    }
  }
  // ANDON（まだこちらに取り込んでいない案件）
  const imported = new Set(ctx.cases.filter((c) => c.id.startsWith("cs-ax-")).map((c) => c.id.slice(6)));
  for (const x of ctx.andon ?? []) {
    const id = String(x.id);
    if (imported.has(id) || ctx.andonLinked?.has(id)) continue;
    if (!(sameName(String(x.name ?? ""), name) || sameName(String(x.customer_name ?? ""), name) || sameAddr(String(x.address ?? "")))) continue;
    out.push({ kind: "andon", extId: id, label: String(x.name ?? x.customer_name ?? ""), detail: `ANDONにある案件${x.status ? `・${String(x.status)}` : ""}` });
  }
  // COATEX（経営管理）にあって、まだ契約とつながっていない案件
  for (const p of ctx.mqProjects) {
    if (p.contractId || p.caseId || !sameName(p.name, name)) continue;
    out.push({ kind: "coatex", mqProjectId: p.id, label: p.name, detail: `旧COATEX（経営管理）の案件・${p.fy}年度 ${p.month}月・${p.p}万円${p.ext?.id ? "" : "（旧COATEXに未登録）"}` });
  }
  return out;
}
