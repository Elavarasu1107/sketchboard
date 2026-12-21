import { ExternalLink, LogOut, Shield, X } from "lucide-react";
import { useEffect } from "react";
import { IAM_PROFILE_URL } from "../api/client";
import type { User } from "../types";

interface AccountModalProps {
  user: User;
  onClose: () => void;
  onUserUpdated: (user: User) => void;
  onAccountDeleted: () => void;
  onLogout: () => void;
}

export function AccountModal({ user, onClose, onLogout }: AccountModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">IAM Account</h2>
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

        <div className="p-4 space-y-3 text-xs">
          <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-1.5">
            <div>
              <span className="text-slate-400">Email:</span>{" "}
              <span className="font-medium text-slate-800">{user.email}</span>
            </div>
            <div>
              <span className="text-slate-400">User ID:</span>{" "}
              <span className="font-mono text-slate-700">{user.id}</span>
            </div>
            <div>
              <span className="text-slate-400">Roles:</span>{" "}
              <span className="font-mono text-slate-700">
                {user.roles.length ? user.roles.join(", ") : "member"}
              </span>
            </div>
          </div>

          <a
            href={`${IAM_PROFILE_URL}?return_to=${encodeURIComponent(window.location.origin)}`}
            target="_blank"
            rel="noreferrer"
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Manage password & sessions in IAM
          </a>
        </div>

        <div className="flex items-center justify-between px-4 py-3 bg-slate-50 border-t border-slate-100">
          <span className="text-xs text-slate-400 truncate max-w-[200px]">{user.email}</span>
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
