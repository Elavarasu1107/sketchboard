import { useEffect, useState } from "react";
import { Check, Copy, Crown, Link2, Loader2, Trash2, UserPlus, X } from "lucide-react";
import { api } from "../api/client";
import { ConfirmModal } from "./ConfirmModal";
import type { BoardDetail, Collaborator } from "../types";

interface ShareModalProps {
  board: BoardDetail;
  onClose: () => void;
  onUpdated: (updated: Partial<BoardDetail>) => void;
}

export function ShareModal({ board, onClose, onUpdated }: ShareModalProps) {
  const [inviteInput, setInviteInput] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<
    Array<{ user_id: string; display_name: string; email: string }>
  >([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removingCollab, setRemovingCollab] = useState<Collaborator | null>(null);
  const [transferTarget, setTransferTarget] = useState<Collaborator | null>(null);

  useEffect(() => {
    const q = inviteInput.trim();
    if (board.role !== "owner" || q.length < 2 || selectedUserId) {
      setSuggestions([]);
      setSearchingUsers(false);
      return;
    }

    let cancelled = false;
    setSearchingUsers(true);
    const timer = window.setTimeout(async () => {
      try {
        const users = await api.searchUsers(q);
        if (cancelled) return;
        const existingIds = new Set(board.collaborators.map((c) => c.user_id));
        setSuggestions(users.filter((u) => !existingIds.has(u.user_id)));
        setShowSuggestions(true);
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setSearchingUsers(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [inviteInput, selectedUserId, board.role, board.collaborators]);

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
    const targetId = (selectedUserId || inviteInput).trim();
    if (!targetId) return;
    setBusy(true);
    setError(null);
    try {
      const collab = await api.addCollaborator(board.id, targetId, inviteRole);
      const nextCollabs: Collaborator[] = [
        ...board.collaborators.filter((c) => c.user_id !== collab.user_id),
        collab,
      ];
      onUpdated({ collaborators: nextCollabs });
      setInviteInput("");
      setSelectedUserId(null);
      setSuggestions([]);
      setShowSuggestions(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add collaborator");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveConfirm = async () => {
    if (!removingCollab) return;
    setError(null);
    setBusy(true);
    try {
      await api.removeCollaborator(board.id, removingCollab.user_id);
      onUpdated({
        collaborators: board.collaborators.filter((c) => c.user_id !== removingCollab.user_id),
      });
      setRemovingCollab(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove collaborator");
    } finally {
      setBusy(false);
    }
  };

  const handleTransferConfirm = async () => {
    if (!transferTarget) return;
    setError(null);
    setBusy(true);
    try {
      const updated = await api.transferOwnership(board.id, transferTarget.user_id);
      onUpdated({
        owner_id: updated.owner_id,
        owner_username: updated.owner_username,
        role: updated.role,
        collaborators: updated.collaborators,
      });
      setTransferTarget(null);
    } catch (err) {
      setTransferTarget(null);
      setError(err instanceof Error ? err.message : "Failed to transfer ownership");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">Share "{board.name}"</h2>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          {board.role === "owner" && (
            <form onSubmit={handleInvite} noValidate className="space-y-2">
              <label className="block text-xs font-medium text-slate-600">
                Invite collaborator by name, email, or IAM User ID
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={inviteInput}
                    onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                    onChange={(e) => {
                      setInviteInput(e.target.value);
                      setSelectedUserId(null);
                      setShowSuggestions(true);
                    }}
                    placeholder="Search name or email..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 pr-8 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                  {searchingUsers && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                  )}
                  {showSuggestions && inviteInput.trim().length >= 2 && !selectedUserId && (
                    <div className="absolute left-0 right-0 mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg z-20 divide-y divide-slate-100">
                      {suggestions.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-slate-400">
                          {searchingUsers ? "Searching..." : "No matching users found"}
                        </div>
                      ) : (
                        suggestions.map((u) => (
                          <button
                            key={u.user_id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setInviteInput(`${u.display_name} (${u.email})`);
                              setSelectedUserId(u.user_id);
                              setShowSuggestions(false);
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-indigo-50/70 transition flex items-center justify-between gap-2"
                          >
                            <span className="text-xs font-medium text-slate-800 truncate">
                              {u.display_name}
                            </span>
                            <span className="text-[11px] text-slate-400 truncate">
                              {u.email}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as "editor" | "viewer")}
                  aria-label="Collaborator role"
                  className="rounded-lg border border-slate-200 px-2.5 py-2 text-sm bg-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  aria-label="Invite collaborator"
                  title="Invite collaborator"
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
                      <>
                        <button
                          onClick={() => setTransferTarget(c)}
                          aria-label={`Transfer ownership to ${c.username}`}
                          className="text-slate-400 hover:text-amber-600 p-1"
                          title="Transfer ownership"
                        >
                          <Crown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => setRemovingCollab(c)}
                          aria-label={`Remove ${c.username}`}
                          className="text-slate-400 hover:text-red-600 p-1"
                          title="Remove collaborator"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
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
                  aria-label="Shareable link access"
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

      {removingCollab && (
        <ConfirmModal
          title="Remove Collaborator"
          message={`Remove ${removingCollab.username} from "${board.name}"?`}
          confirmLabel="Remove"
          variant="danger"
          busy={busy}
          onConfirm={handleRemoveConfirm}
          onCancel={() => setRemovingCollab(null)}
        />
      )}

      {transferTarget && (
        <ConfirmModal
          title="Transfer Ownership"
          message={`Transfer ownership of "${board.name}" to ${transferTarget.username}? You will become an editor.`}
          confirmLabel="Transfer"
          variant="primary"
          busy={busy}
          onConfirm={handleTransferConfirm}
          onCancel={() => setTransferTarget(null)}
        />
      )}
    </div>
  );
}
