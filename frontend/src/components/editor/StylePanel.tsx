import { AlignCenter, AlignLeft, AlignRight, Bold, Copy, Trash2 } from "lucide-react";
import type { ElementData, ElementType, ToolType } from "../../types";

export const SIZE_PRESETS = [1, 2, 3, 4, 6, 8] as const;

export const ERASER_RADIUS_BY_SIZE: Record<number, number> = {
  1: 3,
  2: 6,
  3: 9,
  4: 12,
  6: 18,
  8: 24,
};

export const getEraserRadius = (size: number) =>
  ERASER_RADIUS_BY_SIZE[size] ?? Math.max(3, size * 3);

const STROKE_COLORS = [
  { value: "#1e293b", label: "Slate" },
  { value: "#ef4444", label: "Red" },
  { value: "#3b82f6", label: "Blue" },
  { value: "#10b981", label: "Emerald" },
  { value: "#f59e0b", label: "Amber" },
  { value: "#8b5cf6", label: "Violet" },
];

const FILL_COLORS = [
  { value: "transparent", label: "No fill" },
  { value: "#fef08a", label: "Yellow" },
  { value: "#bfdbfe", label: "Blue" },
  { value: "#bbf7d0", label: "Green" },
  { value: "#fecaca", label: "Red" },
  { value: "#e9d5ff", label: "Purple" },
];

interface StylePanelProps {
  tool: ToolType;
  selectedCount: number;
  showArrowRouting: boolean;
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  strokeStyle: "solid" | "dashed";
  fontWeight: "normal" | "bold";
  textAlign: "left" | "center" | "right";
  opacity: number;
  arrowRouting: "straight" | "elbow" | "curved";
  onStrokeColor: (value: string) => void;
  onFillColor: (value: string) => void;
  onStrokeWidth: (value: number) => void;
  onStrokeStyle: (value: "solid" | "dashed") => void;
  onFontWeight: (value: "normal" | "bold") => void;
  onTextAlign: (value: "left" | "center" | "right") => void;
  onOpacity: (value: number) => void;
  onArrowRouting: (value: "straight" | "elbow" | "curved") => void;
  applyStyleToSelection: (patch: Partial<ElementData>, filterType?: ElementType) => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
}

