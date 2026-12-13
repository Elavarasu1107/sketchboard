import { useEffect, useMemo, useState } from "react";
import { Clock, Crown, Eye, PenTool, Pencil, Plus, Search, Trash2, User as UserIcon, X } from "lucide-react";
import { api } from "../api/client";
import { AccountModal } from "../components/AccountModal";
import { ConfirmModal } from "../components/ConfirmModal";
import { PromptModal } from "../components/PromptModal";
import type { Board, User } from "../types";

interface DashboardPageProps {
  user: User;
  onOpenBoard: (boardId: string) => void;
  onLogout: () => void;
  onUserUpdated: (user: User) => void;
}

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

export function DashboardPage({ user, onOpenBoard, onLogout, onUserUpdated }: DashboardPageProps) {
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "owner" | "shared">("all");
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

  const filteredBoards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return boards.filter((b) => {
      if (roleFilter === "owner" && b.role !== "owner") return false;
      if (roleFilter === "shared" && b.role === "owner") return false;
      if (q && !b.name.toLowerCase().includes(q) && !b.owner_username.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [boards, searchQuery, roleFilter]);

  const handleCreateBoard = async (name: string) => {
    setModalBusy(true);
    setModalError(null);
    try {
      const created = await api.createBoard(name.trim() || "Untitled Board");
      setShowCreateModal(false);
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
      setBoards((prev) => prev.map((b) => (b.id === updated.id ? { ...b, name: updated.name } : b)));
      setRenamingBoard(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to rename board");
    } finally {
      setModalBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBoard) return;
    setModalBusy(true);
    try {
      await api.deleteBoard(deletingBoard.id);
      setBoards((prev) => prev.filter((b) => b.id !== deletingBoard.id));
      setDeletingBoard(null);
    } finally {
      setModalBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-5 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white">
              <PenTool className="h-4 w-4" />
            </div>
            <span className="font-bold text-slate-900 text-base">Sketchboard</span>
          </div>

          <button
            type="button"
            onClick={() => setShowAccountModal(true)}
            aria-label="User account menu"
            title="Account & Sign Out"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 transition"
          >
            <span className="h-5 w-5 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <UserIcon className="h-3 w-3" />
            </span>
            <span className="font-medium text-slate-900">{user.username}</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 py-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Your Boards</h1>
            <p className="text-xs text-slate-500">Create a new canvas or jump back into a shared board.</p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            {boards.length > 0 && (
              <div className="relative w-full sm:w-56">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search boards or owners..."
                  className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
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
              onClick={() => {
                setModalError(null);
                setShowCreateModal(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              New Board
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 flex items-center justify-between">
            <span>{error}</span>
            <button onClick={loadBoards} className="text-xs font-semibold underline hover:no-underline">
              Retry
            </button>
          </div>
        )}

        {!loading && boards.length > 0 && (
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
            {(["all", "owner", "shared"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setRoleFilter(tab)}
                className={`rounded-lg px-3 py-1 text-xs font-medium capitalize transition ${
                  roleFilter === tab
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab === "all" ? "All Boards" : tab === "owner" ? "Owned" : "Shared with me"}
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-20 rounded-xl bg-slate-200/70 animate-pulse" />
            ))}
          </div>
        ) : boards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="text-sm text-slate-600 font-medium mb-1">No boards yet</p>
            <p className="text-xs text-slate-400">Create your first whiteboard above to start drawing.</p>
          </div>
        ) : filteredBoards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="text-sm text-slate-600 font-medium mb-1">No matching boards</p>
            <p className="text-xs text-slate-400">Try clearing your search or switching filters.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredBoards.map((board) => (
              <div
                key={board.id}
                onClick={() => onOpenBoard(board.id)}
                className="group cursor-pointer rounded-xl border border-slate-200 bg-white px-3.5 py-3 hover:border-indigo-300 hover:shadow-sm transition flex flex-col justify-between gap-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 truncate">
                    {board.name}
                  </h3>
                  {board.role === "owner" && (
                    <div className="flex items-center gap-0.5 shrink-0 sm:opacity-0 sm:group-hover:opacity-100 transition">
                      <button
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
                        onClick={(e) => {
                          e.stopPropagation();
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
                  <span className="inline-flex items-center gap-1 text-slate-400" title={`By ${board.owner_username}`}>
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
          confirmLabel="Create"
          busy={modalBusy}
          error={modalError}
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
          confirmLabel="Rename"
          busy={modalBusy}
          error={modalError}
          onSubmit={handleConfirmRename}
          onCancel={() => setRenamingBoard(null)}
        />
      )}

      {deletingBoard && (
        <ConfirmModal
          title="Delete Board"
          message={`Are you sure you want to delete "${deletingBoard.name}"? All drawings on this board will be permanently removed.`}
          confirmLabel="Delete"
          variant="danger"
          busy={modalBusy}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeletingBoard(null)}
        />
      )}

      {showAccountModal && (
        <AccountModal
          user={user}
          onClose={() => setShowAccountModal(false)}
          onUserUpdated={onUserUpdated}
          onAccountDeleted={onLogout}
          onLogout={onLogout}
        />
      )}
    </div>
  );
}
