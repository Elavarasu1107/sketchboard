import type { BoardElement, RemoteCursor } from "../types";
import type { Camera } from "../store/useBoardStore";

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

let _measureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (!_measureCtx && typeof document !== "undefined") {
    _measureCtx = document.createElement("canvas").getContext("2d");
  }
  return _measureCtx;
}

export function getElementBounds(el: BoardElement): Bounds {
  if (el.type === "pen" && el.data.points && el.data.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of el.data.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { x: minX, y: minY, w: Math.max(4, maxX - minX), h: Math.max(4, maxY - minY) };
  }

  if (el.type === "line" || el.type === "arrow") {
    const x1 = el.x;
    const y1 = el.y;
    const x2 = el.x + el.width;
    const y2 = el.y + el.height;
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      w: Math.max(4, Math.abs(x2 - x1)),
      h: Math.max(4, Math.abs(y2 - y1)),
    };
  }

  if (el.type === "text") {
    const text = el.data.text || "Text";
    const fontSize = el.data.fontSize || 20;
    const weight = el.data.fontWeight === "bold" ? "700" : "500";
    const mctx = getMeasureCtx();
    if (mctx) {
      mctx.font = `${weight} ${fontSize}px Inter, system-ui, sans-serif`;
      const lines =
        el.width > 40 ? wrapText(mctx, text, el.width) : text.split("\n");
      const maxWidth = Math.max(
        ...lines.map((l) => mctx.measureText(l).width),
        24
      );
      return {
        x: el.x,
        y: el.y,
        w: Math.max(el.width > 40 ? el.width : 0, maxWidth),
        h: Math.max(fontSize * 1.3, lines.length * fontSize * 1.3),
      };
    }
    const lines = text.split("\n");
    const maxLen = Math.max(...lines.map((l) => l.length), 1);
    return {
      x: el.x,
      y: el.y,
      w: Math.max(el.width || 0, maxLen * fontSize * 0.6),
      h: Math.max(el.height || 0, lines.length * fontSize * 1.3),
    };
  }

  const x = el.width < 0 ? el.x + el.width : el.x;
  const y = el.height < 0 ? el.y + el.height : el.y;
  return { x, y, w: Math.abs(el.width), h: Math.abs(el.height) };
}

export function getEdgeAnchor(
  shape: BoardElement,
  targetX: number,
  targetY: number
): { x: number; y: number } {
  const b = getElementBounds(shape);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const dx = targetX - cx;
  const dy = targetY - cy;
  if (Math.abs(dx) * b.h >= Math.abs(dy) * b.w) {
    return { x: dx >= 0 ? b.x + b.w : b.x, y: cy };
  }
  return { x: cx, y: dy >= 0 ? b.y + b.h : b.y };
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hitTest(elements: BoardElement[], wx: number, wy: number, pad = 8): BoardElement | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (el.type === "pen" && el.data.points && el.data.points.length > 0) {
      const pts = el.data.points;
      const threshold = pad + (el.data.strokeWidth || 2) / 2;
      if (pts.length === 1) {
        if (Math.hypot(wx - pts[0].x, wy - pts[0].y) <= threshold) return el;
      } else {
        for (let j = 0; j < pts.length - 1; j++) {
          if (distToSegment(wx, wy, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y) <= threshold) {
            return el;
          }
        }
      }
      continue;
    }

    if (el.type === "line" || el.type === "arrow") {
      const threshold = pad + (el.data.strokeWidth || 2) / 2;
      const x1 = el.x;
      const y1 = el.y;
      const x2 = el.x + el.width;
      const y2 = el.y + el.height;
      const routing = el.type === "arrow" ? el.data.routing || "straight" : "straight";

      if (routing === "elbow") {
        const midX = (x1 + x2) / 2;
        if (
          distToSegment(wx, wy, x1, y1, midX, y1) <= threshold ||
          distToSegment(wx, wy, midX, y1, midX, y2) <= threshold ||
          distToSegment(wx, wy, midX, y2, x2, y2) <= threshold
        ) {
          return el;
        }
      } else if (routing === "curved") {
        const cpx = (x1 + x2) / 2;
        const cpy = y1;
        const steps = 12;
        let prevX = x1;
        let prevY = y1;
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const inv = 1 - t;
          const curX = inv * inv * x1 + 2 * inv * t * cpx + t * t * x2;
          const curY = inv * inv * y1 + 2 * inv * t * cpy + t * t * y2;
          if (distToSegment(wx, wy, prevX, prevY, curX, curY) <= threshold) return el;
          prevX = curX;
          prevY = curY;
        }
      } else if (distToSegment(wx, wy, x1, y1, x2, y2) <= threshold) {
        return el;
      }
      continue;
    }

    const b = getElementBounds(el);
    if (wx >= b.x - pad && wx <= b.x + b.w + pad && wy >= b.y - pad && wy <= b.y + b.h + pad) {
      return el;
    }
  }
  return null;
}

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera
) {
  const step = 32 * camera.zoom;
  if (step < 8) return;

  const offsetX = ((camera.x * camera.zoom) % step + step) % step;
  const offsetY = ((camera.y * camera.zoom) % step + step) % step;

  ctx.fillStyle = "#cbd5e1";
  ctx.beginPath();
  for (let x = offsetX; x < width; x += step) {
    for (let y = offsetY; y < height; y += step) {
      ctx.moveTo(x + 1.2, y);
      ctx.arc(x, y, 1.2, 0, Math.PI * 2);
    }
  }
  ctx.fill();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split("\n");
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(" ");
    let current = "";
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    lines.push(current);
  }
  return lines;
}

