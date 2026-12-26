"use client";
import { DEFAULT_ANDON_CONFIG } from "../domain/andon";
/**
 * クラウド運用（ログイン・同期）
 *
 * - 端末の IndexedDB を「手元のコピー」として使い、変更はクラウドへ送る（オフラインでも入力できる）
 * - 15秒ごと・画面に戻ったとき・通信が戻ったときに、他の人の変更を取り込む
 * - 同じデータを同時に変えた場合は、後から保存した方が残る（1件ごと）
 * - 写真は Vercel Blob（非公開）に保存。手元にない写真は表示するときに取り寄せる
 */
import { useSyncExternalStore } from "react";
import { getState, hydrate, hydrateWith, peekState, resetMemory, SCHEMA_VERSION, subscribeState, update, type AppState } from "./state";
import { idb } from "./idb";
import { APPEND_ONLY, applyRow, entitiesOf, entityKey, stableHash, type Change, type RemoteRow } from "../sync/spec";
import { DEFAULT_SETTINGS, SEED_PAINTS, SEED_PLANS, SEED_WORK_ITEMS } from "../domain/masters-seed";
import { DEFAULT_GOALS } from "../domain/sales";
import type { Role, User } from "../domain/types";

export interface Member {
  user_id: string;
  email: string | null;
  login_id?: string;
  name: string;
  role: Role;
  store_id: string;
  approved: boolean;
  company_code?: string;
  company_name?: string;
}

/** この端末で前回使った会社ID（ログイン画面に入れておく） */
export function lastCompanyCode(): string {
  return safeGet("nos-company-code") ?? "";
}

export type Session = { mode: "loading" } | { mode: "local" } | { mode: "cloud"; member: Member | null } | { mode: "error"; message: string };

let session: Session = { mode: "loading" };
const sessionListeners = new Set<() => void>();
function setSession(s: Session) {
  session = s;
  for (const l of sessionListeners) l();
}
export function useSession(): Session {
  return useSyncExternalStore(
    (l) => (sessionListeners.add(l), () => void sessionListeners.delete(l)),
    () => session,
    () => session,
  );
}
/** ログインの確認（クラウドか端末だけか）が終わるのを待つ。確認前に「端末だけ」と決めつけないため */
export function sessionReady(): Promise<void> {
  if (session.mode !== "loading") return Promise.resolve();
  return new Promise((res) => {
    const l = () => {
      if (session.mode === "loading") return;
      sessionListeners.delete(l);
      res();
    };
    sessionListeners.add(l);
  });
}
export function isCloud() {
  return session.mode === "cloud";
}

// ───── 同期の状態表示 ─────
export type SyncStatus = { state: "idle" | "syncing" | "offline" | "error"; pending: number; lastAt?: string; error?: string };
let syncStatus: SyncStatus = { state: "idle", pending: 0 };
const syncListeners = new Set<() => void>();
function setSync(p: Partial<SyncStatus>) {
  syncStatus = { ...syncStatus, ...p };
  for (const l of syncListeners) l();
}
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => (syncListeners.add(l), () => void syncListeners.delete(l)),
    () => syncStatus,
    () => syncStatus,
  );
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(json.error ?? `通信エラー (${res.status})`), { status: res.status });
  return json;
}

// ───── 起動 ─────
let booted = false;
export async function boot() {
  if (booted) return;
  booted = true;
  try {
    const me = await api<{ mode: "local" } | { mode: "cloud"; member: Member | null }>("/api/auth/me");
    if (me.mode === "local") {
      setSession({ mode: "local" });
      await hydrate();
      return;
    }
    if (me.member?.approved) await startCloud(me.member);
    else setSession({ mode: "cloud", member: me.member });
  } catch (e) {
    // サーバーに届かない（オフライン）：前回ログインしたユーザーのキャッシュで起動
    const last = typeof localStorage !== "undefined" ? safeGet("nos-last-member") : null;
    if (last) {
      try {
        await startCloud(JSON.parse(last) as Member, true);
        return;
      } catch {}
    }
    setSession({ mode: "error", message: e instanceof Error ? e.message : String(e) });
  }
}

