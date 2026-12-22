import { Keyboard } from "lucide-react";
import { Modal } from "./ui/Modal";

interface ShortcutsModalProps {
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ label: string; keys: string[] }>;
}> = [
  {
    title: "Tools",
    items: [
      { label: "Select & Move", keys: ["V"] },
      { label: "Pen", keys: ["P"] },
      { label: "Rectangle", keys: ["R"] },
      { label: "Ellipse", keys: ["O"] },
      { label: "Line", keys: ["L"] },
      { label: "Arrow", keys: ["A"] },
      { label: "Text", keys: ["T"] },
      { label: "Sticky Note", keys: ["S"] },
      { label: "Eraser", keys: ["E"] },
    ],
  },
  {
    title: "Editing",
    items: [
      { label: "Undo", keys: ["Ctrl", "Z"] },
      { label: "Redo", keys: ["Ctrl", "Y"] },
      { label: "Duplicate", keys: ["Ctrl", "D"] },
      { label: "Group / Ungroup", keys: ["Ctrl", "G"] },
      { label: "Delete Selected", keys: ["Del"] },
      { label: "Edit Shape Label", keys: ["Dbl-Click"] },
    ],
  },
  {
    title: "Navigation",
    items: [
      { label: "Pan Canvas", keys: ["Space", "Drag"] },
      { label: "Zoom In / Out", keys: ["Ctrl", "+ / -"] },
      { label: "Reset Zoom (100%)", keys: ["Ctrl", "0"] },
      { label: "Fit to Content", keys: ["Shift", "1"] },
    ],
  },
];

export function ShortcutsModal({ onClose }: ShortcutsModalProps) {
  return (
    <Modal
      title="Keyboard Shortcuts"
      subtitle="Speed up your sketching workflow"
      size="md"
      onClose={onClose}
      icon={
        <div className="h-8 w-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
          <Keyboard className="h-4 w-4" />
        </div>
      }
      footer={
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 transition"
        >
          Got it
        </button>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto pr-1">
        {SHORTCUT_GROUPS.map((group) => (
          <div key={group.title} className="space-y-1.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {group.title}
            </h3>
            <div className="space-y-1">
              {group.items.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-2 text-xs py-1 border-b border-slate-100 last:border-b-0"
                >
                  <span className="text-slate-600">{item.label}</span>
                  <span className="inline-flex items-center gap-0.5 shrink-0">
                    {item.keys.map((k, idx) => (
                      <span key={k} className="inline-flex items-center gap-0.5">
                        {idx > 0 && <span className="text-[10px] text-slate-300">+</span>}
                        <kbd className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700">
                          {k}
                        </kbd>
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
