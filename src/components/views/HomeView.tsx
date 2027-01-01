import React, { useMemo, useState } from 'react';
import { ArrowRight, PenTool, RefreshCw, Sparkles, BookMarked } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  buildRecommendations,
  dedupeStoriesBySeries,
  filterAndSortStories,
  groupSeriesAndStandalone,
  isActivePremium,
  STORY_CATEGORIES,
} from '../../utils/storyUtils';
import { SeriesCard, StoryCard } from '../stories/StoryCard';
import { AdSlot } from '../ads/AdSlot';
import { localizeCategory } from '../../utils/i18n';

export const HomeView: React.FC = () => {
  const {
    stories,
    storiesLoading,
    storiesError,
    refreshStories,
    settings,
    ads,
    profile,
    history,
    following,
    navigate,
    uiLang,
    tr,
  } = useApp();

  const [selectedCategory, setSelectedCategory] = useState('সব');
  const [sortMode, setSortMode] = useState<'latest' | 'popular' | 'liked'>('latest');

  const continueReading = useMemo(() => {
    return Object.values(history)
      .filter((h) => !h.completed && h.scrollPct > 3)
      .sort((a, b) => b.lastReadAt - a.lastReadAt)
      .slice(0, 3);
  }, [history]);

  const featuredStories = useMemo(() => {
    const manualIds = new Set(settings.featuredStoryIds || []);
    const picked = stories.filter((s) => s.featured || s.editorsChoice || manualIds.has(s.id));
    const source = picked.length ? picked : [...stories].sort((a, b) => (b.reads || 0) - (a.reads || 0));
    return dedupeStoriesBySeries(source, 'first_episode').slice(0, 3);
  }, [stories, settings.featuredStoryIds]);

  const trendingStories = useMemo(() => {
    const ranked = [...stories].sort(
      (a, b) => (b.reads || 0) + (b.likes || 0) * 5 - ((a.reads || 0) + (a.likes || 0) * 5)
    );
    return dedupeStoriesBySeries(ranked, 'first_seen').slice(0, 6);
  }, [stories]);

  const recommendations = useMemo(() => {
    const recs = buildRecommendations(stories, history, following, Math.max(stories.length, 6));
    return dedupeStoriesBySeries(recs, 'first_episode').slice(0, 3);
  }, [stories, history, following]);

  const newWriters = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number; reads: number; verified?: boolean }>();
    for (const s of stories) {
      const existing = map.get(s.authorId) || { id: s.authorId, name: s.author, count: 0, reads: 0, verified: s.authorVerified };
      existing.count += 1;
      existing.reads += s.reads || 0;
      if (s.authorVerified) existing.verified = true;
      map.set(s.authorId, existing);
    }
    return [...map.values()].sort((a, b) => b.reads - a.reads).slice(0, 6);
  }, [stories]);

  const filteredCatalog = useMemo(
    () => filterAndSortStories(stories, { category: selectedCategory, sort: sortMode }),
    [stories, selectedCategory, sortMode]
  );

  const grouped = useMemo(() => groupSeriesAndStandalone(filteredCatalog), [filteredCatalog]);

  const homeAds = useMemo(() => {
    if (isActivePremium(profile)) return [];
    return ads.filter((a) => a.active && a.placement === 'home_banner');
  }, [ads, profile]);

  const sidebarAds = useMemo(() => {
    if (isActivePremium(profile)) return [];
    return ads.filter((a) => a.active && a.placement === 'sidebar');
  }, [ads, profile]);

  const totalReads = useMemo(() => stories.reduce((sum, s) => sum + (s.reads || 0), 0), [stories]);
  const totalWriters = newWriters.length;

  return (
    <div className="space-y-12 pb-8">
      {/* Announcement Banner (from Firestore settings/app) */}
      {settings.topBannerActive && settings.topBannerText && (
        <div className="rounded-xl border border-[var(--gg-gold)]/35 bg-[var(--gg-gold-soft)] px-4 py-3 text-sm text-[var(--gg-ink)]">
          <span className="font-semibold text-[var(--gg-gold)] me-2">{tr('homeAnnouncement')}</span>
          {settings.topBannerText}
        </div>
      )}

      {/* Editorial Hero Split */}
      <section className="rounded-3xl bg-[#123d30] text-white p-7 md:p-12 grid lg:grid-cols-[1.35fr_0.65fr] gap-8 items-stretch overflow-hidden">
        <div className="flex flex-col justify-center">
          <p className="text-xs font-semibold tracking-widest text-[#d7b068] mb-3">
            {tr('homeHeroKicker')}
          </p>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.14] text-balance">
            {tr('homeHeroTitle')}
          </h1>
          <p className="text-[#d6e4dc] text-base md:text-lg leading-relaxed max-w-xl mt-4">
            {tr('homeHeroBody')}
          </p>
          <div className="flex flex-wrap items-center gap-3 mt-7">
            <button
              type="button"
              onClick={() => navigate('discover')}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#d7b068] text-[#112e25] font-bold text-sm hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              {tr('homeExploreBtn')}
              <ArrowRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => navigate('studio')}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-white/25 text-white font-semibold text-sm hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              <PenTool className="w-4 h-4" aria-hidden="true" />
              {tr('homeStartWritingBtn')}
            </button>
          </div>
        </div>

        <div className="hidden lg:flex flex-col justify-between rounded-2xl border border-white/12 bg-white/5 p-6">
          <div>
            <p className="text-xs tracking-wider text-[#d7b068] font-medium">{tr('homeStatsKicker')}</p>
            <p className="font-literary text-xl font-semibold mt-2 leading-snug">
              {tr('homeStatsTitle')}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4 pt-6 border-t border-white/15 tabular-nums">
            <div>
              <p className="text-2xl font-bold text-white">{stories.length}</p>
              <p className="text-xs text-[#c5d7cd]">{tr('homeStatStories')}</p>
            </div>
            <div>
              <p className="text-2xl font-bold text-white">{totalWriters}</p>
              <p className="text-xs text-[#c5d7cd]">{tr('homeStatWriters')}</p>
            </div>
            <div>
              <p className="text-2xl font-bold text-white">{totalReads}</p>
              <p className="text-xs text-[#c5d7cd]">{tr('homeStatReads')}</p>
            </div>
            <div>
              <p className="text-2xl font-bold text-white">{grouped.series.length}</p>
              <p className="text-xs text-[#c5d7cd]">{tr('homeStatSeries')}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Continue Reading */}
      {continueReading.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-literary text-2xl font-bold flex items-center gap-2">
              <BookMarked className="w-5 h-5 text-[var(--gg-brand)]" aria-hidden="true" />
              {tr('homeContinueTitle')}
            </h2>
            <button
              type="button"
              onClick={() => navigate('library')}
              className="text-sm font-semibold text-[var(--gg-brand)] hover:underline"
            >
              {tr('homeMyLibraryLink')}
            </button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {continueReading.map((item) => (
              <button
                key={item.storyId}
                type="button"
                onClick={() => navigate('reader', { storyId: item.storyId })}
                className="text-start rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-4 hover:border-[var(--gg-brand)] transition-colors"
              >
                <p className="font-literary font-bold text-[var(--gg-ink)] line-clamp-1">{item.title}</p>
                <p className="text-xs text-[var(--gg-muted)] mt-0.5">{item.author}</p>
                <div className="mt-3 flex items-center gap-3">
                  <div className="flex-1 h-1.5 rounded-full bg-[var(--gg-surface-alt)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--gg-brand)] rounded-full"
                      style={{ width: `${Math.min(100, Math.max(5, item.scrollPct))}%` }}
                    />
                  </div>
                  <span className="text-xs font-mono-num text-[var(--gg-muted)]">{Math.round(item.scrollPct)}%</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Error or Loading State */}
      {storiesLoading && stories.length === 0 && (
        <div className="grid md:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-52 rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] animate-pulse" />
          ))}
        </div>
      )}

      {!storiesLoading && storiesError && stories.length === 0 && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-8 text-center">
          <h2 className="font-literary text-xl font-bold mb-2">{tr('homeLoadErrorTitle')}</h2>
          <p className="text-sm text-[var(--gg-muted)] max-w-md mx-auto mb-5">{storiesError}</p>
          <button
            type="button"
            onClick={() => refreshStories()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            {tr('homeRetryBtn')}
          </button>
        </section>
      )}

      {!storiesLoading && !storiesError && stories.length === 0 && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-10 text-center">
          <h2 className="font-literary text-2xl font-bold mb-2">{tr('homeEmptyTitle')}</h2>
          <p className="text-sm text-[var(--gg-muted)] max-w-md mx-auto mb-5">
            {tr('homeEmptyBody')}
          </p>
          <button
            type="button"
            onClick={() => navigate('studio')}
            className="px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
          >
            {tr('homeWriteNewBtn')}
          </button>
        </section>
      )}

      {/* Featured & Editor's Choice */}
      {featuredStories.length > 0 && (
        <section>
          <div className="flex items-end justify-between gap-4 mb-5">
            <div>
              <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">{tr('homeFeaturedKicker')}</p>
              <h2 className="font-literary text-2xl md:text-3xl font-bold">{tr('homeFeaturedTitle')}</h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('discover')}
              className="text-sm font-semibold text-[var(--gg-brand)] hover:underline whitespace-nowrap"
            >
              {tr('homeSeeAll')}
            </button>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {featuredStories.map((s) => (
              <StoryCard key={s.id} story={s} />
            ))}
          </div>
        </section>
      )}

      {/* Admin-managed Ad Placement (hidden for Premium members) */}
      {homeAds.length > 0 && <AdSlot ads={homeAds} variant="banner" />}

      {/* Personalized Recommendations */}
      {recommendations.length > 0 && (
        <section>
          <div className="flex items-end justify-between gap-4 mb-5">
            <div>
              <p className="text-xs font-semibold text-[var(--gg-brand)] mb-1 inline-flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> {tr('homeForYouKicker')}
              </p>
              <h2 className="font-literary text-2xl font-bold">{tr('homeForYouTitle')}</h2>
            </div>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {recommendations.map((s) => (
              <StoryCard key={s.id} story={s} compact />
            ))}
          </div>
        </section>
      )}

      {/* Filterable Published Catalog & Series */}
      {stories.length > 0 && (
        <section>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-4">
            <div>
              <h2 className="font-literary text-2xl md:text-3xl font-bold">{tr('homeCatalogTitle')}</h2>
              <p className="text-xs text-[var(--gg-muted)] mt-1 tabular-nums">
                {tr('homeCatalogCount', { stories: filteredCatalog.length, series: grouped.series.length })}
              </p>
            </div>

            <select
              aria-label={tr('discoverSortLabel')}
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as 'latest' | 'popular' | 'liked')}
              className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3.5 py-2 text-sm text-[var(--gg-ink)] w-full sm:w-52"
            >
              <option value="latest">{tr('sortLatest')}</option>
              <option value="popular">{tr('sortPopular')}</option>
              <option value="liked">{tr('sortLiked')}</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-5">
            {STORY_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === cat
                    ? 'bg-[var(--gg-brand)] text-white'
                    : 'bg-[var(--gg-brand-soft)] text-[var(--gg-ink-soft)] hover:text-[var(--gg-brand)]'
                }`}
              >
                {localizeCategory(cat, uiLang)}
              </button>
            ))}
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {grouped.series.map((g) => (
              <SeriesCard key={g.key} group={g} />
            ))}
            {grouped.standalone.map((s) => (
              <StoryCard key={s.id} story={s} />
            ))}
          </div>
        </section>
      )}

      {/* Trending Ranking & Featured Writers */}
      {trendingStories.length > 0 && (
        <section className="grid lg:grid-cols-[1.2fr_0.8fr] gap-8 pt-4 border-t border-[var(--gg-line)]">
          <div>
            <h2 className="font-literary text-2xl font-bold mb-4">{tr('homeTrendingTitle')}</h2>
            <div className="divide-y divide-[var(--gg-line)] border-t border-b border-[var(--gg-line)]">
              {trendingStories.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => navigate('reader', { storyId: s.id })}
                  className="w-full py-3.5 flex items-start gap-4 text-start hover:bg-[var(--gg-brand-soft)]/50 px-2 rounded-lg transition-colors"
                >
                  <span className="font-mono-num text-lg font-bold text-[var(--gg-gold)] w-7 shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="font-literary font-bold text-[var(--gg-ink)] truncate">
                      {s.seriesTitle || s.title}
                    </p>
                    <p className="text-xs text-[var(--gg-muted)] mt-0.5 tabular-nums">
                      {s.author} · {localizeCategory(s.category, uiLang)}
                      {s.seriesKey && s.episodeNumber ? ` · ${tr('episodeLabel', { n: s.episodeNumber })}` : ''}
                      {` · ${tr('readsCount', { n: s.reads || 0 })}`}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <h2 className="font-literary text-2xl font-bold mb-4">{tr('homeWritersTitle')}</h2>
            <div className="divide-y divide-[var(--gg-line)] border-t border-b border-[var(--gg-line)]">
              {newWriters.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => navigate('author', { author: { id: w.id, name: w.name } })}
                  className="w-full py-3.5 flex items-center justify-between gap-3 text-start hover:bg-[var(--gg-brand-soft)]/50 px-2 rounded-lg transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--gg-ink)] truncate">{w.name}</p>
                    <p className="text-xs text-[var(--gg-muted)] tabular-nums">
                      {tr('writerCountMeta', { count: w.count, reads: w.reads })}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[var(--gg-brand)] shrink-0">{tr('homeProfileLink')}</span>
                </button>
              ))}
            </div>

            {sidebarAds.length > 0 && <AdSlot ads={sidebarAds} variant="sidebar" />}
          </div>
        </section>
      )}
    </div>
  );
};