function safeGet(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function safeSet(k: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {}
}

export type SignInBody =
  | { kind: "login"; companyCode: string; loginId: string; password: string }
  | { kind: "company"; companyName: string; companyCode: string; name: string; loginId: string; email?: string; password: string }
  | { kind: "join"; companyCode: string; name: string; loginId: string; email?: string; password: string };

export async function signIn(b: SignInBody) {
  const { kind, ...body } = b;
  const r = await api<{ member: Member }>(kind === "login" ? "/api/auth/login" : "/api/auth/signup", { method: "POST", body: JSON.stringify(kind === "login" ? body : { mode: kind, ...body }) });
  if (r.member.company_code) safeSet("nos-company-code", r.member.company_code);
  if (r.member.approved) await startCloud(r.member);
  else setSession({ mode: "cloud", member: r.member });
}

/** ログアウト（all：ほかの端末も含めてすべて） */
export async function signOut(all = false) {
  // まだ送っていない変更があれば、先に送る（ログアウトでデータが消えないように）
  try {
    if (engine && navigator.onLine) await engine.run();
  } catch {}
  engine?.stop();
  engine = null;
  safeSet("nos-last-member", null);
  await api(`/api/auth/logout${all ? "?all=1" : ""}`, { method: "POST" }).catch(() => {});
  // 先にログイン画面に切り替えてから、手元のデータを片付ける（画面が空のデータを読まないように）
  setSession({ mode: "cloud", member: null });
  await resetMemory();
}

export async function refreshMe() {
  const me = await api<{ mode: "cloud"; member: Member | null }>("/api/auth/me");
  if (me.member?.approved) await startCloud(me.member);
  else setSession({ mode: "cloud", member: me.member });
}

function toUsers(members: { user_id: string; name: string; role: Role }[], storeId: string): User[] {
  return members.map((m) => ({ id: m.user_id, name: m.name, role: m.role, storeId }));
}

export async function reloadMembers() {
  const r = await api<{ members: { user_id: string; name: string; role: Role; approved: boolean; email?: string; created_at?: string }[] }>("/api/members");
  const s = peekState();
  if (s) {
    const users = toUsers(r.members.filter((m) => m.approved), s.stores[0]?.id ?? "st-fujiyoshida");
    update((d) => void (d.users = users));
  }
  return r.members;
}

/** 以前から使っている会社（西山建材工業）。ほかの会社は会社名だけ入れて始める */
const OWNER_STORE = "st-fujiyoshida";

function emptyCloudState(member: Member): AppState {
  const own = member.store_id === OWNER_STORE;
  const s = ownerEmptyState(member);
  if (!own) {
    s.company = { companyName: member.company_name ?? "", brandName: "", postalCode: "", address: "", tel: "", fax: "", invoiceNumber: "", reportFooterNote: s.company.reportFooterNote, estimateNote: s.company.estimateNote };
    s.stores = [{ id: member.store_id, name: member.company_name ?? "本店" }];
  }
  return s;
}

function ownerEmptyState(member: Member): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    env: "production",
    company: {
      companyName: "株式会社西山建材工業",
      brandName: "プロタイムズ富士吉田店",
      postalCode: "403-0004",
      address: "山梨県富士吉田市下吉田6丁目26-48",
      tel: "0120-574-348",
      fax: "050-3398-1537",
      invoiceNumber: "T9090001017877",
      reportFooterNote: "本報告書は目視・触診・計測器による調査結果に基づくもので、内部構造の状態を保証するものではありません。",
      estimateNote: "材料価格の変動により、見積有効期限後は金額が変更になる場合があります。",
    },
    stores: [{ id: member.store_id, name: "プロタイムズ富士吉田店" }],
    users: [{ id: member.user_id, name: member.name, role: member.role, storeId: member.store_id }],
    currentUserId: member.user_id,
    customers: [],
    properties: [],
    cases: [],
    surveys: [],
    media: [],
    findings: [],
    reports: [],
    estimates: [],
    workItems: [],
    paints: [],
    plans: [],
    settings: { ...DEFAULT_SETTINGS },
    priceHistory: [],
    audit: [],
    aiUsage: [],
    contacts: [],
    contracts: [],
    orders: [],
    goals: { ...DEFAULT_GOALS },
    stock: {},
    subcontractors: [],
    subOrders: [],
    siteSheets: [],
    mqProjects: [],
    mqBooks: [],
    andonTracks: [],
    tasks: [],
    promos: [],
    andonConfig: structuredClone(DEFAULT_ANDON_CONFIG),
  };
}

