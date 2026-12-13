import { useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound, LogOut, ShieldAlert, User as UserIcon, X } from "lucide-react";
import { api } from "../api/client";
import { ConfirmModal } from "./ConfirmModal";
import type { User } from "../types";

interface AccountModalProps {
  user: User;
  onClose: () => void;
  onUserUpdated: (user: User) => void;
  onAccountDeleted: () => void;
  onLogout: () => void;
}

export function AccountModal({
  user,
  onClose,
  onUserUpdated,
  onAccountDeleted,
  onLogout,
}: AccountModalProps) {
  const [tab, setTab] = useState<"profile" | "security" | "danger">("profile");
  const [username, setUsername] = useState(user.username);
  const [email, setEmail] = useState(user.email);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);

  const [deletePassword, setDeletePassword] = useState("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !showDeleteConfirm) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, showDeleteConfirm, onClose]);

  const switchTab = (next: "profile" | "security" | "danger") => {
    setTab(next);
    setError(null);
    setSuccess(null);
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await api.updateMe({
        username: username.trim(),
        email: email.trim(),
      });
      onUserUpdated(updated);
      setSuccess("Profile updated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setSuccess("Password updated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change password");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteConfirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteMe(deletePassword);
      setShowDeleteConfirm(false);
      onAccountDeleted();
    } catch (err) {
      setShowDeleteConfirm(false);
      setError(err instanceof Error ? err.message : "Failed to delete account");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        className="w-full max-w-md rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Account Settings</h2>
            <p className="text-xs text-slate-400">
              Member since {new Date(user.created_at).toLocaleDateString()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-slate-100 px-5 pt-2 gap-2">
          <button
            type="button"
            onClick={() => switchTab("profile")}
            className={`inline-flex items-center gap-1.5 pb-2.5 px-2 text-xs font-medium border-b-2 transition ${
              tab === "profile"
                ? "border-indigo-600 text-indigo-600"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <UserIcon className="h-3.5 w-3.5" />
            Profile
          </button>
          <button
            type="button"
            onClick={() => switchTab("security")}
            className={`inline-flex items-center gap-1.5 pb-2.5 px-2 text-xs font-medium border-b-2 transition ${
              tab === "security"
                ? "border-indigo-600 text-indigo-600"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Password
          </button>
          <button
            type="button"
            onClick={() => switchTab("danger")}
            className={`inline-flex items-center gap-1.5 pb-2.5 px-2 text-xs font-medium border-b-2 transition ${
              tab === "danger"
                ? "border-red-600 text-red-600"
                : "border-transparent text-slate-500 hover:text-red-600"
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Delete Account
          </button>
        </div>

        <div className="p-4 space-y-3.5">
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          {success && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700">
              {success}
            </div>
          )}

          {tab === "profile" && (
            <form onSubmit={handleProfileSave} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Username</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={50}
                  pattern="^[a-zA-Z0-9_.-]+$"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busy ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          )}

          {tab === "security" && (
            <form onSubmit={handlePasswordSave} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Current Password
                </label>
                <div className="relative">
                  <input
                    type={showPasswords ? "text" : "password"}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 pr-10 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords((v) => !v)}
                    aria-label={showPasswords ? "Hide passwords" : "Show passwords"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-600"
                  >
                    {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">New Password</label>
                <input
                  type={showPasswords ? "text" : "password"}
                  required
                  minLength={6}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busy ? "Updating..." : "Update Password"}
                </button>
              </div>
            </form>
          )}

          {tab === "danger" && (
            <div className="space-y-3.5">
              <p className="text-xs text-slate-600 leading-relaxed">
                Deleting your account permanently removes your profile and all boards you own. Enter
                your password to continue.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Enter your password..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-red-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={busy || !deletePassword}
                  onClick={() => setShowDeleteConfirm(true)}
                  className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  Delete Account
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-3 bg-slate-50 border-t border-slate-100">
          <span className="text-xs text-slate-400 truncate max-w-[200px]">{user.email}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {showDeleteConfirm && (
        <ConfirmModal
          title="Delete Account"
          message={`Permanently delete "${user.username}" and all owned boards? This cannot be undone.`}
          confirmLabel="Delete Account"
          variant="danger"
          busy={busy}
          onConfirm={handleDeleteConfirm}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
    </div>
  );
}
