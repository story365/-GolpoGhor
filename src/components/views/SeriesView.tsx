import React, { useMemo } from 'react';
import { ArrowLeft, BadgeCheck, BookOpen, Lock } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { estimateReadingTime } from '../../utils/storyUtils';
import { AdSlot } from '../ads/AdSlot';

export const SeriesView: React.FC = () => {
  const { activeSeriesKey, stories, history, ads, profile, navigate, goBack } = useApp();

  const seriesAd = useMemo(() => {
    if (profile?.membershipTier === 'premium') return null;
    return ads.find((a) => a.active && a.placement === 'series_banner') || null;
  }, [ads, profile?.membershipTier]);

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

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-10">
      <button
        type="button"
        onClick={() => goBack('home')}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gg-muted)] hover:text-[var(--gg-brand)]"
      >
        <ArrowLeft className="w-4 h-4" /> ফিরে যান
      </button>

      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-6 md:p-8">
        <p className="text-xs font-semibold text-[var(--gg-gold)] mb-2">
          ধারাবাহিক সিরিজ · {first.category} · {first.lang}
        </p>
        <h1 className="font-literary text-3xl font-bold">{first.seriesTitle || first.title}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--gg-muted)] mt-2">
          <button
            type="button"
            onClick={() => navigate('author', { author: { id: first.authorId, name: first.author } })}
            className="font-semibold text-[var(--gg-ink)] hover:text-[var(--gg-brand)] inline-flex items-center gap-1"
          >
            {first.author}
            {episodes.some((e) => e.authorVerified) && (
              <BadgeCheck className="w-4 h-4 text-[var(--gg-info)]" />
            )}
          </button>
          <span>·</span>
          <span className="tabular-nums">{episodes.length}টি প্রকাশিত পর্ব</span>
          <span>·</span>
          <span className="tabular-nums">{totalReads} মোট পাঠ</span>
          {episodes.some((e) => e.isPremium) && (
            <>
              <span>·</span>
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--gg-gold)]">
                <Lock className="w-3.5 h-3.5" />
                প্রিমিয়াম সিরিজ
                {(() => {
                  const p = episodes.find((e) => e.price)?.price;
                  return p ? ` · ৳${p}` : '';
                })()}
              </span>
            </>
          )}
        </div>
        {first.topic && <p className="text-sm text-[var(--gg-ink-soft)] mt-3">বিষয়: {first.topic}</p>}
      </section>

      <div className="divide-y divide-[var(--gg-line)] rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] overflow-hidden">
        {episodes.map((ep) => {
          const prog = history[ep.id];
          const { minutes } = estimateReadingTime(ep.body);
          return (
            <div
              key={ep.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--gg-brand-soft)]/35 transition-colors"
            >
              <div className="space-y-1 min-w-0">
                <p className="text-xs text-[var(--gg-muted)] tabular-nums flex flex-wrap items-center gap-1.5">
                  <span>
                    পর্ব {ep.episodeNumber} · {minutes} মি. পাঠ · {ep.reads || 0} পাঠ
                    {prog?.completed ? ' · সম্পন্ন' : prog && prog.scrollPct > 5 ? ` · ${prog.scrollPct}% পড়া` : ''}
                  </span>
                  {ep.isPremium && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--gg-gold)]">
                      · <Lock className="w-3 h-3" /> {ep.price ? `৳${ep.price}` : 'প্রিমিয়াম'}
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
                <BookOpen className="w-4 h-4" /> পড়ুন
              </button>
            </div>
          );
        })}
      </div>

      {seriesAd && <AdSlot ad={seriesAd} variant="banner" />}
    </div>
  );
};