async function startCloud(member: Member, offline = false) {
  safeSet("nos-last-member", JSON.stringify(member));
  await hydrateWith(`cloud:${member.user_id}`, async (cached) => {
    const s = cached ?? emptyCloudState(member);
    s.currentUserId = member.user_id;
    s.env = "production";
    const me = s.users.find((u) => u.id === member.user_id);
    if (me) Object.assign(me, { name: member.name, role: member.role });
    else s.users.push({ id: member.user_id, name: member.name, role: member.role, storeId: member.store_id });
    return s;
  });
  setSession({ mode: "cloud", member });
  engine?.stop();
  engine = new SyncEngine(member);
  await engine.start(offline);
  if (!offline) void reloadMembers().catch(() => {});
}

// ───── 同期エンジン ─────
interface Meta {
  cursor: number;
  hashes: Record<string, string>;
  uploaded: Record<string, 1>;
  seeded?: boolean;
}

let engine: SyncEngine | null = null;

class SyncEngine {
  private meta: Meta = { cursor: 0, hashes: {}, uploaded: {} };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private unsub: (() => void) | null = null;
  private busy = false;
  private again = false;
  private pulls = 0;
  private stopped = false;
  private metaKey: string;

  constructor(private member: Member) {
    this.metaKey = `sync:${member.user_id}`;
  }

  async start(offline: boolean) {
    this.meta = (await idb.getState<Meta>(this.metaKey)) ?? this.meta;
    this.unsub = subscribeState(() => this.schedule());
    this.interval = setInterval(() => void this.run(), 10_000);
    window.addEventListener("online", this.onWake);
    document.addEventListener("visibilitychange", this.onWake);
    if (!offline) await this.run(true);
    else setSync({ state: "offline" });
  }

  stop() {
    this.stopped = true;
    this.unsub?.();
    if (this.interval) clearInterval(this.interval);
    if (this.timer) clearTimeout(this.timer);
    window.removeEventListener("online", this.onWake);
    document.removeEventListener("visibilitychange", this.onWake);
  }

  private onWake = () => {
    if (document.visibilityState === "visible") void this.run();
  };

  private schedule() {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    setSync({ pending: this.countPending() });
    this.timer = setTimeout(() => void this.run(), 1200);
  }

  private countPending(): number {
    const s = peekState();
    if (!s) return 0;
    let n = 0;
    for (const e of entitiesOf(s)) if (this.meta.hashes[entityKey(e.kind, e.id)] !== stableHash(e.data)) n++;
    return n;
  }

  private async saveMeta() {
    await idb.setState(this.metaKey, this.meta);
  }

