import { create } from "zustand";
import type { BoardElement, PresenceUser, RemoteCursor, ToolType } from "../types";

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

interface HistoryEntry {
  prev: BoardElement[];
  next: BoardElement[];
}

interface BoardStoreState {
  elements: BoardElement[];
  selectedId: string | null;
  tool: ToolType;
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  eraserSize: number;
  opacity: number;
  camera: Camera;
  presence: PresenceUser[];
  cursors: Record<string, RemoteCursor>;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];

  setElements: (elements: BoardElement[]) => void;
  upsertElement: (element: BoardElement, recordHistory?: boolean) => void;
  commitSnapshot: (prevElements: BoardElement[], nextElements: BoardElement[]) => void;
  deleteElement: (id: string, recordHistory?: boolean) => void;
  clearBoard: (recordHistory?: boolean) => void;
  setSelectedId: (id: string | null) => void;
  setTool: (tool: ToolType) => void;
  setStrokeColor: (color: string) => void;
  setFillColor: (color: string) => void;
  setStrokeWidth: (width: number) => void;
  setEraserSize: (size: number) => void;
  setOpacity: (opacity: number) => void;
  setCamera: (camera: Camera | ((prev: Camera) => Camera)) => void;
  setPresence: (users: PresenceUser[]) => void;
  updateCursor: (cursor: Omit<RemoteCursor, "lastSeen">) => void;
  undo: () => { upserts: BoardElement[]; deletes: string[] } | null;
  redo: () => { upserts: BoardElement[]; deletes: string[] } | null;
  reset: () => void;
}

function diffElements(fromList: BoardElement[], toList: BoardElement[]) {
  const fromMap = new Map(fromList.map((e) => [e.id, e]));
  const toMap = new Map(toList.map((e) => [e.id, e]));

  const upserts: BoardElement[] = [];
  const deletes: string[] = [];

  for (const [id, el] of toMap.entries()) {
    const prev = fromMap.get(id);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(el)) {
      upserts.push(el);
    }
  }
  for (const id of fromMap.keys()) {
    if (!toMap.has(id)) {
      deletes.push(id);
    }
  }
  return { upserts, deletes };
}

export const useBoardStore = create<BoardStoreState>((set, get) => ({
  elements: [],
  selectedId: null,
  tool: "pen",
  strokeColor: "#1e293b",
  fillColor: "transparent",
  strokeWidth: 3,
  eraserSize: 12,
  opacity: 1,
  camera: { x: 0, y: 0, zoom: 1 },
  presence: [],
  cursors: {},
  undoStack: [],
  redoStack: [],

  setElements: (elements) => set({ elements }),

  upsertElement: (element, recordHistory = false) =>
    set((state) => {
      const idx = state.elements.findIndex((e) => e.id === element.id);
      const next =
        idx >= 0
          ? state.elements.map((e, i) => (i === idx ? element : e))
          : [...state.elements, element];

      if (recordHistory) {
        return {
          elements: next,
          undoStack: [...state.undoStack.slice(-49), { prev: state.elements, next }],
          redoStack: [],
        };
      }
      return { elements: next };
    }),

  commitSnapshot: (prevElements, nextElements) =>
    set((state) => ({
      elements: nextElements,
      undoStack: [...state.undoStack.slice(-49), { prev: prevElements, next: nextElements }],
      redoStack: [],
    })),

  deleteElement: (id, recordHistory = false) =>
    set((state) => {
      const next = state.elements.filter((e) => e.id !== id);
      const selectedId = state.selectedId === id ? null : state.selectedId;
      if (recordHistory) {
        return {
          elements: next,
          selectedId,
          undoStack: [...state.undoStack.slice(-49), { prev: state.elements, next }],
          redoStack: [],
        };
      }
      return { elements: next, selectedId };
    }),

  clearBoard: (recordHistory = false) =>
    set((state) => {
      if (recordHistory && state.elements.length > 0) {
        return {
          elements: [],
          selectedId: null,
          undoStack: [...state.undoStack.slice(-49), { prev: state.elements, next: [] }],
          redoStack: [],
        };
      }
      return { elements: [], selectedId: null };
    }),

  setSelectedId: (selectedId) => set({ selectedId }),
  setTool: (tool) => set({ tool }),
  setStrokeColor: (strokeColor) => set({ strokeColor }),
  setFillColor: (fillColor) => set({ fillColor }),
  setStrokeWidth: (strokeWidth) => set({ strokeWidth }),
  setEraserSize: (eraserSize) => set({ eraserSize }),
  setOpacity: (opacity) => set({ opacity }),

  setCamera: (camera) =>
    set((state) => ({
      camera: typeof camera === "function" ? camera(state.camera) : camera,
    })),

  setPresence: (presence) => set({ presence }),

  updateCursor: (cursor) =>
    set((state) => ({
      cursors: {
        ...state.cursors,
        [cursor.client_id]: { ...cursor, lastSeen: Date.now() },
      },
    })),

  undo: () => {
    const state = get();
    const entry = state.undoStack[state.undoStack.length - 1];
    if (!entry) return null;

    const delta = diffElements(state.elements, entry.prev);
    set({
      elements: entry.prev,
      selectedId: null,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, { prev: entry.prev, next: state.elements }],
    });
    return delta;
  },

  redo: () => {
    const state = get();
    const entry = state.redoStack[state.redoStack.length - 1];
    if (!entry) return null;

    const delta = diffElements(state.elements, entry.next);
    set({
      elements: entry.next,
      selectedId: null,
      redoStack: state.redoStack.slice(0, -1),
      undoStack: [...state.undoStack, { prev: state.elements, next: entry.next }],
    });
    return delta;
  },

  reset: () =>
    set({
      elements: [],
      selectedId: null,
      camera: { x: 0, y: 0, zoom: 1 },
      presence: [],
      cursors: {},
      undoStack: [],
      redoStack: [],
    }),
}));
