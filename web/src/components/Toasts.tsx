import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import type { ToastMessage } from "../types";
import { cn } from "../lib/format";

interface Props {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export default function Toasts({ toasts, onDismiss }: Props) {
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => {
        const Icon = t.kind === "success" ? CheckCircle2 : t.kind === "error" ? AlertCircle : Info;
        return (
          <div key={t.id} className={cn("toast", `toast--${t.kind}`)} role="status">
            <span className="toast__icon">
              <Icon size={18} />
            </span>
            <div className="toast__copy">
              <strong>{t.title}</strong>
              {t.message && <p>{t.message}</p>}
            </div>
            <button type="button" className="toast__close" onClick={() => onDismiss(t.id)} aria-label="Dismiss notification">
              <X size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
