"use client";
/**
 * 取り込んだシート（PDF・写真）に書き込む画面。
 * 文字（あとから直せる・動かせる・消せる）／ペン／修正テープ（白で前の文字を消す）。
 * 原本はそのまま残し、保存すると書き込みを焼き込んだPDFも作る（印刷・ダウンロード用）。
 */
import { useEffect, useRef, useState } from "react";
import { useBlobUrl } from "@/lib/store/useBlobUrl";
import { Button, cx } from "@/components/ui";
import { cleanEdits, emptyPage, hasEdits, jpegsToPdf, tapeRect, type EditPage, type EditStroke, type EditText, type SheetEdits } from "@/lib/domain/sheet-edit";
import { uid } from "@/lib/util/id";

type Bg = { src: string; pxW: number; pxH: number; ptW: number; ptH: number };
type Mode = "text" | "pen" | "tape" | "move";
const COLORS = [
  { c: "#111111", n: "黒" },
  { c: "#e11d48", n: "赤" },
  { c: "#2563eb", n: "青" },
];
const SIZES = [
  { v: 0.011, n: "小" },
  { v: 0.016, n: "中" },
  { v: 0.024, n: "大" },
];
const MAX_PAGES = 20;

async function loadPages(url: string, mimeType: string): Promise<Bg[]> {
  const blob = await (await fetch(url)).blob();
  if (mimeType.startsWith("image/") || blob.type.startsWith("image/")) {
    const img = await loadImg(url);
    const pxW = img.naturalWidth || 1600;
    const pxH = img.naturalHeight || 1200;
    const ptW = pxW >= pxH ? 842 : 595;
    return [{ src: url, pxW, pxH, ptW, ptH: (ptW * pxH) / pxW }];
  }
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(await blob.arrayBuffer()));
  const out: Bg[] = [];
  for (let p = 1; p <= Math.min(pdf.numPages, MAX_PAGES); p++) {
    const page = await pdf.getPage(p);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(3, 2000 / Math.max(vp1.width, vp1.height));
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.render({ canvasContext: ctx, viewport: vp, canvas: c } as any).promise;
    out.push({ src: c.toDataURL("image/jpeg", 0.92), pxW: c.width, pxH: c.height, ptW: vp1.width, ptH: vp1.height });
  }
  return out;
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("画像を読み込めませんでした"));
    img.src = src;
  });
}

function drawStroke(ctx: CanvasRenderingContext2D, s: EditStroke, W: number, H: number) {
  if (s.tool === "tape") {
    const r = tapeRect(s);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(r.x * W, r.y * H, r.w * W, r.h * H);
    return;
  }
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width * W;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  s.pts.forEach((p, i) => (i ? ctx.lineTo(p.x * W, p.y * H) : ctx.moveTo(p.x * W, p.y * H)));
  if (s.pts.length === 1) ctx.lineTo(s.pts[0].x * W + 0.1, s.pts[0].y * H);
  ctx.stroke();
}

const FONT = "'Noto Sans JP', 'Hiragino Sans', 'Yu Gothic', sans-serif";
const LH = 1.25;

function drawText(ctx: CanvasRenderingContext2D, t: EditText, W: number, H: number) {
  const px = t.size * W;
  ctx.font = `${px}px ${FONT}`;
  ctx.fillStyle = t.color;
  ctx.textBaseline = "top";
  t.text.split("\n").forEach((line, i) => ctx.fillText(line, t.x * W, t.y * H + i * px * LH + px * 0.1));
}

/** 書き込みを焼き込んだPDFを作る */
async function renderPdf(bgs: Bg[], edits: SheetEdits): Promise<Blob> {
  const pages = [];
  for (let i = 0; i < bgs.length; i++) {
    const b = bgs[i];
    const c = document.createElement("canvas");
    c.width = b.pxW;
    c.height = b.pxH;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(await loadImg(b.src), 0, 0, c.width, c.height);
    const pg = edits.pages[i] ?? emptyPage();
    for (const s of pg.strokes) drawStroke(ctx, s, c.width, c.height);
    for (const t of pg.texts) drawText(ctx, t, c.width, c.height);
    const jpg = await new Promise<Blob>((res) => c.toBlob((x) => res(x!), "image/jpeg", 0.9));
    pages.push({ jpeg: new Uint8Array(await jpg.arrayBuffer()), pxW: c.width, pxH: c.height, w: b.ptW, h: b.ptH });
  }
  return new Blob([jpegsToPdf(pages) as BlobPart], { type: "application/pdf" });
}

