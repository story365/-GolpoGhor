import React from 'react';
import { Crown, RefreshCw } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { APP_VERSION } from '../../firebase/config';
import { useOnlineStatus } from '../../utils/pwa';

export const Footer: React.FC = () => {
  const { navigate, swUpdateReady, applyUpdate } = useApp();
  const isOnline = useOnlineStatus();

  return (
    <>
      {!isOnline && (
        <div
          className="fixed bottom-18 md:bottom-4 left-4 z-50 px-3.5 py-2 rounded-xl bg-[var(--gg-gold)] text-white text-xs font-semibold shadow-md"
          role="status"
        >
          অফলাইন মোড — সংরক্ষিত গল্পগুলো পড়া যাচ্ছে
        </div>
      )}

      {swUpdateReady && (
        <div className="fixed bottom-18 md:bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold shadow-lg">
          <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>নতুন আপডেট প্রস্তুত</span>
          <button
            type="button"
            onClick={applyUpdate}
            className="px-2.5 py-1 rounded-lg bg-white text-[var(--gg-brand)] font-bold hover:opacity-90"
          >
            আপডেট করুন
          </button>
        </div>
      )}

      <footer className="mt-16 pb-20 md:pb-10 border-t border-[var(--gg-line)] bg-[var(--gg-surface)]/50">
        <div className="max-w-7xl mx-auto px-4 md:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <p className="font-literary text-lg font-bold text-[var(--gg-brand)]">গল্পঘর — GolpoGhor</p>
            <p className="text-sm text-[var(--gg-muted)] mt-1">
              Write. Read. Share. Inspire. · © {new Date().getFullYear()} · v{APP_VERSION}
            </p>
            <p className="text-xs text-[var(--gg-muted)] mt-1">
              Developed by <strong className="text-[var(--gg-ink-soft)]">MD SAMIUL ISLAM SHAON</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('membership')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] hover:opacity-85 transition-opacity whitespace-nowrap"
            >
              <Crown className="w-3.5 h-3.5" aria-hidden="true" />
              প্রিমিয়াম প্ল্যান
            </button>
          </div>
        </div>
      </footer>
    </>
  );
};
