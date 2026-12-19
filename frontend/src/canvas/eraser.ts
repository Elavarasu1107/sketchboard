import type { BoardElement, Point } from "../types";

const EPS = 1e-4;

function lerpPoint(a: Point, b: Point, t: number): Point {
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  if (a.p !== undefined || b.p !== undefined) {
    const p0 = a.p ?? 0.5;
    const p1 = b.p ?? 0.5;
    return { x, y, p: Number((p0 + (p1 - p0) * t).toFixed(2)) };
  }
  return { x, y };
}

/**
 * Returns the sub-segments of segment (a -> b) that lie strictly outside
 * the circle centered at (cx, cy) with radius r.
 * Also reports whether any part of the segment was removed.
 */
function clipSegmentOutsideCircle(
  a: Point,
  b: Point,
  cx: number,
  cy: number,
  r: number
): { pieces: Array<[Point, Point]>; clipped: boolean } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const fx = a.x - cx;
  const fy = a.y - cy;

  const aa = dx * dx + dy * dy;
  if (aa < 1e-9) {
    const inside = fx * fx + fy * fy <= r * r;
    return { pieces: inside ? [] : [[a, b]], clipped: inside };
  }

  const bb = 2 * (fx * dx + fy * dy);
  const cc = fx * fx + fy * fy - r * r;
  const disc = bb * bb - 4 * aa * cc;

  if (disc <= 0) {
    return { pieces: [[a, b]], clipped: false };
  }

  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-bb - sqrtDisc) / (2 * aa);
  const t2 = (-bb + sqrtDisc) / (2 * aa);

  // Completely outside the segment [0, 1]
  if (t2 <= 0 || t1 >= 1) {
    return { pieces: [[a, b]], clipped: false };
  }

  const pieces: Array<[Point, Point]> = [];
  if (t1 > EPS) {
    pieces.push([a, lerpPoint(a, b, t1)]);
  }
  if (t2 < 1 - EPS) {
    pieces.push([lerpPoint(a, b, t2), b]);
  }
  return { pieces, clipped: true };
}

function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3;
}

/**
 * Erases the exact portion of a freehand `pen` stroke intersecting the circle (cx, cy, radius).
 * Returns `null` if untouched, `[]` if completely erased, or the replacement stroke segment(s).
 */
export function erasePenStrokeAt(
  el: BoardElement,
  cx: number,
  cy: number,
  radius: number,
  newId: () => string
): BoardElement[] | null {
  const pts = el.data.points;
  if (!pts || pts.length === 0) return null;

  const r = radius + (el.data.strokeWidth || 2) / 2;

  if (pts.length === 1) {
    const inside = Math.hypot(pts[0].x - cx, pts[0].y - cy) <= r;
    return inside ? [] : null;
  }

  const runs: Point[][] = [];
  let activeRun: Point[] | null = null;
  let anyClipped = false;

  for (let i = 0; i < pts.length - 1; i++) {
    const { pieces, clipped } = clipSegmentOutsideCircle(pts[i], pts[i + 1], cx, cy, r);
    if (clipped) anyClipped = true;

    for (const [start, end] of pieces) {
      if (activeRun && samePoint(activeRun[activeRun.length - 1], start)) {
        activeRun.push(end);
      } else {
        if (activeRun && activeRun.length >= 2) {
          runs.push(activeRun);
        }
        activeRun = [start, end];
      }
    }

    if (pieces.length === 0 && activeRun) {
      if (activeRun.length >= 2) runs.push(activeRun);
      activeRun = null;
    }
  }

  if (activeRun && activeRun.length >= 2) {
    runs.push(activeRun);
  }

  if (!anyClipped) return null;

  return runs.map((runPts, idx) => ({
    ...el,
    id: idx === 0 ? el.id : newId(),
    x: runPts[0].x,
    y: runPts[0].y,
    data: { ...el.data, points: runPts },
  }));
}

/**
 * Erases the exact portion of a `line` element intersecting the circle (cx, cy, radius),
 * trimming ends or splitting the line into two vector lines.
 */
export function eraseLineAt(
  el: BoardElement,
  cx: number,
  cy: number,
  radius: number,
  newId: () => string
): BoardElement[] | null {
  const r = radius + (el.data.strokeWidth || 2) / 2;
  const start: Point = { x: el.x, y: el.y };
  const end: Point = { x: el.x + el.width, y: el.y + el.height };
  const { pieces, clipped } = clipSegmentOutsideCircle(start, end, cx, cy, r);
  if (!clipped) return null;

  return pieces
    .filter(([p0, p1]) => Math.hypot(p1.x - p0.x, p1.y - p0.y) >= 1)
    .map(([p0, p1], idx) => ({
      ...el,
      id: idx === 0 ? el.id : newId(),
      x: p0.x,
      y: p0.y,
      width: p1.x - p0.x,
      height: p1.y - p0.y,
    }));
}
