import React from 'react';
import { X, CheckCircle2, AlertTriangle, Info, AlertCircle } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;

  return (
    <div
      className="fixed bottom-20 md:bottom-6 right-4 z-[80] flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)]"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const Icon =
          t.type === 'success'
            ? CheckCircle2
            : t.type === 'error'
              ? AlertCircle
              : t.type === 'warning'
                ? AlertTriangle
                : Info;
        const accent =
          t.type === 'success'
            ? 'text-[var(--gg-brand)]'
            : t.type === 'error'
              ? 'text-[var(--gg-danger)]'
              : t.type === 'warning'
                ? 'text-[var(--gg-gold)]'
                : 'text-[var(--gg-info)]';
        return (
          <div
            key={t.id}
            className="flex items-start gap-3 px-4 py-3 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] text-[var(--gg-ink)] shadow-lg"
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${accent}`} aria-hidden="true" />
            <p className="text-sm leading-snug flex-1">{t.message}</p>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="p-0.5 text-[var(--gg-muted)] hover:text-[var(--gg-ink)]"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
