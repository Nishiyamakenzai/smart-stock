import { z } from "zod";
import { assertSameOrigin, httpError, joinCompany, signupCompany } from "@/lib/server/auth";

const pw = z.string().min(8, "パスワードは8文字以上にしてください").max(200);
const Company = z.object({
  mode: z.literal("company"),
  companyName: z.string().trim().min(1, "会社名を入れてください").max(80),
  companyCode: z.string().trim().min(3, "会社IDは3文字以上にしてください").max(20),
  name: z.string().trim().min(1, "お名前を入れてください").max(50),
  loginId: z.string().trim().min(3, "ログインIDは3文字以上にしてください").max(60),
  email: z.string().trim().email("メールアドレスの形が正しくありません").max(200).optional().or(z.literal("")),
  password: pw,
});
const Join = z.object({
  mode: z.literal("join"),
  companyCode: z.string().trim().min(1, "会社IDを入れてください").max(20),
  name: z.string().trim().min(1, "お名前を入れてください").max(50),
  loginId: z.string().trim().min(3, "ログインIDは3文字以上にしてください").max(60),
  email: z.string().trim().email("メールアドレスの形が正しくありません").max(200).optional().or(z.literal("")),
  password: pw,
});
const Input = z.discriminatedUnion("mode", [Company, Join]);

/** 新しく登録：会社を作る（作った人が管理者）／会社に参加する（管理者の承認後に使える） */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const p = Input.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: p.error.issues[0]?.message ?? "入力が正しくありません" }, { status: 400 });
    const v = p.data;
    const member = v.mode === "company" ? await signupCompany({ ...v, email: v.email || undefined }) : await joinCompany({ ...v, email: v.email || undefined });
    return Response.json({ member });
  } catch (e) {
    return httpError(e);
  }
}