export function SheetEditor({
  blobKey,
  mimeType,
  fileName,
  initial,
  onSave,
  onClose,
}: {
  blobKey: string;
  mimeType: string;
  fileName: string;
  initial?: SheetEdits;
  onSave: (edits: SheetEdits, pdf: Blob | null) => Promise<void>;
  onClose: () => void;
}) {
  const url = useBlobUrl(blobKey);
  const [bgs, setBgs] = useState<Bg[] | null>(null);
  const [err, setErr] = useState("");
  const [edits, setEdits] = useState<SheetEdits>(() => structuredClone(initial ?? { pages: [] }));
  const [hist, setHist] = useState<SheetEdits[]>([]);
  const [mode, setMode] = useState<Mode>("text");
  const [color, setColor] = useState(COLORS[0].c);
  const [size, setSize] = useState(SIZES[1].v);
  const [sel, setSel] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!url) return;
    let alive = true;
    loadPages(url, mimeType)
      .then((p) => {
        if (!alive) return;
        setBgs(p);
        setEdits((e) => ({ pages: p.map((_, i) => e.pages[i] ?? emptyPage()) }));
      })
      .catch((e) => alive && setErr(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [url, mimeType]);

  /** 元に戻せるように、変える前を覚えておく */
  const change = (fn: (d: SheetEdits) => void, remember = true) => {
    setEdits((cur) => {
      if (remember) setHist((h) => [...h.slice(-49), structuredClone(cur)]);
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
    setDirty(true);
  };
  const undo = () => {
    const prev = hist.at(-1);
    if (!prev) return;
    setHist(hist.slice(0, -1));
    setEdits(prev);
    setSel(null);
    setDirty(true);
  };

  const save = async () => {
    if (!bgs) return;
    setSaving(true);
    setErr("");
    try {
      const clean = cleanEdits(edits);
      await onSave(clean, hasEdits(clean) ? await renderPdf(bgs, clean) : null);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  const close = () => {
    if (dirty && !confirm("保存していない書き込みがあります。保存せずに閉じますか？")) return;
    onClose();
  };

  return (
    <div className="space-y-2">
      <div className="no-print sticky top-0 z-20 -mx-1 flex flex-wrap items-center gap-1.5 rounded-2xl border border-line bg-surface/95 p-2 shadow-sm backdrop-blur">
        <Button size="sm" onClick={close}>
          ← 戻る
        </Button>
        <span className="mr-1 max-w-[12rem] truncate text-xs text-muted">{fileName}</span>
        {(
          [
            ["text", "T 文字"],
            ["pen", "✏ ペン"],
            ["tape", "▭ 修正テープ"],
            ["move", "✋ 選ぶ・動かす"],
          ] as [Mode, string][]
        ).map(([m, label]) => (
          <Button key={m} size="sm" variant={mode === m ? "primary" : "secondary"} aria-pressed={mode === m} onClick={() => setMode(m)}>
            {label}
          </Button>
        ))}
        <span className="mx-1 h-6 w-px bg-line" />
        {COLORS.map((c) => (
          <button
            key={c.c}
            type="button"
            aria-label={`色：${c.n}`}
            onClick={() => {
              setColor(c.c);
              if (sel) change((d) => d.pages.forEach((p) => p.texts.forEach((t) => t.id === sel && (t.color = c.c))));
            }}
            className={cx("h-7 w-7 rounded-full border-2", color === c.c ? "border-accent" : "border-transparent")}
            style={{ background: c.c }}
          />
        ))}
        <span className="mx-1 h-6 w-px bg-line" />
        {SIZES.map((z) => (
          <Button
            key={z.n}
            size="sm"
            variant={size === z.v ? "primary" : "ghost"}
            aria-label={`文字の大きさ：${z.n}`}
            onClick={() => {
              setSize(z.v);
              if (sel) change((d) => d.pages.forEach((p) => p.texts.forEach((t) => t.id === sel && (t.size = z.v))));
            }}
          >
            {z.n}
          </Button>
        ))}
        <span className="mx-1 h-6 w-px bg-line" />
        <Button size="sm" variant="ghost" disabled={!hist.length} onClick={undo}>
          ↶ 元に戻す
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            if (confirm("このシートの書き込みをすべて消しますか？（原本はそのままです）")) change((d) => d.pages.forEach((p) => ((p.strokes = []), (p.texts = []))));
          }}
        >
          書き込みを全部消す
        </Button>
        <Button size="sm" variant="primary" className="ml-auto" disabled={!bgs || saving} onClick={save}>
          {saving ? "保存中…" : "保存する"}
        </Button>
      </div>
      <p className="no-print text-xs text-muted">
        {mode === "text" && "書きたい所をタップすると文字を入れられます。入れた文字はタップすれば直せます。"}
        {mode === "pen" && "指・ペンで線や丸を書けます。"}
        {mode === "tape" && "消したい所を斜めになぞると、白い四角で隠せます（上から文字を書けます）。"}
        {mode === "move" && "文字をつかんで動かせます。選んだ文字は ✕ で消せます。色・大きさのボタンで選んだ文字の色・大きさを変えられます。"}
        原本はそのまま残ります。
      </p>
      {err && <p className="text-sm text-danger">{err}</p>}
      {!bgs && !err && <div className="p-10 text-center text-muted">シートを読み込んでいます…</div>}
      {bgs?.map((b, i) => (
        <EditPageView
          key={i}
          index={i}
          bg={b}
          page={edits.pages[i] ?? emptyPage()}
          mode={mode}
          color={color}
          size={size}
          sel={sel}
          setSel={setSel}
          change={change}
        />
      ))}
    </div>
  );
}

function EditPageView({
  index,
  bg,
  page,
  mode,
  color,
  size,
  sel,
  setSel,
  change,
}: {
  index: number;
  bg: Bg;
  page: EditPage;
  mode: Mode;
  color: string;
  size: number;
  sel: string | null;
  setSel: (id: string | null) => void;
  change: (fn: (d: SheetEdits) => void, remember?: boolean) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [dispW, setDispW] = useState(0);
  const drawing = useRef<EditStroke | null>(null);
  const drag = useRef<{ id: string; dx: number; dy: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setDispW(el.clientWidth));
    ro.observe(el);
    setDispW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const redraw = (extra?: EditStroke | null) => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    for (const s of page.strokes) drawStroke(ctx, s, c.width, c.height);
    if (extra) {
      if (extra.tool === "tape") {
        const r = tapeRect(extra);
        ctx.fillStyle = "rgba(255,255,255,.9)";
        ctx.fillRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height);
        ctx.strokeStyle = "#2563eb";
        ctx.setLineDash([8, 6]);
        ctx.lineWidth = 2;
        ctx.strokeRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height);
        ctx.setLineDash([]);
      } else drawStroke(ctx, extra, c.width, c.height);
    }
  };
  useEffect(() => redraw());

  const rel = (e: { clientX: number; clientY: number }) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  const onDown = (e: React.PointerEvent) => {
    if (mode === "move") return setSel(null);
    if (mode === "text") {
      const p = rel(e);
      const id = uid("tx");
      change((d) => {
        while (d.pages.length <= index) d.pages.push(emptyPage());
        d.pages[index].texts.push({ id, x: p.x, y: Math.max(0, p.y - size * (bg.pxW / bg.pxH) * 0.6), text: "", size, color });
      });
      setSel(id);
      setTimeout(() => (document.getElementById(`sheet-tx-${id}`) as HTMLTextAreaElement | null)?.focus(), 30);
      return;
    }
    (e.target as Element).setPointerCapture(e.pointerId);
    drawing.current = { tool: mode, color, width: 0.0025, pts: [rel(e)] };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drawing.current;
    if (!d) return;
    const p = rel(e);
    if (d.tool === "tape") d.pts = [d.pts[0], p];
    else d.pts.push(p);
    redraw(d);
  };
  const onUp = () => {
    const d = drawing.current;
    drawing.current = null;
    if (!d) return;
    if (d.tool === "tape") {
      const r = tapeRect(d);
      if (d.pts.length < 2 || r.w < 0.003 || r.h < 0.003) return redraw();
    }
    change((x) => {
      while (x.pages.length <= index) x.pages.push(emptyPage());
      x.pages[index].strokes.push(d);
    });
  };

  const setText = (id: string, fn: (t: EditText) => void, remember = false) =>
    change((d) => {
      const t = d.pages[index]?.texts.find((y) => y.id === id);
      if (t) fn(t);
    }, remember);
  const remove = (id: string) => {
    change((d) => {
      const p = d.pages[index];
      if (p) p.texts = p.texts.filter((t) => t.id !== id);
    });
    setSel(null);
  };

  const drawingMode = mode === "pen" || mode === "tape";
  return (
    <div className="overflow-x-auto rounded-2xl bg-surface-2 p-2">
      <div ref={wrap} className="relative mx-auto bg-white shadow" style={{ width: "100%", minWidth: 640, maxWidth: 1400, aspectRatio: `${bg.pxW} / ${bg.pxH}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={bg.src} alt={`${index + 1}ページ目`} className="pointer-events-none absolute inset-0 h-full w-full select-none" draggable={false} />
        <canvas
          ref={canvas}
          width={bg.pxW}
          height={bg.pxH}
          aria-label={`${index + 1}ページ目に書き込む`}
          className={cx("absolute inset-0 h-full w-full", drawingMode && "touch-none", mode === "text" && "cursor-text", drawingMode && "cursor-crosshair")}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
        {page.texts.map((t) => {
          const px = t.size * dispW;
          const active = sel === t.id;
          return (
            <div
              key={t.id}
              className={cx("absolute", drawingMode && "pointer-events-none")}
              style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }}
              onPointerDown={(e) => {
                e.stopPropagation();
                setSel(t.id);
                if (mode !== "move") return;
                const r = wrap.current!.getBoundingClientRect();
                drag.current = { id: t.id, dx: (e.clientX - r.left) / r.width - t.x, dy: (e.clientY - r.top) / r.height - t.y, moved: false };
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const g = drag.current;
                if (!g || g.id !== t.id) return;
                const p = rel(e);
                setText(t.id, (y) => ((y.x = Math.max(0, p.x - g.dx)), (y.y = Math.max(0, p.y - g.dy))), !g.moved);
                g.moved = true;
              }}
              onPointerUp={() => (drag.current = null)}
            >
              <textarea
                id={`sheet-tx-${t.id}`}
                value={t.text}
                rows={1}
                readOnly={mode === "move"}
                aria-label="書き込んだ文字"
                onFocus={() => setSel(t.id)}
                onChange={(e) => setText(t.id, (y) => void (y.text = e.target.value))}
                className={cx(
                  "block resize-none overflow-hidden whitespace-pre border-0 bg-transparent p-0 outline-none [field-sizing:content]",
                  active ? "ring-2 ring-accent/70" : "ring-1 ring-transparent hover:ring-accent/30",
                  mode === "move" && "cursor-move",
                )}
                style={{ fontSize: px, lineHeight: LH, color: t.color, fontFamily: FONT, minWidth: px * 2, minHeight: px * LH }}
              />
              {active && (
                <button
                  type="button"
                  aria-label="この文字を消す"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => remove(t.id)}
                  className="absolute -right-3 -top-3 flex h-6 w-6 items-center justify-center rounded-full bg-danger text-xs text-white shadow"
                >
                  ✕
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
