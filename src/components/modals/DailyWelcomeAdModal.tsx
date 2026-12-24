import React, { useEffect, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import type { AdPlacement } from '../../types';
import {
  canSkipDailyAd,
  DAILY_AD_DURATION_SECONDS,
  DAILY_AD_SKIP_AFTER_SECONDS,
  DAILY_AD_STORAGE_KEY,
  getLocalDateKey,
  isSafeHttpUrl,
  isValidBannerAd,
  shouldShowDailyAd,
} from '../../utils/storyUtils';

interface DailyWelcomeAdModalProps {
  ad: AdPlacement | null;
  suppressed: boolean;
}

export const DailyWelcomeAdModal: React.FC<DailyWelcomeAdModalProps> = ({ ad, suppressed }) => {
  const [open, setOpen] = useState(false);
  const [remaining, setRemaining] = useState(DAILY_AD_DURATION_SECONDS);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (suppressed || !ad || !isValidBannerAd(ad)) return;

    let lastDate: string | null = null;
    try {
      lastDate = localStorage.getItem(DAILY_AD_STORAGE_KEY);
    } catch {
      return;
    }

    if (!shouldShowDailyAd(lastDate)) return;

    try {
      localStorage.setItem(DAILY_AD_STORAGE_KEY, getLocalDateKey());
    } catch {
      // ignore storage quota failures
    }

    setImgFailed(false);
    setRemaining(DAILY_AD_DURATION_SECONDS);
    setOpen(true);
  }, [ad, suppressed]);

  useEffect(() => {
    if (!open) return;

    const timer = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setOpen(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [open]);

  if (!open || !ad || !isValidBannerAd(ad)) return null;

  const skippable = canSkipDailyAd(remaining);
  const skipWait = Math.max(0, DAILY_AD_SKIP_AFTER_SECONDS - (DAILY_AD_DURATION_SECONDS - remaining));
  const progressPct = Math.max(0, Math.min(100, (remaining / DAILY_AD_DURATION_SECONDS) * 100));
  const showImageOnly = !!(ad.imageUrl && isSafeHttpUrl(ad.imageUrl) && !imgFailed);

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-[var(--gg-paper)] text-[var(--gg-ink)]"
      role="dialog"
      aria-modal="true"
      aria-label="দৈনিক স্পন্সরড বিজ্ঞাপন"
    >
      {/* Auto-close countdown progress bar */}
      <div className="h-1.5 w-full bg-[var(--gg-line)]/50 shrink-0">
        <div
          className="h-full bg-[var(--gg-brand)] transition-all duration-1000 ease-linear"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Top control bar */}
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-[var(--gg-line)] bg-[var(--gg-surface)] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="rounded-full bg-[var(--gg-gold-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--gg-gold)] shrink-0">
            বিজ্ঞাপন
          </span>
          <span className="text-xs sm:text-sm text-[var(--gg-muted)] font-mono-num truncate">
            {remaining} সে. পর অটো বন্ধ হবে
          </span>
        </div>

        {skippable ? (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--gg-brand)] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:opacity-90 shrink-0"
          >
            বাদ দিন <X className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          <span className="text-xs sm:text-sm font-semibold text-[var(--gg-muted)] font-mono-num shrink-0">
            {skipWait} সে. পর স্কিপ
          </span>
        )}
      </div>

      {/* Full-screen clickable ad canvas */}
      <div className="flex-1 min-h-0 w-full flex items-center justify-center p-4 sm:p-8 overflow-auto">
        {showImageOnly ? (
          <a
            href={ad.targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            aria-label={`বিজ্ঞাপন: ${ad.title}`}
            className="w-full h-full flex flex-col items-center justify-center gap-5"
          >
            <img
              src={ad.imageUrl}
              alt={ad.title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="max-w-full max-h-[68vh] object-contain rounded-2xl"
            />
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--gg-brand)] px-5 py-2.5 text-sm font-semibold text-white">
              বিস্তারিত দেখুন <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </span>
          </a>
        ) : (
          <a
            href={ad.targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="max-w-xl w-full rounded-3xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-8 sm:p-12 text-center space-y-5 hover:bg-[var(--gg-surface-alt)] transition-colors"
          >
            <p className="text-xs font-semibold text-[var(--gg-gold)]">স্পন্সরড · Sponsored</p>
            <h2 className="font-literary text-3xl sm:text-4xl font-bold text-[var(--gg-ink)] leading-snug">
              {ad.title}
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--gg-brand)] px-6 py-3 text-sm font-semibold text-white">
              বিস্তারিত দেখুন <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </span>
          </a>
        )}
      </div>
    </div>
  );
};
