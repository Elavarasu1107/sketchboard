import { useEffect, useId, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Crown,
  Link2,
  Loader2,
  Share2,
  Trash2,
  UserPlus,
} from "lucide-react";
import { api } from "../api/client";
import type { BoardDetail, Collaborator } from "../types";
import { copyToClipboard, getInitials } from "../utils/validation";
import { ConfirmModal } from "./ConfirmModal";
import { Modal } from "./ui/Modal";
import { useToast } from "./ui/Toast";

interface ShareModalProps {
  board: BoardDetail;
  onClose: () => void;
  onUpdated: (updated: Partial<BoardDetail>) => void;
}

export function ShareModal({ board, onClose, onUpdated }: ShareModalProps) {
  const { showToast } = useToast();
  const inviteInputId = useId();
  const [inviteInput, setInviteInput] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<
    Array<{ user_id: string; display_name: string; email: string }>
  >([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [updatingAccess, setUpdatingAccess] = useState(false);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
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
        existingIds.add(board.owner_id);
        setSuggestions(users.filter((u) => !existingIds.has(u.user_id)));
        setActiveSuggestionIdx(-1);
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
  }, [inviteInput, selectedUserId, board.role, board.collaborators, board.owner_id]);

  const shareUrl = `${window.location.origin}/?board=${board.id}&share=${board.share_token}`;

  const handleCopy = async () => {
    const ok = await copyToClipboard(shareUrl);
    if (ok) {
      setCopied(true);
      showToast("Share link copied", "success");
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      showToast("Could not copy link — please copy it manually", "error");
    }
  };

  const handlePublicAccessChange = async (public_access: "none" | "viewer" | "editor") => {
    setError(null);
    setUpdatingAccess(true);
    try {
      const updated = await api.updateBoard(board.id, { public_access });
      onUpdated({ public_access: updated.public_access });
      const label =
        public_access === "none"
          ? "Link sharing turned off"
          : public_access === "viewer"
            ? "Anyone with link can now view"
            : "Anyone with link can now edit";
      showToast(label, "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update link access");
    } finally {
      setUpdatingAccess(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = (selectedUserId || inviteInput).trim();
    if (!targetId) {
      setInviteError("Select a user from search or enter an IAM User ID.");
      return;
    }
    if (targetId === board.owner_id) {
      setInviteError("This user is already the board owner.");
      return;
    }
    setBusy(true);
    setError(null);
    setInviteError(null);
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
      showToast(`Invited ${collab.username} as ${collab.role}`, "success");
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : "Failed to add collaborator");
    } finally {
      setBusy(false);
    }
  };

  const handleChangeRole = async (collab: Collaborator, nextRole: "editor" | "viewer") => {
    if (collab.role === nextRole) return;
    setError(null);
    setUpdatingRoleId(collab.user_id);
    try {
      const updated = await api.addCollaborator(board.id, collab.user_id, nextRole);
      onUpdated({
        collaborators: board.collaborators.map((c) =>
          c.user_id === collab.user_id ? updated : c
        ),
      });
      showToast(`Updated ${collab.username} to ${nextRole}`, "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update role");
    } finally {
      setUpdatingRoleId(null);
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
      showToast(`Removed ${removingCollab.username}`, "info");
      setRemovingCollab(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove collaborator");
      setRemovingCollab(null);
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
      showToast(`Transferred ownership to ${transferTarget.username}`, "success");
      setTransferTarget(null);
    } catch (err) {
      setTransferTarget(null);
      setError(err instanceof Error ? err.message : "Failed to transfer ownership");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal
        title={`Share "${board.name}"`}
        subtitle={
          board.collaborators.length > 0
            ? `${board.collaborators.length + 1} people have access`
            : "Only you have access right now"
        }
        size="md"
        busy={busy}
        onClose={onClose}
        icon={
          <div className="h-8 w-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Share2 className="h-4 w-4" />
          </div>
        }
      >
        <div className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {board.role === "owner" && (
            <form onSubmit={handleInvite} noValidate className="space-y-1.5">
              <label htmlFor={inviteInputId} className="block text-xs font-medium text-slate-700">
                Invite collaborator
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <input
                    id={inviteInputId}
                    type="text"
                    value={inviteInput}
                    onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                    onChange={(e) => {
                      setInviteInput(e.target.value);
                      setSelectedUserId(null);
                      setInviteError(null);
                      setActiveSuggestionIdx(-1);
                      setShowSuggestions(true);
                    }}
                    onKeyDown={(e) => {
                      if (!showSuggestions || suggestions.length === 0 || selectedUserId) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setActiveSuggestionIdx((i) => (i + 1) % suggestions.length);
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setActiveSuggestionIdx((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
                      } else if (e.key === "Enter" && activeSuggestionIdx >= 0) {
                        e.preventDefault();
                        const chosen = suggestions[activeSuggestionIdx];
                        if (chosen) {
                          setInviteInput(`${chosen.display_name} (${chosen.email})`);
                          setSelectedUserId(chosen.user_id);
                          setInviteError(null);
                          setShowSuggestions(false);
                          setActiveSuggestionIdx(-1);
                        }
                      } else if (e.key === "Escape") {
                        setShowSuggestions(false);
                      }
                    }}
                    placeholder="Search name, email, or ID..."
                    aria-invalid={Boolean(inviteError)}
                    className={`w-full rounded-lg border px-3 py-2 pr-8 text-xs focus:outline-none focus:ring-2 transition ${
                      inviteError
                        ? "border-red-300 bg-red-50/30 focus:border-red-500 focus:ring-red-100"
                        : "border-slate-200 focus:border-indigo-500 focus:ring-indigo-100"
                    }`}
                  />
                  {searchingUsers && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                  )}
                  {showSuggestions && inviteInput.trim().length >= 2 && !selectedUserId && (
                    <div className="absolute left-0 right-0 mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg z-20 divide-y divide-slate-100">
                      {suggestions.length === 0 ? (
                        <div className="px-3 py-2.5 text-xs text-slate-400 text-center">
                          {searchingUsers ? "Searching directory..." : "No matching users found"}
                        </div>
                      ) : (
                        suggestions.map((u, idx) => (
                          <button
                            key={u.user_id}
                            type="button"
                            onMouseEnter={() => setActiveSuggestionIdx(idx)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setInviteInput(`${u.display_name} (${u.email})`);
                              setSelectedUserId(u.user_id);
                              setInviteError(null);
                              setShowSuggestions(false);
                              setActiveSuggestionIdx(-1);
                            }}
                            className={`w-full text-left px-3 py-2 transition flex items-center gap-2.5 ${
                              idx === activeSuggestionIdx ? "bg-indigo-50" : "hover:bg-indigo-50/70"
                            }`}
                          >
                            <span className="h-6 w-6 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-semibold flex items-center justify-center shrink-0">
                              {getInitials(u.display_name || u.email)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-slate-800 truncate">
                                {u.display_name}
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">{u.email}</div>
                            </div>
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
                  className="rounded-lg border border-slate-200 px-2 py-2 text-xs bg-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  aria-label="Invite collaborator"
                  title="Invite collaborator"
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition shrink-0"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
                </button>
              </div>
              {inviteError && (
                <p role="alert" className="inline-flex items-center gap-1 text-[11px] text-red-600">
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  {inviteError}
                </p>
              )}
            </form>
          )}

          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-700">People with access</div>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200/80">
              <div className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs bg-slate-50/40">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="h-7 w-7 rounded-full bg-indigo-600 text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
                    {getInitials(board.owner_username)}
                  </span>
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 truncate">{board.owner_username}</div>
                    <div className="text-[11px] text-slate-400">Board creator</div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full shrink-0">
                  <Crown className="h-2.5 w-2.5 text-amber-500" />
                  Owner
                </span>
              </div>

              {board.collaborators.map((c) => (
                <div key={c.user_id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="h-7 w-7 rounded-full bg-slate-200 text-slate-700 text-[10px] font-semibold flex items-center justify-center shrink-0">
                      {getInitials(c.username || c.email)}
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 truncate">{c.username}</div>
                      <div className="text-[11px] text-slate-400 truncate">{c.email}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {board.role === "owner" ? (
                      <>
                        <select
                          value={c.role}
                          disabled={updatingRoleId === c.user_id || busy}
                          onChange={(e) => handleChangeRole(c, e.target.value as "editor" | "viewer")}
                          aria-label={`Role for ${c.username}`}
                          className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[11px] text-slate-700 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                        >
                          <option value="editor">Editor</option>
                          <option value="viewer">Viewer</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setTransferTarget(c)}
                          aria-label={`Transfer ownership to ${c.username}`}
                          className="rounded-md p-1 text-slate-400 hover:bg-amber-50 hover:text-amber-600 transition"
                          title="Transfer ownership"
                        >
                          <Crown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRemovingCollab(c)}
                          aria-label={`Remove ${c.username}`}
                          className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                          title="Remove collaborator"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <span className="text-[11px] capitalize text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
                        {c.role}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <Link2 className="h-4 w-4 text-slate-400 shrink-0" />
                <span>Shareable link access</span>
              </div>
              {board.role === "owner" ? (
                <div className="flex items-center gap-1.5">
                  {updatingAccess && <Loader2 className="h-3 w-3 animate-spin text-indigo-500" />}
                  <select
                    value={board.public_access}
                    disabled={updatingAccess}
                    onChange={(e) =>
                      handlePublicAccessChange(e.target.value as "none" | "viewer" | "editor")
                    }
                    aria-label="Shareable link access"
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs bg-white focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                  >
                    <option value="none">Restricted (Off)</option>
                    <option value="viewer">Anyone with link can view</option>
                    <option value="editor">Anyone with link can edit</option>
                  </select>
                </div>
              ) : (
                <span className="text-xs text-slate-500 capitalize">
                  {board.public_access === "none" ? "Restricted" : `Link: ${board.public_access}`}
                </span>
              )}
            </div>

            {board.public_access !== "none" && (
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.target.select()}
                  aria-label="Shareable board URL"
                  className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition shrink-0"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            )}
          </div>
        </div>
      </Modal>

      {removingCollab && (
        <ConfirmModal
          title="Remove Collaborator"
          message={`Remove ${removingCollab.username} from "${board.name}"? They will lose access immediately.`}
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
          message={`Transfer ownership of "${board.name}" to ${transferTarget.username}? You will remain on this board as an editor.`}
          confirmLabel="Transfer Ownership"
          variant="warning"
          busy={busy}
          onConfirm={handleTransferConfirm}
          onCancel={() => setTransferTarget(null)}
        />
      )}
    </>
  );
}
