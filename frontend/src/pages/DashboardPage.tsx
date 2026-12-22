import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  Clock,
  Crown,
  Eye,
  PenTool,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api/client";
import { AccountModal } from "../components/AccountModal";
import { ConfirmModal } from "../components/ConfirmModal";
import { PromptModal } from "../components/PromptModal";
import { useToast } from "../components/ui/Toast";
import type { Board, User } from "../types";
import { getInitials, validateBoardName } from "../utils/validation";

interface DashboardPageProps {
  user: User;
  onOpenBoard: (boardId: string) => void;
  onLogout: () => void;
}

type SortOption = "updated" | "name_asc" | "name_desc";

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function DashboardPage({ user, onOpenBoard, onLogout }: DashboardPageProps) {
  const { showToast } = useToast();
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "owner" | "shared">("all");
  const [sortBy, setSortBy] = useState<SortOption>("updated");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [renamingBoard, setRenamingBoard] = useState<Board | null>(null);
  const [deletingBoard, setDeletingBoard] = useState<Board | null>(null);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadBoards = async () => {
    setError(null);
    try {
      const list = await api.listBoards();
      setBoards(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load boards");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBoards();
  }, []);

  const counts = useMemo(() => {
    let owned = 0;
    let shared = 0;
    for (const b of boards) {
      if (b.role === "owner") owned++;
      else shared++;
    }
    return { all: boards.length, owner: owned, shared };
  }, [boards]);

  const filteredBoards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = boards.filter((b) => {
      if (roleFilter === "owner" && b.role !== "owner") return false;
      if (roleFilter === "shared" && b.role === "owner") return false;
      if (q && !b.name.toLowerCase().includes(q) && !b.owner_username.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "name_asc") return a.name.localeCompare(b.name);
      if (sortBy === "name_desc") return b.name.localeCompare(a.name);
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
  }, [boards, searchQuery, roleFilter, sortBy]);

  const handleCreateBoard = async (name: string) => {
    setModalBusy(true);
    setModalError(null);
    try {
      const created = await api.createBoard(name);
      setShowCreateModal(false);
      showToast(`Created "${created.name}"`, "success");
      onOpenBoard(created.id);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to create board");
    } finally {
      setModalBusy(false);
    }
  };

  const handleConfirmRename = async (name: string) => {
    if (!renamingBoard) return;
    setModalBusy(true);
    setModalError(null);
    try {
      const updated = await api.updateBoard(renamingBoard.id, { name });
      setBoards((prev) =>
        prev.map((b) =>
          b.id === updated.id ? { ...b, name: updated.name, updated_at: updated.updated_at } : b
        )
      );
      setRenamingBoard(null);
      showToast(`Renamed to "${updated.name}"`, "success");
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to rename board");
    } finally {
      setModalBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBoard) return;
    setModalBusy(true);
    setModalError(null);
    try {
      await api.deleteBoard(deletingBoard.id);
      const removedName = deletingBoard.name;
      setBoards((prev) => prev.filter((b) => b.id !== deletingBoard.id));
      setDeletingBoard(null);
      showToast(`Deleted "${removedName}"`, "info");
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to delete board");
    } finally {
      setModalBusy(false);
    }
  };

  const openCreateModal = () => {
    setModalError(null);
    setShowCreateModal(true);
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-5 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white shadow-xs">
              <PenTool className="h-4 w-4" />
            </div>
            <span className="font-bold text-slate-900 text-base tracking-tight">Sketchboard</span>
          </div>

          <button
            type="button"
            onClick={() => setShowAccountModal(true)}
            aria-label="User account menu"
            title="Account & Sign Out"
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white pl-1.5 pr-3 py-1 text-xs text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition"
          >
            <span className="h-6 w-6 rounded-full bg-indigo-600 text-white text-[10px] font-semibold flex items-center justify-center">
              {getInitials(user.username || user.email)}
            </span>
            <span className="font-medium text-slate-900 max-w-[140px] truncate">
              {user.username}
            </span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 py-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Your Boards</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Create a new canvas or jump back into a shared board.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            {boards.length > 0 && (
              <div className="relative w-full sm:w-60">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search boards or owners..."
                  aria-label="Search boards or owners"
                  className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 py-1.5 text-xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none transition"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs transition"
            >
              <Plus className="h-3.5 w-3.5" />
              New Board
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 flex items-center justify-between gap-3"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={loadBoards}
              className="text-xs font-semibold underline hover:no-underline shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {!loading && boards.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-slate-200/70 p-1" role="tablist">
              {(["all", "owner", "shared"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={roleFilter === tab}
                  onClick={() => setRoleFilter(tab)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
                    roleFilter === tab
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span>
                    {tab === "all" ? "All Boards" : tab === "owner" ? "Owned" : "Shared with me"}
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0 text-[10px] tabular-nums ${
                      roleFilter === tab
                        ? "bg-indigo-50 text-indigo-600"
                        : "bg-slate-300/60 text-slate-600"
                    }`}
                  >
                    {counts[tab]}
                  </span>
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sort boards"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="updated">Last updated</option>
                <option value="name_asc">Name (A–Z)</option>
                <option value="name_desc">Name (Z–A)</option>
              </select>
            </div>
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-xl bg-slate-200/70 animate-pulse" />
            ))}
          </div>
        ) : boards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
            <div className="mx-auto h-10 w-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <PenTool className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-slate-800 font-semibold">No boards yet</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Create your first infinite whiteboard to start sketching and collaborating.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs transition"
            >
              <Plus className="h-3.5 w-3.5" />
              Create your first board
            </button>
          </div>
        ) : filteredBoards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
            <div>
              <p className="text-sm text-slate-700 font-semibold">No matching boards</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Try adjusting your search query or switching role filters.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setRoleFilter("all");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredBoards.map((board) => (
              <div
                key={board.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpenBoard(board.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpenBoard(board.id);
                  }
                }}
                className="group cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-3.5 hover:border-indigo-300 hover:shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 transition flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 truncate transition">
                      {board.name}
                    </h3>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {board.role === "owner" ? "Owned by you" : `By ${board.owner_username}`}
                    </p>
                  </div>
                  {board.role === "owner" && (
                    <div className="flex items-center gap-0.5 shrink-0 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setModalError(null);
                          setRenamingBoard(board);
                        }}
                        aria-label={`Rename ${board.name}`}
                        className="rounded-md p-1 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 transition"
                        title="Rename board"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setModalError(null);
                          setDeletingBoard(board);
                        }}
                        aria-label={`Delete ${board.name}`}
                        className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                        title="Delete board"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1 capitalize bg-slate-100 px-2 py-0.5 rounded-full">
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
                    className="inline-flex items-center gap-1 text-slate-400"
                    title={new Date(board.updated_at).toLocaleString()}
                  >
                    <Clock className="h-2.5 w-2.5" />
                    {formatRelativeTime(board.updated_at)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {showCreateModal && (
        <PromptModal
          title="New Board"
          label="Board name"
          icon="plus"
          initialValue="Untitled Board"
          placeholder="Enter board name..."
          helperText="You can rename or share this board anytime."
          confirmLabel="Create Board"
          busy={modalBusy}
          error={modalError}
          validate={(val) => validateBoardName(val)}
          onSubmit={handleCreateBoard}
          onCancel={() => setShowCreateModal(false)}
        />
      )}

      {renamingBoard && (
        <PromptModal
          title="Rename Board"
          label="Board name"
          initialValue={renamingBoard.name}
          placeholder="Enter board name..."
          confirmLabel="Save Name"
          busy={modalBusy}
          error={modalError}
          validate={(val) => {
            if (val.trim() === renamingBoard.name.trim()) return null;
            return validateBoardName(val);
          }}
          onSubmit={handleConfirmRename}
          onCancel={() => setRenamingBoard(null)}
        />
      )}

      {deletingBoard && (
        <ConfirmModal
          title="Delete Board"
          message={`Are you sure you want to delete "${deletingBoard.name}"? All drawings and collaborator access on this board will be permanently removed.`}
          confirmLabel="Delete Board"
          variant="danger"
          busy={modalBusy}
          error={modalError}
          onConfirm={handleConfirmDelete}
          onCancel={() => {
            setModalError(null);
            setDeletingBoard(null);
          }}
        />
      )}

      {showAccountModal && (
        <AccountModal
          user={user}
          onClose={() => setShowAccountModal(false)}
          onLogout={onLogout}
        />
      )}
    </div>
  );
}
