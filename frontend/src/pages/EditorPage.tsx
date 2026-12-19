import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowUpRight,
  Bold,
  Circle,
  Copy,
  Crown,
  Download,
  Eraser,
  Eye,
  FileCode,
  FileJson,
  HelpCircle,
  Image as ImageIcon,
  Map as MapIcon,
  Maximize2,
  Minus,
  MousePointer2,
  Pen,
  Pencil,
  Plus,
  Redo2,
  Share2,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Upload,
  Wifi,
  WifiOff,
} from "lucide-react";
import { api, buildWsUrl } from "../api/client";
import { exportJSON, exportPNG, exportSVG } from "../canvas/export";
import { eraseLineAt, erasePenStrokeAt } from "../canvas/eraser";
import {
  drawElement,
  drawGrid,
  drawRemoteCursors,
  getEdgeAnchor,
  getElementBounds,
  hitTest,
} from "../canvas/renderer";
import { ConfirmModal } from "../components/ConfirmModal";
import { Minimap } from "../components/Minimap";
import { PromptModal } from "../components/PromptModal";
import { ShareModal } from "../components/ShareModal";
import { useBoardStore } from "../store/useBoardStore";
import { generateId } from "../utils/id";
import type { BoardDetail, BoardElement, ElementData, ElementType, ToolType } from "../types";

interface EditorPageProps {
  boardId: string;
  shareToken?: string | null;
  onBack: () => void;
}

const SIZE_PRESETS = [1, 2, 3, 4, 6, 8] as const;
const ERASER_RADIUS_BY_SIZE: Record<number, number> = {
  1: 3,
  2: 6,
  3: 9,
  4: 12,
  6: 18,
  8: 24,
};
const getEraserRadius = (size: number) => ERASER_RADIUS_BY_SIZE[size] ?? Math.max(3, size * 3);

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

const TOOLS: { id: ToolType; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "select", label: "Select (V)", icon: MousePointer2 },
  { id: "pen", label: "Pen (P)", icon: Pen },
  { id: "rect", label: "Rectangle (R)", icon: Square },
  { id: "ellipse", label: "Ellipse (O)", icon: Circle },
  { id: "line", label: "Line (L)", icon: Minus },
  { id: "arrow", label: "Arrow (A)", icon: ArrowUpRight },
  { id: "text", label: "Text (T)", icon: Type },
  { id: "sticky", label: "Sticky Note (S)", icon: StickyNote },
  { id: "eraser", label: "Eraser (E)", icon: Eraser },
];