  /** 送信 → 受信 → 写真アップロード */
  async run(initial = false) {
    if (this.stopped) return;
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    setSync({ state: "syncing" });
    try {
      if (initial) await this.pullAll();
      await this.pushAll();
      await this.pullAll();
      await this.uploadBlobs();
      setSync({ state: "idle", lastAt: new Date().toISOString(), error: undefined, pending: this.countPending() });
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 401 || status === 403) {
        this.stop();
        setSession({ mode: "cloud", member: status === 403 ? { ...this.member, approved: false } : null });
        return;
      }
      setSync({ state: navigator.onLine ? "error" : "offline", error: e instanceof Error ? e.message : String(e), pending: this.countPending() });
    } finally {
      this.busy = false;
      if (this.again && !this.stopped) {
        this.again = false;
        void this.run();
      }
    }
  }

  private async pushAll() {
    const s = getState();
    const current = new Map<string, { kind: string; id: string; data: unknown; h: string }>();
    for (const e of entitiesOf(s)) current.set(entityKey(e.kind, e.id), { ...e, h: stableHash(e.data) });
    const changes: (Change & { key: string; h: string | null })[] = [];
    for (const [key, e] of current) if (this.meta.hashes[key] !== e.h) changes.push({ kind: e.kind, id: e.id, data: e.data, key, h: e.h });
    for (const key of Object.keys(this.meta.hashes)) {
      if (current.has(key)) continue;
      const [kind, id] = key.split("\u0000");
      if (APPEND_ONLY.has(kind) || kind === "singleton") {
        delete this.meta.hashes[key]; // 端末で間引いただけ。クラウドからは消さない
        continue;
      }
      changes.push({ kind, id, data: null, key, h: null });
    }
    for (let i = 0; i < changes.length; i += 300) {
      const chunk = changes.slice(i, i + 300);
      const r = await api<{ accepted: number; rejected: { kind: string; id: string; reason: string }[] }>("/api/sync", {
        method: "POST",
        body: JSON.stringify({ changes: chunk.map(({ kind, id, data }) => ({ kind, id, data })) }),
      });
      // 消すのを止められたもの（大量削除の防止）は、クラウドから取り直して端末に戻す
      if (r.rejected?.some((x) => chunk.some((c) => c.kind === x.kind && c.id === x.id && c.data === null))) {
        this.meta.cursor = 0;
        setSync({ error: "一度にたくさんのデータを消そうとしたため、消さずに残しました" });
      }
      // 権限がなく保存できなかったものも、繰り返し送らないよう同期済みにする
      for (const c of chunk) {
        if (c.h === null) delete this.meta.hashes[c.key];
        else this.meta.hashes[c.key] = c.h;
      }
      await this.saveMeta();
    }
  }

  private async pullAll() {
    this.pulls++;
    // まれに保存順と番号順が前後するため、10回に1回は少しさかのぼって取り込む
    let since = this.pulls % 10 === 0 ? Math.max(0, this.meta.cursor - 300) : this.meta.cursor;
    let total = 0;
    for (let guard = 0; guard < 100; guard++) {
      const r = await api<{ rows: RemoteRow[]; rev: number; more: boolean }>(`/api/sync?since=${since}`);
      total += r.rows.length;
      if (r.rows.length) this.apply(r.rows);
      since = Math.max(since, r.rev);
      this.meta.cursor = Math.max(this.meta.cursor, r.rev);
      if (!r.more) break;
    }
    // クラウドが空で、管理者の最初の起動なら、標準の単価マスターを入れる
    if (!this.meta.seeded && this.meta.cursor === 0 && total === 0 && this.member.role === "admin") {
      const s = getState();
      if (!s.workItems.length && !s.paints.length) {
        update((d) => {
          d.workItems = structuredClone(SEED_WORK_ITEMS);
          d.paints = structuredClone(SEED_PAINTS);
          d.plans = structuredClone(SEED_PLANS);
        });
      }
    }
    this.meta.seeded = true;
    await this.saveMeta();
  }

  private apply(rows: RemoteRow[]) {
    const s = getState();
    const local = new Map<string, string>();
    for (const e of entitiesOf(s)) local.set(entityKey(e.kind, e.id), stableHash(e.data));
    const toApply: RemoteRow[] = [];
    for (const r of rows) {
      const key = entityKey(r.kind, r.id);
      const synced = this.meta.hashes[key];
      const mine = local.get(key);
      // 端末でまだ送っていない変更がある場合は、端末の変更を優先（次の送信で反映）
      if (mine !== undefined && synced !== undefined && mine !== synced) continue;
      toApply.push(r);
      if (r.deleted) delete this.meta.hashes[key];
      else this.meta.hashes[key] = stableHash(r.data);
    }
    if (!toApply.length) return;
    update((d) => {
      for (const r of toApply) applyRow(d, r);
      if (d.audit.length > 2000) d.audit.length = 2000;
    });
  }

  private async uploadBlobs() {
    const s = getState();
    let failed = "";
    const files = [
      ...s.media.map((m) => ({ keys: [m.blobKey, m.annotatedBlobKey], mimeType: m.mimeType })),
      ...s.reports.filter((r) => r.importedFile).map((r) => ({ keys: [r.importedFile!.blobKey], mimeType: r.importedFile!.mimeType })),
      // 取り込んだ発注書・請求書・領収書
      ...[...s.subOrders.map((o) => o.imported), ...s.siteSheets.flatMap((x) => (x.imported ?? []).flatMap((f) => (f.editedBlobKey ? [f, { blobKey: f.editedBlobKey, mimeType: "application/pdf", fileName: "" }] : [f]))), ...s.contracts.flatMap((c) => [...(c.invoices ?? []).map((i) => i.imported), ...(c.receipts ?? []).map((r) => r.imported)])]
        .filter((f): f is NonNullable<typeof f> => !!f)
        .map((f) => ({ keys: [f.blobKey], mimeType: f.mimeType })),
    ];
    for (const m of files) {
      for (const key of m.keys) {
        if (!key || this.meta.uploaded[key]) continue;
        const blob = await idb.getBlob(key);
        if (!blob) continue; // 他の端末で撮った写真（表示時に取り寄せる）
        try {
          await putBlob(key, blob, blob.type || m.mimeType);
        } catch (e) {
          failed = e instanceof Error ? e.message : String(e);
          continue; // 1つ失敗しても、ほかのファイルは送る（失敗したものは次回もう一度）
        }
        this.meta.uploaded[key] = 1;
        await this.saveMeta();
      }
    }
    if (failed) throw new Error(failed);
  }

  markUploaded(key: string) {
    this.meta.uploaded[key] = 1;
    void this.saveMeta();
  }
}

