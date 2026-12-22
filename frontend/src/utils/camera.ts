import type { Camera } from "../store/useBoardStore";

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 4;

/** Smooth zoom sensitivity for trackpad pinch & mouse Ctrl+Wheel. */
const WHEEL_ZOOM_SENSITIVITY = 0.0045;
const MAX_NORMALIZED_WHEEL_DELTA = 120;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * Normalize wheel event deltas across browsers and input devices.
 * Handles pixel (0), line (1), and page (2) delta modes consistently.
 */
export function normalizeWheelDelta(e: WheelEvent): { dx: number; dy: number } {
  let multiplier = 1;
  if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) {
    multiplier = 16;
  } else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
    multiplier = window.innerHeight || 800;
  }
  return {
    dx: e.deltaX * multiplier,
    dy: e.deltaY * multiplier,
  };
}

/**
 * Zoom the camera toward/away from a specific screen coordinate (sx, sy)
 * so the world point under the cursor stays visually pinned.
 */
export function zoomAtPoint(
  camera: Camera,
  sx: number,
  sy: number,
  targetZoom: number
): Camera {
  const nextZoom = clampZoom(targetZoom);
  const wx = sx / camera.zoom - camera.x;
  const wy = sy / camera.zoom - camera.y;
  return {
    zoom: nextZoom,
    x: sx / nextZoom - wx,
    y: sy / nextZoom - wy,
  };
}

/**
 * Compute smooth exponential zoom factor from a normalized vertical wheel delta.
 * Works naturally for both tiny trackpad pinch deltas and discrete mouse wheel notches.
 */
export function wheelDeltaToZoomFactor(normalizedDeltaY: number): number {
  const clamped = Math.max(
    -MAX_NORMALIZED_WHEEL_DELTA,
    Math.min(MAX_NORMALIZED_WHEEL_DELTA, normalizedDeltaY)
  );
  return Math.exp(-clamped * WHEEL_ZOOM_SENSITIVITY);
}
