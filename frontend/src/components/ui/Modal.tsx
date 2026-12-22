import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";

// Track open modal IDs so Escape only dismisses the top-most modal
const openModalStack: string[] = [];

export type ModalSize = "sm" | "md" | "lg";

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
};

interface ModalProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  size?: ModalSize;
  busy?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
  asForm?: boolean;
  onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void;
}

export function Modal({
  title,
  subtitle,
  icon,
  size = "md",
  busy = false,
  closeOnBackdrop = true,
  closeOnEscape = true,
  onClose,
  footer,
  children,
  asForm = false,
  onSubmit,
}: ModalProps) {
  const titleId = useId();
  const descId = useId();
  const modalId = useId();
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  onCloseRef.current = onClose;
  busyRef.current = busy;

  useEffect(() => {
    openModalStack.push(modalId);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !closeOnEscape || busyRef.current) return;
      if (openModalStack[openModalStack.length - 1] !== modalId) return;
      e.stopPropagation();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      const idx = openModalStack.lastIndexOf(modalId);
      if (idx >= 0) openModalStack.splice(idx, 1);
    };
  }, [modalId, closeOnEscape]);

  const innerContent = (
    <>
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5 min-w-0">
          {icon && <div className="shrink-0">{icon}</div>}
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-slate-900 truncate">
              {title}
            </h2>
            {subtitle && (
              <p id={descId} className="text-[11px] text-slate-500 truncate mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label="Close dialog"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50 transition shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="px-4 py-3.5">{children}</div>

      {footer && (
        <div className="flex items-center justify-end gap-2 px-4 py-3 bg-slate-50/80 border-t border-slate-100">
          {footer}
        </div>
      )}
    </>
  );

  const panelClasses = `w-full ${SIZE_CLASSES[size]} rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden animate-modal-panel`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4 animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && closeOnBackdrop && !busy) {
          onClose();
        }
      }}
    >
      {asForm ? (
        <form
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={subtitle ? descId : undefined}
          onSubmit={onSubmit}
          noValidate
          className={panelClasses}
          onClick={(e) => e.stopPropagation()}
        >
          {innerContent}
        </form>
      ) : (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={subtitle ? descId : undefined}
          className={panelClasses}
          onClick={(e) => e.stopPropagation()}
        >
          {innerContent}
        </div>
      )}
    </div>
  );
}
