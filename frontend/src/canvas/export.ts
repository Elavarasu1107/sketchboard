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
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Defer revocation so browsers don't cancel large downloads before reading the blob URL
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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

function renderSvgMultilineText(
  text: string,
  x: number,
  y: number,
  lineHeight: number,
  attrs: string,
  centerVertically = false
): string {
  const lines = text.split("\n");
  if (lines.length === 1) {
    return `<text x="${x}" y="${y}" ${attrs}>${escapeXml(lines[0])}</text>`;
  }
  const startY = centerVertically ? y - ((lines.length - 1) * lineHeight) / 2 : y;
  const spans = lines
    .map((line, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : lineHeight}">${escapeXml(line || " ")}</tspan>`)
    .join("");
  return `<text x="${x}" y="${startY}" ${attrs}>${spans}</text>`;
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
    const dash =
      el.data.strokeStyle === "dashed"
        ? ` stroke-dasharray="${Math.max(6, sw * 3)} ${Math.max(4, sw * 2)}"`
        : "";
    const fontWeight = el.data.fontWeight === "bold" ? "700" : "500";
    const labelColor = el.data.textColor || "#1e293b";

    if (el.type === "pen" && el.data.points?.length) {
      const d = el.data.points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
      parts.push(
        `<path d="${d}" stroke="${stroke}" stroke-width="${sw}" fill="none" stroke-linecap="round" stroke-linejoin="round"${dash} opacity="${opacity}"/>`
      );
    } else if (el.type === "rect") {
      const b = getElementBounds(el);
      parts.push(
        `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="6" stroke="${stroke}" stroke-width="${sw}" fill="${fill}"${dash} opacity="${opacity}"/>`
      );
      if (el.data.text) {
        const fs = Math.min(20, Math.max(12, Math.floor(Math.min(b.w, b.h) * 0.22)));
        parts.push(
          renderSvgMultilineText(
            el.data.text,
            b.x + b.w / 2,
            b.y + b.h / 2,
            fs * 1.25,
            `text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif" font-size="${fs}" font-weight="${fontWeight}" fill="${labelColor}" opacity="${opacity}"`,
            true
          )
        );
      }
    } else if (el.type === "ellipse") {
      const b = getElementBounds(el);
      parts.push(
        `<ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" stroke="${stroke}" stroke-width="${sw}" fill="${fill}"${dash} opacity="${opacity}"/>`
      );
      if (el.data.text) {
        const fs = Math.min(20, Math.max(12, Math.floor(Math.min(b.w, b.h) * 0.2)));
        parts.push(
          renderSvgMultilineText(
            el.data.text,
            b.x + b.w / 2,
            b.y + b.h / 2,
            fs * 1.25,
            `text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif" font-size="${fs}" font-weight="${fontWeight}" fill="${labelColor}" opacity="${opacity}"`,
            true
          )
        );
      }
    } else if (el.type === "line" || el.type === "arrow") {
      const x1 = el.x;
      const y1 = el.y;
      const x2 = el.x + el.width;
      const y2 = el.y + el.height;
      const routing = el.type === "arrow" ? el.data.routing || "straight" : "straight";
      let d = `M ${x1} ${y1} L ${x2} ${y2}`;
      let lx = (x1 + x2) / 2;
      let ly = (y1 + y2) / 2;
      let endAngle = Math.atan2(y2 - y1, x2 - x1);

      if (routing === "elbow") {
        const midX = (x1 + x2) / 2;
        d = `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
        lx = midX;
        endAngle = x2 >= midX ? 0 : Math.PI;
      } else if (routing === "curved") {
        const cpx = (x1 + x2) / 2;
        const cpy = y1;
        d = `M ${x1} ${y1} Q ${cpx} ${cpy} ${x2} ${y2}`;
        lx = 0.25 * x1 + 0.5 * cpx + 0.25 * x2;
        ly = 0.25 * y1 + 0.5 * cpy + 0.25 * y2;
        endAngle = Math.atan2(y2 - cpy, x2 - cpx);
      }

      parts.push(
        `<path d="${d}" stroke="${stroke}" stroke-width="${sw}" fill="none" stroke-linecap="round"${dash} opacity="${opacity}"/>`
      );

      if (el.type === "arrow") {
        const headLen = Math.max(12, sw * 4);
        const ax1 = x2 - headLen * Math.cos(endAngle - Math.PI / 6);
        const ay1 = y2 - headLen * Math.sin(endAngle - Math.PI / 6);
        const ax2 = x2 - headLen * Math.cos(endAngle + Math.PI / 6);
        const ay2 = y2 - headLen * Math.sin(endAngle + Math.PI / 6);
        parts.push(
          `<path d="M ${ax1} ${ay1} L ${x2} ${y2} L ${ax2} ${ay2}" stroke="${stroke}" stroke-width="${sw}" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`
        );
        if (el.data.text) {
          parts.push(
            `<text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif" font-size="13" font-weight="${fontWeight}" fill="${labelColor}" opacity="${opacity}">${escapeXml(el.data.text)}</text>`
          );
        }
      }
    } else if (el.type === "text") {
      const fs = el.data.fontSize || 20;
      parts.push(
        renderSvgMultilineText(
          el.data.text || "",
          el.x,
          el.y + fs,
          fs * 1.3,
          `font-family="Inter, sans-serif" font-size="${fs}" font-weight="${fontWeight}" fill="${stroke}" opacity="${opacity}"`
        )
      );
    } else if (el.type === "sticky") {
      const b = getElementBounds(el);
      const bg = el.data.fill && el.data.fill !== "transparent" ? el.data.fill : "#fef08a";
      parts.push(
        `<rect x="${b.x}" y="${b.y}" width="${Math.max(b.w, 140)}" height="${Math.max(b.h, 120)}" rx="8" fill="${bg}" stroke="#cbd5e1" opacity="${opacity}"/>`
      );
      parts.push(
        renderSvgMultilineText(
          el.data.text || "",
          b.x + 12,
          b.y + 28,
          20,
          `font-family="Inter, sans-serif" font-size="15" font-weight="${fontWeight}" fill="#1e293b" opacity="${opacity}"`
        )
      );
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