export function StylePanel({
  tool,
  selectedCount,
  showArrowRouting,
  strokeColor,
  fillColor,
  strokeWidth,
  strokeStyle,
  fontWeight,
  textAlign,
  opacity,
  arrowRouting,
  onStrokeColor,
  onFillColor,
  onStrokeWidth,
  onStrokeStyle,
  onFontWeight,
  onTextAlign,
  onOpacity,
  onArrowRouting,
  applyStyleToSelection,
  onDuplicateSelected,
  onDeleteSelected,
}: StylePanelProps) {
  return (
    <aside
      aria-label="Style properties"
      className="absolute left-2.5 top-16 max-h-[calc(100vh-7.25rem)] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden z-20 flex flex-col gap-1.5 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/80 p-1.5 shadow-sm"
    >
      <div className="space-y-1">
        <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 text-center">
          Stroke
        </div>
        <div className="grid grid-cols-3 gap-1 place-items-center">
          {STROKE_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-label={`Stroke color: ${c.label}`}
              title={c.label}
              onClick={() => {
                onStrokeColor(c.value);
                applyStyleToSelection({ stroke: c.value });
              }}
              style={{ backgroundColor: c.value }}
              className={`h-4 w-4 rounded-full border transition ${
                strokeColor === c.value ? "ring-2 ring-indigo-500 ring-offset-1" : "border-slate-200"
              }`}
            />
          ))}
        </div>
      </div>

      <div className="space-y-1 border-t border-slate-100 pt-1">
        <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 text-center">
          Fill
        </div>
        <div className="grid grid-cols-3 gap-1 place-items-center">
          {FILL_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-label={`Fill color: ${c.label}`}
              title={c.label}
              onClick={() => {
                onFillColor(c.value);
                applyStyleToSelection({ fill: c.value });
              }}
              style={{
                backgroundColor: c.value === "transparent" ? "#ffffff" : c.value,
                backgroundImage:
                  c.value === "transparent"
                    ? "linear-gradient(135deg, transparent 44%, #ef4444 45%, #ef4444 55%, transparent 56%)"
                    : undefined,
              }}
              className={`h-4 w-4 rounded-full border transition ${
                fillColor === c.value ? "ring-2 ring-indigo-500 ring-offset-1" : "border-slate-300"
              }`}
            />
          ))}
        </div>
      </div>

      <div className="space-y-1 border-t border-slate-100 pt-1">
        <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 text-center">
          {tool === "eraser" ? "Eraser" : "Size"}
        </div>
        <div className="grid grid-cols-2 gap-0.5">
          {SIZE_PRESETS.map((w) => (
            <button
              key={w}
              type="button"
              aria-label={
                tool === "eraser"
                  ? `Size ${w} (eraser radius ${getEraserRadius(w)}px)`
                  : `Stroke width ${w}px`
              }
              title={tool === "eraser" ? `Eraser ${getEraserRadius(w) * 2}px` : `${w}px`}
              onClick={() => {
                onStrokeWidth(w);
                applyStyleToSelection({ strokeWidth: w });
              }}
              className={`h-4.5 w-8 rounded-md flex items-center justify-center transition ${
                strokeWidth === w ? "bg-indigo-50 text-indigo-600" : "hover:bg-slate-100"
              }`}
            >
              <span
                style={{
                  height: w,
                  backgroundColor: tool === "eraser" ? "#0f172a" : strokeColor,
                }}
                className="w-4.5 rounded-full block"
              />
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1 border-t border-slate-100 pt-1">
        <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 text-center">
          Style
        </div>
        <div className="flex gap-1 justify-center">
          {(["solid", "dashed"] as const).map((styleVal) => (
            <button
              key={styleVal}
              type="button"
              aria-label={`Stroke style: ${styleVal}`}
              title={styleVal === "solid" ? "Solid line" : "Dashed line"}
              onClick={() => {
                onStrokeStyle(styleVal);
                applyStyleToSelection({ strokeStyle: styleVal });
              }}
              className={`h-5 w-7 rounded-md flex items-center justify-center transition ${
                strokeStyle === styleVal
                  ? "bg-indigo-50 text-indigo-600"
                  : "text-slate-500 hover:bg-slate-100"
              }`}
            >
              <span
                className={`w-4 border-t-2 border-current ${
                  styleVal === "dashed" ? "border-dashed" : "border-solid"
                }`}
              />
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1 border-t border-slate-100 pt-1">
        <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 text-center">
          Text
        </div>
        <div className="grid grid-cols-2 gap-0.5 place-items-center">
          <button
            type="button"
            aria-label="Toggle bold text"
            title="Bold"
            onClick={() => {
              const nextW: "normal" | "bold" = fontWeight === "bold" ? "normal" : "bold";
              onFontWeight(nextW);
              applyStyleToSelection({ fontWeight: nextW });
            }}
            className={`h-5 w-7 rounded-md flex items-center justify-center transition ${
              fontWeight === "bold"
                ? "bg-indigo-50 text-indigo-600"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Bold className="h-3 w-3" />
          </button>
          {(
            [
              { id: "left", icon: AlignLeft },
              { id: "center", icon: AlignCenter },
              { id: "right", icon: AlignRight },
            ] as const
          ).map(({ id, icon: AlignIcon }) => (
            <button
              key={id}
              type="button"
              aria-label={`Align text ${id}`}
              title={`Align ${id}`}
              onClick={() => {
                onTextAlign(id);
                applyStyleToSelection({ textAlign: id });
              }}
              className={`h-5 w-7 rounded-md flex items-center justify-center transition ${
                textAlign === id
                  ? "bg-indigo-50 text-indigo-600"
                  : "text-slate-500 hover:bg-slate-100"
              }`}
            >
              <AlignIcon className="h-2.5 w-2.5" />
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1 border-t border-slate-100 pt-1">
        <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 text-center">
          Opacity
        </div>
        <div className="grid grid-cols-3 gap-0.5">
          {[0.3, 0.65, 1].map((op) => (
            <button
              key={op}
              type="button"
              aria-label={`Opacity ${Math.round(op * 100)}%`}
              title={`${Math.round(op * 100)}%`}
              onClick={() => {
                onOpacity(op);
                applyStyleToSelection({ opacity: op });
              }}
              className={`h-4.5 rounded-md text-[8px] font-medium px-0.5 transition ${
                opacity === op
                  ? "bg-indigo-50 text-indigo-600"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {Math.round(op * 100)}
            </button>
          ))}
        </div>
      </div>

      {showArrowRouting && (
        <div className="space-y-1 border-t border-slate-100 pt-1">
          <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 text-center">
            Route
          </div>
          <div className="grid grid-cols-3 gap-0.5">
            {(
              [
                { id: "straight", label: "Str" },
                { id: "elbow", label: "Elb" },
                { id: "curved", label: "Crv" },
              ] as const
            ).map((rt) => (
              <button
                key={rt.id}
                type="button"
                aria-label={`Arrow routing: ${rt.id}`}
                title={`Arrow ${rt.id}`}
                onClick={() => {
                  onArrowRouting(rt.id);
                  applyStyleToSelection({ routing: rt.id }, "arrow");
                }}
                className={`h-4.5 rounded-md text-[8px] font-medium px-0.5 transition ${
                  arrowRouting === rt.id
                    ? "bg-indigo-50 text-indigo-600"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {rt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {selectedCount > 0 && (
        <div className="border-t border-slate-100 pt-1 space-y-1">
          {selectedCount > 1 && (
            <div className="text-[9px] font-semibold text-indigo-600 text-center tabular-nums">
              {selectedCount} selected
            </div>
          )}
          <div className="flex gap-1 justify-center">
            <button
              type="button"
              onClick={onDuplicateSelected}
              aria-label="Duplicate selected element"
              title="Duplicate Selected (Ctrl+D)"
              className="rounded-md p-1 text-slate-600 hover:bg-slate-100 hover:text-indigo-600 transition"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onDeleteSelected}
              aria-label="Delete selected element"
              title="Delete Selected (Del)"
              className="rounded-md p-1 text-red-500 hover:bg-red-50 hover:text-red-700 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
