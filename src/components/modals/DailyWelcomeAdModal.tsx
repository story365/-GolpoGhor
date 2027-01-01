import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { AdPlacement } from '../../types';
import {
  canSkipDailyAd,
  DAILY_AD_DURATION_SECONDS,
  DAILY_AD_SKIP_AFTER_SECONDS,
  DAILY_AD_STORAGE_KEY,
  getDailyAdMode,
  getLocalDateKey,
  isValidBannerAd,
  shouldShowDailyAd,
} from '../../utils/storyUtils';
import { getNextSlideIndex } from '../../utils/promoUtils';

interface DailyWelcomeAdModalProps {
  ad?: AdPlacement | null;
  ads?: AdPlacement[];
  suppressed: boolean;
}

export const DailyWelcomeAdModal: React.FC<DailyWelcomeAdModalProps> = ({ ad, ads, suppressed }) => {
  const validAds = useMemo(() => {
    const list = ads && ads.length ? ads : ad ? [ad] : [];
    return list.filter((item) => isValidBannerAd(item));
  }, [ad, ads]);

  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [remaining, setRemaining] = useState(DAILY_AD_DURATION_SECONDS);
  const [failedMap, setFailedMap] = useState<Record<string, boolean>>({});
  const pushedHistoryRef = useRef(false);

  const currentAd = validAds[index] || validAds[0] || null;
  const hasMultiple = validAds.length > 1;

  const closeAd = useCallback(() => {
    setOpen(false);
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      const st = window.history.state as { ggDailyAd?: boolean } | null;
      if (st && st.ggDailyAd) {
        window.history.back();
      }
    }
  }, []);

  useEffect(() => {
    if (suppressed || validAds.length === 0) return;

    let lastDate: string | null = null;
    try {
      lastDate = localStorage.getItem(DAILY_AD_STORAGE_KEY);
    } catch {
      return;
    }

    if (!shouldShowDailyAd(lastDate)) return;

    const firstValid = validAds.find((item) => getDailyAdMode(item) !== 'none');
    if (!firstValid) return;

    try {
      localStorage.setItem(DAILY_AD_STORAGE_KEY, getLocalDateKey());
    } catch {
      // ignore storage quota failures
    }

    try {
      const currentState =
        window.history.state && typeof window.history.state === 'object'
          ? (window.history.state as Record<string, unknown>)
          : {};
      if (!currentState.ggDailyAd) {
        window.history.pushState({ ...currentState, ggDailyAd: true }, '', window.location.href);
        pushedHistoryRef.current = true;
      }
    } catch {
      // ignore history errors
    }

    setFailedMap({});
    setIndex(0);
    setRemaining(DAILY_AD_DURATION_SECONDS);
    setOpen(true);
  }, [validAds, suppressed]);

  useEffect(() => {
    if (!open) return;

    const timer = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          closeAd();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const onPopState = () => {
      pushedHistoryRef.current = false;
      setOpen(false);
    };
    window.addEventListener('popstate', onPopState);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('popstate', onPopState);
    };
  }, [open, closeAd]);

  useEffect(() => {
    if (!open || !hasMultiple) return;
    const rotate = window.setInterval(() => {
      setIndex((prev) => getNextSlideIndex(prev, validAds.length, 1));
    }, 5000);
    return () => window.clearInterval(rotate);
  }, [open, hasMultiple, validAds.length]);

  if (!open || !currentAd) return null;

  const skippable = canSkipDailyAd(remaining);
  const skipWait = Math.max(0, DAILY_AD_SKIP_AFTER_SECONDS - (DAILY_AD_DURATION_SECONDS - remaining));
  const progressPct = Math.max(0, Math.min(100, (remaining / DAILY_AD_DURATION_SECONDS) * 100));
  const showImageOnly = Boolean(currentAd.imageUrl && !failedMap[currentAd.id]);

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-[var(--gg-paper)] text-[var(--gg-ink)]"
      aria-label="দৈনিক স্পন্সরড বিজ্ঞাপন"
    >
      {/* 15s auto-return progress bar */}
      <div className="h-1 w-full bg-[var(--gg-line)]/50 shrink-0">
        <div
          className="h-full bg-[var(--gg-brand)] transition-all duration-1000 ease-linear"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Slim top bar — GolpoGhor stays running in the background */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 border-b border-[var(--gg-line)] bg-[var(--gg-surface)] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="rounded-full bg-[var(--gg-gold-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--gg-gold)] shrink-0">
            বিজ্ঞাপন{hasMultiple ? ` · ${index + 1}/${validAds.length}` : ''}
          </span>
          <span className="text-xs sm:text-sm text-[var(--gg-muted)] font-mono-num whitespace-nowrap">
            {remaining} সে.<span className="hidden sm:inline"> পর অটো গল্পঘরে ফিরবে</span>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href={currentAd.targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="নতুন ট্যাবে খুলুন"
            title="নতুন ট্যাবে খুলুন"
            className="inline-flex items-center justify-center rounded-lg border border-[var(--gg-line)] p-1.5 text-[var(--gg-muted)] hover:text-[var(--gg-ink)]"
          >
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </a>

          {skippable ? (
            <button
              type="button"
              onClick={closeAd}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--gg-brand)] px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white hover:opacity-90"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" /> গল্পঘরে ফিরুন
            </button>
          ) : (
            <span className="text-xs sm:text-sm font-semibold text-[var(--gg-muted)] font-mono-num whitespace-nowrap">
              {skipWait} সে. পর ব্যাক
            </span>
          )}
        </div>
      </div>

      {/* Full-bleed live ad link with carousel controls if multiple */}
      <div className="flex-1 min-h-0 w-full relative bg-white overflow-hidden">
        {showImageOnly ? (
          <a
            key={currentAd.id}
            href={currentAd.targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={closeAd}
            aria-label={`বিজ্ঞাপন: ${currentAd.title}`}
            className="gg-ad-fade w-full h-full flex items-center justify-center p-4 bg-[var(--gg-paper)]"
          >
            <img
              src={currentAd.imageUrl}
              alt={currentAd.title}
              referrerPolicy="no-referrer"
              onError={() => setFailedMap((prev) => ({ ...prev, [currentAd.id]: true }))}
              className="max-w-full max-h-full object-contain"
            />
          </a>
        ) : (
          <iframe
            key={currentAd.id}
            src={currentAd.targetUrl}
            title={currentAd.title || 'Sponsored Ad'}
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
            className="w-full h-full border-0 bg-white block"
          />
        )}

        {hasMultiple && (
          <>
            <button
              type="button"
              onClick={() => setIndex((prev) => getNextSlideIndex(prev, validAds.length, -1))}
              aria-label="আগের বিজ্ঞাপন"
              className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setIndex((prev) => getNextSlideIndex(prev, validAds.length, 1))}
              aria-label="পরের বিজ্ঞাপন"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1.5">
              {validAds.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`বিজ্ঞাপন ${i + 1}`}
                  className={`h-1.5 rounded-full transition-all ${
                    i === index ? 'w-5 bg-[#d5ab60]' : 'w-1.5 bg-white/55'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
