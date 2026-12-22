import type { BoardElement, ElementType } from "../types";

export const VALID_ELEMENT_TYPES: ReadonlySet<ElementType> = new Set([
  "pen",
  "rect",
  "ellipse",
  "line",
  "arrow",
  "text",
  "sticky",
]);

export function validateBoardName(raw: string, existingNames?: string[]): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "Board name cannot be empty.";
  }
  if (trimmed.length < 2) {
    return "Board name must be at least 2 characters.";
  }
  if (trimmed.length > 255) {
    return "Board name must be 255 characters or fewer.";
  }
  if (existingNames && existingNames.some((n) => n.trim().toLowerCase() === trimmed.toLowerCase())) {
    return "You already have a board with this name.";
  }
  return null;
}

export interface ImportValidationResult {
  valid: BoardElement[];
  invalidCount: number;
  typeCounts: Partial<Record<ElementType, number>>;
}

export function validateImportedElements(raw: unknown): ImportValidationResult | { error: string } {
  if (!Array.isArray(raw)) {
    return { error: "JSON file must contain an array of board elements." };
  }
  const valid: BoardElement[] = [];
  let invalidCount = 0;
  const typeCounts: Partial<Record<ElementType, number>> = {};

  for (const item of raw) {
    if (!item || typeof item !== "object") {
      invalidCount++;
      continue;
    }
    const candidate = item as Record<string, unknown>;
    const id = candidate.id;
    const type = candidate.type;
    const x = candidate.x;
    const y = candidate.y;

    if (
      typeof id !== "string" ||
      id.trim().length === 0 ||
      typeof type !== "string" ||
      !VALID_ELEMENT_TYPES.has(type as ElementType) ||
      typeof x !== "number" ||
      !Number.isFinite(x) ||
      typeof y !== "number" ||
      !Number.isFinite(y)
    ) {
      invalidCount++;
      continue;
    }

    const el: BoardElement = {
      id: id.trim(),
      type: type as ElementType,
      x,
      y,
      width: typeof candidate.width === "number" && Number.isFinite(candidate.width) ? candidate.width : 0,
      height: typeof candidate.height === "number" && Number.isFinite(candidate.height) ? candidate.height : 0,
      z_index: typeof candidate.z_index === "number" && Number.isFinite(candidate.z_index) ? candidate.z_index : valid.length,
      data: candidate.data && typeof candidate.data === "object" && !Array.isArray(candidate.data)
        ? (candidate.data as BoardElement["data"])
        : {},
      is_deleted: Boolean(candidate.is_deleted),
    };
    valid.push(el);
    typeCounts[el.type] = (typeCounts[el.type] ?? 0) + 1;
  }

  return { valid, invalidCount, typeCounts };
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
