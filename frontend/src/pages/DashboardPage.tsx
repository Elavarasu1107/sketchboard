import { useEffect, useState } from "react";
import { LogOut, PenTool, Plus, Trash2, Users } from "lucide-react";
import { api } from "../api/client";
import type { Board, User } from "../types";

interface DashboardPageProps {
  user: User;
  onOpenBoard: (boardId: string) => void;
  onLogout: () => void;
}

export function DashboardPage({ user, onOpenBoard, onLogout }: DashboardPageProps) {
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);

  const loadBoards = async () => {
    try {
      const list = await api.listBoards();
      setBoards(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBoards();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const created = await api.createBoard(newName.trim() || "Untitled Board");
      setNewName("");
      onOpenBoard(created.id);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (e: React.MouseEvent, boardId: string) => {
    e.stopPropagation();
    await api.deleteBoard(boardId);
    setBoards((prev) => prev.filter((b) => b.id !== boardId));
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white">
              <PenTool className="h-4 w-4" />
            </div>
            <span className="font-bold text-slate-900 text-lg">Whiteboard</span>
          </div>

          <div className="flex items-center gap-4">
            <span className="text-sm text-slate-600">
              Signed in as <strong className="text-slate-900">{user.username}</strong>
            </span>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Your Boards</h1>
            <p className="text-sm text-slate-500">Create a new canvas or jump back into a shared board.</p>
          </div>

          <form onSubmit={handleCreate} className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New board name..."
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none w-56"
            />
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 shadow-xs"
            >
              <Plus className="h-4 w-4" />
              New Board
            </button>
          </form>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-36 rounded-2xl bg-slate-200/70 animate-pulse" />
            ))}
          </div>
        ) : boards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <p className="text-slate-600 font-medium mb-1">No boards yet</p>
            <p className="text-sm text-slate-400">Create your first whiteboard above to start drawing.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {boards.map((board) => (
              <div
                key={board.id}
                onClick={() => onOpenBoard(board.id)}
                className="group cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 hover:border-indigo-300 hover:shadow-md transition flex flex-col justify-between h-36"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-slate-900 group-hover:text-indigo-600 truncate">
                    {board.name}
                  </h3>
                  {board.role === "owner" && (
                    <button
                      onClick={(e) => handleDelete(e, board.id)}
                      className="opacity-0 group-hover:opacity-100 rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                      title="Delete board"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1 capitalize bg-slate-100 px-2 py-0.5 rounded-full">
                    <Users className="h-3 w-3" />
                    {board.role}
                  </span>
                  <span>By {board.owner_username}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
