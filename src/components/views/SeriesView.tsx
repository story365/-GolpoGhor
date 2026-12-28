import React, { useMemo } from 'react';
import { ArrowLeft, BadgeCheck, BookOpen, CheckCircle2, Crown, Lock, Share2 } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  canReadPaidStory,
  estimateReadingTime,
  getAuthorBadgeState,
  isActivePremium,
  isSeriesCompleted,
} from '../../utils/storyUtils';
import { AdSlot } from '../ads/AdSlot';

export const SeriesView: React.FC = () => {
  const {
    activeSeriesKey,
    stories,
    history,
    ads,
    user,
    profile,
    publicProfiles,
    myPurchases,
    openPurchaseModal,
    handleShareSeries,
    navigate,
    goBack,
  } = useApp();

  const seriesAd = useMemo(() => {
    if (isActivePremium(profile)) return null;
    return ads.find((a) => a.active && a.placement === 'series_banner') || null;
  }, [ads, profile]);

  const episodes = useMemo(() => {
    if (!activeSeriesKey) return [];
    return stories
      .filter((s) => s.seriesKey === activeSeriesKey)
      .sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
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
          হোমপেজে ফিরে যান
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

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-10">
      <button
        type="button"
        onClick={() => goBack('home')}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gg-muted)] hover:text-[var(--gg-brand)]"
      >
        <ArrowLeft className="w-4 h-4" /> ফিরে যান
      </button>

      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-6 md:p-8 space-y-4">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--gg-gold)] mb-2">
                ধারাবাহিক সিরিজ · {first.category} · {first.lang}
                {seriesCompleted ? ' · সমাপ্ত' : ''}
              </p>
              <h1 className="font-literary text-3xl font-bold break-words">{first.seriesTitle || first.title}</h1>
            </div>
            {activeSeriesKey && (
              <button
                type="button"
                onClick={() => handleShareSeries(activeSeriesKey, first.seriesTitle || first.title)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] text-xs font-semibold text-[var(--gg-ink)] hover:border-[var(--gg-brand)] hover:text-[var(--gg-brand)] transition-colors shrink-0 whitespace-nowrap"
                aria-label="Share series link"
              >
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                শেয়ার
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
            <span className="tabular-nums">{episodes.length}টি প্রকাশিত পর্ব</span>
            <span>·</span>
            <span className="tabular-nums">{totalReads} মোট পাঠ</span>
            {isPaidSeries && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--gg-gold)]">
                  {canReadSeries ? <CheckCircle2 className="w-3.5 h-3.5 text-[var(--gg-brand)]" /> : <Lock className="w-3.5 h-3.5" />}
                  {canReadSeries ? 'আনলকড' : `পেইড সিরিজ${seriesPrice ? ` · ৳${seriesPrice}` : ''}`}
                </span>
              </>
            )}
          </div>
          {first.topic && <p className="text-sm text-[var(--gg-ink-soft)] mt-3">বিষয়: {first.topic}</p>}
        </div>

        {isPaidSeries && !canReadSeries && paidEpisode && (
          <div className="rounded-xl border border-[var(--gg-gold)]/45 bg-[var(--gg-gold-soft)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[var(--gg-ink-soft)] leading-relaxed">
              প্রিমিয়াম সদস্যপদ থাকলেও এই পেইড সিরিজটি পড়তে হলে আলাদাভাবে কিনতে হবে।
            </p>
            <button
              type="button"
              onClick={() => openPurchaseModal({ story: { ...paidEpisode, price: seriesPrice || paidEpisode.price }, isSeries: true })}
              className="px-4 py-2 rounded-xl bg-[var(--gg-gold)] text-[#112e25] text-xs font-bold hover:opacity-90 shrink-0 whitespace-nowrap"
            >
              {seriesPrice ? `৳${seriesPrice} দিয়ে সিরিজ কিনুন` : 'সিরিজটি কিনুন'}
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
                    পর্ব {ep.episodeNumber}
                    {ep.isFinalEpisode ? ' (শেষ পর্ব)' : ''} · {minutes} মি. পাঠ · {ep.reads || 0} পাঠ
                    {prog?.completed ? ' · সম্পন্ন' : prog && prog.scrollPct > 5 ? ` · ${prog.scrollPct}% পড়া` : ''}
                  </span>
                  {ep.isFinalEpisode && (
                    <span className="font-bold text-[var(--gg-gold)]">· সমাপ্ত</span>
                  )}
                  {ep.isPremium && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--gg-gold)]">
                      · {locked ? <Lock className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3 text-[var(--gg-brand)]" />}
                      {locked ? (ep.price ? `পেইড ৳${ep.price}` : 'পেইড') : 'আনলকড'}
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
                <BookOpen className="w-4 h-4" /> {locked ? 'প্রিভিউ পড়ুন' : 'পড়ুন'}
              </button>
            </div>
          );
        })}
      </div>

      {seriesAd && <AdSlot ad={seriesAd} variant="banner" />}
    </div>
  );
};

