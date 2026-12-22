import { Map as MapIcon, Maximize2, Minus, Plus } from "lucide-react";

interface ZoomControlsProps {
  zoom: number;
  showMinimap: boolean;
  onToggleMinimap: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onResetZoom: () => void;
  onFitToContent: () => void;
}

export function ZoomControls({
  zoom,
  showMinimap,
  onToggleMinimap,
  onZoomOut,
  onZoomIn,
  onResetZoom,
  onFitToContent,
}: ZoomControlsProps) {
  return (
    <div className="absolute bottom-3 right-3 z-20 flex items-center gap-0.5 rounded-lg bg-white/95 backdrop-blur-md border border-slate-200/80 px-1.5 py-0.5 shadow-sm">
      <button
        type="button"
        onClick={onToggleMinimap}
        aria-label={showMinimap ? "Hide minimap" : "Show minimap"}
        title={showMinimap ? "Hide Minimap" : "Show Minimap"}
        className={`p-1 rounded-md transition ${
          showMinimap ? "bg-indigo-50 text-indigo-600" : "text-slate-600 hover:bg-slate-100"
        }`}
      >
        <MapIcon className="h-3 w-3" />
      </button>
      <div className="h-3.5 w-px bg-slate-200 mx-0.5" />
      <button
        type="button"
        onClick={onZoomOut}
        aria-label="Zoom out"
        title="Zoom Out (Ctrl+-)"
        className="p-1 text-slate-600 hover:bg-slate-100 rounded-md transition"
      >
        <Minus className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onResetZoom}
        aria-label={`Reset zoom, currently ${Math.round(zoom * 100)}%`}
        title="Reset View (Ctrl+0)"
        className="px-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 rounded-md py-0.5 tabular-nums transition"
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        onClick={onZoomIn}
        aria-label="Zoom in"
        title="Zoom In (Ctrl++)"
        className="p-1 text-slate-600 hover:bg-slate-100 rounded-md transition"
      >
        <Plus className="h-3 w-3" />
      </button>
      <div className="h-3.5 w-px bg-slate-200 mx-0.5" />
      <button
        type="button"
        onClick={onFitToContent}
        aria-label="Fit to content"
        title="Fit to Content (Shift+1)"
        className="p-1 text-slate-600 hover:bg-slate-100 rounded-md transition"
      >
        <Maximize2 className="h-3 w-3" />
      </button>
    </div>
  );
}
