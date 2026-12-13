import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Circle,
  Download,
  Eraser,
  Hand,
  Minus,
  MousePointer2,
  Pen,
  Plus,
  Redo2,
  Share2,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Upload,
} from "lucide-react";
import { api, buildWsUrl } from "../api/client";
import { exportJSON, exportPNG, exportSVG } from "../canvas/export";
import { drawElement, drawGrid, drawRemoteCursors, hitTest } from "../canvas/renderer";
import { ShareModal } from "../components/ShareModal";
import { useBoardStore } from "../store/useBoardStore";
import type { BoardDetail, BoardElement, ElementType, ToolType } from "../types";

interface EditorPageProps {
  boardId: string;
  shareToken?: string | null;
  onBack: () => void;
}

const STROKE_COLORS = ["#1e293b", "#ef4444", "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6"];
const FILL_COLORS = ["transparent", "#fef08a", "#bfdbfe", "#bbf7d0", "#fecaca", "#e9d5ff"];

const TOOLS: { id: ToolType; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "select", label: "Select (V)", icon: MousePointer2 },
  { id: "hand", label: "Pan (H / Space)", icon: Hand },
  { id: "pen", label: "Pen (P)", icon: Pen },
  { id: "rect", label: "Rectangle (R)", icon: Square },
  { id: "ellipse", label: "Ellipse (O)", icon: Circle },
  { id: "line", label: "Line (L)", icon: Minus },
  { id: "arrow", label: "Arrow (A)", icon: ArrowUpRight },
  { id: "text", label: "Text (T)", icon: Type },
  { id: "sticky", label: "Sticky Note (S)", icon: StickyNote },
];

