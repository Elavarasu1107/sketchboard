import { AlertTriangle, FileJson, Layers, Loader2, Replace } from "lucide-react";
import { useState } from "react";
import type { ElementType } from "../types";
import type { ImportValidationResult } from "../utils/validation";
import { Modal } from "./ui/Modal";

interface ImportModalProps {
  fileName: string;
  validation: ImportValidationResult;
  currentElementCount: number;
  busy?: boolean;
  onImport: (mode: "merge" | "replace") => void;
  onCancel: () => void;
}

const TYPE_LABELS: Record<ElementType, string> = {
  pen: "Pen strokes",
  rect: "Rectangles",
  ellipse: "Ellipses",
  line: "Lines",
  arrow: "Arrows",
  text: "Text blocks",
  sticky: "Sticky notes",
};

export function ImportModal({
  fileName,
  validation,
  currentElementCount,
  busy = false,
  onImport,
  onCancel,
}: ImportModalProps) {
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const { valid, invalidCount, typeCounts } = validation;
  const breakdown = Object.entries(typeCounts) as Array<[ElementType, number]>;

  return (
    <Modal
      title="Import JSON Board"
      subtitle={fileName}
      size="md"
      busy={busy}
      onClose={onCancel}
      icon={
        <div className="h-8 w-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
          <FileJson className="h-4 w-4" />
        </div>
      }
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || valid.length === 0}
            onClick={() => onImport(mode)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 shadow-xs transition ${
              mode === "replace"
                ? "bg-red-600 hover:bg-red-700"
                : "bg-indigo-600 hover:bg-indigo-700"
            }`}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {busy
              ? "Importing..."
              : mode === "replace"
                ? `Replace Board (${valid.length})`
                : `Merge ${valid.length} Element${valid.length === 1 ? "" : "s"}`}
          </button>
        </>
      }
    >
      <div className="space-y-3.5 text-xs">
        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-700">Valid elements found</span>
            <span className="font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full tabular-nums">
              {valid.length}
            </span>
          </div>
          {breakdown.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {breakdown.map(([type, count]) => (
                <span
                  key={type}
                  className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600"
                >
                  <span className="font-medium text-slate-800 tabular-nums">{count}</span>
                  <span>{TYPE_LABELS[type]}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {invalidCount > 0 && (
          <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
            <span>
              Skipped <strong>{invalidCount}</strong> malformed item{invalidCount === 1 ? "" : "s"} that did not match the board element schema.
            </span>
          </div>
        )}

        <div className="space-y-2">
          <div className="font-medium text-slate-700">Import mode</div>
          <label
            className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition ${
              mode === "merge"
                ? "border-indigo-500 bg-indigo-50/40 ring-1 ring-indigo-500/30"
                : "border-slate-200 hover:bg-slate-50"
            }`}
          >
            <input
              type="radio"
              name="import-mode"
              value="merge"
              checked={mode === "merge"}
              onChange={() => setMode("merge")}
              className="mt-0.5 accent-indigo-600"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <Layers className="h-3.5 w-3.5 text-indigo-600" />
                Merge with existing board
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Keep your current {currentElementCount} element{currentElementCount === 1 ? "" : "s"} and add or update imported items.
              </p>
            </div>
          </label>

          <label
            className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition ${
              mode === "replace"
                ? "border-red-400 bg-red-50/40 ring-1 ring-red-400/30"
                : "border-slate-200 hover:bg-slate-50"
            }`}
          >
            <input
              type="radio"
              name="import-mode"
              value="replace"
              checked={mode === "replace"}
              onChange={() => setMode("replace")}
              className="mt-0.5 accent-red-600"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <Replace className="h-3.5 w-3.5 text-red-600" />
                Replace entire board
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Clear all current elements and replace them with the imported file.
              </p>
            </div>
          </label>
        </div>
      </div>
    </Modal>
  );
}
