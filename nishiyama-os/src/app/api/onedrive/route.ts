/**
 * OneDrive / SharePoint のファイルを見る・保存する入口（Microsoft Graph 経由）。
 * - クラウド運用ではログインした社員だけが使える。アプリ登録・サインイン・ライブラリの選択は管理者だけ。
 * - 中身を読む・書くのは管理者が選んだライブラリの中だけ（ライブラリIDは端末から受け取らない）。
 * - 削除や上書きはしない（同じ名前があれば自動で別名にして保存する）。
 */
import { z } from "zod";
import { cloudEnabled } from "@/lib/server/db";
import { assertSameOrigin, HttpError, httpError, requireMember } from "@/lib/server/auth";
import { accessToken, callbackUrl, graph, loadSecret, msApp, saveSecret, type MsRoot, type MsSaved } from "@/lib/server/msgraph";
import { can } from "@/lib/domain/permissions";
import { cleanFileName, mapItem, type OdItem } from "@/lib/domain/onedrive";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ItemId = z.string().regex(/^[A-Za-z0-9!_.\-]{1,200}$/);
const Path = z.string().max(1000).refine((p) => !p.split("/").some((s) => s === ".." || s === "."), "不正なパス");
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("app.save"), clientId: z.string().trim().regex(/^[0-9a-f-]{36}$/i), tenant: z.string().trim().max(100).regex(/^[A-Za-z0-9.\-]+$/), secret: z.string().max(500).optional() }),
  z.object({ action: z.literal("app.clear") }),
  z.object({ action: z.literal("disconnect") }),
  z.object({ action: z.literal("sites"), q: z.string().max(100) }),
  z.object({ action: z.literal("drives"), siteId: z.union([z.literal("me"), z.string().regex(/^[A-Za-z0-9.,\-]{1,300}$/)]) }),
  z.object({ action: z.literal("setRoot"), driveId: z.string().regex(/^[A-Za-z0-9!_\-]{1,200}$/), siteName: z.string().max(200).optional() }),
  z.object({ action: z.literal("list"), itemId: ItemId.optional(), path: Path.optional() }),
  z.object({ action: z.literal("search"), q: z.string().trim().min(1).max(100) }),
  z.object({ action: z.literal("preview"), itemId: ItemId }),
  z.object({ action: z.literal("mkdir"), parentId: ItemId, name: z.string().max(200) }),
  z.object({ action: z.literal("uploadStart"), parentId: ItemId, name: z.string().max(200), size: z.number().int().min(1).max(250 * 1024 * 1024) }),
]);

