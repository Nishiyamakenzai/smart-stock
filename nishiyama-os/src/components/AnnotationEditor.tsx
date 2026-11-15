"use client";
/**
 * 写真への書き込み（Apple Pencil 対応）
 * - Pointer Events で筆圧（pressure）を反映
 * - Apple Pencil を検出したら指タッチは無視（パームリジェクション）
 * - 原本は保持し、書き込み済み画像を別に保存する
 */
import { useEffect, useRef, useState } from "react";
import type { Media } from "@/lib/domain/types";
import { useBlobUrl } from "@/lib/store/useBlobUrl";
import { saveAnnotation } from "@/lib/store/actions";
import { Button, cx } from "./ui";

type Stroke = { tool: "pen" | "circle" | "arrow"; color: string; width: number; pts: { x: number; y: number; p: number }[] };

const COLORS = ["#ff3b30", "#ffcc00", "#34c759", "#0a84ff", "#ffffff", "#111111"];

export function AnnotationEditor({ media, onClose }: { media: Media; onClose: () => void }) {
  const url = useBlobUrl(media.blobKey);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [tool, setTool] = useState<Stroke["tool"]>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(6);
  const [penOnly, setPenOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const drawing = useRef<Stroke | null>(null);

  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      const c = canvasRef.current!;
      c.width = img.naturalWidth || 1600;
      c.height = img.naturalHeight || 1200;
      redraw([]);
    };
    img.src = url;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
    const scale = ctx.canvas.width / 1000;
    ctx.strokeStyle = s.color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (s.tool === "pen") {
      for (let i = 1; i < s.pts.length; i++) {
        const a = s.pts[i - 1];
        const b = s.pts[i];
        ctx.lineWidth = s.width * scale * (0.4 + (b.p || 0.5) * 1.2);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    } else if (s.pts.length >= 2) {
      const a = s.pts[0];
      const b = s.pts[s.pts.length - 1];
      ctx.lineWidth = s.width * scale;
      ctx.beginPath();
      if (s.tool === "circle") {
        ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2 || 1, Math.abs(b.y - a.y) / 2 || 1, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const hl = 18 * scale + s.width * scale;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - hl * Math.cos(ang - 0.45), b.y - hl * Math.sin(ang - 0.45));
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - hl * Math.cos(ang + 0.45), b.y - hl * Math.sin(ang + 0.45));
        ctx.stroke();
      }
    }
  }

  function redraw(list: Stroke[], extra?: Stroke | null) {
    const c = canvasRef.current;
    const img = imgRef.current;
    if (!c || !img) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    for (const s of list) drawStroke(ctx, s);
    if (extra) drawStroke(ctx, extra);
  }

  const toCanvas = (e: React.PointerEvent) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height, p: e.pointerType === "pen" ? e.pressure : 0.5 };
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === "pen" && !penOnly) setPenOnly(true);
    if (penOnly && e.pointerType === "touch") return; // パームリジェクション
    (e.target as Element).setPointerCapture(e.pointerId);
    drawing.current = { tool, color, width, pts: [toCanvas(e)] };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    if (penOnly && e.pointerType === "touch") return;
    const events = "getCoalescedEvents" in e.nativeEvent ? (e.nativeEvent as PointerEvent).getCoalescedEvents() : [];
    if (events.length > 1 && tool === "pen") {
      const c = canvasRef.current!;
      const r = c.getBoundingClientRect();
      for (const ev of events) drawing.current.pts.push({ x: ((ev.clientX - r.left) / r.width) * c.width, y: ((ev.clientY - r.top) / r.height) * c.height, p: ev.pointerType === "pen" ? ev.pressure : 0.5 });
    } else {
      drawing.current.pts.push(toCanvas(e));
    }
    redraw(strokes, drawing.current);
  };
  const onUp = () => {
    if (!drawing.current) return;
    const s = drawing.current;
    drawing.current = null;
    const next = [...strokes, s];
    setStrokes(next);
    redraw(next);
  };

  const undo = () => {
    const next = strokes.slice(0, -1);
    setStrokes(next);
    redraw(next);
  };

  const save = async () => {
    setSaving(true);
    const blob = await new Promise<Blob>((res) => canvasRef.current!.toBlob((b) => res(b!), "image/jpeg", 0.9));
    await saveAnnotation(media.id, blob);
    setSaving(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-neutral-900 px-3 py-2 text-white">
        <Button size="sm" variant="ghost" className="text-white" onClick={onClose}>
          キャンセル
        </Button>
        <div className="mx-2 flex gap-1">
          {(["pen", "circle", "arrow"] as const).map((t) => (
            <button key={t} onClick={() => setTool(t)} className={cx("h-10 rounded-lg px-3 text-sm", tool === t ? "bg-white text-black" : "bg-white/10")}>
              {t === "pen" ? "✎ ペン" : t === "circle" ? "◯ 丸" : "↗ 矢印"}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5">
          {COLORS.map((c) => (
            <button key={c} onClick={() => setColor(c)} className={cx("h-8 w-8 rounded-full border-2", color === c ? "border-white" : "border-transparent")} style={{ background: c }} aria-label={c} />
          ))}
        </div>
        <input type="range" min={2} max={20} value={width} onChange={(e) => setWidth(Number(e.target.value))} className="w-28" aria-label="太さ" />
        <span className="text-xs text-white/60">{penOnly ? "Apple Pencil モード（指タッチ無視）" : "指・ペンで描画"}</span>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" className="text-white" onClick={undo} disabled={!strokes.length}>
            ↶ 取消
          </Button>
          <Button size="sm" variant="brand" onClick={save} disabled={saving || !strokes.length}>
            {saving ? "保存中…" : "保存"}
          </Button>
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center overflow-hidden p-3">
        <canvas
          ref={canvasRef}
          className="max-h-full max-w-full rounded-lg bg-neutral-800 object-contain"
          style={{ touchAction: "none" }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
      </div>
    </div>
  );
}
