import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Eye, HelpCircle } from "lucide-react";
import { api, buildWsUrl, refreshAccessToken } from "../api/client";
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
import { ImportModal } from "../components/ImportModal";
import { Minimap } from "../components/Minimap";
import { PromptModal } from "../components/PromptModal";
import { ShareModal } from "../components/ShareModal";
import { ShortcutsModal } from "../components/ShortcutsModal";
import { StylePanel, getEraserRadius } from "../components/editor/StylePanel";
import { Toolbar } from "../components/editor/Toolbar";
import { TopBar } from "../components/editor/TopBar";
import { ZoomControls } from "../components/editor/ZoomControls";
import { useToast } from "../components/ui/Toast";
import { useBoardStore } from "../store/useBoardStore";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  normalizeWheelDelta,
  wheelDeltaToZoomFactor,
  zoomAtPoint,
} from "../utils/camera";
import { generateId } from "../utils/id";
import {
  type ImportValidationResult,
  validateBoardName,
  validateImportedElements,
} from "../utils/validation";
import type { BoardDetail, BoardElement, ElementData, ElementType, ToolType } from "../types";

interface EditorPageProps {
  boardId: string;
  shareToken?: string | null;
  onBack: () => void;
}

export function EditorPage({ boardId, shareToken, onBack }: EditorPageProps) {
  const { showToast } = useToast();
  const [board, setBoard] = useState<BoardDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [wsStatus, setWsStatus] = useState<"connecting" | "connected" | "reconnecting">("connecting");
  const [spacePanning, setSpacePanning] = useState(false);
  const [activePanning, setActivePanning] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [alertMessage, setAlertMessage] = useState<{ title: string; message: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    validation: ImportValidationResult;
  } | null>(null);
  const [importBusy, setImportBusy] = useState(false);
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
  const wsRef = useRef<WebSocket | null>(null);
  const clientIdRef = useRef<string>(generateId());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isPanningRef = useRef(false);
  const isErasingRef = useRef(false);
  const lastErasePosRef = useRef<{ x: number; y: number } | null>(null);
  const pointerWorldRef = useRef<{ x: number; y: number } | null>(null);
  const eraseSnapshotRef = useRef<BoardElement[] | null>(null);
  const spaceDownRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, camX: 0, camY: 0, zoom: 1 });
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

  const hasGroupedSelection = useMemo(
    () => selectedIds.length > 0 && elements.some((el) => selectedIds.includes(el.id) && Boolean(el.data.groupId)),
    [elements, selectedIds]
  );

  const showArrowRouting = useMemo(
    () => tool === "arrow" || elements.some((el) => selectedIds.includes(el.id) && el.type === "arrow"),
    [tool, elements, selectedIds]
  );

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  // Load board & connect WebSocket with auto-reconnect, token refresh, and state resync
  useEffect(() => {
    reset();
    let cancelled = false;
    let reconnectTimer: number | undefined;
    let hasConnectedOnce = false;

    const connectWs = async (isReconnect = false) => {
      if (cancelled) return;
      if (isReconnect) {
        await refreshAccessToken();
        if (cancelled) return;
      }
      const ws = new WebSocket(buildWsUrl(boardId, clientIdRef.current, shareToken));
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        setWsStatus("connected");
        if (hasConnectedOnce) {
          // Resync missed board edits after a reconnect
          api
            .getBoard(boardId, shareToken)
            .then((detail) => {
              if (cancelled) return;
              setBoard(detail);
              setElements(detail.elements);
            })
            .catch(() => {});
        }
        hasConnectedOnce = true;
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(ev.data) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.type === "presence") {
          setPresence(msg.users as Parameters<typeof setPresence>[0]);
        } else if (msg.type === "cursor") {
          updateCursor(msg as unknown as Parameters<typeof updateCursor>[0]);
        } else if (msg.type === "element_upsert" && msg.element) {
          useBoardStore.getState().upsertElement(msg.element as BoardElement, false);
        } else if (msg.type === "element_delete") {
          for (const id of (msg.ids as string[]) || []) {
            useBoardStore.getState().deleteElement(id, false);
          }
        } else if (msg.type === "board_clear") {
          useBoardStore.getState().clearBoard(false);
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setWsStatus("reconnecting");
        reconnectTimer = window.setTimeout(() => {
          void connectWs(true);
        }, 2000);
      };
    };

    setWsStatus("connecting");
    api
      .getBoard(boardId, shareToken)
      .then((detail) => {
        if (cancelled) return;
        setBoard(detail);
        setElements(detail.elements);
        if (detail.role === "viewer") {
          setTool("select");
        }
        void connectWs(false);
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
  }, [boardId, shareToken, reset, setElements, setPresence, updateCursor, setTool]);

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
    showToast(copies.length === 1 ? "Duplicated element" : `Duplicated ${copies.length} elements`, "success");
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
        showToast("Ungrouped elements", "info");
      } else if (selectedIds.length >= 2) {
        const newGroupId = generateId();
        const next = prev.map((el) =>
          selSet.has(el.id) ? { ...el, data: { ...el.data, groupId: newGroupId } } : el
        );
        commitSnapshot(prev, next);
        for (const el of next) {
          if (selSet.has(el.id)) sendWs({ type: "element_upsert", element: el });
        }
        showToast(`Grouped ${selectedIds.length} elements`, "success");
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

  const anyModalOpen =
    showShare || showShortcuts || showClearConfirm || showRenameModal || Boolean(pendingImport) || Boolean(alertMessage);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingText || anyModalOpen) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === "Escape") {
        setSelectedId(null);
      } else if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) {
          spaceDownRef.current = true;
          setSpacePanning(true);
        }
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
        setCamera((c) => ({ ...c, zoom: clampZoom(c.zoom + 0.1) }));
      } else if ((e.metaKey || e.ctrlKey) && e.key === "-") {
        e.preventDefault();
        setCamera((c) => ({ ...c, zoom: clampZoom(c.zoom - 0.1) }));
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
      if (e.code === "Space") {
        spaceDownRef.current = false;
        setSpacePanning(false);
      }
    };
    const onBlur = () => {
      spaceDownRef.current = false;
      isPanningRef.current = false;
      setSpacePanning(false);
      setActivePanning(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [
    editingText,
    anyModalOpen,
    selectedIds,
    canEdit,
    handleDeleteSelected,
    handleGroupToggle,
    handleUndo,
    handleRedo,
    handleDuplicateSelected,
    fitToContent,
    setCamera,
    setSelectedId,
    setTool,
  ]);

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

  // Non-passive wheel listener for smooth trackpad pinch-zoom, two-finger pan, and Shift+Wheel horizontal pan
  const hasBoard = board !== null;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { dx, dy } = normalizeWheelDelta(e);
      if (e.ctrlKey || e.metaKey) {
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const factor = wheelDeltaToZoomFactor(dy);
        setCamera((c) => zoomAtPoint(c, sx, sy, c.zoom * factor));
      } else {
        // Support Shift+Wheel horizontal pan on standard mice without horizontal scroll
        const panDx = e.shiftKey && dx === 0 ? dy : dx;
        const panDy = e.shiftKey && dx === 0 ? 0 : dy;
        setCamera((c) => ({
          ...c,
          x: c.x - panDx / c.zoom,
          y: c.y - panDy / c.zoom,
        }));
      }
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [hasBoard, setCamera]);

  // Render loop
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
      if (Date.now() - lastPenSeenRef.current < 1500) {
        return;
      }
    }

    const world = screenToWorld(sx, sy);

    if (e.button === 2 || e.button === 1 || spaceDownRef.current) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      isPanningRef.current = true;
      setActivePanning(true);
      const curCam = useBoardStore.getState().camera;
      panStartRef.current = { x: sx, y: sy, camX: curCam.x, camY: curCam.y, zoom: curCam.zoom };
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
      setEditingText({
        id: generateId(),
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
        const nextZoom = clampZoom(base.zoom * (newDist / base.dist));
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
      const dx = (sx - panStartRef.current.x) / panStartRef.current.zoom;
      const dy = (sy - panStartRef.current.y) / panStartRef.current.zoom;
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
    if (e && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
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
        const prevMap = new Map(prev.map((el) => [el.id, el]));
        const currMap = new Map(current.map((el) => [el.id, el]));
        const deletedIds = prev.filter((el) => !currMap.has(el.id)).map((el) => el.id);
        const upserted = current.filter((el) => {
          const old = prevMap.get(el.id);
          return !old || JSON.stringify(old) !== JSON.stringify(el);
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
      setActivePanning(false);
      return;
    }

    if (draggingRef.current) {
      const { prevSnapshot } = draggingRef.current;
      const current = useBoardStore.getState().elements;
      const prevMap = new Map(prevSnapshot.map((el) => [el.id, el]));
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
    if (existing && (editingText.isShapeLabel || editingText.isSticky)) {
      const updated: BoardElement = {
        ...existing,
        data: { ...existing.data, text },
      };
      upsertElement(updated, true);
      sendWs({ type: "element_upsert", element: updated });
    } else if (existing && !text) {
      // Remove standalone empty text element when cleared
      const prev = useBoardStore.getState().elements;
      commitSnapshot(prev, prev.filter((item) => item.id !== existing.id));
      sendWs({ type: "element_delete", ids: [existing.id] });
      setSelectedIds([]);
    } else if (text) {
      const el: BoardElement = existing
        ? { ...existing, data: { ...existing.data, text } }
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
      const result = validateImportedElements(parsed);
      if ("error" in result) {
        setAlertMessage({ title: "Invalid JSON File", message: result.error });
        return;
      }
      if (result.valid.length === 0) {
        setAlertMessage({
          title: "No Valid Elements Found",
          message:
            result.invalidCount > 0
              ? `Found ${result.invalidCount} item(s), but none matched the Sketchboard element schema.`
              : "The selected JSON file contains an empty array.",
        });
        return;
      }
      setPendingImport({ fileName: file.name, validation: result });
    } catch {
      setAlertMessage({
        title: "Invalid JSON File",
        message: "The selected file could not be parsed. Please choose a valid JSON board export.",
      });
    } finally {
      e.target.value = "";
    }
  };

  const executeImport = async (mode: "merge" | "replace") => {
    if (!pendingImport || !board) return;
    const toImport = pendingImport.validation.valid;
    setImportBusy(true);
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
      setPendingImport(null);
      showToast(
        `${mode === "replace" ? "Replaced with" : "Merged"} ${saved.length} element${saved.length === 1 ? "" : "s"}`,
        "success"
      );
    } catch (err) {
      setPendingImport(null);
      setAlertMessage({
        title: "Import Failed",
        message:
          err instanceof Error
            ? err.message
            : "Could not import elements into this board. Please verify the JSON structure.",
      });
    } finally {
      setImportBusy(false);
    }
  };

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6">
        <div className="rounded-2xl bg-white border border-slate-200 p-8 max-w-md text-center shadow-sm space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">Unable to open board</h2>
          <p className="text-sm text-slate-500">{error}</p>
          <button
            type="button"
            onClick={onBack}
            className="mt-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 transition"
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
      <TopBar
        board={board}
        canEdit={canEdit}
        wsStatus={wsStatus}
        presence={presence}
        onBack={onBack}
        onRename={() => {
          setRenameError(null);
          setShowRenameModal(true);
        }}
        onShare={() => setShowShare(true)}
        onExportPNG={() => {
          exportPNG(elements, board.name);
          showToast("Exported board as PNG", "success");
        }}
        onExportSVG={() => {
          exportSVG(elements, board.name);
          showToast("Exported board as SVG", "success");
        }}
        onExportJSON={() => {
          exportJSON(elements, board.name);
          showToast("Exported board as JSON", "success");
        }}
        onImportClick={() => fileInputRef.current?.click()}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        onChange={handleImportJson}
        className="hidden"
      />

      <Toolbar
        tool={tool}
        canEdit={canEdit}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        selectedCount={selectedIds.length}
        hasGroupedSelection={hasGroupedSelection}
        onSelectTool={setTool}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onGroupToggle={handleGroupToggle}
        onClearBoard={() => setShowClearConfirm(true)}
      />

      {!canEdit && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 rounded-full bg-slate-900/80 backdrop-blur-xs px-3 py-1 text-[11px] font-medium text-white shadow-sm">
          <Eye className="h-3 w-3 text-slate-300" />
          Read-only view access
        </div>
      )}

      {canEdit && (
        <StylePanel
          tool={tool}
          selectedCount={selectedIds.length}
          showArrowRouting={showArrowRouting}
          strokeColor={strokeColor}
          fillColor={fillColor}
          strokeWidth={strokeWidth}
          strokeStyle={strokeStyle}
          fontWeight={fontWeight}
          textAlign={textAlign}
          opacity={opacity}
          arrowRouting={arrowRouting}
          onStrokeColor={setStrokeColor}
          onFillColor={setFillColor}
          onStrokeWidth={setStrokeWidth}
          onStrokeStyle={setStrokeStyle}
          onFontWeight={setFontWeight}
          onTextAlign={setTextAlign}
          onOpacity={setOpacity}
          onArrowRouting={setArrowRouting}
          applyStyleToSelection={applyStyleToSelection}
          onDuplicateSelected={handleDuplicateSelected}
          onDeleteSelected={handleDeleteSelected}
        />
      )}

      {elements.length === 0 && !editingText && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div className="rounded-2xl border border-dashed border-slate-300/80 bg-white/60 backdrop-blur-[1px] px-5 py-3.5 text-center max-w-xs">
            <p className="text-xs font-semibold text-slate-600">
              {canEdit ? "Blank canvas ready" : "Nothing drawn yet"}
            </p>
            {canEdit && (
              <p className="text-[11px] text-slate-400 mt-1">
                Pick a tool above or press <kbd className="rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-600">P</kbd> pen,{" "}
                <kbd className="rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-600">S</kbd> sticky,{" "}
                <kbd className="rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-600">T</kbd> text.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Button */}
      <button
        type="button"
        onClick={() => setShowShortcuts(true)}
        aria-label="Keyboard Shortcuts"
        title="Keyboard Shortcuts"
        className="absolute bottom-3 left-3 z-20 h-8 w-8 rounded-lg bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-sm flex items-center justify-center text-slate-600 hover:bg-slate-100 transition"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {showMinimap && elements.length > 0 && <Minimap viewportRef={canvasRef} />}

      <ZoomControls
        zoom={camera.zoom}
        showMinimap={showMinimap}
        onToggleMinimap={() => setShowMinimap((v) => !v)}
        onZoomOut={() => {
          const rect = canvasRef.current?.getBoundingClientRect();
          setCamera((c) =>
            rect ? zoomAtPoint(c, rect.width / 2, rect.height / 2, c.zoom / 1.15) : { ...c, zoom: Math.max(MIN_ZOOM, c.zoom / 1.15) }
          );
        }}
        onZoomIn={() => {
          const rect = canvasRef.current?.getBoundingClientRect();
          setCamera((c) =>
            rect ? zoomAtPoint(c, rect.width / 2, rect.height / 2, c.zoom * 1.15) : { ...c, zoom: Math.min(MAX_ZOOM, c.zoom * 1.15) }
          );
        }}
        onResetZoom={() => setCamera({ x: 0, y: 0, zoom: 1 })}
        onFitToContent={fitToContent}
      />

      {/* Inline Text / Sticky Input */}
      {editingText && (
        <div
          style={{
            left: (editingText.x + camera.x) * camera.zoom,
            top: (editingText.y + camera.y) * camera.zoom,
          }}
          className="absolute z-30 flex flex-col gap-1"
        >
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
            placeholder={
              editingText.isShapeLabel
                ? "Add label..."
                : editingText.isSticky
                  ? "Sticky note..."
                  : "Type text..."
            }
            className={`select-text min-w-[160px] min-h-[44px] rounded-lg border-2 border-indigo-500 p-2 text-sm shadow-lg focus:outline-none ${
              editingText.isSticky ? "bg-yellow-200 text-slate-900" : "bg-white text-slate-900"
            }`}
          />
          <span className="self-start rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] text-white/90 shadow-xs">
            Enter to save · Shift+Enter newline · Esc cancel
          </span>
        </div>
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
        className={`h-full w-full block touch-none overscroll-none ${
          activePanning
            ? "cursor-grabbing"
            : spacePanning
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

      {showShare && (
        <ShareModal
          board={board}
          onClose={() => setShowShare(false)}
          onUpdated={(partial) => setBoard((prev) => (prev ? { ...prev, ...partial } : prev))}
        />
      )}

      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}

      {showRenameModal && (
        <PromptModal
          title="Rename Board"
          label="Board name"
          initialValue={board.name}
          placeholder="Enter board name..."
          confirmLabel="Save Name"
          busy={renameBusy}
          error={renameError}
          validate={(val) => {
            if (val.trim() === board.name.trim()) return null;
            return validateBoardName(val);
          }}
          onSubmit={async (name) => {
            setRenameBusy(true);
            setRenameError(null);
            try {
              const updated = await api.updateBoard(board.id, { name });
              setBoard((prev) => (prev ? { ...prev, name: updated.name } : prev));
              setShowRenameModal(false);
              showToast(`Renamed to "${updated.name}"`, "success");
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
          message={`Are you sure you want to clear all ${elements.length} element${elements.length === 1 ? "" : "s"} from "${board.name}"? You can undo this immediately with Ctrl+Z.`}
          confirmLabel="Clear Board"
          variant="danger"
          onConfirm={() => {
            clearBoard(true);
            sendWs({ type: "board_clear" });
            setShowClearConfirm(false);
            showToast("Board cleared — press Ctrl+Z to undo", "info");
          }}
          onCancel={() => setShowClearConfirm(false)}
        />
      )}

      {pendingImport && (
        <ImportModal
          fileName={pendingImport.fileName}
          validation={pendingImport.validation}
          currentElementCount={elements.length}
          busy={importBusy}
          onImport={executeImport}
          onCancel={() => setPendingImport(null)}
        />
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
