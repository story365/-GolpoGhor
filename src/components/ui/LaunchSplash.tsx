import React, { useEffect, useState } from 'react';

const SPLASH_SESSION_KEY = 'gg_splash_shown_v1';

interface LaunchSplashProps {
  onComplete: () => void;
}

export const LaunchSplash: React.FC<LaunchSplashProps> = ({ onComplete }) => {
  const [visible, setVisible] = useState<boolean>(() => {
    try {
      if (typeof window === 'undefined') return false;
      const ua = window.navigator?.userAgent || '';
      if (/\b(Googlebot|Bingbot|Slurp|DuckDuckBot|Baiduspider|YandexBot|Applebot)\b/i.test(ua)) {
        return false;
      }
      if (/[?&]payStatus=/.test(window.location.search)) return false;
      if (window.sessionStorage.getItem(SPLASH_SESSION_KEY) === '1') return false;
      return true;
    } catch {
      return false;
    }
  });
  const [fading, setFading] = useState(false);

  const dismiss = () => {
    if (fading) return;
    try {
      window.sessionStorage.setItem(SPLASH_SESSION_KEY, '1');
    } catch {
      // ignore storage quota errors
    }
    setFading(true);
    window.setTimeout(() => {
      setVisible(false);
      onComplete();
    }, 420);
  };

  useEffect(() => {
    if (!visible) {
      onComplete();
      return;
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const autoTimer = window.setTimeout(() => dismiss(), reduced ? 650 : 1850);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        dismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(autoTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="গল্পঘর লোড হচ্ছে"
      onClick={dismiss}
      className={`gg-splash-backdrop fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 select-none cursor-pointer transition-all duration-500 ${
        fading ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle decorative gold top hairline */}
      <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-[#d5ab60]/50 to-transparent" />

      <div className="flex flex-col items-center text-center">
        {/* Breathing Gold Halo + GolpoGhor Logo */}
        <div className="relative mb-6">
          <div
            aria-hidden="true"
            className="gg-splash-halo absolute -inset-3 rounded-full bg-[#d5ab60]/20 blur-md"
          />
          <div className="gg-splash-logo relative w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden border border-[#d5ab60]/65 shadow-[0_14px_40px_rgba(0,0,0,0.55)] bg-[#10131a] p-1">
            <img
              src="/logo.png"
              alt="গল্পঘর লোগো"
              className="w-full h-full object-contain"
            />
          </div>
        </div>

        {/* 3D Flipping Book Animation */}
        <div className="gg-book mb-6" aria-hidden="true">
          <div className="gg-book-cover" />
          <div className="gg-book-base-page gg-book-base-page--left">
            <div className="gg-book-lines">
              <span />
              <span />
              <span />
              <span />
            </div>
          </div>
          <div className="gg-book-base-page gg-book-base-page--right">
            <div className="gg-book-lines">
              <span />
              <span />
              <span />
              <span />
            </div>
          </div>
          <div className="gg-book-leaf gg-book-leaf--1">
            <div className="gg-book-lines">
              <span />
              <span />
              <span />
              <span />
            </div>
          </div>
          <div className="gg-book-leaf gg-book-leaf--2" />
          <div className="gg-book-leaf gg-book-leaf--3" />
          <div className="gg-book-spine" />
        </div>

        {/* Brand Wordmark */}
        <div className="gg-splash-text space-y-1">
          <h1 className="font-literary text-3xl sm:text-4xl font-bold tracking-wide text-[#f8f6ef]">
            গল্পঘর
          </h1>
          <p className="text-xs sm:text-sm font-semibold tracking-[0.28em] uppercase text-[#d5ab60]">
            GolpoGhor
          </p>
          <p className="text-[11px] sm:text-xs text-[#c7d3cc]/80 pt-1">
            Write · Read · Share · Inspire
          </p>
        </div>

        {/* Subtle Shimmer Progress Bar */}
        <div className="mt-7 w-40 h-0.5 rounded-full overflow-hidden bg-white/10" aria-hidden="true">
          <div className="gg-splash-bar-fill w-full h-full bg-gradient-to-r from-transparent via-[#d5ab60] to-transparent" />
        </div>
      </div>

      <p className="absolute bottom-7 text-[11px] text-[#c7d3cc]/55">
        প্রবেশ করতে ট্যাপ করুন
      </p>
    </div>
  );
};