export function drawElement(
  ctx: CanvasRenderingContext2D,
  el: BoardElement,
  isSelected = false
) {
  ctx.save();
  ctx.globalAlpha = el.data.opacity ?? 1;
  ctx.strokeStyle = el.data.stroke || "#1e293b";
  ctx.fillStyle = el.data.fill && el.data.fill !== "transparent" ? el.data.fill : "transparent";
  const baseLineWidth = el.data.strokeWidth || 2;
  ctx.lineWidth = baseLineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (el.data.strokeStyle === "dashed") {
    ctx.setLineDash([Math.max(6, baseLineWidth * 3), Math.max(4, baseLineWidth * 2)]);
  } else {
    ctx.setLineDash([]);
  }

  if (el.type === "pen") {
    const pts = el.data.points || [];
    const hasPressure = pts.some((pt) => pt.p !== undefined);
    if (pts.length > 0) {
      if (hasPressure && pts.length > 1) {
        const baseWidth = el.data.strokeWidth || 2;
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = pts[i];
          const p1 = pts[i + 1];
          const pressure = ((p0.p ?? 0.5) + (p1.p ?? 0.5)) / 2;
          ctx.lineWidth = Math.max(1, baseWidth * (0.4 + pressure * 1.2));
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        if (pts.length === 1) {
          ctx.lineTo(pts[0].x + 0.1, pts[0].y + 0.1);
        } else {
          for (let i = 1; i < pts.length - 1; i++) {
            const midX = (pts[i].x + pts[i + 1].x) / 2;
            const midY = (pts[i].y + pts[i + 1].y) / 2;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
          }
          const last = pts[pts.length - 1];
          ctx.lineTo(last.x, last.y);
        }
        ctx.stroke();
      }
    }
  } else if (el.type === "rect") {
    const b = getElementBounds(el);
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 6);
    if (el.data.fill && el.data.fill !== "transparent") ctx.fill();
    ctx.stroke();
    if (el.data.text) {
      ctx.setLineDash([]);
      const fontSize = Math.min(20, Math.max(12, Math.floor(Math.min(b.w, b.h) * 0.22)));
      const weight = el.data.fontWeight === "bold" ? "700" : "500";
      ctx.font = `${weight} ${fontSize}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = el.data.textColor || "#1e293b";
      const align = el.data.textAlign || "center";
      ctx.textAlign = align;
      ctx.textBaseline = "middle";
      const pad = 12;
      const lines = wrapText(ctx, el.data.text, Math.max(24, b.w - pad * 2));
      const lineH = fontSize * 1.25;
      const startY = b.y + b.h / 2 - ((lines.length - 1) * lineH) / 2;
      const tx = align === "left" ? b.x + pad : align === "right" ? b.x + b.w - pad : b.x + b.w / 2;
      lines.forEach((line, idx) => {
        ctx.fillText(line, tx, startY + idx * lineH);
      });
    }
  } else if (el.type === "ellipse") {
    const b = getElementBounds(el);
    ctx.beginPath();
    ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, Math.max(1, b.w / 2), Math.max(1, b.h / 2), 0, 0, Math.PI * 2);
    if (el.data.fill && el.data.fill !== "transparent") ctx.fill();
    ctx.stroke();
    if (el.data.text) {
      ctx.setLineDash([]);
      const fontSize = Math.min(20, Math.max(12, Math.floor(Math.min(b.w, b.h) * 0.2)));
      const weight = el.data.fontWeight === "bold" ? "700" : "500";
      ctx.font = `${weight} ${fontSize}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = el.data.textColor || "#1e293b";
      const align = el.data.textAlign || "center";
      ctx.textAlign = align;
      ctx.textBaseline = "middle";
      const maxW = Math.max(24, b.w * 0.72);
      const lines = wrapText(ctx, el.data.text, maxW);
      const lineH = fontSize * 1.25;
      const startY = b.y + b.h / 2 - ((lines.length - 1) * lineH) / 2;
      const tx = align === "left" ? b.x + b.w * 0.16 : align === "right" ? b.x + b.w * 0.84 : b.x + b.w / 2;
      lines.forEach((line, idx) => {
        ctx.fillText(line, tx, startY + idx * lineH);
      });
    }
  } else if (el.type === "line" || el.type === "arrow") {
    const x1 = el.x;
    const y1 = el.y;
    const x2 = el.x + el.width;
    const y2 = el.y + el.height;
    const routing = el.type === "arrow" ? el.data.routing || "straight" : "straight";

    let labelX = (x1 + x2) / 2;
    let labelY = (y1 + y2) / 2;
    let endAngle = Math.atan2(y2 - y1, x2 - x1);

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (routing === "elbow") {
      const midX = (x1 + x2) / 2;
      ctx.lineTo(midX, y1);
      ctx.lineTo(midX, y2);
      ctx.lineTo(x2, y2);
      labelX = midX;
      labelY = (y1 + y2) / 2;
      endAngle = x2 >= midX ? 0 : Math.PI;
    } else if (routing === "curved") {
      const cpx = (x1 + x2) / 2;
      const cpy = y1;
      ctx.quadraticCurveTo(cpx, cpy, x2, y2);
      labelX = 0.25 * x1 + 0.5 * cpx + 0.25 * x2;
      labelY = 0.25 * y1 + 0.5 * cpy + 0.25 * y2;
      endAngle = Math.atan2(y2 - cpy, x2 - cpx);
    } else {
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();

    if (el.type === "arrow") {
      ctx.setLineDash([]);
      const headLen = Math.max(12, (el.data.strokeWidth || 2) * 4);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(endAngle - Math.PI / 6), y2 - headLen * Math.sin(endAngle - Math.PI / 6));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(endAngle + Math.PI / 6), y2 - headLen * Math.sin(endAngle + Math.PI / 6));
      ctx.stroke();

      if (el.data.text) {
        const weight = el.data.fontWeight === "bold" ? "700" : "500";
        ctx.font = `${weight} 13px Inter, system-ui, sans-serif`;
        const tw = ctx.measureText(el.data.text).width;
        const pw = tw + 14;
        const ph = 22;
        ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
        ctx.beginPath();
        ctx.roundRect(labelX - pw / 2, labelY - ph / 2, pw, ph, 6);
        ctx.fill();
        ctx.strokeStyle = "rgba(15, 23, 42, 0.14)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = el.data.textColor || "#1e293b";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(el.data.text, labelX, labelY);
      }
    }
  } else if (el.type === "text") {
    ctx.setLineDash([]);
    const fontSize = el.data.fontSize || 20;
    const weight = el.data.fontWeight === "bold" ? "700" : "500";
    ctx.font = `${weight} ${fontSize}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = el.data.stroke || "#1e293b";
    const align = el.data.textAlign || "left";
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    const maxW = el.width > 40 ? el.width : Infinity;
    const lines = maxW < Infinity ? wrapText(ctx, el.data.text || "", maxW) : (el.data.text || "").split("\n");
    const boxW = Math.max(...lines.map((l) => ctx.measureText(l).width), el.width || 0);
    const tx = align === "center" ? el.x + boxW / 2 : align === "right" ? el.x + boxW : el.x;
    lines.forEach((line, idx) => {
      ctx.fillText(line, tx, el.y + idx * fontSize * 1.3);
    });
  } else if (el.type === "sticky") {
    ctx.setLineDash([]);
    const b = getElementBounds(el);
    const w = Math.max(b.w, 140);
    const h = Math.max(b.h, 120);
    ctx.shadowColor = "rgba(15, 23, 42, 0.14)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = el.data.fill && el.data.fill !== "transparent" ? el.data.fill : "#fef08a";
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, w, h, 8);
    ctx.fill();

    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "rgba(15, 23, 42, 0.12)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#1e293b";
    const weight = el.data.fontWeight === "bold" ? "700" : "500";
    ctx.font = `${weight} 15px Inter, system-ui, sans-serif`;
    const align = el.data.textAlign || "left";
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    const lines = wrapText(ctx, el.data.text || "Note", w - 24);
    const tx = align === "center" ? b.x + w / 2 : align === "right" ? b.x + w - 12 : b.x + 12;
    lines.forEach((line, idx) => {
      if (14 + idx * 20 < h - 16) {
        ctx.fillText(line, tx, b.y + 12 + idx * 20);
      }
    });
  }

  if (isSelected) {
    const b = getElementBounds(el);
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "#4f46e5";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12);
    ctx.setLineDash([]);
  }

  ctx.restore();
}

export function drawRemoteCursors(
  ctx: CanvasRenderingContext2D,
  cursors: Record<string, RemoteCursor>,
  camera: Camera
) {
  const now = Date.now();
  for (const cursor of Object.values(cursors)) {
    if (now - cursor.lastSeen > 8000) continue;
    const sx = (cursor.x + camera.x) * camera.zoom;
    const sy = (cursor.y + camera.y) * camera.zoom;

    ctx.save();
    ctx.translate(sx, sy);

    // Cursor pointer
    ctx.fillStyle = cursor.color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 16);
    ctx.lineTo(4.5, 12.5);
    ctx.lineTo(9, 19);
    ctx.lineTo(11.5, 17.5);
    ctx.lineTo(7, 11);
    ctx.lineTo(12, 11);
    ctx.closePath();
    ctx.fill();

    // Username badge
    ctx.font = "600 11px Inter, system-ui, sans-serif";
    const textW = ctx.measureText(cursor.username).width;
    ctx.fillStyle = cursor.color;
    ctx.beginPath();
    ctx.roundRect(12, 14, textW + 12, 20, 6);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.fillText(cursor.username, 18, 24);
    ctx.restore();
  }
}
