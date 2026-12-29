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

export const DiscoverView: React.FC = () => {
  const { stories, settings, ads, profile, user, openAuthModal, navigate, notify } = useApp();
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

  const discoverAd = useMemo(() => {
    if (isActivePremium(profile)) return null;
    return ads.find((a) => a.active && a.placement === 'discover_banner') || null;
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
        <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">অনুসন্ধান ও আবিষ্কার</p>
        <h1 className="font-literary text-3xl font-bold">গল্প, লেখক ও সিরিজ খুঁজুন</h1>
      </div>

      {/* Search & Filters Panel */}
      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-4">
        <div className="relative">
          <Search
            className="w-4 h-4 text-[var(--gg-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
            placeholder="শিরোনাম, লেখক, ধরন, ট্যাগ বা বিষয় লিখুন…"
            aria-label="Search stories, writers, genres, tags"
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] pl-10 pr-10 py-3 text-sm text-[var(--gg-ink)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => commitSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--gg-muted)] hover:text-[var(--gg-ink)]"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block">
            <span className="text-xs font-semibold text-[var(--gg-muted)] flex items-center gap-1 mb-1">
              <SlidersHorizontal className="w-3 h-3" aria-hidden="true" /> ধরন (Category)
            </span>
            <select
              value={category}
              onChange={(e) => { setCategory(e.target.value); setPage(1); }}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm text-[var(--gg-ink)]"
            >
              {STORY_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-[var(--gg-muted)] block mb-1">ভাষা (Language)</span>
            <select
              value={lang}
              onChange={(e) => { setLang(e.target.value); setPage(1); }}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm text-[var(--gg-ink)]"
            >
              <option value="সব">সব ভাষা</option>
              {STORY_LANGUAGES.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-[var(--gg-muted)] block mb-1">সাজানো (Sort)</span>
            <select
              value={sort}
              onChange={(e) => { setSort(e.target.value as SortMode); setPage(1); }}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm text-[var(--gg-ink)]"
            >
              <option value="latest">সাম্প্রতিক প্রকাশিত</option>
              <option value="popular">সবচেয়ে বেশি পঠিত</option>
              <option value="liked">সবচেয়ে বেশি লাইক</option>
              <option value="rated">সর্বোচ্চ রেটিং</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-[var(--gg-muted)] block mb-1">অ্যাক্সেস (Access)</span>
            <select
              value={tierFilter}
              onChange={(e) => { setTierFilter(e.target.value as 'all' | 'free' | 'premium'); setPage(1); }}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm text-[var(--gg-ink)]"
            >
              <option value="all">সব লেখা</option>
              <option value="free">বিনামূল্যে পঠনযোগ্য</option>
              <option value="premium">পেইড গল্প ও সিরিজ</option>
            </select>
          </label>
        </div>

        {(trendingTerms.length > 0 || recentSearches.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-[var(--gg-line)] text-xs">
            {trendingTerms.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[var(--gg-muted)] font-semibold">জনপ্রিয়:</span>
                {trendingTerms.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => commitSearch(term)}
                    className="text-[var(--gg-brand)] hover:underline font-medium"
                  >
                    {term}
                  </button>
                ))}
              </div>
            )}
            {recentSearches.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[var(--gg-muted)] font-semibold">সাম্প্রতিক:</span>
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
          <p className="text-xs font-semibold text-[var(--gg-brand)]">AI মুড সাজেশন (সবার জন্য)</p>
          <p className="text-xs text-[var(--gg-muted)] mt-0.5">
            কেমন গল্প পড়তে মন চাইছে লিখুন — গল্পঘরের প্রকাশিত লেখা থেকেই সেরা সাজেশন পাবেন।
          </p>
        </div>
        <form onSubmit={handleAiRecommend} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={aiMood}
            onChange={(e) => setAiMood(e.target.value)}
            placeholder="যেমন: বৃষ্টির রাতের রহস্যময় ছোটগল্প বা আবেগী প্রেমের গল্প…"
            className="flex-1 min-w-0 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm text-[var(--gg-ink)]"
          />
          <button
            type="submit"
            disabled={aiRecBusy}
            className="px-4 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold whitespace-nowrap disabled:opacity-50"
          >
            {aiRecBusy ? 'খুঁজছে…' : 'AI সাজেশন নিন'}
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
                      className="text-left p-3.5 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] hover:border-[var(--gg-brand)] transition-colors space-y-1"
                    >
                      <p className="font-semibold text-sm text-[var(--gg-ink)]">{st.title}</p>
                      <p className="text-xs text-[var(--gg-muted)]">{st.author} · {st.category}</p>
                      <p className="text-xs text-[var(--gg-ink-soft)] leading-relaxed">{pick.reason}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {discoverAd && <AdSlot ad={discoverAd} variant="banner" />}

      {/* Results summary */}
      <div className="flex items-center justify-between text-sm text-[var(--gg-muted)] tabular-nums">
        <span>{filtered.length}টি ফলাফল পাওয়া গেছে</span>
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
            ফিল্টার মুছুন
          </button>
        )}
      </div>

      {/* Series Results */}
      {grouped.series.length > 0 && (
        <section>
          <h2 className="font-literary text-xl font-bold mb-4">ধারাবাহিক সিরিজ ({grouped.series.length})</h2>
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
                <ChevronLeft className="w-4 h-4" /> আগের পৃষ্ঠা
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
                পরের পৃষ্ঠা <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </section>
      ) : grouped.series.length === 0 ? (
        <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-10 text-center">
          <h2 className="font-literary text-xl font-bold mb-2">কোনো মিল পাওয়া যায়নি</h2>
          <p className="text-sm text-[var(--gg-muted)]">
            অন্য কোনো শিরোনাম, লেখকের নাম বা ক্যাটাগরি দিয়ে চেষ্টা করুন।
          </p>
        </div>
      ) : null}
    </div>
  );
};