const SELECT = "id,name,size,folder,file,lastModifiedDateTime,lastModifiedBy,webUrl,parentReference";
const noStore = { headers: { "cache-control": "no-store" } };

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const p = Body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: "送られた内容が正しくありません" }, { status: 400 });
    const b = p.data;
    const m = cloudEnabled() ? await requireMember() : null;
    const store = m?.store_id ?? null;
    const admin = !m || can(m.role, "settings.edit");
    const needAdmin = () => {
      if (!admin) throw new HttpError(403, "OneDriveの設定は管理者だけができます");
    };

    if (b.action === "status") {
      const app = await msApp(store);
      const saved = await loadSecret<MsSaved>(store, "onedrive");
      return Response.json(
        {
          admin,
          redirectUri: callbackUrl(req),
          app: app ? { configured: true, source: app.source, clientId: app.clientId, tenant: app.tenant } : { configured: false },
          connected: !!saved?.refresh,
          account: saved?.account,
          connectedBy: saved?.connectedBy,
          connectedAt: saved?.connectedAt,
          root: saved?.root ?? null,
        },
        noStore,
      );
    }
    if (b.action === "app.save") {
      needAdmin();
      const cur = await loadSecret<{ clientId: string; tenant: string; secret: string }>(store, "ms-app");
      const secret = b.secret?.trim() || (cur?.clientId === b.clientId ? cur.secret : "");
      if (!secret) throw new HttpError(400, "クライアントシークレットを入れてください");
      await saveSecret(store, "ms-app", { clientId: b.clientId, tenant: b.tenant, secret });
      return Response.json({ ok: true });
    }
    if (b.action === "app.clear") {
      needAdmin();
      await saveSecret(store, "ms-app", null);
      return Response.json({ ok: true });
    }
    if (b.action === "disconnect") {
      needAdmin();
      await saveSecret(store, "onedrive", null);
      return Response.json({ ok: true });
    }

    const { token, saved } = await accessToken(store);

    if (b.action === "sites") {
      needAdmin();
      const r = await graph<{ value: { id: string; displayName?: string; name?: string; webUrl?: string }[] }>(token, `/sites?search=${encodeURIComponent(b.q || "*")}&$select=id,displayName,name,webUrl&$top=30`);
      return Response.json({ sites: r.value.map((s) => ({ id: s.id, name: s.displayName || s.name || "", webUrl: s.webUrl })) }, noStore);
    }
    if (b.action === "drives") {
      needAdmin();
      type D = { id: string; name: string; webUrl?: string; driveType?: string };
      const drives: D[] = b.siteId === "me" ? [await graph<D>(token, `/me/drive?$select=id,name,webUrl,driveType`)] : (await graph<{ value: D[] }>(token, `/sites/${b.siteId}/drives?$select=id,name,webUrl,driveType`)).value;
      return Response.json({ drives: drives.map((d) => ({ id: d.id, name: d.name, webUrl: d.webUrl, type: d.driveType })) }, noStore);
    }
    if (b.action === "setRoot") {
      needAdmin();
      const d = await graph<{ id: string; name: string; webUrl?: string }>(token, `/drives/${b.driveId}?$select=id,name,webUrl`);
      const root: MsRoot = { driveId: d.id, name: b.siteName ? `${b.siteName} - ${d.name}` : d.name, siteName: b.siteName, webUrl: d.webUrl };
      await saveSecret(store, "onedrive", { ...saved, root });
      return Response.json({ root }, noStore);
    }

    const root = saved.root;
    if (!root) throw new HttpError(409, "保存先のライブラリがまだ選ばれていません（管理者が選びます）");
    const D = `/drives/${root.driveId}`;
    const itemPath = (id?: string, path?: string) => (id ? `${D}/items/${id}` : path && path.replace(/^\/+|\/+$/g, "") ? `${D}/root:/${path.replace(/^\/+|\/+$/g, "").split("/").map(encodeURIComponent).join("/")}:` : `${D}/root`);

    if (b.action === "list") {
      const base = itemPath(b.itemId, b.path);
      const folder = await graph<OdItem>(token, `${base}?$select=${SELECT}`);
      if (!folder.folder) throw new HttpError(400, "フォルダではありません");
      const items: OdItem[] = [];
      let next: string | undefined = `${base}/children?$top=200&$select=${SELECT}&$expand=thumbnails($select=medium)`;
      for (let i = 0; next && i < 5; i++) {
        const r: { value: OdItem[]; "@odata.nextLink"?: string } = await graph(token, next);
        items.push(...r.value);
        next = r["@odata.nextLink"];
      }
      return Response.json({ folder: mapItem(folder, root.driveId), items: items.map((x) => mapItem(x, root.driveId)), more: !!next }, noStore);
    }
    if (b.action === "search") {
      const q = b.q.replace(/'/g, "''");
      const r = await graph<{ value: OdItem[] }>(token, `${D}/root/search(q='${encodeURIComponent(q)}')?$top=100&$select=${SELECT}`);
      return Response.json({ items: r.value.map((x) => mapItem(x, root.driveId)) }, noStore);
    }
    if (b.action === "preview") {
      const it = await graph<OdItem & { "@microsoft.graph.downloadUrl"?: string }>(token, `${D}/items/${b.itemId}`);
      const item = mapItem(it, root.driveId);
      let previewUrl: string | undefined;
      let imageUrl: string | undefined;
      if (item.kind === "image") {
        const t = await graph<{ url?: string }>(token, `${D}/items/${b.itemId}/thumbnails/0/large`).catch(() => ({}) as { url?: string });
        imageUrl = t.url ?? it["@microsoft.graph.downloadUrl"];
      } else if (!item.isFolder && item.kind !== "video" && item.kind !== "audio") {
        const pv = await graph<{ getUrl?: string }>(token, `${D}/items/${b.itemId}/preview`, { method: "POST", body: {} }).catch(() => ({}) as { getUrl?: string });
        previewUrl = pv.getUrl;
      }
      return Response.json({ item, previewUrl, imageUrl, downloadUrl: it["@microsoft.graph.downloadUrl"] }, noStore);
    }
    if (b.action === "mkdir") {
      const name = cleanFileName(b.name);
      if (!name) throw new HttpError(400, "フォルダ名を入れてください");
      const r = await graph<OdItem>(token, `${D}/items/${b.parentId}/children`, { method: "POST", body: { name, folder: {}, "@microsoft.graph.conflictBehavior": "rename" } });
      return Response.json({ item: mapItem(r, root.driveId) }, noStore);
    }
    if (b.action === "uploadStart") {
      const name = cleanFileName(b.name);
      if (!name) throw new HttpError(400, "ファイル名が正しくありません");
      const r = await graph<{ uploadUrl?: string }>(token, `${D}/items/${b.parentId}:/${encodeURIComponent(name)}:/createUploadSession`, { method: "POST", body: { item: { "@microsoft.graph.conflictBehavior": "rename" } } });
      if (!r.uploadUrl) throw new HttpError(502, "アップロードの準備ができませんでした");
      return Response.json({ uploadUrl: r.uploadUrl, name }, noStore);
    }
    throw new HttpError(400, "不明な操作です");
  } catch (e) {
    return httpError(e);
  }
}
