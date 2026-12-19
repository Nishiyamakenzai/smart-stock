"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { update, useAppState, useSaveStatus } from "@/lib/store/state";
import { boot, signOut, syncNow, useSession, useSyncStatus } from "@/lib/store/cloud";
import { BootError, LoginScreen, PendingScreen } from "./AuthScreen";
import { ROLE_LABEL } from "@/lib/domain/types";
import { can } from "@/lib/domain/permissions";
import { cx } from "./ui";
import { SoraAssistant } from "./SoraAssistant";
import { AutoSync } from "./AutoSync";

const NAV = [
  { href: "/", label: "ホーム", icon: "⌂" },
  { href: "/dashboard", label: "ダッシュボード", icon: "▥" },
  { href: "/mq", label: "経営管理", icon: "∑" },
  { href: "/monthly", label: "月次レポート", icon: "▧" },
  { href: "/andon", label: "案件進捗", icon: "🏮" },
  { href: "/approvals", label: "承認まとめ", icon: "✓" },
  { href: "/follow", label: "追客ボード", icon: "☎" },
  { href: "/after", label: "アフター", icon: "♡" },
  { href: "/daily", label: "声で日報", icon: "🎙" },
  { href: "/customers", label: "顧客管理", icon: "◉" },
  { href: "/surveys", label: "現地調査", icon: "✎" },
  { href: "/reports", label: "診断報告書", icon: "▤" },
  { href: "/estimates", label: "見積・積算", icon: "¥" },
  { href: "/import", label: "見積書の取り込み", icon: "⇪" },
  { href: "/vendors", label: "協力業者・単価表", icon: "⚒" },
  { href: "/stock", label: "在庫", icon: "▦" },
  { href: "/masters", label: "マスター", icon: "≡" },
  { href: "/files", label: "ファイル", icon: "🗂" },
  { href: "/link", label: "連携", icon: "⇄" },
  { href: "/settings", label: "設定", icon: "⚙" },
];

const MOBILE_NAV = ["/", "/andon", "/approvals", "/customers", "/estimates"].map((h) => NAV.find((n) => n.href === h)!);

function useTheme() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("nos-theme", next ? "dark" : "light");
    } catch {}
  };
  return { dark, toggle };
}

function CloudIndicator() {
  const s = useSyncStatus();
  const label = s.state === "syncing" ? "同期中…" : s.state === "offline" ? `オフライン（未送信${s.pending}件は端末に保存）` : s.state === "error" ? "同期エラー・再試行します" : s.pending ? `送信待ち ${s.pending}件` : "クラウドに保存済み";
  return (
    <button onClick={syncNow} title={s.error ?? "タップで今すぐ同期"} className={cx("inline-flex items-center gap-1 text-xs", s.state === "error" || s.state === "offline" ? "text-warn" : "text-muted")}>
      <span className={cx("h-2 w-2 rounded-full", s.state === "syncing" ? "animate-pulse bg-info" : s.state === "idle" && !s.pending ? "bg-ok" : "bg-warn")} />
      {label}
    </button>
  );
}

