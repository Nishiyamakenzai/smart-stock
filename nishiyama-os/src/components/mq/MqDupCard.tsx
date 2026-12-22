"use client";
/**
 * 経営管理で同じお客様の契約が2つになっているときの警告。
 * 前からある案件（旧COATEX・ANDONから）と、このシステムで契約処理して自動で作った案件の両方があると、売上がダブるため。
 */
import { useAppState } from "@/lib/store/state";
import { useMe } from "@/lib/store/selectors";
import { deleteMqProject, dismissMqDup, mergeMqDup } from "@/lib/store/actions-mq";
import { findMqDups } from "@/lib/domain/mq-dup";
import { MS, fyLabel, type MqProject } from "@/lib/domain/mq";
import { Badge, Button, Callout, Card } from "@/components/ui";

const line = (p: MqProject) => `${fyLabel(p.fy)} ${MS[p.month]}計上 ・ ${p.p.toLocaleString()}万円${p.contractDate ? ` ・ 契約 ${p.contractDate.replace("-", "年")}月` : ""}`;

export function MqDupCard({ caseId }: { caseId?: string }) {
  const s = useAppState();
  const { can } = useMe();
  if (!s || !can("mq.view")) return null;
  const dups = findMqDups(s.mqProjects, s.settings.mqNotDup).filter((d) => !caseId || d.mine.caseId === caseId);
  if (!dups.length) return null;
  const edit = can("estimate.approve");
  const run = (f: () => void) => {
    try {
      f();
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Card title={`⚠ 契約がダブっています（${dups.length}件）`} className="border-danger">
      <Callout tone="danger">
        同じお客様の契約が、経営管理に2つあります。旧COATEX・ANDONにもともと入っていた案件を、このシステムで契約処理したためです。このままだと売上が2重に数えられます。どちらかを消してください。
      </Callout>
      <ul className="mt-3 space-y-3">
        {dups.map((d) => (
          <li key={d.key} className="rounded-2xl border border-line p-3">
            <div className="text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="info">このシステムの契約から</Badge>
                <b>{d.mine.name}</b>
              </div>
              <div className="num mt-0.5 text-xs text-muted">{line(d.mine)}</div>
            </div>
            {d.others.map((o) => (
              <div key={o.id} className="mt-3 border-t border-line pt-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand">{o.ext?.id ? "前からある（旧COATEX）" : "前からある（手入力）"}</Badge>
                  <b>{o.name}</b>
                </div>
                <div className="num mt-0.5 text-xs text-muted">{line(o)}</div>
                {edit ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        confirm(`「${d.mine.name}」（このシステムの契約から自動で作った方）を消して、前からある「${o.name}」1つにします。\n金額などは、このシステムの契約の内容にそろえます。よろしいですか？`) &&
                        run(() => mergeMqDup(d.mine.id, o.id))
                      }
                    >
                      1つにまとめる（自動で作った方を消す）
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => confirm(`前からある「${o.name}」を削除します（旧COATEXからも消えます）。よろしいですか？`) && run(() => deleteMqProject(o.id))}
                    >
                      前からある方を消す
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => confirm("別の工事として、両方残しますか？（この警告は出なくなります）") && dismissMqDup(d.mine.id, o.id)}>
                      別の工事なので両方残す
                    </Button>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-warn">店長・管理者に消してもらってください。</p>
                )}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </Card>
  );
}
