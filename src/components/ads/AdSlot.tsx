import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { AdPlacement } from '../../types';
import { isSafeHttpUrl, isValidBannerAd } from '../../utils/storyUtils';

interface AdSlotProps {
  ad: AdPlacement;
  variant: 'banner' | 'sidebar' | 'inline';
}

export const AdSlot: React.FC<AdSlotProps> = ({ ad, variant }) => {
  if (!isValidBannerAd(ad)) {
    return null;
  }

  const hasImage = !!(ad.imageUrl && isSafeHttpUrl(ad.imageUrl));

  if (variant === 'sidebar') {
    return (
      <a
        href={ad.targetUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-5 block rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface-alt)] overflow-hidden hover:border-[var(--gg-gold)] transition-colors"
      >
        {hasImage && (
          <div className="w-full bg-[var(--gg-paper)]/60 flex items-center justify-center p-2">
            <img
              src={ad.imageUrl}
              alt={ad.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="w-full max-h-56 object-contain rounded-lg"
            />
          </div>
        )}
        <div className="p-3.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] text-[var(--gg-muted)] font-medium">বিজ্ঞাপন · Sponsored</p>
            <p className="font-semibold text-sm text-[var(--gg-ink)] truncate">{ad.title}</p>
          </div>
          <ExternalLink className="w-4 h-4 text-[var(--gg-muted)] shrink-0" aria-hidden="true" />
        </div>
      </a>
    );
  }

  if (variant === 'inline') {
    return (
      <a
        href={ad.targetUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-8 block rounded-2xl border border-current/15 bg-black/[0.03] overflow-hidden hover:border-[var(--gg-gold)] transition-colors"
      >
        {hasImage && (
          <div className="w-full bg-black/[0.02] flex items-center justify-center p-2">
            <img
              src={ad.imageUrl}
              alt={ad.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="w-full max-h-56 object-contain rounded-lg"
            />
          </div>
        )}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-[var(--gg-gold)] font-semibold">বিজ্ঞাপন · Sponsored</p>
            <p className="text-sm font-medium truncate">{ad.title}</p>
          </div>
          <ExternalLink className="w-4 h-4 opacity-60 shrink-0" aria-hidden="true" />
        </div>
      </a>
    );
  }

  return (
    <a
      href={ad.targetUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="block rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface-alt)] overflow-hidden hover:border-[var(--gg-gold)] transition-colors"
    >
      {hasImage && (
        <div className="w-full bg-[var(--gg-paper)]/60 flex items-center justify-center p-2">
          <img
            src={ad.imageUrl}
            alt={ad.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full max-h-72 object-contain rounded-lg"
          />
        </div>
      )}
      <div className="px-5 py-3.5 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] text-[var(--gg-muted)] font-medium">বিজ্ঞাপন · Sponsored</p>
          <p className="font-semibold text-[var(--gg-ink)] mt-0.5 truncate">{ad.title}</p>
        </div>
        <ExternalLink className="w-4 h-4 text-[var(--gg-muted)] shrink-0" aria-hidden="true" />
      </div>
    </a>
  );
};
