"use client";
/** 案件進捗：新規案件登録（登録するとすぐに「初回対応」「案件登録」が自動で完了になる） */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createAndonCase } from "@/lib/store/actions-andon";
import type { InquirySource } from "@/lib/domain/types";
import { todayIso } from "@/lib/util/id";
import { Button, Card, PageHeader } from "@/components/ui";
import { AndonInfoFields, type EditVals } from "@/components/andon/InfoFields";

export default function AndonNewPage() {
  const router = useRouter();
  const [v, setV] = useState<EditVals>({ title: "", customerName: "", inquiryDate: todayIso(), source: "", address: "", builtYear: null, customerAgeRange: "", workContent: "", constructionPeriod: "契約後入力" });
  const ok = v.title.trim() && v.customerName.trim();
  const save = () => {
    const id = createAndonCase({
      title: v.title.trim(),
      customerName: v.customerName.trim(),
      inquiryDate: v.inquiryDate,
      source: (v.source || undefined) as InquirySource | undefined,
      address: v.address.trim(),
      builtYear: v.builtYear ?? undefined,
      customerAgeRange: v.customerAgeRange.trim(),
      workContent: v.workContent.trim(),
      constructionPeriod: v.constructionPeriod.trim() === "契約後入力" ? "" : v.constructionPeriod.trim(),
    });
    router.push(`/cases/${id}/andon`);
  };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="🏮 新規案件登録" subtitle="お客様・物件・案件をまとめて登録し、工程表を作ります" back={{ href: "/andon", label: "案件進捗" }} />
      <Card>
        <AndonInfoFields v={v} set={(p) => setV((x) => ({ ...x, ...p }))} />
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={() => router.push("/andon")}>やめる</Button>
          <Button variant="primary" disabled={!ok} onClick={save}>
            登録する
          </Button>
        </div>
      </Card>
    </div>
  );
}
