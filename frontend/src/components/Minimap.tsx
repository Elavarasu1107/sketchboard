import { useEffect, useRef } from "react";
import { getElementBounds } from "../canvas/renderer";
import { useBoardStore } from "../store/useBoardStore";

interface MinimapProps {
  viewportRef: React.RefObject<HTMLCanvasElement | null>;
}

const MAP_W = 148;
const MAP_H = 96;
const PAD = 8;

export function Minimap({ viewportRef }: MinimapProps) {
  const miniRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const transformRef = useRef({ minX: 0, minY: 0, scale: 1 });

  useEffect(() => {
    let rafId = 0;
    const render = () => {
      const mini = miniRef.current;
      const main = viewportRef.current;
      if (mini && main) {
        const ctx = mini.getContext("2d");
        if (ctx) {
          const { elements, camera, selectedIds } = useBoardStore.getState();
          const rect = main.getBoundingClientRect();
          const viewX = -camera.x;
          const viewY = -camera.y;
          const viewW = rect.width / camera.zoom;
          const viewH = rect.height / camera.zoom;

          let minX = viewX;
          let minY = viewY;
          let maxX = viewX + viewW;
          let maxY = viewY + viewH;

          for (const el of elements) {
            const b = getElementBounds(el);
            if (b.x < minX) minX = b.x;
            if (b.y < minY) minY = b.y;
            if (b.x + b.w > maxX) maxX = b.x + b.w;
            if (b.y + b.h > maxY) maxY = b.y + b.h;
          }

          const worldW = Math.max(200, maxX - minX);
          const worldH = Math.max(150, maxY - minY);
          const scale = Math.min((MAP_W - PAD * 2) / worldW, (MAP_H - PAD * 2) / worldH);
          transformRef.current = { minX, minY, scale };

          ctx.clearRect(0, 0, MAP_W, MAP_H);
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(0, 0, MAP_W, MAP_H);

          const selectedSet = new Set(selectedIds);
          for (const el of elements) {
            const b = getElementBounds(el);
            const rx = PAD + (b.x - minX) * scale;
            const ry = PAD + (b.y - minY) * scale;
            const rw = Math.max(2, b.w * scale);
            const rh = Math.max(2, b.h * scale);
            ctx.fillStyle = selectedSet.has(el.id)
              ? "#4f46e5"
              : el.type === "sticky"
                ? "#facc15"
                : el.data.fill && el.data.fill !== "transparent"
                  ? el.data.fill
                  : el.data.stroke || "#64748b";
            ctx.globalAlpha = selectedSet.has(el.id) ? 0.9 : 0.65;
            ctx.fillRect(rx, ry, rw, rh);
          }

          ctx.globalAlpha = 1;
          const vx = PAD + (viewX - minX) * scale;
          const vy = PAD + (viewY - minY) * scale;
          const vw = Math.max(6, viewW * scale);
          const vh = Math.max(6, viewH * scale);
          ctx.strokeStyle = "#4f46e5";
          ctx.lineWidth = 1.5;
          ctx.fillStyle = "rgba(79, 70, 229, 0.08)";
          ctx.fillRect(vx, vy, vw, vh);
          ctx.strokeRect(vx, vy, vw, vh);
        }
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [viewportRef]);

  const jumpTo = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const mini = miniRef.current;
    const main = viewportRef.current;
    if (!mini || !main) return;
    const mRect = mini.getBoundingClientRect();
    const mainRect = main.getBoundingClientRect();
    const { minX, minY, scale } = transformRef.current;
    const wx = minX + (e.clientX - mRect.left - PAD) / scale;
    const wy = minY + (e.clientY - mRect.top - PAD) / scale;
    const { camera, setCamera } = useBoardStore.getState();
    setCamera({
      ...camera,
      x: mainRect.width / (2 * camera.zoom) - wx,
      y: mainRect.height / (2 * camera.zoom) - wy,
    });
  };

  return (
    <div className="absolute bottom-12 right-3 z-20 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-md overflow-hidden p-1">
      <canvas
        ref={miniRef}
        width={MAP_W}
        height={MAP_H}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          jumpTo(e);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) jumpTo(e);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        className="block rounded-lg cursor-pointer"
        aria-label="Board minimap"
      />
    </div>
  );
}
