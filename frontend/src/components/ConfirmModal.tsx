import { AlertTriangle, Info, Loader2 } from "lucide-react";
import { Modal } from "./ui/Modal";

interface ConfirmModalProps {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "warning" | "primary";
  hideCancel?: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger",
  hideCancel = false,
  busy = false,
  error = null,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const isDanger = variant === "danger";
  const isWarning = variant === "warning";

  const iconBg = isDanger
    ? "bg-red-50 text-red-600"
    : isWarning
      ? "bg-amber-50 text-amber-600"
      : "bg-indigo-50 text-indigo-600";

  const btnClasses = isDanger
    ? "bg-red-600 hover:bg-red-700 focus-visible:ring-red-500"
    : isWarning
      ? "bg-amber-600 hover:bg-amber-700 focus-visible:ring-amber-500"
      : "bg-indigo-600 hover:bg-indigo-700 focus-visible:ring-indigo-500";

  return (
    <Modal
      title={title}
      size="sm"
      busy={busy}
      onClose={onCancel}
      icon={
        <div className={`h-8 w-8 rounded-xl flex items-center justify-center ${iconBg}`}>
          {isDanger || isWarning ? <AlertTriangle className="h-4 w-4" /> : <Info className="h-4 w-4" />}
        </div>
      }
      footer={
        <>
          {!hideCancel && (
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition"
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 shadow-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 ${btnClasses}`}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {busy ? "Please wait..." : confirmLabel}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {error && (
          <div
            role="alert"
            className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </div>
        )}
        <p className="text-xs text-slate-600 leading-relaxed">{message}</p>
      </div>
    </Modal>
  );
}
