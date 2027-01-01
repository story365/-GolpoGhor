import React, { useMemo } from 'react';
import { ArrowLeft, BadgeCheck, BookOpen, CheckCircle2, Crown, Lock, Share2 } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  canReadPaidStory,
  estimateReadingTime,
  filterEpisodesForSeries,
  getAuthorBadgeState,
  isActivePremium,
  isSeriesCompleted,
} from '../../utils/storyUtils';
import { AdSlot } from '../ads/AdSlot';
import { localizeCategory } from '../../utils/i18n';
import { calculatePriceBreakdown, getBestSeriesDiscount } from '../../utils/promoUtils';

export const SeriesView: React.FC = () => {
  const {
    activeSeriesKey,
    stories,
    history,
    ads,
    discounts,
    user,
    profile,
    publicProfiles,
    myPurchases,
    openPurchaseModal,
    handleShareSeries,
    navigate,
    goBack,
    uiLang,
    tr,
  } = useApp();

  const seriesAds = useMemo(() => {
    if (isActivePremium(profile)) return [];
    return ads.filter((a) => a.active && a.placement === 'series_banner');
  }, [ads, profile]);

  const episodes = useMemo(() => {
    if (!activeSeriesKey) return [];
    return filterEpisodesForSeries(stories, activeSeriesKey);
  }, [activeSeriesKey, stories]);

  if (!episodes.length) {
    return (
      <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-10 text-center">
        <p className="font-literary text-xl font-bold mb-3">সিরিজটি পাওয়া যায়নি</p>
        <button
          type="button"
          onClick={() => navigate('home')}
          className="px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
        >
          {tr('readerGoHome')}
        </button>
      </div>
    );
  }

  const first = episodes[0];
  const totalReads = episodes.reduce((s, e) => s + (e.reads || 0), 0);
  const paidEpisode = episodes.find((e) => e.isPremium) || null;
  const isPaidSeries = !!paidEpisode;
  const seriesPrice = episodes.find((e) => Number(e.price) > 0)?.price || 0;
  const episodeIds = episodes.map((e) => e.id);
  const canReadSeries =
    !paidEpisode || canReadPaidStory(paidEpisode, user?.uid, profile?.role, myPurchases, episodeIds);
  const seriesCompleted = isSeriesCompleted(episodes);
  const seriesDiscount = getBestSeriesDiscount(discounts, {
    seriesKey: activeSeriesKey || first.seriesKey || null,
    storyId: paidEpisode?.id || first.id,
  });
  const seriesPricing = calculatePriceBreakdown({
    basePrice: seriesPrice,
    discount: seriesDiscount,
  });

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-10">
      <button
        type="button"
        onClick={() => goBack('home')}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gg-muted)] hover:text-[var(--gg-brand)]"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" /> {tr('backBtn')}
      </button>

      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-6 md:p-8 space-y-4">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--gg-gold)] mb-2">
                {tr('seriesLabel')} · {localizeCategory(first.category, uiLang)} · {first.lang}
                {seriesCompleted ? ` · ${tr('completed')}` : ''}
              </p>
              <h1 className="font-literary text-3xl font-bold break-words">{first.seriesTitle || first.title}</h1>
            </div>
            {activeSeriesKey && (
              <button
                type="button"
                onClick={() => handleShareSeries(activeSeriesKey, first.seriesTitle || first.title)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] text-xs font-semibold text-[var(--gg-ink)] hover:border-[var(--gg-brand)] hover:text-[var(--gg-brand)] transition-colors shrink-0 whitespace-nowrap"
                aria-label={tr('shareBtn')}
              >
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                {tr('shareBtn')}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--gg-muted)] mt-2">
            <button
              type="button"
              onClick={() => navigate('author', { author: { id: first.authorId, name: first.author } })}
              className="font-semibold text-[var(--gg-ink)] hover:text-[var(--gg-brand)] inline-flex items-center gap-1"
            >
              {first.author}
              {getAuthorBadgeState(first.authorId, episodes.some((e) => e.authorVerified), publicProfiles, user?.uid, profile).isVerified && (
                <BadgeCheck className="w-4 h-4 text-[var(--gg-info)]" aria-label="Verified badge" />
              )}
              {getAuthorBadgeState(first.authorId, episodes.some((e) => e.authorVerified), publicProfiles, user?.uid, profile).isPremium && (
                <Crown className="w-4 h-4 text-[var(--gg-gold)]" aria-label="Premium member" />
              )}
            </button>
            <span>·</span>
            <span className="tabular-nums">{tr('episodesCount', { n: episodes.length })}</span>
            <span>·</span>
            <span className="tabular-nums">{tr('readsCount', { n: totalReads })}</span>
            {isPaidSeries && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--gg-gold)]">
                  {canReadSeries ? <CheckCircle2 className="w-3.5 h-3.5 text-[var(--gg-brand)]" /> : <Lock className="w-3.5 h-3.5" />}
                  {canReadSeries ? tr('unlockedLabel') : `${tr('paidLabel')}${seriesPricing.finalAmount ? ` · ৳${seriesPricing.finalAmount}` : ''}`}
                  {!canReadSeries && seriesPricing.discountPercent > 0 && (
                    <span className="inline-flex items-center gap-1 ms-1">
                      <span className="line-through opacity-70 font-normal">৳{seriesPricing.originalAmount}</span>
                      <span className="rounded-full bg-[var(--gg-gold)] text-[#10261e] px-1.5 py-0.5 text-[10px] font-bold">
                        -{seriesPricing.discountPercent}%
                      </span>
                    </span>
                  )}
                </span>
              </>
            )}
          </div>
          {first.topic && <p className="text-sm text-[var(--gg-ink-soft)] mt-3">{tr('topicLabel')} {first.topic}</p>}
        </div>

        {isPaidSeries && !canReadSeries && paidEpisode && (
          <div className="rounded-xl border border-[var(--gg-gold)]/45 bg-[var(--gg-gold-soft)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[var(--gg-ink-soft)] leading-relaxed">
              {tr('readerLockedNote')}
              {seriesPricing.discountPercent > 0 && seriesPricing.discountTitle
                ? ` · ${seriesPricing.discountTitle} (-${seriesPricing.discountPercent}% ছাড়)`
                : ''}
            </p>
            <button
              type="button"
              onClick={() => openPurchaseModal({ story: { ...paidEpisode, price: seriesPrice || paidEpisode.price }, isSeries: true })}
              className="px-4 py-2 rounded-xl bg-[var(--gg-gold)] text-[#112e25] text-xs font-bold hover:opacity-90 shrink-0 whitespace-nowrap"
            >
              {seriesPricing.finalAmount
                ? `${tr('paidLabel')} · ৳${seriesPricing.finalAmount}${seriesPricing.discountPercent > 0 ? ` (-${seriesPricing.discountPercent}%)` : ''}`
                : tr('paidLabel')}
            </button>
          </div>
        )}
      </section>

      <div className="divide-y divide-[var(--gg-line)] rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] overflow-hidden">
        {episodes.map((ep) => {
          const prog = history[ep.id];
          const { minutes } = estimateReadingTime(ep.body);
          const locked = !canReadPaidStory(ep, user?.uid, profile?.role, myPurchases, episodeIds);
          return (
            <div
              key={ep.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--gg-brand-soft)]/35 transition-colors"
            >
              <div className="space-y-1 min-w-0">
                <p className="text-xs text-[var(--gg-muted)] tabular-nums flex flex-wrap items-center gap-1.5">
                  <span>
                    {tr('episodeLabel', { n: ep.episodeNumber || 1 })}
                    {ep.isFinalEpisode ? ` (${tr('finalEpisode')})` : ''} · {tr('minRead', { n: minutes })} · {tr('readsCount', { n: ep.reads || 0 })}
                    {prog?.completed ? ` · ${tr('completed')}` : prog && prog.scrollPct > 5 ? ` · ${prog.scrollPct}%` : ''}
                  </span>
                  {ep.isFinalEpisode && (
                    <span className="font-bold text-[var(--gg-gold)]">· {tr('completed')}</span>
                  )}
                  {ep.isPremium && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--gg-gold)]">
                      · {locked ? <Lock className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3 text-[var(--gg-brand)]" />}
                      {locked ? (ep.price ? `${tr('paidLabel')} ৳${ep.price}` : tr('paidLabel')) : tr('unlockedLabel')}
                    </span>
                  )}
                </p>
                <h2 className="font-literary text-lg font-bold text-[var(--gg-ink)]">
                  {ep.episodeTitle || ep.title}
                </h2>
                {ep.summary && (
                  <p className="text-sm text-[var(--gg-ink-soft)] line-clamp-2">{ep.summary}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => navigate('reader', { storyId: ep.id })}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold shrink-0 whitespace-nowrap"
              >
                <BookOpen className="w-4 h-4" /> {locked ? tr('readPreviewBtn') : tr('readBtn')}
              </button>
            </div>
          );
        })}
      </div>

      {seriesAds.length > 0 && <AdSlot ads={seriesAds} variant="banner" />}
    </div>
  );
};