export function EditorPage({ boardId, shareToken, onBack }: EditorPageProps) {
  const [board, setBoard] = useState<BoardDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [editingText, setEditingText] = useState<{
    id: string;
    x: number;
    y: number;
    value: string;
    isSticky: boolean;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const clientIdRef = useRef<string>(crypto.randomUUID());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isPanningRef = useRef(false);
  const spaceDownRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, camX: 0, camY: 0 });

  const drawingElRef = useRef<BoardElement | null>(null);
  const draggingRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origEl: BoardElement;
    prevSnapshot: BoardElement[];
  } | null>(null);
  const lastCursorSentRef = useRef(0);

  const {
    elements,
    selectedId,
    tool,
    strokeColor,
    fillColor,
    strokeWidth,
    opacity,
    camera,
    presence,
    cursors,
    undoStack,
    redoStack,
    setElements,
    upsertElement,
    commitSnapshot,
    deleteElement,
    clearBoard,
    setSelectedId,
    setTool,
    setStrokeColor,
    setFillColor,
    setStrokeWidth,
    setCamera,
    setPresence,
    updateCursor,
    undo,
    redo,
    reset,
  } = useBoardStore();

  const canEdit = board?.role === "owner" || board?.role === "editor";

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  // Load board & connect WebSocket
  useEffect(() => {
    reset();
    let cancelled = false;

    api
      .getBoard(boardId, shareToken)
      .then((detail) => {
        if (cancelled) return;
        setBoard(detail);
        setElements(detail.elements);

        const ws = new WebSocket(buildWsUrl(boardId, clientIdRef.current, shareToken));
        wsRef.current = ws;

        ws.onmessage = (ev) => {
          const msg = JSON.parse(ev.data);
          if (msg.type === "presence") {
            setPresence(msg.users);
          } else if (msg.type === "cursor") {
            updateCursor(msg);
          } else if (msg.type === "element_upsert") {
            useBoardStore.getState().upsertElement(msg.element, false);
          } else if (msg.type === "element_delete") {
            for (const id of msg.ids || []) {
              useBoardStore.getState().deleteElement(id, false);
            }
          } else if (msg.type === "board_clear") {
            useBoardStore.getState().clearBoard(false);
          }
        };
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load board");
      });

    return () => {
      cancelled = true;
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [boardId, shareToken, reset, setElements, setPresence, updateCursor]);

  const handleUndo = useCallback(() => {
    if (!canEdit) return;
    const delta = undo();
    if (!delta) return;
    for (const el of delta.upserts) sendWs({ type: "element_upsert", element: el });
    if (delta.deletes.length) sendWs({ type: "element_delete", ids: delta.deletes });
  }, [canEdit, undo, sendWs]);

  const handleRedo = useCallback(() => {
    if (!canEdit) return;
    const delta = redo();
    if (!delta) return;
    for (const el of delta.upserts) sendWs({ type: "element_upsert", element: el });
    if (delta.deletes.length) sendWs({ type: "element_delete", ids: delta.deletes });
  }, [canEdit, redo, sendWs]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingText) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.code === "Space") {
        spaceDownRef.current = true;
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId && canEdit) {
        deleteElement(selectedId, true);
        sendWs({ type: "element_delete", ids: [selectedId] });
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceDownRef.current = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [editingText, selectedId, canEdit, deleteElement, sendWs, handleUndo, handleRedo]);

  // Render loop
  useEffect(() => {
    let rafId = 0;
    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(rect.height * dpr)) {
          canvas.width = Math.floor(rect.width * dpr);
          canvas.height = Math.floor(rect.height * dpr);
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(0, 0, rect.width, rect.height);

          drawGrid(ctx, rect.width, rect.height, camera);

          ctx.save();
          ctx.scale(camera.zoom, camera.zoom);
          ctx.translate(camera.x, camera.y);

          for (const el of elements) {
            drawElement(ctx, el, el.id === selectedId);
          }
          if (drawingElRef.current) {
            drawElement(ctx, drawingElRef.current, false);
          }
          ctx.restore();

          drawRemoteCursors(ctx, cursors, camera);
          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [elements, selectedId, camera, cursors]);

  const screenToWorld = (sx: number, sy: number) => ({
    x: sx / camera.zoom - camera.x,
    y: sy / camera.zoom - camera.y,
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = screenToWorld(sx, sy);

    if (e.button === 1 || tool === "hand" || spaceDownRef.current) {
      isPanningRef.current = true;
      panStartRef.current = { x: sx, y: sy, camX: camera.x, camY: camera.y };
      return;
    }

    if (!canEdit) return;

    if (tool === "select") {
      const hit = hitTest(elements, world.x, world.y);
      setSelectedId(hit ? hit.id : null);
      if (hit) {
        draggingRef.current = {
          id: hit.id,
          startX: world.x,
          startY: world.y,
          origEl: structuredClone(hit),
          prevSnapshot: elements,
        };
      }
      return;
    }

    if (tool === "text" || tool === "sticky") {
      const id = crypto.randomUUID();
      setEditingText({
        id,
        x: world.x,
        y: world.y,
        value: "",
        isSticky: tool === "sticky",
      });
      return;
    }

    const newEl: BoardElement = {
      id: crypto.randomUUID(),
      type: tool as ElementType,
      x: world.x,
      y: world.y,
      width: 0,
      height: 0,
      z_index: elements.length + 1,
      data: {
        stroke: strokeColor,
        fill: fillColor,
        strokeWidth,
        opacity,
        points: tool === "pen" ? [{ x: world.x, y: world.y }] : undefined,
      },
    };
    drawingElRef.current = newEl;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = screenToWorld(sx, sy);

    const now = Date.now();
    if (now - lastCursorSentRef.current > 40) {
      lastCursorSentRef.current = now;
      sendWs({ type: "cursor", x: world.x, y: world.y });
    }

    if (isPanningRef.current) {
      const dx = (sx - panStartRef.current.x) / camera.zoom;
      const dy = (sy - panStartRef.current.y) / camera.zoom;
      setCamera((c) => ({ ...c, x: panStartRef.current.camX + dx, y: panStartRef.current.camY + dy }));
      return;
    }

    if (draggingRef.current) {
      const { origEl, startX, startY } = draggingRef.current;
      const dx = world.x - startX;
      const dy = world.y - startY;
      const moved: BoardElement = {
        ...origEl,
        x: origEl.x + dx,
        y: origEl.y + dy,
        data:
          origEl.type === "pen" && origEl.data.points
            ? {
                ...origEl.data,
                points: origEl.data.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
              }
            : origEl.data,
      };
      upsertElement(moved, false);
      return;
    }

    const active = drawingElRef.current;
    if (active) {
      if (active.type === "pen") {
        active.data.points = [...(active.data.points || []), { x: world.x, y: world.y }];
      } else {
        active.width = world.x - active.x;
        active.height = world.y - active.y;
      }
    }
  };

  const handlePointerUp = () => {
    if (isPanningRef.current) {
      isPanningRef.current = false;
      return;
    }

    if (draggingRef.current) {
      const { id, prevSnapshot } = draggingRef.current;
      const current = useBoardStore.getState().elements;
      const updated = current.find((e) => e.id === id);
      if (updated) {
        commitSnapshot(prevSnapshot, current);
        sendWs({ type: "element_upsert", element: updated });
      }
      draggingRef.current = null;
      return;
    }

    const active = drawingElRef.current;
    if (active) {
      drawingElRef.current = null;
      upsertElement(active, true);
      sendWs({ type: "element_upsert", element: active });
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      setCamera((c) => ({
        ...c,
        zoom: Math.min(4, Math.max(0.2, Number((c.zoom * factor).toFixed(2)))),
      }));
    } else {
      setCamera((c) => ({
        ...c,
        x: c.x - e.deltaX / c.zoom,
        y: c.y - e.deltaY / c.zoom,
      }));
    }
  };

  const commitTextEdit = () => {
    if (!editingText) return;
    const text = editingText.value.trim();
    if (text) {
      const el: BoardElement = {
        id: editingText.id,
        type: editingText.isSticky ? "sticky" : "text",
        x: editingText.x,
        y: editingText.y,
        width: editingText.isSticky ? 160 : 120,
        height: editingText.isSticky ? 140 : 32,
        z_index: elements.length + 1,
        data: {
          stroke: strokeColor,
          fill: editingText.isSticky
            ? fillColor !== "transparent"
              ? fillColor
              : "#fef08a"
            : "transparent",
          text,
          fontSize: 20,
          opacity,
        },
      };
      upsertElement(el, true);
      sendWs({ type: "element_upsert", element: el });
    }
    setEditingText(null);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !board) return;
    try {
      const parsed = JSON.parse(await file.text()) as BoardElement[];
      const saved = await api.importElements(board.id, parsed, shareToken);
      setElements(saved);
      for (const el of saved) {
        sendWs({ type: "element_upsert", element: el });
      }
    } catch {
      alert("Invalid JSON board file");
    } finally {
      e.target.value = "";
    }
  };

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6">
        <div className="rounded-2xl bg-white border border-slate-200 p-8 max-w-md text-center shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900 mb-2">Unable to open board</h2>
          <p className="text-sm text-slate-500 mb-6">{error}</p>
          <button
            onClick={onBack}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden select-none bg-slate-50">
      {/* Top Floating Bar */}
      <header className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 px-3 py-2 shadow-sm">
          <button
            onClick={onBack}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
            title="Back to Dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="font-semibold text-sm text-slate-900 px-1">
            {board?.name || "Loading..."}
          </span>
          {board && (
            <span className="text-[11px] font-medium capitalize bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
              {board.role}
            </span>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 px-3 py-1.5 shadow-sm">
          {/* Active Collaborators */}
          <div className="flex -space-x-1.5 mr-1">
            {presence.slice(0, 5).map((u) => (
              <div
                key={u.client_id}
                title={`${u.username} (${u.role})`}
                style={{ backgroundColor: u.color }}
                className="h-7 w-7 rounded-full border-2 border-white flex items-center justify-center text-[11px] font-bold text-white shadow-xs"
              >
                {u.username[0]?.toUpperCase()}
              </div>
            ))}
          </div>

          {board && (
            <button
              onClick={() => setShowShare(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share
            </button>
          )}

          <div className="relative">
            <button
              onClick={() => setShowExportMenu((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
            {showExportMenu && (
              <div className="absolute right-0 mt-2 w-40 rounded-xl bg-white border border-slate-200 shadow-lg py-1 z-30">
                <button
                  onClick={() => {
                    exportPNG(elements, board?.name || "board");
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Export as PNG
                </button>
                <button
                  onClick={() => {
                    exportSVG(elements, board?.name || "board");
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Export as SVG
                </button>
                <button
                  onClick={() => {
                    exportJSON(elements, board?.name || "board");
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Export as JSON
                </button>
                {canEdit && (
                  <button
                    onClick={() => {
                      fileInputRef.current?.click();
                      setShowExportMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-indigo-600 hover:bg-slate-50 flex items-center gap-1.5 border-t border-slate-100"
                  >
                    <Upload className="h-3 w-3" />
                    Import JSON
                  </button>
                )}
              </div>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportJson}
            className="hidden"
          />
        </div>
      </header>

      {/* Main Toolbar */}
      <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 p-1.5 shadow-md">
        {TOOLS.map((t) => {
          const Icon = t.icon;
          const active = tool === t.id;
          const disabled = !canEdit && t.id !== "hand" && t.id !== "select";
          return (
            <button
              key={t.id}
              disabled={disabled}
              onClick={() => setTool(t.id)}
              title={t.label}
              className={`rounded-xl p-2 transition ${
                active
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 disabled:opacity-30"
              }`}
            >
              <Icon className="h-4 w-4" />
            </button>
          );
        })}

        {canEdit && (
          <>
            <div className="h-5 w-px bg-slate-200 mx-1" />
            <button
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="Undo (Ctrl+Z)"
              className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Redo (Ctrl+Y)"
              className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
            >
              <Redo2 className="h-4 w-4" />
            </button>
            <button
              onClick={() => {
                if (confirm("Clear the entire board?")) {
                  clearBoard(true);
                  sendWs({ type: "board_clear" });
                }
              }}
              title="Clear Board"
              className="rounded-xl p-2 text-slate-600 hover:bg-red-50 hover:text-red-600"
            >
              <Eraser className="h-4 w-4" />
            </button>
          </>
        )}
      </div>

      {/* Style Properties Bar */}
      {canEdit && (
        <div className="absolute left-3 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-3 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 p-2.5 shadow-sm">
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 text-center">
              Stroke
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {STROKE_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setStrokeColor(c)}
                  style={{ backgroundColor: c }}
                  className={`h-5 w-5 rounded-full border transition ${
                    strokeColor === c ? "ring-2 ring-indigo-500 ring-offset-1" : "border-slate-200"
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5 border-t border-slate-100 pt-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 text-center">
              Fill
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {FILL_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setFillColor(c)}
                  style={{ backgroundColor: c === "transparent" ? "#ffffff" : c }}
                  className={`h-5 w-5 rounded-full border transition ${
                    fillColor === c ? "ring-2 ring-indigo-500 ring-offset-1" : "border-slate-300"
                  }`}
                  title={c}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5 border-t border-slate-100 pt-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 text-center">
              Size
            </div>
            <div className="flex flex-col gap-1">
              {[2, 4, 8].map((w) => (
                <button
                  key={w}
                  onClick={() => setStrokeWidth(w)}
                  className={`h-6 rounded-lg flex items-center justify-center ${
                    strokeWidth === w ? "bg-indigo-50 text-indigo-600" : "hover:bg-slate-100"
                  }`}
                >
                  <span
                    style={{ height: w, backgroundColor: strokeColor }}
                    className="w-7 rounded-full block"
                  />
                </button>
              ))}
            </div>
          </div>

          {selectedId && (
            <button
              onClick={() => {
                deleteElement(selectedId, true);
                sendWs({ type: "element_delete", ids: [selectedId] });
              }}
              title="Delete Selected"
              className="border-t border-slate-100 pt-2 flex items-center justify-center text-red-500 hover:text-red-700"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Zoom Controls */}
      <div className="absolute bottom-4 right-4 z-20 flex items-center gap-1 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/80 px-2 py-1 shadow-sm">
        <button
          onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(0.2, Number((c.zoom - 0.1).toFixed(2))) }))}
          className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => setCamera({ x: 0, y: 0, zoom: 1 })}
          className="px-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg py-1"
        >
          {Math.round(camera.zoom * 100)}%
        </button>
        <button
          onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(4, Number((c.zoom + 0.1).toFixed(2))) }))}
          className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Inline Text / Sticky Input */}
      {editingText && (
        <textarea
          autoFocus
          value={editingText.value}
          onChange={(e) => setEditingText({ ...editingText, value: e.target.value })}
          onBlur={commitTextEdit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              commitTextEdit();
            } else if (e.key === "Escape") {
              setEditingText(null);
            }
          }}
          style={{
            left: (editingText.x + camera.x) * camera.zoom,
            top: (editingText.y + camera.y) * camera.zoom,
          }}
          placeholder={editingText.isSticky ? "Sticky note..." : "Type text..."}
          className={`absolute z-30 min-w-[160px] min-h-[40px] rounded-lg border border-indigo-500 p-2 text-sm shadow-md focus:outline-none ${
            editingText.isSticky ? "bg-yellow-200 text-slate-900" : "bg-white text-slate-900"
          }`}
        />
      )}

      {/* Infinite Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        className={`h-full w-full block touch-none ${
          tool === "hand" ? "cursor-grab active:cursor-grabbing" : "cursor-crosshair"
        }`}
      />

      {showShare && board && (
        <ShareModal
          board={board}
          onClose={() => setShowShare(false)}
          onUpdated={(partial) => setBoard((prev) => (prev ? { ...prev, ...partial } : prev))}
        />
      )}
    </div>
  );
}
