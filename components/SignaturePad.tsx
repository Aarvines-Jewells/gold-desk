"use client";

import { useEffect, useRef, useState } from "react";

/** Finger or stylus signature. Writes a PNG data URL into a hidden `signature` field. */
export function SignaturePad() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [value, setValue] = useState("");
  const drawing = useRef(false);

  useEffect(() => {
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111";
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvas.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
  };

  return (
    <div>
      <canvas
        ref={canvas}
        width={600}
        height={200}
        aria-label="Customer signature"
        className="w-full touch-none rounded-lg border-2 border-dashed border-stone-400 bg-white"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const ctx = canvas.current!.getContext("2d")!;
          const p = point(e);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = canvas.current!.getContext("2d")!;
          const p = point(e);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }}
        onPointerUp={() => {
          if (!drawing.current) return;
          drawing.current = false;
          setValue(canvas.current!.toDataURL("image/png"));
        }}
      />
      <input type="hidden" name="signature" value={value} />
      <button
        type="button"
        className="btn-ghost mt-2"
        onClick={() => {
          const c = canvas.current!;
          const ctx = c.getContext("2d")!;
          ctx.fillRect(0, 0, c.width, c.height);
          setValue("");
        }}
      >
        Clear signature
      </button>
    </div>
  );
}
