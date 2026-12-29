import React, { useEffect, useRef, useState } from 'react';
import { Check, Globe } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { getLanguageMeta, SUPPORTED_LANGS } from '../../utils/i18n';

interface LanguageSwitcherProps {
  variant?: 'header' | 'footer';
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({ variant = 'header' }) => {
  const { uiLang, setUiLang, tr } = useApp();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const current = getLanguageMeta(uiLang);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  if (variant === 'footer') {
    return (
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={tr('switchLanguage')}>
        <span className="inline-flex items-center gap-1 text-xs text-[var(--gg-muted)] mr-1">
          <Globe className="w-3.5 h-3.5" aria-hidden="true" />
          {tr('languageLabel')}:
        </span>
        {SUPPORTED_LANGS.map((opt) => {
          const active = opt.code === uiLang;
          return (
            <button
              key={opt.code}
              type="button"
              onClick={() => setUiLang(opt.code)}
              aria-pressed={active}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[var(--gg-brand)] text-white font-semibold'
                  : 'bg-[var(--gg-surface)] border border-[var(--gg-line)] text-[var(--gg-ink-soft)] hover:border-[var(--gg-brand)] hover:text-[var(--gg-brand)]'
              }`}
            >
              {opt.nativeLabel}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="relative shrink-0" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${tr('switchLanguage')} (${current.nativeLabel})`}
        title={`${tr('languageLabel')}: ${current.nativeLabel}`}
        className="h-8 sm:h-9 px-2 lg:px-2.5 rounded-lg flex items-center justify-center gap-1 border border-[var(--gg-line)] text-[var(--gg-ink-soft)] hover:border-[var(--gg-brand)] hover:text-[var(--gg-brand)] transition-colors whitespace-nowrap shrink-0"
      >
        <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline text-xs font-semibold">{current.shortLabel}</span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={tr('switchLanguage')}
          className="absolute end-0 mt-2 w-44 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] shadow-lg py-1.5 z-50"
        >
          {SUPPORTED_LANGS.map((opt) => {
            const active = opt.code === uiLang;
            return (
              <button
                key={opt.code}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  setUiLang(opt.code);
                  setOpen(false);
                }}
                className={`w-full px-3.5 py-2 text-start flex items-center justify-between gap-2 text-sm transition-colors ${
                  active
                    ? 'bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] font-semibold'
                    : 'text-[var(--gg-ink)] hover:bg-[var(--gg-surface-alt)]'
                }`}
              >
                <span className="flex flex-col leading-tight">
                  <span>{opt.nativeLabel}</span>
                  <span className="text-[11px] font-normal text-[var(--gg-muted)]">{opt.englishLabel}</span>
                </span>
                {active && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
