import { describe, expect, it } from "vitest";
import { findMqDups } from "./mq-dup";
import { caseFacts, computeSalesKpi } from "./sales-kpi";
import { newV, type MqProject } from "./mq";
import type { AndonTrack } from "./andon";
import type { Case, Contract, Customer } from "./types";

const mq = (id: string, name: string, p: Partial<MqProject> = {}): MqProject => ({ id, fy: 2027, name, month: 1, p: 100, v: newV(), status: "契約済", createdAt: "", updatedAt: "", ...p });
const c = (id: string, cu: string, p: Partial<Case> = {}): Case => ({ id, storeId: "s", customerId: cu, propertyId: `pr-${id}`, title: "架空", status: "契約", salesUserId: "u", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", ...p });
const DEC = new Date("2026-12-22T03:00:00Z");

describe("経営管理の契約のダブり", () => {
  it("このシステムの契約から作った案件と、前からある同じお客様の案件を見つける", () => {
    const ps = [mq("mq-ctr1", "架空太郎様邸 外壁塗装", { contractId: "ctr1" }), mq("cx-9", "都留市　架空太郎様邸", { ext: { id: 9, base: "x" } }), mq("cx-10", "別人花子様邸")];
    const d = findMqDups(ps);
    expect(d).toHaveLength(1);
    expect(d[0]!.others.map((o) => o.id)).toEqual(["cx-9"]);
    expect(findMqDups(ps, ["mq-ctr1|cx-9"])).toHaveLength(0); // 両方残すにしたもの
  });
  it("前からある案件どうし・期が離れたものはダブりにしない", () => {
    expect(findMqDups([mq("a", "架空太郎様邸"), mq("b", "架空太郎様邸")])).toHaveLength(0);
    expect(findMqDups([mq("a", "架空太郎様邸", { contractId: "k" }), mq("b", "架空太郎様邸", { fy: 2024 })])).toHaveLength(0);
  });
});

describe("営業速報：契約の数え方", () => {
  const customers = [{ id: "cu1", name: "架空 太郎" }, { id: "cu2", name: "架空太郎様" }] as Customer[];
  it("同じお客様の案件が2つ（ANDONから・こちら）あっても契約は1件", () => {
    const cases = [c("ax", "cu1"), c("nos", "cu2")];
    const contracts = [{ id: "k", caseId: "nos", status: "締結済", contractDate: "2026-12-10", contractDateSet: true, subtotal: 1_000_000 }] as Contract[];
    const andonTracks = [{ id: "t", caseId: "ax", status: "進行中", processes: [], logs: [], createdAt: "", updatedAt: "", wonAt: "2026-12-05", contractAmount: 1_100_000 }] as AndonTrack[];
    const k = computeSalesKpi({ cases, contracts, estimates: [], andonTracks, customers }, DEC);
    expect(k.flash.contracts.cur.ids).toHaveLength(1);
  });
  it("契約日を入れずに作った古い契約は、ANDONで先に成約した日を使う", () => {
    const cs = c("a", "cu1");
    const t = { id: "t", caseId: "a", status: "進行中", processes: [], logs: [], createdAt: "", updatedAt: "", wonAt: "2026-11-20" } as AndonTrack;
    const old = { id: "k", caseId: "a", status: "締結済", contractDate: "2026-12-20", subtotal: 1 } as Contract;
    expect(caseFacts(cs, { cases: [cs], contracts: [old], estimates: [], andonTracks: [t] }).contract?.date).toBe("2026-11-20");
    // 契約日を入れた契約は、その日
    expect(caseFacts(cs, { cases: [cs], contracts: [{ ...old, contractDateSet: true }], estimates: [], andonTracks: [t] }).contract?.date).toBe("2026-12-20");
  });
});
