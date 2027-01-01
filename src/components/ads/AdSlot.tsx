import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { AdPlacement } from '../../types';
import { isSafeHttpUrl, isValidBannerAd } from '../../utils/storyUtils';
import { getNextSlideIndex } from '../../utils/promoUtils';

const AUTO_SLIDE_MS = 5000;

interface AdSlotProps {
  ad?: AdPlacement | null;
  ads?: AdPlacement[];
  variant: 'banner' | 'sidebar' | 'inline';
  className?: string;
}

export const AdSlot: React.FC<AdSlotProps> = ({ ad, ads, variant, className = '' }) => {
  const validAds = useMemo(() => {
    const list = ads && ads.length ? ads : ad ? [ad] : [];
    return list.filter((item) => isValidBannerAd(item));
  }, [ad, ads]);

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [failedMap, setFailedMap] = useState<Record<string, boolean>>({});
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    setIndex((prev) => (prev >= validAds.length ? 0 : prev));
  }, [validAds.length]);

  useEffect(() => {
    if (validAds.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => getNextSlideIndex(prev, validAds.length, 1));
    }, AUTO_SLIDE_MS);
    return () => window.clearInterval(timer);
  }, [validAds.length, paused]);

  if (validAds.length === 0) {
    return null;
  }

  const current = validAds[index] || validAds[0];
  const hasMultiple = validAds.length > 1;
  const imgFailed = Boolean(failedMap[current.id]);
  const showImageOnly = Boolean(current.imageUrl && isSafeHttpUrl(current.imageUrl) && !imgFailed);

  const spacingClass =
    variant === 'inline' ? 'mt-8' : variant === 'sidebar' ? 'mt-5' : '';

  const imgMaxHeightClass =
    variant === 'banner'
      ? 'max-h-72'
      : variant === 'inline'
        ? 'max-h-60'
        : 'max-h-64';

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!hasMultiple) return;
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!hasMultiple || touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) >= 40) {
      setIndex((prev) => getNextSlideIndex(prev, validAds.length, delta < 0 ? 1 : -1));
    }
  };

  const slideContent = showImageOnly ? (
    <a
      key={current.id}
      href={current.targetUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`বিজ্ঞাপন: ${current.title}`}
      title={current.title}
      className="gg-ad-fade group relative block w-full rounded-2xl overflow-hidden border border-[var(--gg-line)]/80 bg-[var(--gg-surface-alt)] shadow-xs hover:border-[var(--gg-gold)] hover:shadow-md transition-all duration-200"
    >
      <img
        src={current.imageUrl}
        alt={current.title}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailedMap((prev) => ({ ...prev, [current.id]: true }))}
        className={`w-full h-auto block object-contain mx-auto transition-transform duration-300 group-hover:scale-[1.01] ${imgMaxHeightClass}`}
      />
      <span className="pointer-events-none absolute top-2 right-2 rounded-full bg-black/55 backdrop-blur-xs px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white/95">
        বিজ্ঞাপন{hasMultiple ? ` · ${index + 1}/${validAds.length}` : ''}
      </span>
    </a>
  ) : (
    <a
      key={current.id}
      href={current.targetUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={`gg-ad-fade group flex items-center justify-between gap-4 rounded-2xl border transition-all duration-200 ${
        variant === 'inline'
          ? 'border-current/15 bg-black/[0.03] px-5 py-4 hover:border-[var(--gg-gold)]'
          : 'border-[var(--gg-line)] bg-[var(--gg-surface)] px-5 py-4 shadow-xs hover:border-[var(--gg-gold)] hover:shadow-sm'
      }`}
    >
      <div className="min-w-0 space-y-0.5">
        <p className="text-[11px] font-semibold text-[var(--gg-gold)] tracking-wide">
          বিজ্ঞাপন · Sponsored{hasMultiple ? ` · ${index + 1}/${validAds.length}` : ''}
        </p>
        <p className={`font-semibold truncate ${variant === 'sidebar' ? 'text-sm' : 'text-base'}`}>
          {current.title}
        </p>
      </div>
      <span className="inline-flex items-center gap-1 rounded-xl bg-[var(--gg-brand-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--gg-brand)] shrink-0 group-hover:bg-[var(--gg-brand)] group-hover:text-white transition-colors">
        দেখুন
        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
      </span>
    </a>
  );

  return (
    <div
      className={`relative ${spacingClass} ${className}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      aria-roledescription={hasMultiple ? 'carousel' : undefined}
      aria-label={hasMultiple ? 'স্পন্সরড বিজ্ঞাপন স্লাইডার' : undefined}
    >
      {slideContent}

      {hasMultiple && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIndex((prev) => getNextSlideIndex(prev, validAds.length, -1));
            }}
            aria-label="আগের বিজ্ঞাপন"
            className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-black/50 text-white backdrop-blur-xs flex items-center justify-center hover:bg-black/75 transition-colors z-10"
          >
            <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIndex((prev) => getNextSlideIndex(prev, validAds.length, 1));
            }}
            aria-label="পরের বিজ্ঞাপন"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-black/50 text-white backdrop-blur-xs flex items-center justify-center hover:bg-black/75 transition-colors z-10"
          >
            <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          </button>

          <div className="flex items-center justify-center gap-1.5 mt-2">
            {validAds.map((item, i) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`বিজ্ঞাপন ${i + 1}`}
                aria-current={i === index ? 'true' : undefined}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  i === index
                    ? 'w-5 bg-[var(--gg-gold)]'
                    : 'w-1.5 bg-[var(--gg-line)] hover:bg-[var(--gg-muted)]'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};
