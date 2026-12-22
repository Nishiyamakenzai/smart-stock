/**
 * 経営管理（旧COATEXとつながっている案件）で、同じお客様の契約が2つになっているものを見つける。
 * もともと旧COATEX・ANDONに入っていた案件を、このシステムで新しく契約処理すると、
 * 「このシステムの契約から作った案件」と「前からある案件」が両方できてしまうため。
 */
import type { MqProject } from "./mq";
import { sameName } from "./extsync";

export interface MqDup {
  key: string;
  /** このシステムの契約から作った案件 */
  mine: MqProject;
  /** 前からある同じお客様の案件（旧COATEX・手入力） */
  others: MqProject[];
}

export function findMqDups(projects: MqProject[], notDup: string[] = []): MqDup[] {
  const skip = new Set(notDup);
  const out: MqDup[] = [];
  for (const mine of projects) {
    if (!mine.contractId) continue;
    const others = projects.filter((o) => o.id !== mine.id && !o.contractId && Math.abs(o.fy - mine.fy) <= 1 && !skip.has(`${mine.id}|${o.id}`) && sameName(o.name, mine.name));
    if (others.length) out.push({ key: `${mine.id}|${others.map((o) => o.id).sort().join(",")}`, mine, others });
  }
  return out;
}
