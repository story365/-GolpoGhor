import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  title: string;
  eyebrow?: string;
  onClose: () => void;
  maxWidth?: string;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  title,
  eyebrow,
  onClose,
  maxWidth = 'max-w-lg',
  children,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`relative w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] text-[var(--gg-ink)] p-6 shadow-xl`}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 w-9 h-9 rounded-lg flex items-center justify-center text-[var(--gg-muted)] hover:bg-[var(--gg-brand-soft)] hover:text-[var(--gg-ink)] transition-colors"
          aria-label={`Close ${title}`}
        >
          <X className="w-5 h-5" />
        </button>
        {eyebrow && (
          <p className="text-xs font-semibold tracking-wider text-[var(--gg-gold)] mb-1">
            {eyebrow}
          </p>
        )}
        <h2 className="text-xl font-bold pr-8 mb-4">{title}</h2>
        {children}
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  inputLabel?: string;
  inputPlaceholder?: string;
  onResolve: (result: string | boolean | null) => void;
}> = ({
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  destructive,
  inputLabel,
  inputPlaceholder,
  onResolve,
}) => {
  const [text, setText] = useState('');

  return (
    <Modal title={title} onClose={() => onResolve(inputLabel ? null : false)} maxWidth="max-w-md">
      <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed mb-4">{message}</p>
      {inputLabel && (
        <div className="mb-4">
          <label className="block text-sm font-semibold mb-1.5" htmlFor="confirm-input-field">
            {inputLabel}
          </label>
          <textarea
            id="confirm-input-field"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={inputPlaceholder}
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm text-[var(--gg-ink)]"
          />
        </div>
      )}
      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button
          type="button"
          onClick={() => onResolve(inputLabel ? null : false)}
          className="px-4 py-2 rounded-xl text-sm font-semibold bg-[var(--gg-surface-alt)] text-[var(--gg-ink)] hover:opacity-85 transition-opacity whitespace-nowrap"
        >
          {cancelText}
        </button>
        <button
          type="button"
          onClick={() => onResolve(inputLabel ? text : true)}
          className={`px-4 py-2 rounded-xl text-sm font-semibold text-white whitespace-nowrap transition-opacity hover:opacity-90 ${
            destructive ? 'bg-[var(--gg-danger)]' : 'bg-[var(--gg-brand)]'
          }`}
        >
          {confirmText}
        </button>
      </div>
    </Modal>
  );
};
