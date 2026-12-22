import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

export type ToastVariant = "success" | "error" | "warning" | "info";

interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant, durationMs?: number) => void;
  dismissToast: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const VARIANT_STYLES: Record<
  ToastVariant,
  { bg: string; border: string; text: string; icon: React.ComponentType<{ className?: string }>; iconColor: string }
> = {
  success: {
    bg: "bg-slate-900",
    border: "border-emerald-500/40",
    text: "text-white",
    icon: CheckCircle2,
    iconColor: "text-emerald-400",
  },
  error: {
    bg: "bg-red-700",
    border: "border-red-500/60",
    text: "text-white",
    icon: AlertCircle,
    iconColor: "text-red-100",
  },
  warning: {
    bg: "bg-amber-600",
    border: "border-amber-400/60",
    text: "text-white",
    icon: AlertTriangle,
    iconColor: "text-amber-100",
  },
  info: {
    bg: "bg-slate-900",
    border: "border-slate-700",
    text: "text-white",
    icon: Info,
    iconColor: "text-indigo-400",
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = "info", durationMs = 2800) => {
      const id = nextIdRef.current++;
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    []
  );

  const value = useMemo(() => ({ showToast, dismissToast }), [showToast, dismissToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center gap-2 pointer-events-none px-4 w-full max-w-md"
      >
        {toasts.map((t) => {
          const style = VARIANT_STYLES[t.variant];
          const Icon = style.icon;
          return (
            <div
              key={t.id}
              role="status"
              className={`pointer-events-auto inline-flex items-center gap-2 rounded-xl border ${style.bg} ${style.border} ${style.text} px-3.5 py-2 text-xs font-medium shadow-lg animate-toast-in max-w-full`}
            >
              <Icon className={`h-3.5 w-3.5 shrink-0 ${style.iconColor}`} />
              <span className="break-words">{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
                className="ml-1 rounded p-0.5 opacity-70 hover:opacity-100 transition shrink-0"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx;
}
