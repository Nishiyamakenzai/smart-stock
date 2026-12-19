/**
 * LINE / 公式LINE に送る文面づくり。
 * - 送信は必ず人が確認してボタンを押す（自動送信はしない）。
 * - 個人のLINE：LINEアプリを文面入りで開く（相手を選んで送るだけ）。
 * - 公式LINE：Messaging API（公式の仕組み）で、紐付けたお客様に「確認して送信」。
 */
export type LinePurpose = "現地調査の日程" | "現地調査のお礼" | "報告書・見積のご案内" | "見積フォロー" | "ご契約のお礼" | "着工のご案内" | "工事完了のご報告" | "請求書のご案内" | "領収書の送付" | "点検のご案内" | "口コミのお願い" | "自由に書く";

export const LINE_PURPOSES: LinePurpose[] = ["現地調査の日程", "現地調査のお礼", "報告書・見積のご案内", "見積フォロー", "ご契約のお礼", "着工のご案内", "工事完了のご報告", "請求書のご案内", "領収書の送付", "点検のご案内", "口コミのお願い", "自由に書く"];

export interface LineVars {
  customerName: string;
  staffName: string;
  brandName: string;
  companyName?: string;
  caseTitle?: string;
  date?: string; // 日程・着工日など（自由な文字）
  amount?: number; // 請求額（税込）
  dueDate?: string; // 支払期日
  reviewUrl?: string;
  companyPhone?: string;
}

const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");

export function lineTemplate(p: LinePurpose, v: LineVars): string {
  const name = v.customerName.replace(/\s*様$/, "");
  const sign = `\n\n${v.brandName}${v.staffName ? `\n担当：${v.staffName}` : ""}${v.companyPhone ? `\nTEL ${v.companyPhone}` : ""}`;
  const head = `${name}様\n\n`;
  switch (p) {
    case "現地調査の日程":
      return `${head}お問い合わせいただきありがとうございます。\n建物の無料診断（現地調査）にお伺いする日程をご相談させてください。${v.date ? `\n\n・${v.date}\n\nこちらのご都合はいかがでしょうか。` : "\n\nご都合のよい日時を2〜3つお知らせいただけますと幸いです。"}\n所要時間は1時間ほどで、お立ち会いは最初と最後だけで大丈夫です。${sign}`;
    case "現地調査のお礼":
      return `${head}本日はお忙しいところ、建物診断のお時間をいただきありがとうございました。\n調査の結果は写真付きの報告書にまとめ、分かりやすくご説明いたします。\nお気づきの点があれば、いつでもお気軽にご連絡ください。${sign}`;
    case "報告書・見積のご案内":
      return `${head}お待たせいたしました。建物診断の報告書とお見積りがまとまりました。${v.date ? `\n\n${v.date}にご説明に伺いたいのですが、ご都合はいかがでしょうか。` : "\n\nご説明に伺う日時のご希望をお知らせください。"}\n写真をお見せしながら、今必要な工事と、まだ先でよい工事を分けてご説明いたします。${sign}`;
    case "見積フォロー":
      return `${head}お世話になっております。先日お渡ししたお見積りについて、ご不明な点はございませんでしょうか。\nプランの違いや塗料の持ち、ご予算に合わせた調整など、遠慮なくご相談ください。${sign}`;
    case "ご契約のお礼":
      return `${head}この度は${v.caseTitle ? `「${v.caseTitle}」を` : ""}ご契約いただき、誠にありがとうございます。\n着工前にはご近所様へのご挨拶と、工程のご説明に伺います。\n工事中も作業内容をご報告いたしますので、安心してお任せください。${sign}`;
    case "着工のご案内":
      return `${head}いよいよ工事が始まります。${v.date ? `\n着工日：${v.date}` : ""}\n\n・足場の組立て日は少し音が出ます\n・洗濯物は工事中は室内干しをおすすめします\n・お車の移動が必要な日は前日にご連絡します\n\nご不明な点は、いつでもこちらのLINEにどうぞ。${sign}`;
    case "工事完了のご報告":
      return `${head}おかげさまで工事が完了いたしました。ご協力いただき、誠にありがとうございました。\n仕上がりで気になる箇所がございましたら、どんな小さなことでもお知らせください。\n今後も定期点検でお伺いいたします。${sign}`;
    case "請求書のご案内":
      return `${head}${v.caseTitle ? `「${v.caseTitle}」の` : ""}ご請求書をお送りいたします。${v.amount ? `\n\nご請求額：${yen(v.amount)}円（税込）` : ""}${v.dueDate ? `\nお支払期日：${v.dueDate}` : ""}\n\nお振込先は請求書に記載しております。ご確認のほど、よろしくお願いいたします。${sign}`;
    case "領収書の送付":
      return `${head}ご入金を確認いたしました。誠にありがとうございます。\n領収書（電子）をお送りいたします。紙の領収書が必要な場合はお申し付けください。${sign}`;
    case "点検のご案内":
      return `${head}その後、お住まいの調子はいかがでしょうか。\n工事から一定期間が経ちましたので、無料の定期点検にお伺いしたいと思います。${v.date ? `\n\n・${v.date}\n\nご都合はいかがでしょうか。` : "\nご都合のよい日時をお知らせください。"}${sign}`;
    case "口コミのお願い":
      return `${head}この度は工事をお任せいただき、ありがとうございました。\nもしよろしければ、ご感想をGoogleの口コミでお聞かせいただけないでしょうか。今後の励みになります。${v.reviewUrl ? `\n${v.reviewUrl}` : ""}${sign}`;
    case "自由に書く":
      return `${head}${sign.trim() ? `\n${sign.trim()}` : ""}`;
  }
}

/** LINEアプリを文面入りで開く（相手を選んで送るだけ）。PCでは LINE のページが開く */
export function lineShareUrl(text: string): string {
  return `https://line.me/R/share?text=${encodeURIComponent(text)}`;
}

/** 公式LINE（LINE Official Account Manager）のチャット画面 */
export const OA_CHAT_URL = "https://chat.line.biz/";

/** LINE の1吹き出しの上限 */
export const LINE_MAX = 5000;

/** 案件の状況から、最初に選んでおく用件 */
export function defaultPurpose(status: string): LinePurpose {
  switch (status) {
    case "問合せ":
      return "現地調査の日程";
    case "現地調査":
      return "現地調査のお礼";
    case "診断書作成":
    case "見積作成":
      return "報告書・見積のご案内";
    case "提出済":
    case "商談中":
      return "見積フォロー";
    case "契約":
      return "ご契約のお礼";
    case "施工中":
      return "着工のご案内";
    case "完工":
      return "工事完了のご報告";
    default:
      return "自由に書く";
  }
}

/** Webhook の署名確認（HMAC-SHA256, base64） — サーバーで使う */
export async function verifyLineSignature(secret: string, body: string, signature: string): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  let bin = "";
  for (const b of mac) bin += String.fromCharCode(b);
  const want = btoa(bin);
  if (want.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
