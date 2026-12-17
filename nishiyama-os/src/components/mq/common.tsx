"use client";
import { useState, type ReactNode } from "react";
import { cx } from "@/components/ui";
import { fmt1, type Hint } from "@/lib/domain/mq";

/** 系列の色（売上PQ・粗利MQ・固定費F・利益G） */
export const SERIES = {
  pq: "#3b6fd8",
  mq: "#16a37f",
  f: "#e8641b",
  g: "#7c4ddb",
};

export const STATUS_COLOR: Record<string, string> = { 見積中: "#64748b", 契約済: "#3b82f6", 施工中: "#f59e0b", 完了: "#10b981" };

export const VCOLOR: Record<string, string> = {
  scaffold: "#3b6fd8",
  paint: "#16a37f",
  sub: "#7c4ddb",
  material: "#e8641b",
  fee: "#d4a017",
  fixRoy: "#0ea5b7",
  varRoy: "#db4d8a",
  other: "#94a3b8",
};

export function Man({ v, unit = "万", className }: { v: number; unit?: string; className?: string }) {
  return (
    <span className={cx("num", className)}>
      {fmt1(v)}
      <span className="ml-0.5 text-[0.7em] font-normal text-muted">{unit}</span>
    </span>
  );
}

export function Hints({ items, className }: { items: Hint[]; className?: string }) {
  const cls: Record<Hint["t"], string> = {
    good: "bg-ok/10 text-ok",
    warn: "bg-warn/10 text-warn",
    bad: "bg-danger/10 text-danger",
    info: "bg-info/10 text-info",
  };
  const icon: Record<Hint["t"], string> = { good: "✓", warn: "!", bad: "✕", info: "i" };
  return (
    <ul className={cx("flex flex-wrap gap-1.5", className)}>
      {items.map((h, i) => (
        <li key={i} className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium", cls[h.t])}>
          <span aria-hidden className="font-bold">{icon[h.t]}</span>
          {h.s}
        </li>
      ))}
    </ul>
  );
}

/** 万円の数値入力（空欄は0） */
export function ManInput({ value, onChange, className, step = 0.1, ariaLabel }: { value: number; onChange: (v: number) => void; className?: string; step?: number; ariaLabel?: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="number"
      inputMode="decimal"
      step={step}
      aria-label={ariaLabel}
      value={text ?? (value ? String(value) : "")}
      placeholder="0"
      onFocus={(e) => {
        setText(value ? String(value) : "");
        e.currentTarget.select();
      }}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (Number.isFinite(n)) onChange(e.target.value === "" ? 0 : n);
      }}
      onBlur={() => setText(null)}
      className={cx("num h-9 w-full rounded-lg border border-line bg-surface-2 px-2 text-right text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20", className)}
    />
  );
}

export function Bar({ value, max, color, h = 8 }: { value: number; max: number; color: string; h?: number }) {
  const w = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="overflow-hidden rounded-full bg-surface-2" style={{ height: h }}>
      <div className="h-full rounded-full transition-all" style={{ width: `${w}%`, background: color }} />
    </div>
  );
}

export function Section({ title, action, children, className }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-3xl border border-line bg-surface p-4 md:p-5", className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Legend({ items }: { items: { label: string; color: string; dash?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-3 text-xs text-muted">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          {it.dash ? <span className="inline-block h-0.5 w-4" style={{ background: it.color }} /> : <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: it.color }} />}
          {it.label}
        </span>
      ))}
    </div>
  );
}
