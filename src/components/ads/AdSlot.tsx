import React, { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { AdPlacement } from '../../types';
import { isSafeHttpUrl, isValidBannerAd } from '../../utils/storyUtils';

interface AdSlotProps {
  ad: AdPlacement;
  variant: 'banner' | 'sidebar' | 'inline';
  className?: string;
}

export const AdSlot: React.FC<AdSlotProps> = ({ ad, variant, className = '' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (!isValidBannerAd(ad)) {
    return null;
  }

  const showImageOnly = !!(ad.imageUrl && isSafeHttpUrl(ad.imageUrl) && !imgFailed);

  const spacingClass =
    variant === 'inline' ? 'mt-8' : variant === 'sidebar' ? 'mt-5' : '';

  const imgMaxHeightClass =
    variant === 'banner'
      ? 'max-h-72'
      : variant === 'inline'
        ? 'max-h-60'
        : 'max-h-64';

  // Clean image-only presentation when an image URL is supplied
  if (showImageOnly) {
    return (
      <a
        href={ad.targetUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`বিজ্ঞাপন: ${ad.title}`}
        title={ad.title}
        className={`group relative block w-full rounded-2xl overflow-hidden border border-[var(--gg-line)]/80 bg-[var(--gg-surface-alt)] shadow-xs hover:border-[var(--gg-gold)] hover:shadow-md transition-all duration-200 ${spacingClass} ${className}`}
      >
        <img
          src={ad.imageUrl}
          alt={ad.title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`w-full h-auto block object-contain mx-auto transition-transform duration-300 group-hover:scale-[1.01] ${imgMaxHeightClass}`}
        />
        <span className="pointer-events-none absolute top-2 right-2 rounded-full bg-black/55 backdrop-blur-xs px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white/95">
          বিজ্ঞাপন
        </span>
      </a>
    );
  }

  // Refined fallback card when no image URL is provided (or image fails to load)
  return (
    <a
      href={ad.targetUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={`group flex items-center justify-between gap-4 rounded-2xl border transition-all duration-200 ${
        variant === 'inline'
          ? 'border-current/15 bg-black/[0.03] px-5 py-4 hover:border-[var(--gg-gold)]'
          : 'border-[var(--gg-line)] bg-[var(--gg-surface)] px-5 py-4 shadow-xs hover:border-[var(--gg-gold)] hover:shadow-sm'
      } ${spacingClass} ${className}`}
    >
      <div className="min-w-0 space-y-0.5">
        <p className="text-[11px] font-semibold text-[var(--gg-gold)] tracking-wide">
          বিজ্ঞাপন · Sponsored
        </p>
        <p className={`font-semibold truncate ${variant === 'sidebar' ? 'text-sm' : 'text-base'}`}>
          {ad.title}
        </p>
      </div>
      <span className="inline-flex items-center gap-1 rounded-xl bg-[var(--gg-brand-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--gg-brand)] shrink-0 group-hover:bg-[var(--gg-brand)] group-hover:text-white transition-colors">
        দেখুন
        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
      </span>
    </a>
  );
};
