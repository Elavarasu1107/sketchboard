import { Check, Copy, ExternalLink, LogOut, Shield } from "lucide-react";
import { useState } from "react";
import { getIamProfileUrl } from "../api/client";
import type { User } from "../types";
import { copyToClipboard, getInitials } from "../utils/validation";
import { Modal } from "./ui/Modal";
import { useToast } from "./ui/Toast";

interface AccountModalProps {
  user: User;
  onClose: () => void;
  onLogout: () => void;
}

export function AccountModal({ user, onClose, onLogout }: AccountModalProps) {
  const { showToast } = useToast();
  const [copiedId, setCopiedId] = useState(false);

  const handleCopyId = async () => {
    const ok = await copyToClipboard(user.id);
    if (ok) {
      setCopiedId(true);
      showToast("User ID copied to clipboard", "success");
      window.setTimeout(() => setCopiedId(false), 1800);
    } else {
      showToast("Could not copy User ID", "error");
    }
  };

  return (
    <Modal
      title="Account"
      subtitle="Managed by centralized IAM"
      size="md"
      onClose={onClose}
      icon={
        <div className="h-8 w-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
          <Shield className="h-4 w-4" />
        </div>
      }
      footer={
        <div className="w-full flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400 truncate max-w-[210px]">{user.email}</span>
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-red-50 hover:border-red-200 hover:text-red-700 transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      }
    >
      <div className="space-y-3.5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-full bg-indigo-600 text-white font-semibold text-sm flex items-center justify-center shadow-xs shrink-0">
            {getInitials(user.username || user.email)}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 truncate">{user.username}</div>
            <div className="text-xs text-slate-500 truncate">{user.email}</div>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">User ID</span>
            <button
              type="button"
              onClick={handleCopyId}
              className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-700 hover:text-indigo-600 transition"
              title="Copy User ID"
            >
              <span className="truncate max-w-[210px]">{user.id}</span>
              {copiedId ? (
                <Check className="h-3 w-3 text-emerald-600 shrink-0" />
              ) : (
                <Copy className="h-3 w-3 text-slate-400 shrink-0" />
              )}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Roles</span>
            <div className="flex flex-wrap gap-1 justify-end">
              {(user.roles.length ? user.roles : ["member"]).map((r) => (
                <span
                  key={r}
                  className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700"
                >
                  {r}
                </span>
              ))}
            </div>
          </div>
          {user.is_platform_admin && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Privilege</span>
              <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                Platform Admin
              </span>
            </div>
          )}
        </div>

        <a
          href={`${getIamProfileUrl()}?return_to=${encodeURIComponent(window.location.href)}`}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Manage password &amp; sessions in IAM
        </a>
      </div>
    </Modal>
  );
}
