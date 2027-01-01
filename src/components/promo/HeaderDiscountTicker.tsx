import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles, Tag } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  getActiveSubscriptionDiscounts,
  getNextSlideIndex,
  sanitizePromoPercent,
} from '../../utils/promoUtils';

const AUTO_SLIDE_MS = 4500;

export const HeaderDiscountTicker: React.FC = () => {
  const { discounts, view, navigate } = useApp();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const offers = useMemo(() => getActiveSubscriptionDiscounts(discounts), [discounts]);

  useEffect(() => {
    setIndex((prev) => (prev >= offers.length ? 0 : prev));
  }, [offers.length]);

  useEffect(() => {
    if (offers.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => getNextSlideIndex(prev, offers.length, 1));
    }, AUTO_SLIDE_MS);
    return () => window.clearInterval(timer);
  }, [offers.length, paused]);

  if (view === 'admin' || offers.length === 0) {
    return null;
  }

  const current = offers[index] || offers[0];
  const pct = sanitizePromoPercent(current.discountPercent);
  const planLabel =
    current.planTarget === 'monthly'
      ? 'মাসিক প্ল্যানে'
      : current.planTarget === 'yearly'
        ? 'বার্ষিক প্ল্যানে'
        : 'সব প্ল্যানে';
  const badgeText = (current.badgeText || '').trim();

  return (
    <div
      className="relative overflow-hidden bg-gradient-to-r from-[#0f3327] via-[#164b3b] to-[#123d30] text-[#f8f6ef] border-b border-[#d5ab60]/30"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      role="region"
      aria-label="সাবস্ক্রিপশন ছাড়ের অফার"
    >
      {/* Subtle diagonal gold shimmer */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-[#d5ab60]/20 to-transparent gg-promo-shimmer"
      />

      <div className="relative max-w-7xl mx-auto px-2 sm:px-4 md:px-6 h-8 sm:h-9 flex items-center justify-between gap-2">
        {offers.length > 1 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((prev) => getNextSlideIndex(prev, offers.length, -1));
            }}
            aria-label="আগের অফার"
            className="w-6 h-6 rounded-full flex items-center justify-center text-[#f8f6ef]/80 hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
          </button>
        ) : (
          <span className="hidden sm:inline-block w-6 shrink-0" aria-hidden="true" />
        )}

        <button
          type="button"
          onClick={() => navigate('membership')}
          className="flex-1 min-w-0 flex items-center justify-center gap-1.5 sm:gap-2.5 text-center overflow-hidden group focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d5ab60] rounded-md px-1 py-0.5"
        >
          <span
            key={current.id}
            className="gg-promo-slide inline-flex items-center justify-center gap-1.5 sm:gap-2 min-w-0 max-w-full"
          >
            <span className="inline-flex items-center gap-1 rounded-full bg-[#d5ab60] text-[#10261e] px-2 py-0.5 text-[10px] sm:text-[11px] font-bold leading-none shrink-0 whitespace-nowrap">
              {badgeText ? (
                <>
                  <Sparkles className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  {badgeText}
                </>
              ) : (
                <>
                  <Tag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  -{pct}% ছাড়
                </>
              )}
            </span>

            <span className="text-[11px] sm:text-xs font-medium text-[#f8f6ef] truncate">
              {current.title}
              <span className="hidden sm:inline text-[#e7cf96] font-semibold">
                {' '}· {planLabel} {badgeText ? `${pct}% ছাড়` : ''}
              </span>
            </span>

            <span className="hidden md:inline-flex items-center text-[11px] font-bold text-[#f1d494] underline underline-offset-2 group-hover:text-white shrink-0 whitespace-nowrap">
              অফার নিন
            </span>
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {offers.length > 1 && (
            <div className="hidden sm:flex items-center gap-1" aria-hidden="true">
              {offers.map((o, i) => (
                <button
                  key={o.id}
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIndex(i);
                  }}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === index ? 'w-3.5 bg-[#d5ab60]' : 'w-1.5 bg-white/35 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          )}

          {offers.length > 1 ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIndex((prev) => getNextSlideIndex(prev, offers.length, 1));
              }}
              aria-label="পরের অফার"
              className="w-6 h-6 rounded-full flex items-center justify-center text-[#f8f6ef]/80 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            >
              <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
            </button>
          ) : (
            <span className="hidden sm:inline-block w-6 shrink-0" aria-hidden="true" />
          )}
        </div>
      </div>
    </div>
  );
};
