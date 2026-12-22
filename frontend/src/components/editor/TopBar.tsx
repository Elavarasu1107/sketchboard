import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Crown,
  Download,
  Eye,
  FileCode,
  FileJson,
  Image as ImageIcon,
  Pencil,
  Share2,
  Upload,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { BoardDetail, PresenceUser } from "../../types";

interface TopBarProps {
  board: BoardDetail;
  canEdit: boolean;
  wsStatus: "connecting" | "connected" | "reconnecting";
  presence: PresenceUser[];
  onBack: () => void;
  onRename: () => void;
  onShare: () => void;
  onExportPNG: () => void;
  onExportSVG: () => void;
  onExportJSON: () => void;
  onImportClick: () => void;
}

export function TopBar({
  board,
  canEdit,
  wsStatus,
  presence,
  onBack,
  onRename,
  onShare,
  onExportPNG,
  onExportSVG,
  onExportJSON,
  onImportClick,
}: TopBarProps) {
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showPresenceMenu, setShowPresenceMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const presenceMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showExportMenu && !showPresenceMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
      if (presenceMenuRef.current && !presenceMenuRef.current.contains(e.target as Node)) {
        setShowPresenceMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowExportMenu(false);
        setShowPresenceMenu(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [showExportMenu, showPresenceMenu]);

  return (
    <header className="absolute top-2.5 left-2.5 right-2.5 z-30 flex items-center justify-between gap-2 pointer-events-none">
      {/* Left: Navigation, Title, Role, Connection Status */}
      <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/80 px-2 py-1 shadow-sm min-w-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Dashboard"
          title="Back to Dashboard"
          className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition shrink-0"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>

        {board.role === "owner" ? (
          <button
            type="button"
            onClick={onRename}
            title="Rename board"
            className="group inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-xs font-semibold text-slate-900 hover:bg-slate-100 transition min-w-0"
          >
            <span className="truncate max-w-[140px] sm:max-w-[220px]">{board.name}</span>
            <Pencil className="h-3 w-3 text-slate-400 group-hover:text-indigo-600 transition shrink-0" />
          </button>
        ) : (
          <span className="font-semibold text-xs text-slate-900 px-1 truncate max-w-[140px] sm:max-w-[220px]">
            {board.name}
          </span>
        )}

        <span
          className="hidden sm:inline-flex items-center gap-1 text-[10px] font-medium capitalize bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full shrink-0"
          title={canEdit ? "You can edit this board" : "Read-only view access"}
        >
          {board.role === "owner" ? (
            <Crown className="h-2.5 w-2.5 text-amber-500" />
          ) : board.role === "editor" ? (
            <Pencil className="h-2.5 w-2.5 text-indigo-500" />
          ) : (
            <Eye className="h-2.5 w-2.5 text-slate-500" />
          )}
          {board.role}
        </span>

        <span
          title={
            wsStatus === "connected"
              ? "Real-time sync connected"
              : wsStatus === "reconnecting"
                ? "Connection lost — reconnecting..."
                : "Connecting to real-time sync..."
          }
          className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${
            wsStatus === "connected"
              ? "bg-emerald-50 text-emerald-700"
              : "bg-amber-50 text-amber-700"
          }`}
        >
          {wsStatus === "connected" ? (
            <Wifi className="h-2.5 w-2.5 text-emerald-600" />
          ) : (
            <WifiOff className="h-2.5 w-2.5 text-amber-600 animate-pulse" />
          )}
          <span className="hidden sm:inline">
            {wsStatus === "connected" ? "Live" : wsStatus === "reconnecting" ? "Reconnecting" : "Connecting"}
          </span>
        </span>
      </div>

      {/* Right: Presence, Share, Export */}
      <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/80 px-2 py-1 shadow-sm shrink-0">
        {presence.length > 0 && (
          <div ref={presenceMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setShowPresenceMenu((v) => !v)}
              aria-label={`${presence.length} active collaborator${presence.length === 1 ? "" : "s"}`}
              title="Active collaborators"
              className="flex items-center -space-x-1.5 mr-0.5 hover:opacity-90 transition"
            >
              {presence.slice(0, 4).map((u) => (
                <div
                  key={u.client_id}
                  style={{ backgroundColor: u.color }}
                  className="h-6 w-6 rounded-full border-2 border-white flex items-center justify-center text-[10px] font-bold text-white shadow-xs"
                >
                  {u.username.slice(0, 2).toUpperCase()}
                </div>
              ))}
              {presence.length > 4 && (
                <div className="h-6 w-6 rounded-full border-2 border-white bg-slate-200 text-slate-700 flex items-center justify-center text-[10px] font-bold shadow-xs">
                  +{presence.length - 4}
                </div>
              )}
            </button>

            {showPresenceMenu && (
              <div className="absolute right-0 mt-2 w-52 rounded-xl bg-white border border-slate-200 shadow-lg p-2 z-30 animate-popover-in">
                <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold text-slate-500 border-b border-slate-100 mb-1">
                  <Users className="h-3 w-3" />
                  <span>Online now ({presence.length})</span>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-0.5">
                  {presence.map((u) => (
                    <div
                      key={u.client_id}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          style={{ backgroundColor: u.color }}
                          className="h-5 w-5 rounded-full text-[9px] font-bold text-white flex items-center justify-center shrink-0"
                        >
                          {u.username.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="text-slate-800 font-medium truncate">{u.username}</span>
                      </div>
                      <span className="text-[10px] capitalize text-slate-400 shrink-0">{u.role}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onShare}
          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700 transition"
        >
          <Share2 className="h-3 w-3" />
          <span className="hidden sm:inline">Share</span>
        </button>

        <div ref={exportMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setShowExportMenu((v) => !v)}
            aria-expanded={showExportMenu}
            aria-haspopup="menu"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
          >
            <Download className="h-3 w-3" />
            <span className="hidden sm:inline">Export</span>
          </button>

          {showExportMenu && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-48 rounded-xl bg-white border border-slate-200 shadow-lg py-1 z-30 animate-popover-in"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExportPNG();
                  setShowExportMenu(false);
                }}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition"
              >
                <ImageIcon className="h-3.5 w-3.5 text-slate-400" />
                <div>
                  <div className="font-medium">Export as PNG</div>
                  <div className="text-[10px] text-slate-400">Raster image</div>
                </div>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExportSVG();
                  setShowExportMenu(false);
                }}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition"
              >
                <FileCode className="h-3.5 w-3.5 text-slate-400" />
                <div>
                  <div className="font-medium">Export as SVG</div>
                  <div className="text-[10px] text-slate-400">Scalable vector</div>
                </div>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExportJSON();
                  setShowExportMenu(false);
                }}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition"
              >
                <FileJson className="h-3.5 w-3.5 text-slate-400" />
                <div>
                  <div className="font-medium">Export as JSON</div>
                  <div className="text-[10px] text-slate-400">Backup / re-import</div>
                </div>
              </button>
              {canEdit && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onImportClick();
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-indigo-600 hover:bg-indigo-50/60 flex items-center gap-2 border-t border-slate-100 transition"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <div>
                    <div className="font-semibold">Import JSON</div>
                    <div className="text-[10px] text-indigo-400">Merge or replace</div>
                  </div>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