/** サーバーの関数が受け取れる大きさ（Vercel は 4.5MB まで）。これより大きいファイルはブラウザから直接保存する */
const DIRECT_LIMIT = 4 * 1024 * 1024;
let uploadPrefix: string | null = null;

async function putBlob(key: string, blob: Blob, type: string) {
  if (blob.size <= DIRECT_LIMIT) {
    const res = await fetch(`/api/media/${encodeURIComponent(key)}`, { method: "PUT", headers: { "Content-Type": type }, body: blob });
    if (!res.ok) throw new Error(`ファイルの保存に失敗しました (${res.status})`);
    return;
  }
  if (!uploadPrefix) {
    const r = await fetch("/api/media-upload");
    if (!r.ok) throw new Error(`ファイルの保存に失敗しました (${r.status})`);
    uploadPrefix = ((await r.json()) as { prefix: string }).prefix;
  }
  const { upload } = await import("@vercel/blob/client");
  await upload(`${uploadPrefix}${key}`, blob, { access: "private", handleUploadUrl: "/api/media-upload", contentType: type, multipart: blob.size > 8 * 1024 * 1024 });
}

/** 手元にない写真をクラウドから取り寄せる */
export async function fetchRemoteBlob(key: string): Promise<Blob | null> {
  if (!isCloud()) return null;
  const res = await fetch(`/api/media/${encodeURIComponent(key)}`);
  if (!res.ok) return null;
  const blob = await res.blob();
  await idb.putBlob(key, blob);
  engine?.markUploaded(key);
  return blob;
}

export function syncNow() {
  void engine?.run();
}
