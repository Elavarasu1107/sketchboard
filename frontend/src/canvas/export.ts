import type { BoardElement } from "../types";
import { drawElement, getElementBounds } from "./renderer";

function getSceneBounds(elements: BoardElement[]) {
  if (elements.length === 0) {
    return { minX: 0, minY: 0, maxX: 800, maxY: 600 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = getElementBounds(el);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return { minX: minX - 40, minY: minY - 40, maxX: maxX + 40, maxY: maxY + 40 };
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportPNG(elements: BoardElement[], boardName: string) {
  const { minX, minY, maxX, maxY } = getSceneBounds(elements);
  const width = Math.max(400, maxX - minX);
  const height = Math.max(300, maxY - minY);

  const canvas = document.createElement("canvas");
  const scale = 2;
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.translate(-minX, -minY);

  for (const el of elements) {
    drawElement(ctx, el, false);
  }

  canvas.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${boardName || "whiteboard"}.png`);
  }, "image/png");
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function exportSVG(elements: BoardElement[], boardName: string) {
  const { minX, minY, maxX, maxY } = getSceneBounds(elements);
  const width = Math.max(400, maxX - minX);
  const height = Math.max(300, maxY - minY);

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}">`,
    `<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#ffffff"/>`,
  ];

  for (const el of elements) {
    const stroke = el.data.stroke || "#1e293b";
    const fill = el.data.fill && el.data.fill !== "transparent" ? el.data.fill : "none";
    const sw = el.data.strokeWidth || 2;
    const opacity = el.data.opacity ?? 1;

    if (el.type === "pen" && el.data.points?.length) {
      const d = el.data.points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
      parts.push(`<path d="${d}" stroke="${stroke}" stroke-width="${sw}" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`);
    } else if (el.type === "rect") {
      const b = getElementBounds(el);
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="6" stroke="${stroke}" stroke-width="${sw}" fill="${fill}" opacity="${opacity}"/>`);
    } else if (el.type === "ellipse") {
      const b = getElementBounds(el);
      parts.push(`<ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" stroke="${stroke}" stroke-width="${sw}" fill="${fill}" opacity="${opacity}"/>`);
    } else if (el.type === "line" || el.type === "arrow") {
      parts.push(`<line x1="${el.x}" y1="${el.y}" x2="${el.x + el.width}" y2="${el.y + el.height}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" opacity="${opacity}"/>`);
    } else if (el.type === "text") {
      const fs = el.data.fontSize || 20;
      parts.push(`<text x="${el.x}" y="${el.y + fs}" font-family="Inter, sans-serif" font-size="${fs}" fill="${stroke}" opacity="${opacity}">${escapeXml(el.data.text || "")}</text>`);
    } else if (el.type === "sticky") {
      const b = getElementBounds(el);
      const bg = el.data.fill && el.data.fill !== "transparent" ? el.data.fill : "#fef08a";
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${Math.max(b.w, 140)}" height="${Math.max(b.h, 120)}" rx="8" fill="${bg}" stroke="#cbd5e1" opacity="${opacity}"/>`);
      parts.push(`<text x="${b.x + 12}" y="${b.y + 28}" font-family="Inter, sans-serif" font-size="15" fill="#1e293b">${escapeXml(el.data.text || "")}</text>`);
    }
  }

  parts.push("</svg>");
  const blob = new Blob([parts.join("\n")], { type: "image/svg+xml;charset=utf-8" });
  downloadBlob(blob, `${boardName || "whiteboard"}.svg`);
}

export function exportJSON(elements: BoardElement[], boardName: string) {
  const blob = new Blob([JSON.stringify(elements, null, 2)], { type: "application/json" });
  downloadBlob(blob, `${boardName || "whiteboard"}.json`);
}
