import {
  ArrowUpRight,
  Circle,
  Eraser,
  Group,
  Minus,
  MousePointer2,
  Pen,
  Redo2,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Ungroup,
} from "lucide-react";
import type { ToolType } from "../../types";

export const TOOLBAR_TOOLS: {
  id: ToolType;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "select", label: "Select", shortcut: "V", icon: MousePointer2 },
  { id: "pen", label: "Pen", shortcut: "P", icon: Pen },
  { id: "rect", label: "Rectangle", shortcut: "R", icon: Square },
  { id: "ellipse", label: "Ellipse", shortcut: "O", icon: Circle },
  { id: "line", label: "Line", shortcut: "L", icon: Minus },
  { id: "arrow", label: "Arrow", shortcut: "A", icon: ArrowUpRight },
  { id: "text", label: "Text", shortcut: "T", icon: Type },
  { id: "sticky", label: "Sticky Note", shortcut: "S", icon: StickyNote },
  { id: "eraser", label: "Eraser", shortcut: "E", icon: Eraser },
];

interface ToolbarProps {
  tool: ToolType;
  canEdit: boolean;
  canUndo: boolean;
  canRedo: boolean;
  selectedCount: number;
  hasGroupedSelection: boolean;
  onSelectTool: (tool: ToolType) => void;
  onUndo: () => void;
  onRedo: () => void;
  onGroupToggle: (ungroup: boolean) => void;
  onClearBoard: () => void;
}

export function Toolbar({
  tool,
  canEdit,
  canUndo,
  canRedo,
  selectedCount,
  hasGroupedSelection,
  onSelectTool,
  onUndo,
  onRedo,
  onGroupToggle,
  onClearBoard,
}: ToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Drawing tools"
      className="absolute top-13 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100vw-1.25rem)] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex items-center gap-0.5 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/80 p-1 shadow-md"
    >
      {TOOLBAR_TOOLS.map((t) => {
        const Icon = t.icon;
        const active = tool === t.id;
        const disabled = !canEdit && t.id !== "select";
        return (
          <button
            key={t.id}
            type="button"
            disabled={disabled}
            aria-label={`${t.label} (${t.shortcut})`}
            aria-pressed={active}
            onClick={() => onSelectTool(t.id)}
            title={`${t.label} (${t.shortcut})`}
            className={`rounded-lg p-1.5 transition shrink-0 ${
              active
                ? "bg-indigo-600 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 disabled:opacity-30"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}

      {canEdit && (
        <>
          <div className="h-4 w-px bg-slate-200 mx-0.5 shrink-0" />
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo (Ctrl+Z)"
            title="Undo (Ctrl+Z)"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 transition shrink-0"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo (Ctrl+Y)"
            title="Redo (Ctrl+Y)"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 transition shrink-0"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          {(selectedCount >= 2 || hasGroupedSelection) && (
            <>
              <div className="h-4 w-px bg-slate-200 mx-0.5 shrink-0" />
              {selectedCount >= 2 && (
                <button
                  type="button"
                  onClick={() => onGroupToggle(false)}
                  aria-label="Group selected (Ctrl+G)"
                  title="Group Selected (Ctrl+G)"
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 transition shrink-0"
                >
                  <Group className="h-3.5 w-3.5" />
                </button>
              )}
              {hasGroupedSelection && (
                <button
                  type="button"
                  onClick={() => onGroupToggle(true)}
                  aria-label="Ungroup selected (Ctrl+Shift+G)"
                  title="Ungroup (Ctrl+Shift+G)"
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 transition shrink-0"
                >
                  <Ungroup className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          )}

          <div className="h-4 w-px bg-slate-200 mx-0.5 shrink-0" />
          <button
            type="button"
            onClick={onClearBoard}
            aria-label="Clear board"
            title="Clear Board"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-red-50 hover:text-red-600 transition shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </div>
  );
}
