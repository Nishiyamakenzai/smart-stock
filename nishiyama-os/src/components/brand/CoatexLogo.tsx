/** COATEX のロゴ（旧COATEXと同じ形：青いマーク＋COATEX＋「経営を、塗り替えろ。」） */
export function CoatexMark({ size = 40 }: { size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center border-2 border-white/15 text-white"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        background: "linear-gradient(135deg, #1e3a8a, #1d4ed8)",
        boxShadow: `0 ${size / 10}px ${size / 3}px rgba(29,78,216,.35)`,
        fontSize: size * 0.5,
        lineHeight: 1,
      }}
    >
      🎨
    </span>
  );
}

/** 縦並び（ログイン画面など） */
export function CoatexLogo({ by = true }: { by?: boolean }) {
  return (
    <div className="flex flex-col items-center text-center">
      <CoatexMark size={64} />
      <div className="mt-4 text-[26px] leading-none font-black tracking-[-0.5px] text-fg">COATEX</div>
      <div className="mt-1.5 text-[11px] font-bold tracking-[0.5px] text-[#f97316]">経営を、塗り替えろ。</div>
      <div className="mt-1 text-[9px] font-semibold tracking-[1px] text-muted">SMART COATING &amp; BUSINESS SOLUTIONS</div>
      {by && <div className="mt-1.5 text-[10px] text-muted">by 西山建材工業</div>}
    </div>
  );
}

/** 横並び（メニューの上など） */
export function CoatexLogoInline({ size = 32, tagline = true }: { size?: number; tagline?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <CoatexMark size={size} />
      <span className="flex flex-col">
        <span className="leading-none font-black tracking-[-0.5px] text-fg" style={{ fontSize: size * 0.6 }}>COATEX</span>
        {tagline && <span className="mt-1 text-[10px] leading-none font-bold text-[#f97316]">経営を、塗り替えろ。</span>}
      </span>
    </span>
  );
}
