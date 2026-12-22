"use client";
/** COATEX のロゴ（画像は public/brand。リポジトリには入れず、デプロイにだけ含める。無いときは文字で出す） */
import { useState } from "react";

function Img({ src, alt, className, style, fallback }: { src: string; alt: string; className?: string; style?: React.CSSProperties; fallback: React.ReactNode }) {
  const [bad, setBad] = useState(false);
  if (bad) return <>{fallback}</>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} style={style} onError={() => setBad(true)} draggable={false} />;
}
const Text = ({ size }: { size: number }) => (
  <span className="font-black tracking-[-0.5px] text-[#14284b]" style={{ fontSize: size }}>
    COATE<span className="text-[#f08a24]">X</span>
  </span>
);

/** ログイン画面など：ロゴ全体（ブラシ＋COATEX＋「塗装業の現場と経営を、ひとつに。」） */
export function CoatexLogo({ by = true }: { by?: boolean }) {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="rounded-2xl bg-white px-5 py-4 shadow-sm ring-1 ring-black/5">
        <Img src="/brand/coatex-logo-t.png" alt="COATEX 塗装業の現場と経営を、ひとつに。" className="h-auto w-[240px]" fallback={<Text size={32} />} />
      </div>
      {by && <div className="mt-2 text-[10px] text-muted">by 西山建材工業</div>}
    </div>
  );
}

/** メニューの上など：ブラシのマーク＋COATEX */
export function CoatexLogoInline({ size = 32 }: { size?: number; tagline?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-xl bg-white px-2 py-1 ring-1 ring-black/5">
      <Img src="/brand/coatex-mark.png" alt="" style={{ width: size, height: size }} fallback={null} />
      <Img src="/brand/coatex-word.png" alt="COATEX" style={{ height: size * 0.62, width: "auto" }} fallback={<Text size={size * 0.6} />} />
    </span>
  );
}
