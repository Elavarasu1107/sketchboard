import { AlertCircle, Loader2, Pencil, Plus } from "lucide-react";
import { useId, useState } from "react";
import { Modal } from "./ui/Modal";

interface PromptModalProps {
  title: string;
  label: string;
  initialValue: string;
  placeholder?: string;
  confirmLabel?: string;
  icon?: "pencil" | "plus";
  maxLength?: number;
  helperText?: string;
  busy?: boolean;
  error?: string | null;
  validate?: (value: string) => string | null;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}

export function PromptModal({
  title,
  label,
  initialValue,
  placeholder,
  confirmLabel = "Save",
  icon = "pencil",
  maxLength = 255,
  helperText,
  busy = false,
  error = null,
  validate,
  onSubmit,
  onCancel,
}: PromptModalProps) {
  const [value, setValue] = useState(initialValue);
  const [touched, setTouched] = useState(false);
  const inputId = useId();
  const errorId = useId();

  const validationError = validate
    ? validate(value)
    : !value.trim()
      ? `${label} cannot be empty.`
      : null;

  const displayError = error || (touched ? validationError : null);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTouched(true);
    if (busy || validationError) return;
    onSubmit(value.trim());
  };

  return (
    <Modal
      title={title}
      size="sm"
      busy={busy}
      asForm
      onSubmit={handleSubmit}
      onClose={onCancel}
      icon={
        <div className="h-8 w-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
          {icon === "plus" ? <Plus className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
        </div>
      }
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || Boolean(validationError)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 shadow-xs transition"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {busy ? "Saving..." : confirmLabel}
          </button>
        </>
      }
    >
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={inputId} className="block text-xs font-medium text-slate-700">
            {label}
          </label>
          <span className="text-[10px] text-slate-400 tabular-nums">
            {value.length}/{maxLength}
          </span>
        </div>
        <input
          id={inputId}
          type="text"
          autoFocus
          onFocus={(e) => e.target.select()}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (!touched) setTouched(true);
          }}
          onBlur={() => setTouched(true)}
          placeholder={placeholder}
          maxLength={maxLength}
          aria-invalid={Boolean(displayError)}
          aria-describedby={displayError ? errorId : undefined}
          className={`w-full rounded-xl border px-3.5 py-2 text-sm text-slate-900 transition focus:outline-none focus:ring-2 ${
            displayError
              ? "border-red-300 bg-red-50/30 focus:border-red-500 focus:ring-red-100"
              : "border-slate-200 focus:border-indigo-500 focus:ring-indigo-100"
          }`}
        />
        {displayError ? (
          <p id={errorId} role="alert" className="inline-flex items-center gap-1 text-[11px] text-red-600">
            <AlertCircle className="h-3 w-3 shrink-0" />
            {displayError}
          </p>
        ) : helperText ? (
          <p className="text-[11px] text-slate-400">{helperText}</p>
        ) : null}
      </div>
    </Modal>
  );
}
