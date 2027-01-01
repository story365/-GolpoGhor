import React, { useMemo, useState } from 'react';
import { Search, SlidersHorizontal, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  filterAndSortStories,
  groupSeriesAndStandalone,
  isActivePremium,
  paginate,
  STORY_CATEGORIES,
  STORY_LANGUAGES,
  type SortMode,
} from '../../utils/storyUtils';
import { addRecentSearch, getRecentSearches } from '../../utils/offlineCache';
import { SeriesCard, StoryCard } from '../stories/StoryCard';
import { AdSlot } from '../ads/AdSlot';
import { buildAiCatalog, callAiViaWorker, type AiRecommendPick } from '../../firebase/aiApi';
import { localizeCategory } from '../../utils/i18n';

export const DiscoverView: React.FC = () => {
  const { stories, settings, ads, profile, user, openAuthModal, navigate, notify, uiLang, tr } = useApp();
  const [query, setQuery] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('q')?.trim() || '';
    } catch {
      return '';
    }
  });
  const [category, setCategory] = useState('সব');
  const [lang, setLang] = useState('সব');
  const [sort, setSort] = useState<SortMode>('latest');
  const [tierFilter, setTierFilter] = useState<'all' | 'free' | 'premium'>('all');
  const [page, setPage] = useState(1);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => getRecentSearches());
  const [aiMood, setAiMood] = useState('');
  const [aiRecBusy, setAiRecBusy] = useState(false);
  const [aiRecMessage, setAiRecMessage] = useState('');
  const [aiRecPicks, setAiRecPicks] = useState<AiRecommendPick[]>([]);

  const trendingTerms = useMemo(() => {
    if (settings.trendingSearchTerms?.length) return settings.trendingSearchTerms;
    const catSet = new Set(stories.map((s) => s.category).filter(Boolean));
    return [...catSet].slice(0, 6);
  }, [settings.trendingSearchTerms, stories]);

  const filtered = useMemo(
    () =>
      filterAndSortStories(stories, {
        search: query,
        category,
        lang,
        sort,
        onlyFree: tierFilter === 'free',
        onlyPremium: tierFilter === 'premium',
      }),
    [stories, query, category, lang, sort, tierFilter]
  );

  const grouped = useMemo(() => groupSeriesAndStandalone(filtered), [filtered]);
  const pagedStandalone = useMemo(() => paginate(grouped.standalone, page, 9), [grouped.standalone, page]);

  const discoverAds = useMemo(() => {
    if (isActivePremium(profile)) return [];
    return ads.filter((a) => a.active && a.placement === 'discover_banner');
  }, [ads, profile]);

  const commitSearch = (term: string) => {
    setQuery(term);
    setPage(1);
    if (term.trim()) {
      addRecentSearch(term);
      setRecentSearches(getRecentSearches());
    }
  };

  const handleAiRecommend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('login');
      notify('AI গল্প সাজেশন পেতে লগইন করুন।', 'info');
      return;
    }
    const mood = aiMood.trim();
    if (mood.length < 2) {
      notify('আপনার পছন্দের ধরন বা মুড লিখুন।', 'warning');
      return;
    }
    setAiRecBusy(true);
    try {
      const res = await callAiViaWorker(settings.paymentWorkerUrl, {
        task: 'recommend',
        mood,
        catalog: buildAiCatalog(stories, 35),
      });
      if (!res.ok) {
        notify(res.error || 'সাজেশন পাওয়া যায়নি।', 'error');
        return;
      }
      setAiRecMessage(res.message || '');
      setAiRecPicks(res.picks || []);
    } finally {
      setAiRecBusy(false);
    }
  };

  const storyById = useMemo(() => new Map(stories.map((s) => [s.id, s])), [stories]);

  return (
    <div className="space-y-8 pb-8">
      <div>
        <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">{tr('discoverKicker')}</p>
        <h1 className="font-literary text-3xl font-bold">{tr('discoverTitle')}</h1>
      </div>

      {/* Search & Filters Panel */}
      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-4">
        <div className="relative">
          <Search
            className="w-4 h-4 text-[var(--gg-muted)] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitSearch(query);
            }}
            placeholder={tr('discoverSearchPlaceholder')}
            aria-label={tr('discoverTitle')}
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] ps-10 pe-10 py-3 text-sm text-[var(--gg-ink)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => commitSearch('')}
              className="absolute end-3 top-1/2 -translate-y-1/2 text-[var(--gg-muted)] hover:text-[var(--gg-ink)]"
              aria-label={tr('discoverClearFilters')}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block">
            <span className="text-xs font-semibold text-[var(--gg-muted)] flex items-center gap-1 mb-1">
              <SlidersHorizontal className="w-3 h-3" aria-hidden="true" /> {tr('discoverCategoryLabel')}
            </span>
            <select
              value={category}
              onChange={(e) => { setCategory(e.target.value); setPage(1); }}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm text-[var(--gg-ink)]"
            >
              {STORY_CATEGORIES.map((c) => (
                <option key={c} value={c}>{localizeCategory(c, uiLang)}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-[var(--gg-muted)] block mb-1">{tr('discoverLanguageLabel')}</span>
            <select
              value={lang}
              onChange={(e) => { setLang(e.target.value); setPage(1); }}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm text-[var(--gg-ink)]"
            >
              <option value="সব">{tr('discoverAllLanguages')}</option>
              {STORY_LANGUAGES.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-[var(--gg-muted)] block mb-1">{tr('discoverSortLabel')}</span>
            <select
              value={sort}
              onChange={(e) => { setSort(e.target.value as SortMode); setPage(1); }}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm text-[var(--gg-ink)]"
            >
              <option value="latest">{tr('sortLatest')}</option>
              <option value="popular">{tr('sortPopular')}</option>
              <option value="liked">{tr('sortLiked')}</option>
              <option value="rated">{tr('sortRated')}</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-[var(--gg-muted)] block mb-1">{tr('discoverAccessLabel')}</span>
            <select
              value={tierFilter}
              onChange={(e) => { setTierFilter(e.target.value as 'all' | 'free' | 'premium'); setPage(1); }}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm text-[var(--gg-ink)]"
            >
              <option value="all">{tr('discoverAllAccess')}</option>
              <option value="free">{tr('discoverFreeOnly')}</option>
              <option value="premium">{tr('discoverPaidOnly')}</option>
            </select>
          </label>
        </div>

        {(trendingTerms.length > 0 || recentSearches.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-[var(--gg-line)] text-xs">
            {trendingTerms.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[var(--gg-muted)] font-semibold">{tr('discoverTrendingLabel')}</span>
                {trendingTerms.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => commitSearch(term)}
                    className="text-[var(--gg-brand)] hover:underline font-medium"
                  >
                    {localizeCategory(term, uiLang)}
                  </button>
                ))}
              </div>
            )}
            {recentSearches.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[var(--gg-muted)] font-semibold">{tr('discoverRecentLabel')}</span>
                {recentSearches.slice(0, 4).map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => commitSearch(term)}
                    className="text-[var(--gg-ink-soft)] hover:text-[var(--gg-brand)] hover:underline"
                  >
                    {term}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* AI Mood Story Recommendations */}
      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
        <div>
          <p className="text-xs font-semibold text-[var(--gg-brand)]">{tr('discoverAiTitle')}</p>
          <p className="text-xs text-[var(--gg-muted)] mt-0.5">
            {tr('discoverAiSubtitle')}
          </p>
        </div>
        <form onSubmit={handleAiRecommend} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={aiMood}
            onChange={(e) => setAiMood(e.target.value)}
            placeholder={tr('discoverAiPlaceholder')}
            className="flex-1 min-w-0 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm text-[var(--gg-ink)]"
          />
          <button
            type="submit"
            disabled={aiRecBusy}
            className="px-4 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold whitespace-nowrap disabled:opacity-50"
          >
            {aiRecBusy ? tr('discoverAiBusy') : tr('discoverAiBtn')}
          </button>
        </form>
        {(aiRecMessage || aiRecPicks.length > 0) && (
          <div className="pt-2 border-t border-[var(--gg-line)] space-y-2.5">
            {aiRecMessage && (
              <p className="text-sm text-[var(--gg-ink-soft)]">{aiRecMessage}</p>
            )}
            {aiRecPicks.length > 0 && (
              <div className="grid sm:grid-cols-2 gap-3">
                {aiRecPicks.map((pick) => {
                  const st = storyById.get(pick.storyId);
                  if (!st) return null;
                  return (
                    <button
                      key={pick.storyId}
                      type="button"
                      onClick={() => navigate('reader', { storyId: st.id })}
                      className="text-start p-3.5 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] hover:border-[var(--gg-brand)] transition-colors space-y-1"
                    >
                      <p className="font-semibold text-sm text-[var(--gg-ink)]">{st.title}</p>
                      <p className="text-xs text-[var(--gg-muted)]">{st.author} · {localizeCategory(st.category, uiLang)}</p>
                      <p className="text-xs text-[var(--gg-ink-soft)] leading-relaxed">{pick.reason}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {discoverAds.length > 0 && <AdSlot ads={discoverAds} variant="banner" />}

      {/* Results summary */}
      <div className="flex items-center justify-between text-sm text-[var(--gg-muted)] tabular-nums">
        <span>{tr('discoverResultsCount', { n: filtered.length })}</span>
        {(query || category !== 'সব' || lang !== 'সব' || tierFilter !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategory('সব');
              setLang('সব');
              setTierFilter('all');
              setPage(1);
            }}
            className="text-[var(--gg-brand)] font-semibold hover:underline"
          >
            {tr('discoverClearFilters')}
          </button>
        )}
      </div>

      {/* Series Results */}
      {grouped.series.length > 0 && (
        <section>
          <h2 className="font-literary text-xl font-bold mb-4">{tr('discoverSeriesHeading', { n: grouped.series.length })}</h2>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {grouped.series.map((g) => (
              <SeriesCard key={g.key} group={g} />
            ))}
          </div>
        </section>
      )}

      {/* Story Results */}
      {pagedStandalone.items.length > 0 ? (
        <section className="space-y-6">
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {pagedStandalone.items.map((s) => (
              <StoryCard key={s.id} story={s} />
            ))}
          </div>

          {pagedStandalone.totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                disabled={pagedStandalone.safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] text-sm font-medium disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4 rtl:rotate-180" /> {tr('discoverPrevPage')}
              </button>
              <span className="text-sm font-mono-num text-[var(--gg-muted)]">
                {pagedStandalone.safePage} / {pagedStandalone.totalPages}
              </span>
              <button
                type="button"
                disabled={pagedStandalone.safePage >= pagedStandalone.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] text-sm font-medium disabled:opacity-40"
              >
                {tr('discoverNextPage')} <ChevronRight className="w-4 h-4 rtl:rotate-180" />
              </button>
            </div>
          )}
        </section>
      ) : grouped.series.length === 0 ? (
        <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-10 text-center">
          <h2 className="font-literary text-xl font-bold mb-2">{tr('discoverNoMatchTitle')}</h2>
          <p className="text-sm text-[var(--gg-muted)]">
            {tr('discoverNoMatchBody')}
          </p>
        </div>
      ) : null}
    </div>
  );
};