function SaveIndicator() {
  const session = useSession();
  const s = useSaveStatus();
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  const label = s.state === "saving" ? "保存中…" : s.state === "error" ? "保存エラー" : s.state === "saved" ? "端末に保存済み" : "";
  if (session.mode === "cloud") return <CloudIndicator />;
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      {!online && <span className="rounded-full bg-warn/15 px-2 py-0.5 text-warn">オフライン（端末に保存されます）</span>}
      <span className={cx("inline-flex items-center gap-1", s.state === "error" && "text-danger")}>
        <span className={cx("h-2 w-2 rounded-full", s.state === "saving" ? "bg-warn animate-pulse" : s.state === "error" ? "bg-danger" : "bg-ok")} />
        {label}
      </span>
    </div>
  );
}

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname.startsWith(href);
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const state = useAppState();
  const theme = useTheme();
  const session = useSession();
  useEffect(() => {
    void boot();
  }, []);

  if (session.mode === "cloud" && !session.member) return <LoginScreen />;
  if (session.mode === "cloud" && session.member && !session.member.approved) return <PendingScreen member={session.member} />;
  if (session.mode === "error") return <BootError message={session.message} />;
  const cloud = session.mode === "cloud";

  const user = state?.users.find((u) => u.id === state.currentUserId);

  return (
    <div className="min-h-dvh">
      {/* サイドバー（iPad横・PC） */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-surface/80 backdrop-blur-xl lg:flex">
        <div className="px-5 pt-6 pb-4">
          <div className="text-[11px] font-semibold tracking-[.2em] text-brand">NISHIYAMA OS</div>
          <div className="mt-0.5 text-sm font-semibold">{state?.company.brandName ?? "プロタイムズ富士吉田店"}</div>
        </div>
        <nav className="flex-1 space-y-0.5 px-3">
          {NAV.filter((n) => (n.href !== "/mq" && n.href !== "/monthly") || can(state?.users.find((u) => u.id === state.currentUserId)?.role, "mq.view")).map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cx(
                "flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] transition",
                isActive(pathname, n.href) ? "bg-accent text-accent-fg font-semibold" : "text-fg hover:bg-surface-2",
              )}
            >
              <span className="w-5 text-center text-base opacity-80">{n.icon}</span>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="space-y-3 border-t border-line p-4">
          {state && cloud && (
            <div className="text-sm">
              <div className="font-semibold">{user?.name}</div>
              <div className="text-xs text-muted">{user && ROLE_LABEL[user.role]}</div>
              <button onClick={() => void signOut()} className="mt-2 h-9 w-full rounded-lg border border-line text-sm text-muted hover:text-fg">
                ログアウト
              </button>
            </div>
          )}
          {state && !cloud && (
            <label className="block text-xs text-muted">
              ログイン中（デモ切替）
              <select
                className="mt-1 h-10 w-full rounded-lg border border-line bg-surface-2 px-2 text-sm text-fg"
                value={state.currentUserId}
                onChange={(e) => update((d) => void (d.currentUserId = e.target.value), { action: "ユーザー切替", entity: "user", entityId: e.target.value })}
              >
                {state.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}（{ROLE_LABEL[u.role]}）
                  </option>
                ))}
              </select>
            </label>
          )}
          <button onClick={theme.toggle} className="h-9 w-full rounded-lg border border-line text-sm text-muted hover:text-fg">
            {theme.dark ? "☀ ライトモード" : "☾ ダークモード"}
          </button>
        </div>
      </aside>

      {/* 上部バー */}
      <header className="no-print sticky top-0 z-20 border-b border-line bg-bg/80 backdrop-blur-xl lg:pl-60">
        <div className="flex h-14 items-center justify-between gap-3 px-4 md:px-8">
          <div className="flex items-center gap-2 lg:hidden">
            <span className="text-[11px] font-semibold tracking-[.2em] text-brand">NISHIYAMA OS</span>
          </div>
          <div className="hidden lg:block">
            {state?.env === "demo" && <span className="rounded-full bg-brand/15 px-2.5 py-1 text-xs font-medium text-brand">デモ環境（架空データ）</span>}
          </div>
          <div className="flex items-center gap-3">
            <SaveIndicator />
            {user && <span className="hidden text-sm text-muted sm:inline">{user.name}</span>}
            <button onClick={theme.toggle} className="h-9 w-9 rounded-full border border-line text-sm lg:hidden" aria-label="テーマ切替">
              {theme.dark ? "☀" : "☾"}
            </button>
          </div>
        </div>
      </header>

      <main className="print-area overflow-x-clip px-4 pt-5 pb-28 md:px-8 lg:pl-[17rem] lg:pb-28">
        {state ? children : <div className="flex h-[60dvh] items-center justify-center text-muted">データを読み込んでいます…</div>}
      </main>

      {state && <SoraAssistant />}
      {state && <AutoSync />}

      {/* 下部タブ（iPhone・iPad縦） */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        <div className="grid grid-cols-5">
          {MOBILE_NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cx("flex h-16 flex-col items-center justify-center gap-0.5 text-[11px]", isActive(pathname, n.href) ? "text-accent font-semibold" : "text-muted")}
            >
              <span className="text-lg">{n.icon}</span>
              {n.label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
