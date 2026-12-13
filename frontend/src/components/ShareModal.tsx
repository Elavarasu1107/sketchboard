import { useState } from "react";
import { Check, Copy, Link2, Trash2, UserPlus, X } from "lucide-react";
import { api } from "../api/client";
import type { BoardDetail, Collaborator } from "../types";

interface ShareModalProps {
  board: BoardDetail;
  onClose: () => void;
  onUpdated: (updated: Partial<BoardDetail>) => void;
}

export function ShareModal({ board, onClose, onUpdated }: ShareModalProps) {
  const [inviteInput, setInviteInput] = useState("");
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const shareUrl = `${window.location.origin}/?board=${board.id}&share=${board.share_token}`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePublicAccessChange = async (public_access: "none" | "viewer" | "editor") => {
    setError(null);
    try {
      const updated = await api.updateBoard(board.id, { public_access });
      onUpdated({ public_access: updated.public_access });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update link access");
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteInput.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const collab = await api.addCollaborator(board.id, inviteInput.trim(), inviteRole);
      const nextCollabs: Collaborator[] = [
        ...board.collaborators.filter((c) => c.user_id !== collab.user_id),
        collab,
      ];
      onUpdated({ collaborators: nextCollabs });
      setInviteInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add collaborator");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (userId: string) => {
    setError(null);
    try {
      await api.removeCollaborator(board.id, userId);
      onUpdated({
        collaborators: board.collaborators.filter((c) => c.user_id !== userId),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove collaborator");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">Share "{board.name}"</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          {board.role === "owner" && (
            <form onSubmit={handleInvite} className="space-y-2">
              <label className="block text-xs font-medium text-slate-600">
                Invite collaborator by username or email
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="username or email"
                  className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as "editor" | "viewer")}
                  className="rounded-lg border border-slate-200 px-2.5 py-2 text-sm bg-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-600">People with access</div>
            <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-100">
              <div className="flex items-center justify-between px-3 py-2 text-sm">
                <div>
                  <span className="font-medium text-slate-800">{board.owner_username}</span>
                </div>
                <span className="text-xs font-medium text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                  Owner
                </span>
              </div>
              {board.collaborators.map((c) => (
                <div key={c.user_id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <div>
                    <div className="font-medium text-slate-800">{c.username}</div>
                    <div className="text-xs text-slate-400">{c.email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs capitalize text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
                      {c.role}
                    </span>
                    {board.role === "owner" && (
                      <button
                        onClick={() => handleRemove(c.user_id)}
                        className="text-slate-400 hover:text-red-600 p-1"
                        title="Remove collaborator"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <Link2 className="h-4 w-4 text-slate-400" />
                Shareable link access
              </div>
              {board.role === "owner" ? (
                <select
                  value={board.public_access}
                  onChange={(e) =>
                    handlePublicAccessChange(e.target.value as "none" | "viewer" | "editor")
                  }
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs bg-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="none">Restricted (Off)</option>
                  <option value="viewer">Anyone with link can view</option>
                  <option value="editor">Anyone with link can edit</option>
                </select>
              ) : (
                <span className="text-xs text-slate-500 capitalize">{board.public_access}</span>
              )}
            </div>

            {board.public_access !== "none" && (
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600"
                />
                <button
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