export function EditorPage({ boardId, shareToken, onBack }: EditorPageProps) {
  const [board, setBoard] = useState<BoardDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [wsStatus, setWsStatus] = useState<"connecting" | "connected" | "reconnecting">("connecting");
  const [spacePanning, setSpacePanning] = useState(false);
  const [rightPanning, setRightPanning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [alertMessage, setAlertMessage] = useState<{ title: string; message: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<BoardElement[] | null>(null);
  const [editingText, setEditingText] = useState<{
    id: string;
    x: number;
    y: number;
    value: string;
    isSticky: boolean;
    isShapeLabel?: boolean;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const clientIdRef = useRef<string>(generateId());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isPanningRef = useRef(false);
  const isErasingRef = useRef(false);
  const lastErasePosRef = useRef<{ x: number; y: number } | null>(null);
  const pointerWorldRef = useRef<{ x: number; y: number } | null>(null);
  const eraseSnapshotRef = useRef<BoardElement[] | null>(null);
  const spaceDownRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, camX: 0, camY: 0 });
  const activeTouchesRef = useRef<Map<number, { sx: number; sy: number }>>(new Map());
  const pinchStateRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    camX: number;
    camY: number;
    zoom: number;
  } | null>(null);
  const lastPenSeenRef = useRef(0);

  const drawingElRef = useRef<BoardElement | null>(null);
  const draggingRef = useRef<{
    startX: number;
    startY: number;
    origMap: Map<string, BoardElement>;
    prevSnapshot: BoardElement[];
  } | null>(null);
  const lastCursorSentRef = useRef(0);

  const {
    elements,
    selectedIds,
    tool,
    strokeColor,
    fillColor,
    strokeWidth,
    strokeStyle,
    arrowRouting,
    fontWeight,
    textAlign,
    opacity,
    camera,
    presence,
    undoStack,
    redoStack,
    setElements,
    upsertElement,
    commitSnapshot,
    clearBoard,
    setSelectedId,
    setSelectedIds,
    setTool,
    setStrokeColor,
    setFillColor,
    setStrokeWidth,
    setStrokeStyle,
    setArrowRouting,
    setFontWeight,
    setTextAlign,
    setOpacity,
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

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  // Close Export dropdown on outside click
  useEffect(() => {
    if (!showExportMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [showExportMenu]);

  // Load board & connect WebSocket with auto-reconnect
  useEffect(() => {
    reset();
    let cancelled = false;
    let reconnectTimer: number | undefined;

    const connectWs = () => {
      if (cancelled) return;
      const ws = new WebSocket(buildWsUrl(boardId, clientIdRef.current, shareToken));
      wsRef.current = ws;

      ws.onopen = () => {
        if (!cancelled) setWsStatus("connected");
      };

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

      ws.onclose = () => {
        if (cancelled) return;
        setWsStatus("reconnecting");
        reconnectTimer = window.setTimeout(connectWs, 2000);
      };
    };

    setWsStatus("connecting");
    api
      .getBoard(boardId, shareToken)
      .then((detail) => {
        if (cancelled) return;
        setBoard(detail);
        setElements(detail.elements);
        connectWs();
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load board");
      });

    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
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

  const handleDuplicateSelected = useCallback(() => {
    if (!canEdit || selectedIds.length === 0) return;
    const prev = useBoardStore.getState().elements;
    const selSet = new Set(selectedIds);
    const groupRemap = new Map<string, string>();
    const copies: BoardElement[] = [];

    for (const orig of prev) {
      if (!selSet.has(orig.id)) continue;
      let nextGroupId = orig.data.groupId;
      if (nextGroupId) {
        if (!groupRemap.has(nextGroupId)) groupRemap.set(nextGroupId, generateId());
        nextGroupId = groupRemap.get(nextGroupId);
      }
      copies.push({
        ...orig,
        id: generateId(),
        x: orig.x + 20,
        y: orig.y + 20,
        z_index: prev.length + copies.length + 1,
        data: {
          ...orig.data,
          groupId: nextGroupId,
          startBinding: undefined,
          endBinding: undefined,
          points: orig.data.points?.map((p) => ({ ...p, x: p.x + 20, y: p.y + 20 })),
        },
      });
    }
    if (copies.length === 0) return;
    commitSnapshot(prev, [...prev, ...copies]);
    for (const c of copies) sendWs({ type: "element_upsert", element: c });
    setSelectedIds(copies.map((c) => c.id));
    showToast(copies.length === 1 ? "Duplicated element" : `Duplicated ${copies.length} elements`);
  }, [canEdit, selectedIds, commitSnapshot, sendWs, setSelectedIds, showToast]);

  const handleGroupToggle = useCallback(
    (ungroup: boolean) => {
      if (!canEdit || selectedIds.length === 0) return;
      const prev = useBoardStore.getState().elements;
      const selSet = new Set(selectedIds);
      if (ungroup) {
        const next = prev.map((el) =>
          selSet.has(el.id) && el.data.groupId
            ? { ...el, data: { ...el.data, groupId: undefined } }
            : el
        );
        commitSnapshot(prev, next);
        for (const el of next) {
          if (selSet.has(el.id)) sendWs({ type: "element_upsert", element: el });
        }
        showToast("Ungrouped");
      } else if (selectedIds.length >= 2) {
        const newGroupId = generateId();
        const next = prev.map((el) =>
          selSet.has(el.id) ? { ...el, data: { ...el.data, groupId: newGroupId } } : el
        );
        commitSnapshot(prev, next);
        for (const el of next) {
          if (selSet.has(el.id)) sendWs({ type: "element_upsert", element: el });
        }
        showToast(`Grouped ${selectedIds.length} elements`);
      }
    },
    [canEdit, selectedIds, commitSnapshot, sendWs, showToast]
  );

  const applyStyleToSelection = useCallback(
    (patch: Partial<ElementData>, filterType?: ElementType) => {
      if (!canEdit || selectedIds.length === 0) return;
      const prev = useBoardStore.getState().elements;
      const selSet = new Set(selectedIds);
      const changed: BoardElement[] = [];
      const next = prev.map((el) => {
        if (!selSet.has(el.id)) return el;
        if (filterType && el.type !== filterType) return el;
        const updated: BoardElement = { ...el, data: { ...el.data, ...patch } };
        changed.push(updated);
        return updated;
      });
      if (changed.length === 0) return;
      commitSnapshot(prev, next);
      for (const el of changed) {
        sendWs({ type: "element_upsert", element: el });
      }
    },
    [canEdit, selectedIds, commitSnapshot, sendWs]
  );

  const handleDeleteSelected = useCallback(() => {
    if (!canEdit || selectedIds.length === 0) return;
    const prev = useBoardStore.getState().elements;
    const selSet = new Set(selectedIds);
    const next = prev.filter((el) => !selSet.has(el.id));
    commitSnapshot(prev, next);
    sendWs({ type: "element_delete", ids: selectedIds });
    setSelectedIds([]);
  }, [canEdit, selectedIds, commitSnapshot, sendWs, setSelectedIds]);

  const fitToContent = useCallback(() => {
    const curElements = useBoardStore.getState().elements;
    const canvas = canvasRef.current;
    if (!canvas || curElements.length === 0) {
      setCamera({ x: 0, y: 0, zoom: 1 });
      return;
    }
    const rect = canvas.getBoundingClientRect();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of curElements) {
      const b = getElementBounds(el);
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    }
    const pad = 64;
    const contentW = Math.max(40, maxX - minX);
    const contentH = Math.max(40, maxY - minY);
    const scaleX = (rect.width - pad * 2) / contentW;
    const scaleY = (rect.height - pad * 2) / contentH;
    const zoom = Math.min(2, Math.max(0.2, Number(Math.min(scaleX, scaleY).toFixed(2))));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    setCamera({
      zoom,
      x: rect.width / (2 * zoom) - centerX,
      y: rect.height / (2 * zoom) - centerY,
    });
  }, [setCamera]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingText) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === "Escape") {
        setSelectedId(null);
        setShowShortcuts(false);
        setShowExportMenu(false);
      } else if (e.code === "Space") {
        spaceDownRef.current = true;
        setSpacePanning(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        handleDuplicateSelected();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g") {
        e.preventDefault();
        handleGroupToggle(e.shiftKey);
      } else if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        setCamera((c) => ({ ...c, zoom: Math.min(4, Number((c.zoom + 0.1).toFixed(2))) }));
      } else if ((e.metaKey || e.ctrlKey) && e.key === "-") {
        e.preventDefault();
        setCamera((c) => ({ ...c, zoom: Math.max(0.2, Number((c.zoom - 0.1).toFixed(2))) }));
      } else if ((e.metaKey || e.ctrlKey) && e.key === "0") {
        e.preventDefault();
        setCamera({ x: 0, y: 0, zoom: 1 });
      } else if (e.shiftKey && e.code === "Digit1") {
        e.preventDefault();
        fitToContent();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.length > 0 && canEdit) {
        handleDeleteSelected();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const keyMap: Record<string, ToolType> = {
          v: "select",
          p: "pen",
          r: "rect",
          o: "ellipse",
          l: "line",
          a: "arrow",
          t: "text",
          s: "sticky",
          e: "eraser",
        };
        const mapped = keyMap[e.key.toLowerCase()];
        if (mapped && (canEdit || mapped === "select")) {
          setTool(mapped);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedId(null);
        setShowShortcuts(false);
        setShowExportMenu(false);
      } else if (e.code === "Space") {
        spaceDownRef.current = false;
        setSpacePanning(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [editingText, selectedIds, canEdit, handleDeleteSelected, handleGroupToggle, handleUndo, handleRedo, handleDuplicateSelected, fitToContent, setCamera, setSelectedId, setTool]);

  // Clear selection when switching away from Select tool
  useEffect(() => {
    if (tool !== "select") {
      setSelectedId(null);
    }
  }, [tool, setSelectedId]);

  // Focus inline text/sticky textarea reliably and place caret at end
  useEffect(() => {
    if (!editingText) return;
    const raf = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [editingText?.id]);

  // Attach non-passive wheel listener so Ctrl+Wheel zoom can preventDefault without console warnings
  const hasBoard = board !== null;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        setCamera((c) => {
          const nextZoom = Math.min(4, Math.max(0.2, Number((c.zoom * factor).toFixed(2))));
          const wx = sx / c.zoom - c.x;
          const wy = sy / c.zoom - c.y;
          return {
            zoom: nextZoom,
            x: sx / nextZoom - wx,
            y: sy / nextZoom - wy,
          };
        });
      } else {
        setCamera((c) => ({
          ...c,
          x: c.x - e.deltaX / c.zoom,
          y: c.y - e.deltaY / c.zoom,
        }));
      }
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [hasBoard, setCamera]);

  // Render loop (reads store state directly to avoid restarting RAF on cursor/element updates)
  useEffect(() => {
    let rafId = 0;
    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const {
          elements: curElements,
          selectedIds: curSelectedIds,
          camera: curCamera,
          cursors: curCursors,
          tool: curTool,
          strokeWidth: curStrokeWidth,
        } = useBoardStore.getState();
        const curSelectedSet = new Set(curSelectedIds);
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

          drawGrid(ctx, rect.width, rect.height, curCamera);

          ctx.save();
          ctx.scale(curCamera.zoom, curCamera.zoom);
          ctx.translate(curCamera.x, curCamera.y);

          for (const el of curElements) {
            drawElement(ctx, el, curSelectedSet.has(el.id));
          }
          if (drawingElRef.current) {
            drawElement(ctx, drawingElRef.current, false);
          }
          if (curTool === "eraser" && pointerWorldRef.current) {
            const p = pointerWorldRef.current;
            const r = getEraserRadius(curStrokeWidth) / curCamera.zoom;
            ctx.save();
            ctx.beginPath();
            ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
            ctx.fill();
            ctx.strokeStyle = "#0f172a";
            ctx.lineWidth = 1.5 / curCamera.zoom;
            ctx.stroke();
            ctx.restore();
          }
          ctx.restore();

          drawRemoteCursors(ctx, curCursors, curCamera);
          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const screenToWorld = (sx: number, sy: number) => ({
    x: sx / camera.zoom - camera.x,
    y: sy / camera.zoom - camera.y,
  });

  const eraseCircle = (wx: number, wy: number) => {
    const radius = getEraserRadius(useBoardStore.getState().strokeWidth) / camera.zoom;
    const current = useBoardStore.getState().elements;
    let changed = false;
    const next: BoardElement[] = [];

    for (const el of current) {
      if (el.type === "pen") {
        const result = erasePenStrokeAt(el, wx, wy, radius, generateId);
        if (result === null) {
          next.push(el);
        } else {
          changed = true;
          next.push(...result);
        }
        continue;
      }

      if (el.type === "line") {
        const result = eraseLineAt(el, wx, wy, radius, generateId);
        if (result === null) {
          next.push(el);
        } else {
          changed = true;
          next.push(...result);
        }
        continue;
      }

      if (hitTest([el], wx, wy, radius)) {
        changed = true;
      } else {
        next.push(el);
      }
    }

    if (changed) {
      setElements(next);
      const curSelected = useBoardStore.getState().selectedId;
      if (curSelected && !next.some((el) => el.id === curSelected)) {
        setSelectedId(null);
      }
    }
  };

  const eraseAt = (wx: number, wy: number) => {
    const last = lastErasePosRef.current;
    lastErasePosRef.current = { x: wx, y: wy };
    if (!last) {
      eraseCircle(wx, wy);
      return;
    }

    const radius = getEraserRadius(useBoardStore.getState().strokeWidth) / camera.zoom;
    const dist = Math.hypot(wx - last.x, wy - last.y);
    const step = Math.max(1, radius * 0.4);
    const steps = Math.max(1, Math.ceil(dist / step));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      eraseCircle(last.x + (wx - last.x) * t, last.y + (wy - last.y) * t);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.pointerType === "pen") {
      lastPenSeenRef.current = Date.now();
    }

    if (e.pointerType === "touch") {
      activeTouchesRef.current.set(e.pointerId, { sx, sy });
      if (activeTouchesRef.current.size === 2) {
        // Two-finger pinch/pan: cancel any accidental single-finger draw/drag
        drawingElRef.current = null;
        draggingRef.current = null;
        isErasingRef.current = false;
        eraseSnapshotRef.current = null;
        isPanningRef.current = false;

        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.max(1, Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy));
        const midX = (pts[0].sx + pts[1].sx) / 2;
        const midY = (pts[0].sy + pts[1].sy) / 2;
        const curCam = useBoardStore.getState().camera;
        pinchStateRef.current = {
          dist,
          midX,
          midY,
          camX: curCam.x,
          camY: curCam.y,
          zoom: curCam.zoom,
        };
        return;
      }
      if (activeTouchesRef.current.size > 2) return;
      // Palm rejection: ignore single-finger touch shortly after active stylus use
      if (Date.now() - lastPenSeenRef.current < 1500) {
        return;
      }
    }

    const world = screenToWorld(sx, sy);

    if (e.button === 2 || e.button === 1 || spaceDownRef.current) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      isPanningRef.current = true;
      if (e.button === 2) setRightPanning(true);
      panStartRef.current = { x: sx, y: sy, camX: camera.x, camY: camera.y };
      return;
    }

    if (e.button !== 0 || !canEdit) return;

    if (tool === "eraser") {
      e.currentTarget.setPointerCapture(e.pointerId);
      isErasingRef.current = true;
      lastErasePosRef.current = null;
      eraseSnapshotRef.current = useBoardStore.getState().elements;
      eraseAt(world.x, world.y);
      return;
    }

    if (tool === "select") {
      const hit = hitTest(elements, world.x, world.y);
      if (!hit) {
        setSelectedIds([]);
        return;
      }

      const groupIds = hit.data.groupId
        ? elements.filter((el) => el.data.groupId === hit.data.groupId).map((el) => el.id)
        : [hit.id];

      let nextSelected: string[];
      if (e.shiftKey) {
        const currentSet = new Set(selectedIds);
        const allIncluded = groupIds.every((id) => currentSet.has(id));
        if (allIncluded) {
          for (const id of groupIds) currentSet.delete(id);
        } else {
          for (const id of groupIds) currentSet.add(id);
        }
        nextSelected = Array.from(currentSet);
      } else if (selectedIds.includes(hit.id)) {
        nextSelected = selectedIds;
      } else {
        nextSelected = groupIds;
      }

      setSelectedIds(nextSelected);
      if (nextSelected.length > 0) {
        e.currentTarget.setPointerCapture(e.pointerId);
        const origMap = new Map<string, BoardElement>();
        const selSet = new Set(nextSelected);
        for (const el of elements) {
          if (selSet.has(el.id)) origMap.set(el.id, structuredClone(el));
        }
        draggingRef.current = {
          startX: world.x,
          startY: world.y,
          origMap,
          prevSnapshot: elements,
        };
      }
      return;
    }

    if (tool === "text" || tool === "sticky") {
      e.preventDefault();
      if (editingText) {
        commitTextEdit();
        return;
      }
      const hit = hitTest(elements, world.x, world.y);
      if (hit && hit.type === tool) {
        setEditingText({
          id: hit.id,
          x: hit.x,
          y: hit.y,
          value: hit.data.text || "",
          isSticky: hit.type === "sticky",
        });
        return;
      }
      const id = generateId();
      setEditingText({
        id,
        x: world.x,
        y: world.y,
        value: "",
        isSticky: tool === "sticky",
      });
      return;
    }

    const penPoint =
      tool === "pen"
        ? {
            x: world.x,
            y: world.y,
            ...(e.pointerType === "pen" && e.pressure > 0
              ? { p: Number(e.pressure.toFixed(2)) }
              : {}),
          }
        : null;

    const bindableHit =
      tool === "arrow"
        ? elements.find((el) => {
            if (el.type !== "rect" && el.type !== "ellipse" && el.type !== "sticky") return false;
            return hitTest([el], world.x, world.y, 16) !== null;
          })
        : undefined;

    const newEl: BoardElement = {
      id: generateId(),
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
        strokeStyle,
        opacity,
        ...(tool === "arrow"
          ? {
              routing: arrowRouting,
              ...(bindableHit ? { startBinding: { elementId: bindableHit.id } } : {}),
            }
          : {}),
        points: penPoint ? [penPoint] : undefined,
      },
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingElRef.current = newEl;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.pointerType === "pen") {
      lastPenSeenRef.current = Date.now();
    }

    if (e.pointerType === "touch" && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { sx, sy });
      if (activeTouchesRef.current.size === 2 && pinchStateRef.current) {
        const pts = Array.from(activeTouchesRef.current.values());
        const newDist = Math.max(1, Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy));
        const newMidX = (pts[0].sx + pts[1].sx) / 2;
        const newMidY = (pts[0].sy + pts[1].sy) / 2;
        const base = pinchStateRef.current;
        const nextZoom = Math.min(4, Math.max(0.2, Number((base.zoom * (newDist / base.dist)).toFixed(2))));
        const wx = base.midX / base.zoom - base.camX;
        const wy = base.midY / base.zoom - base.camY;
        setCamera({
          zoom: nextZoom,
          x: newMidX / nextZoom - wx,
          y: newMidY / nextZoom - wy,
        });
        return;
      }
      if (activeTouchesRef.current.size >= 2) return;
      if (Date.now() - lastPenSeenRef.current < 1500) return;
    }

    const world = screenToWorld(sx, sy);
    pointerWorldRef.current = world;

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

    if (isErasingRef.current) {
      eraseAt(world.x, world.y);
      return;
    }

    if (draggingRef.current) {
      const { origMap, startX, startY, prevSnapshot } = draggingRef.current;
      const dx = world.x - startX;
      const dy = world.y - startY;
      const nextElements = prevSnapshot.map((el) => {
        const origEl = origMap.get(el.id);
        if (!origEl) return el;
        return {
          ...origEl,
          x: origEl.x + dx,
          y: origEl.y + dy,
          data:
            origEl.type === "pen" && origEl.data.points
              ? {
                  ...origEl.data,
                  points: origEl.data.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
                }
              : origEl.data,
        };
      });

      // Keep bound arrows snapped to moved shapes
      const byId = new Map(nextElements.map((el) => [el.id, el]));
      const withArrows = nextElements.map((el) => {
        if (el.type !== "arrow") return el;
        const sb = el.data.startBinding ? byId.get(el.data.startBinding.elementId) : undefined;
        const eb = el.data.endBinding ? byId.get(el.data.endBinding.elementId) : undefined;
        if (!sb && !eb) return el;
        if (origMap.has(el.id)) return el;

        let x1 = el.x;
        let y1 = el.y;
        let x2 = el.x + el.width;
        let y2 = el.y + el.height;
        if (sb && eb) {
          const sbB = getElementBounds(sb);
          const ebB = getElementBounds(eb);
          const p1 = getEdgeAnchor(sb, ebB.x + ebB.w / 2, ebB.y + ebB.h / 2);
          const p2 = getEdgeAnchor(eb, sbB.x + sbB.w / 2, sbB.y + sbB.h / 2);
          x1 = p1.x;
          y1 = p1.y;
          x2 = p2.x;
          y2 = p2.y;
        } else if (sb) {
          const p1 = getEdgeAnchor(sb, x2, y2);
          x1 = p1.x;
          y1 = p1.y;
        } else if (eb) {
          const p2 = getEdgeAnchor(eb, x1, y1);
          x2 = p2.x;
          y2 = p2.y;
        }
        return { ...el, x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
      });
      setElements(withArrows);
      return;
    }

    const active = drawingElRef.current;
    if (active) {
      if (active.type === "pen") {
        if (!active.data.points) active.data.points = [];
        const nativeEvents =
          typeof e.nativeEvent.getCoalescedEvents === "function"
            ? e.nativeEvent.getCoalescedEvents()
            : [];
        const samples = nativeEvents.length > 0 ? nativeEvents : [e.nativeEvent];
        for (const ev of samples) {
          const ptWorld = screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
          const prev = active.data.points[active.data.points.length - 1];
          if (prev && Math.hypot(ptWorld.x - prev.x, ptWorld.y - prev.y) < 0.25) {
            continue;
          }
          active.data.points.push({
            x: ptWorld.x,
            y: ptWorld.y,
            ...(ev.pointerType === "pen" && ev.pressure > 0
              ? { p: Number(ev.pressure.toFixed(2)) }
              : {}),
          });
        }
      } else {
        active.width = world.x - active.x;
        active.height = world.y - active.y;
      }
    }
  };

  const handlePointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e && e.pointerType === "touch") {
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size < 2) {
        pinchStateRef.current = null;
      }
    }
    if (isErasingRef.current) {
      isErasingRef.current = false;
      lastErasePosRef.current = null;
      const prev = eraseSnapshotRef.current;
      eraseSnapshotRef.current = null;
      if (prev) {
        const current = useBoardStore.getState().elements;
        const prevMap = new Map(prev.map((e) => [e.id, e]));
        const currMap = new Map(current.map((e) => [e.id, e]));
        const deletedIds = prev.filter((e) => !currMap.has(e.id)).map((e) => e.id);
        const upserted = current.filter((e) => {
          const old = prevMap.get(e.id);
          return !old || JSON.stringify(old) !== JSON.stringify(e);
        });
        if (deletedIds.length > 0 || upserted.length > 0) {
          commitSnapshot(prev, current);
          if (deletedIds.length > 0) sendWs({ type: "element_delete", ids: deletedIds });
          for (const el of upserted) sendWs({ type: "element_upsert", element: el });
        }
      }
      return;
    }

    if (isPanningRef.current) {
      isPanningRef.current = false;
      setRightPanning(false);
      return;
    }

    if (draggingRef.current) {
      const { prevSnapshot } = draggingRef.current;
      const current = useBoardStore.getState().elements;
      const prevMap = new Map(prevSnapshot.map((e) => [e.id, e]));
      const changed = current.filter((el) => {
        const old = prevMap.get(el.id);
        return !old || JSON.stringify(old) !== JSON.stringify(el);
      });
      if (changed.length > 0) {
        commitSnapshot(prevSnapshot, current);
        for (const el of changed) sendWs({ type: "element_upsert", element: el });
      }
      draggingRef.current = null;
      return;
    }

    const active = drawingElRef.current;
    if (active) {
      drawingElRef.current = null;
      const isTinyShape =
        active.type !== "pen" && Math.abs(active.width) < 3 && Math.abs(active.height) < 3;
      if (!isTinyShape) {
        if (active.type === "arrow") {
          const endX = active.x + active.width;
          const endY = active.y + active.height;
          const endTarget = elements.find((el) => {
            if (el.type !== "rect" && el.type !== "ellipse" && el.type !== "sticky") return false;
            return hitTest([el], endX, endY, 16) !== null;
          });
          if (endTarget && endTarget.id !== active.data.startBinding?.elementId) {
            active.data.endBinding = { elementId: endTarget.id };
          }
          const startTarget = active.data.startBinding
            ? elements.find((el) => el.id === active.data.startBinding?.elementId)
            : undefined;
          if (startTarget && endTarget && endTarget.id !== startTarget.id) {
            const sbB = getElementBounds(startTarget);
            const ebB = getElementBounds(endTarget);
            const p1 = getEdgeAnchor(startTarget, ebB.x + ebB.w / 2, ebB.y + ebB.h / 2);
            const p2 = getEdgeAnchor(endTarget, sbB.x + sbB.w / 2, sbB.y + sbB.h / 2);
            active.x = p1.x;
            active.y = p1.y;
            active.width = p2.x - p1.x;
            active.height = p2.y - p1.y;
          } else if (startTarget) {
            const p1 = getEdgeAnchor(startTarget, endX, endY);
            active.x = p1.x;
            active.y = p1.y;
            active.width = endX - p1.x;
            active.height = endY - p1.y;
          } else if (endTarget) {
            const p2 = getEdgeAnchor(endTarget, active.x, active.y);
            active.width = p2.x - active.x;
            active.height = p2.y - active.y;
          }
        }
        upsertElement(active, true);
        sendWs({ type: "element_upsert", element: active });
      }
    }
  };

  const commitTextEdit = () => {
    if (!editingText) return;
    const text = editingText.value.trim();
    const existing = elements.find((item) => item.id === editingText.id);
    if (existing && editingText.isShapeLabel) {
      const updated: BoardElement = {
        ...existing,
        data: {
          ...existing.data,
          text,
        },
      };
      upsertElement(updated, true);
      sendWs({ type: "element_upsert", element: updated });
    } else if (text) {
      const el: BoardElement = existing
        ? {
            ...existing,
            data: {
              ...existing.data,
              text,
            },
          }
        : {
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
              fontWeight,
              textAlign,
              opacity,
            },
          };
      upsertElement(el, true);
      sendWs({ type: "element_upsert", element: el });
      if (!existing) {
        setSelectedId(el.id);
        setTool("select");
      }
    }
    setEditingText(null);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !board) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!Array.isArray(parsed)) throw new Error("Expected array");
      setPendingImport(parsed as BoardElement[]);
    } catch {
      setAlertMessage({
        title: "Invalid JSON File",
        message: "The selected file could not be imported. Please choose a valid JSON board export.",
      });
    } finally {
      e.target.value = "";
    }
  };

  const executeImport = async (mode: "merge" | "replace") => {
    if (!pendingImport || !board) return;
    const toImport = pendingImport;
    setPendingImport(null);
    try {
      if (mode === "replace") {
        clearBoard(true);
        sendWs({ type: "board_clear" });
      }
      const saved = await api.importElements(board.id, toImport, shareToken);
      if (mode === "replace") {
        setElements(saved);
      } else {
        const mergedMap = new Map(useBoardStore.getState().elements.map((el) => [el.id, el]));
        for (const el of saved) mergedMap.set(el.id, el);
        setElements(Array.from(mergedMap.values()));
      }
      for (const el of saved) {
        sendWs({ type: "element_upsert", element: el });
      }
      showToast(
        `${mode === "replace" ? "Replaced with" : "Merged"} ${saved.length} element${saved.length === 1 ? "" : "s"}`
      );
    } catch {
      setAlertMessage({
        title: "Import Failed",
        message: "Could not import elements into this board. Please verify the JSON structure.",
      });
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

  if (!board) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin" />
          <p className="text-sm font-medium text-slate-500">Loading board...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden select-none bg-slate-50">
      {/* Top Floating Bar */}
      <header className="absolute top-2.5 left-2.5 right-2.5 z-30 flex items-center justify-between pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/80 px-2.5 py-1 shadow-sm">
          <button
            onClick={onBack}
            className="rounded-lg p-1 text-slate-600 hover:bg-slate-100"
            title="Back to Dashboard"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          {board?.role === "owner" ? (
            <button
              onClick={() => {
                setRenameError(null);
                setShowRenameModal(true);
              }}
              title="Rename board"
              className="group inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-xs font-semibold text-slate-900 hover:bg-slate-100 transition"
            >
              <span>{board.name}</span>
              <Pencil className="h-3 w-3 text-slate-400 group-hover:text-indigo-600 transition" />
            </button>
          ) : (
            <span className="font-semibold text-xs text-slate-900 px-1">
              {board?.name || "Loading..."}
            </span>
          )}
          {board && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium capitalize bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">
              {board.role === "owner" ? (
                <Crown className="h-2.5 w-2.5 text-amber-500" />
              ) : board.role === "editor" ? (
                <Pencil className="h-2.5 w-2.5 text-indigo-500" />
              ) : (
                <Eye className="h-2.5 w-2.5 text-slate-500" />
              )}
              {board.role}
            </span>
          )}
          <span
            title={
              wsStatus === "connected"
                ? "Real-time sync connected"
                : wsStatus === "reconnecting"
                  ? "Reconnecting to real-time sync..."
                  : "Connecting..."
            }
            className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full ${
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
            {wsStatus === "connected" ? "Live" : wsStatus === "reconnecting" ? "Reconnecting" : "Connecting"}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/80 px-2.5 py-1 shadow-sm">
          {/* Active Collaborators */}
          <div className="flex -space-x-1.5 mr-0.5">
            {presence.slice(0, 5).map((u) => (
              <div
                key={u.client_id}
                title={`${u.username} (${u.role})`}
                style={{ backgroundColor: u.color }}
                className="h-6 w-6 rounded-full border-2 border-white flex items-center justify-center text-[10px] font-bold text-white shadow-xs"
              >
                {u.username.slice(0, 2).toUpperCase()}
              </div>
            ))}
          </div>

          {board && (
            <button
              onClick={() => setShowShare(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Share2 className="h-3 w-3" />
              Share
            </button>
          )}

          <div ref={exportMenuRef} className="relative">
            <button
              onClick={() => setShowExportMenu((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3 w-3" />
              Export
            </button>
            {showExportMenu && (
              <div className="absolute right-0 mt-2 w-44 rounded-xl bg-white border border-slate-200 shadow-lg py-1 z-30">
                <button
                  onClick={() => {
                    exportPNG(elements, board?.name || "board");
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-slate-400" />
                  Export as PNG
                </button>
                <button
                  onClick={() => {
                    exportSVG(elements, board?.name || "board");
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <FileCode className="h-3.5 w-3.5 text-slate-400" />
                  Export as SVG
                </button>
                <button
                  onClick={() => {
                    exportJSON(elements, board?.name || "board");
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <FileJson className="h-3.5 w-3.5 text-slate-400" />
                  Export as JSON
                </button>
                {canEdit && (
                  <button
                    onClick={() => {
                      fileInputRef.current?.click();
                      setShowExportMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-indigo-600 hover:bg-slate-50 flex items-center gap-2 border-t border-slate-100"
                  >
                    <Upload className="h-3.5 w-3.5" />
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
      <div className="absolute top-13 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100vw-1.25rem)] overflow-x-auto flex items-center gap-0.5 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/80 p-1 shadow-md">
        {TOOLS.map((t) => {
          const Icon = t.icon;
          const active = tool === t.id;
          const disabled = !canEdit && t.id !== "select";
          return (
            <button
              key={t.id}
              disabled={disabled}
              onClick={() => setTool(t.id)}
              title={t.label}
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
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="Undo (Ctrl+Z)"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 shrink-0"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Redo (Ctrl+Y)"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 shrink-0"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setShowClearConfirm(true)}
              title="Clear Board"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-red-50 hover:text-red-600 shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>

      {/* Style Properties Bar */}
      {canEdit && (
        <div className="absolute left-2.5 top-16 max-h-[calc(100vh-7.25rem)] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden z-20 flex flex-col gap-1.5 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/80 p-1.5 shadow-sm">
          <div className="space-y-1">
            <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 text-center">
              Stroke
            </div>
            <div className="grid grid-cols-3 gap-1 place-items-center">
              {STROKE_COLORS.map((c) => (
                <button
                  key={c.value}
                  aria-label={`Stroke color: ${c.label}`}
                  title={c.label}
                  onClick={() => {
                    setStrokeColor(c.value);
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
                  aria-label={`Fill color: ${c.label}`}
                  title={c.label}
                  onClick={() => {
                    setFillColor(c.value);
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
              Size
            </div>
            <div className="grid grid-cols-2 gap-0.5">
              {SIZE_PRESETS.map((w) => (
                <button
                  key={w}
                  aria-label={
                    tool === "eraser"
                      ? `Size ${w} (eraser radius ${getEraserRadius(w)}px)`
                      : `Stroke width ${w}px`
                  }
                  title={
                    tool === "eraser"
                      ? `Eraser ${getEraserRadius(w) * 2}px`
                      : `${w}px`
                  }
                  onClick={() => {
                    setStrokeWidth(w);
                    applyStyleToSelection({ strokeWidth: w });
                  }}
                  className={`h-4.5 w-8 rounded-md flex items-center justify-center ${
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
                  aria-label={`Stroke style: ${styleVal}`}
                  title={styleVal === "solid" ? "Solid line" : "Dashed line"}
                  onClick={() => {
                    setStrokeStyle(styleVal);
                    applyStyleToSelection({ strokeStyle: styleVal });
                  }}
                  className={`h-5 w-7 rounded-md flex items-center justify-center ${
                    strokeStyle === styleVal ? "bg-indigo-50 text-indigo-600" : "text-slate-500 hover:bg-slate-100"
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
                aria-label="Toggle bold text"
                title="Bold"
                onClick={() => {
                  const nextW: "normal" | "bold" = fontWeight === "bold" ? "normal" : "bold";
                  setFontWeight(nextW);
                  applyStyleToSelection({ fontWeight: nextW });
                }}
                className={`h-5 w-7 rounded-md flex items-center justify-center ${
                  fontWeight === "bold" ? "bg-indigo-50 text-indigo-600" : "text-slate-600 hover:bg-slate-100"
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
                  aria-label={`Align text ${id}`}
                  title={`Align ${id}`}
                  onClick={() => {
                    setTextAlign(id);
                    applyStyleToSelection({ textAlign: id });
                  }}
                  className={`h-5 w-7 rounded-md flex items-center justify-center ${
                    textAlign === id ? "bg-indigo-50 text-indigo-600" : "text-slate-500 hover:bg-slate-100"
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
                  aria-label={`Opacity ${Math.round(op * 100)}%`}
                  title={`${Math.round(op * 100)}%`}
                  onClick={() => {
                    setOpacity(op);
                    applyStyleToSelection({ opacity: op });
                  }}
                  className={`h-4.5 rounded-md text-[8px] font-medium px-0.5 ${
                    opacity === op ? "bg-indigo-50 text-indigo-600" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {Math.round(op * 100)}
                </button>
              ))}
            </div>
          </div>

          {(tool === "arrow" || elements.some((el) => selectedIds.includes(el.id) && el.type === "arrow")) && (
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
                    aria-label={`Arrow routing: ${rt.id}`}
                    title={`Arrow ${rt.id}`}
                    onClick={() => {
                      setArrowRouting(rt.id);
                      applyStyleToSelection({ routing: rt.id }, "arrow");
                    }}
                    className={`h-4.5 rounded-md text-[8px] font-medium px-0.5 ${
                      arrowRouting === rt.id ? "bg-indigo-50 text-indigo-600" : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {rt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedIds.length > 0 && (
            <div className="border-t border-slate-100 pt-1 flex gap-1 justify-center">
              <button
                onClick={handleDuplicateSelected}
                aria-label="Duplicate selected element"
                title="Duplicate Selected (Ctrl+D)"
                className="rounded-md p-1 text-slate-600 hover:bg-slate-100 hover:text-indigo-600"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={handleDeleteSelected}
                aria-label="Delete selected element"
                title="Delete Selected (Del)"
                className="rounded-md p-1 text-red-500 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Keyboard Shortcuts Help */}
      <div className="absolute bottom-3 left-3 z-20">
        <button
          onClick={() => setShowShortcuts((v) => !v)}
          aria-label="Keyboard Shortcuts"
          title="Keyboard Shortcuts"
          className="h-8 w-8 rounded-lg bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-sm flex items-center justify-center text-slate-600 hover:bg-slate-100"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
        {showShortcuts && (
          <div className="absolute bottom-10 left-0 w-64 rounded-xl bg-white border border-slate-200 shadow-xl p-3.5 text-xs space-y-2">
            <div className="font-semibold text-slate-900 pb-1 border-b border-slate-100">
              Shortcuts
            </div>
            <div className="grid grid-cols-2 gap-y-1 text-slate-600">
              <span>Select / Move</span><span className="text-right font-mono text-slate-800">V</span>
              <span>Pan Canvas</span><span className="text-right font-mono text-slate-800">Right-Drag / Space</span>
              <span>Pen / Rect / Oval</span><span className="text-right font-mono text-slate-800">P / R / O</span>
              <span>Line / Arrow</span><span className="text-right font-mono text-slate-800">L / A</span>
              <span>Text / Sticky</span><span className="text-right font-mono text-slate-800">T / S</span>
              <span>Eraser</span><span className="text-right font-mono text-slate-800">E</span>
              <span>Undo / Redo</span><span className="text-right font-mono text-slate-800">Ctrl+Z / Y</span>
              <span>Duplicate</span><span className="text-right font-mono text-slate-800">Ctrl+D</span>
              <span>Group / Ungroup</span><span className="text-right font-mono text-slate-800">Ctrl+G / Shift+G</span>
              <span>Delete Selected</span><span className="text-right font-mono text-slate-800">Del</span>
              <span>Zoom</span><span className="text-right font-mono text-slate-800">Ctrl + / - / 0</span>
              <span>Fit to Content</span><span className="text-right font-mono text-slate-800">Shift+1</span>
              <span>Edit Label</span><span className="text-right font-mono text-slate-800">Double-click</span>
            </div>
          </div>
        )}
      </div>

      {/* Minimap */}
      {showMinimap && elements.length > 0 && <Minimap viewportRef={canvasRef} />}

      {/* Zoom Controls */}
      <div className="absolute bottom-3 right-3 z-20 flex items-center gap-0.5 rounded-lg bg-white/95 backdrop-blur-md border border-slate-200/80 px-1.5 py-0.5 shadow-sm">
        <button
          onClick={() => setShowMinimap((v) => !v)}
          aria-label={showMinimap ? "Hide minimap" : "Show minimap"}
          title={showMinimap ? "Hide Minimap" : "Show Minimap"}
          className={`p-1 rounded-md ${
            showMinimap ? "bg-indigo-50 text-indigo-600" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <MapIcon className="h-3 w-3" />
        </button>
        <div className="h-3.5 w-px bg-slate-200 mx-0.5" />
        <button
          onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(0.2, Number((c.zoom - 0.1).toFixed(2))) }))}
          aria-label="Zoom out"
          title="Zoom Out"
          className="p-1 text-slate-600 hover:bg-slate-100 rounded-md"
        >
          <Minus className="h-3 w-3" />
        </button>
        <button
          onClick={() => setCamera({ x: 0, y: 0, zoom: 1 })}
          aria-label={`Reset zoom, currently ${Math.round(camera.zoom * 100)}%`}
          title="Reset View (100%)"
          className="px-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 rounded-md py-0.5"
        >
          {Math.round(camera.zoom * 100)}%
        </button>
        <button
          onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(4, Number((c.zoom + 0.1).toFixed(2))) }))}
          aria-label="Zoom in"
          title="Zoom In"
          className="p-1 text-slate-600 hover:bg-slate-100 rounded-md"
        >
          <Plus className="h-3 w-3" />
        </button>
        <div className="h-3.5 w-px bg-slate-200 mx-0.5" />
        <button
          onClick={fitToContent}
          aria-label="Fit to content"
          title="Fit to Content (Shift+1)"
          className="p-1 text-slate-600 hover:bg-slate-100 rounded-md"
        >
          <Maximize2 className="h-3 w-3" />
        </button>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 rounded-xl bg-slate-900 text-white px-4 py-2 text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}

      {/* Inline Text / Sticky Input */}
      {editingText && (
        <textarea
          ref={textareaRef}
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
          className={`absolute z-30 select-text min-w-[160px] min-h-[40px] rounded-lg border border-indigo-500 p-2 text-sm shadow-md focus:outline-none ${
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
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          pointerWorldRef.current = null;
        }}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={(e) => {
          if (!canEdit) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
          const hit = hitTest(elements, world.x, world.y);
          if (hit && (hit.type === "text" || hit.type === "sticky")) {
            setEditingText({
              id: hit.id,
              x: hit.x,
              y: hit.y,
              value: hit.data.text || "",
              isSticky: hit.type === "sticky",
            });
          } else if (hit && (hit.type === "rect" || hit.type === "ellipse" || hit.type === "arrow")) {
            const b = getElementBounds(hit);
            const cx = hit.type === "arrow" ? hit.x + hit.width / 2 : b.x + b.w / 2;
            const cy = hit.type === "arrow" ? hit.y + hit.height / 2 : b.y + b.h / 2;
            setEditingText({
              id: hit.id,
              x: cx - 80 / camera.zoom,
              y: cy - 20 / camera.zoom,
              value: hit.data.text || "",
              isSticky: false,
              isShapeLabel: true,
            });
          }
        }}
        className={`h-full w-full block touch-none ${
          rightPanning || spacePanning
            ? "cursor-whiteboard-hand"
            : tool === "select"
              ? "cursor-whiteboard-select"
              : tool === "eraser"
                ? "cursor-none"
                : tool === "text"
                  ? "cursor-whiteboard-text"
                  : "cursor-whiteboard-crosshair"
        }`}
      />

      {showShare && board && (
        <ShareModal
          board={board}
          onClose={() => setShowShare(false)}
          onUpdated={(partial) => setBoard((prev) => (prev ? { ...prev, ...partial } : prev))}
        />
      )}

      {showRenameModal && board && (
        <PromptModal
          title="Rename Board"
          label="Board name"
          initialValue={board.name}
          placeholder="Enter board name..."
          confirmLabel="Rename"
          busy={renameBusy}
          error={renameError}
          onSubmit={async (name) => {
            setRenameBusy(true);
            setRenameError(null);
            try {
              const updated = await api.updateBoard(board.id, { name });
              setBoard((prev) => (prev ? { ...prev, name: updated.name } : prev));
              setShowRenameModal(false);
              showToast("Board renamed");
            } catch (err) {
              setRenameError(err instanceof Error ? err.message : "Failed to rename board");
            } finally {
              setRenameBusy(false);
            }
          }}
          onCancel={() => setShowRenameModal(false)}
        />
      )}

      {showClearConfirm && (
        <ConfirmModal
          title="Clear Board"
          message="Are you sure you want to clear the entire board? All drawings on this canvas will be removed."
          confirmLabel="Clear Board"
          variant="danger"
          onConfirm={() => {
            clearBoard(true);
            sendWs({ type: "board_clear" });
            setShowClearConfirm(false);
            showToast("Board cleared");
          }}
          onCancel={() => setShowClearConfirm(false)}
        />
      )}

      {pendingImport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
          onClick={() => setPendingImport(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">Import JSON Board</h2>
            </div>
            <div className="px-4 py-3.5 text-xs text-slate-600 leading-relaxed">
              Ready to import <strong>{pendingImport.length}</strong> element
              {pendingImport.length === 1 ? "" : "s"}. Do you want to merge them with the current
              board or replace everything on it?
            </div>
            <div className="flex items-center justify-end gap-2 px-4 py-3 bg-slate-50 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => executeImport("replace")}
                className="rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={() => executeImport("merge")}
                className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Merge
              </button>
            </div>
          </div>
        </div>
      )}

      {alertMessage && (
        <ConfirmModal
          title={alertMessage.title}
          message={alertMessage.message}
          confirmLabel="OK"
          variant="primary"
          hideCancel
          onConfirm={() => setAlertMessage(null)}
          onCancel={() => setAlertMessage(null)}
        />
      )}
    </div>
  );
}
