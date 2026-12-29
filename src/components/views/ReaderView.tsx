import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Heart,
  Share2,
  BadgeCheck,
  Crown,
  Volume2,
  Pause,
  Square,
  Maximize2,
  Minimize2,
  Flag,
  Star,
  List,
  Lock,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  MessageSquareReply,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  addStoryComment,
  deleteStoryComment,
  editStoryComment,
  fetchStoryById,
  fetchStoryComments,
  fetchStoryReviews,
  incrementStoryRead,
  submitStoryReview,
} from '../../firebase/service';
import type { ReaderFontFamily, ReaderWidth, Story, StoryComment, StoryReview } from '../../types';
import {
  canReadPaidStory,
  estimateReadingTime,
  filterEpisodesForSeries,
  formatStoryDate,
  getAuthorBadgeState,
  getCanonicalSeriesKey,
  getTableOfContents,
  isActivePremium,
  isAdminRole,
  isSafeHttpUrl,
} from '../../utils/storyUtils';
import {
  getOfflineStoriesMap,
  getPositionBookmark,
  savePositionBookmark,
  saveStoryOffline,
} from '../../utils/offlineCache';
import { audioReader, type TTSState } from '../../utils/tts';
import { friendlyFirebaseError } from '../../firebase/config';
import { callAiViaWorker } from '../../firebase/aiApi';
import { AdSlot } from '../ads/AdSlot';

export const ReaderView: React.FC = () => {
  const {
    activeStoryId,
    stories,
    settings,
    user,
    profile,
    publicProfiles,
    bookmarks,
    favorites,
    following,
    toggleFavorite,
    handleLikeStory,
    handleBookmarkStory,
    handleFollowWriter,
    handleShareStory,
    recordProgress,
    navigate,
    goBack,
    notify,
    askConfirm,
    askPrompt,
    openReportModal,
    openDonateModal,
    openPurchaseModal,
    myPurchases,
    requireAuth,
    ads,
  } = useApp();

  const [story, setStory] = useState<Story | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [comments, setComments] = useState<StoryComment[]>([]);
  const [reviews, setReviews] = useState<StoryReview[]>([]);
  const [commentText, setCommentText] = useState('');
  const [replyParentId, setReplyParentId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [scrollPct, setScrollPct] = useState(0);
  const [savedPos, setSavedPos] = useState(0);

  // Reader Typography Preferences
  const [showPrefs, setShowPrefs] = useState(false);
  const [showToc, setShowToc] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fontSize, setFontSize] = useState<number>(() => Number(localStorage.getItem('gg_reader_font') || 18));
  const [lineHeight, setLineHeight] = useState<number>(() => Number(localStorage.getItem('gg_reader_lh') || 1.9));
  const [fontFamily, setFontFamily] = useState<ReaderFontFamily>(
    () => (localStorage.getItem('gg_reader_ff') as ReaderFontFamily) || 'serif'
  );
  const [width, setWidth] = useState<ReaderWidth>(
    () => (localStorage.getItem('gg_reader_width') as ReaderWidth) || 'medium'
  );
  const [readerMode, setReaderMode] = useState<'default' | 'sepia' | 'dark'>(
    () => (localStorage.getItem('gg_reader_mode') as 'default' | 'sepia' | 'dark') || 'default'
  );

  // Audio TTS state
  const [ttsState, setTtsState] = useState<TTSState>('stopped');
  const [ttsRate, setTtsRate] = useState(1);

  // AI Recap state
  const [recapBusy, setRecapBusy] = useState(false);
  const [recapText, setRecapText] = useState('');
  const [recapHeading, setRecapHeading] = useState('');

  useEffect(() => {
    audioReader.setListener(setTtsState);
    return () => {
      audioReader.setListener(undefined);
      audioReader.stop();
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('gg_reader_font', String(fontSize));
    localStorage.setItem('gg_reader_lh', String(lineHeight));
    localStorage.setItem('gg_reader_ff', fontFamily);
    localStorage.setItem('gg_reader_width', width);
    localStorage.setItem('gg_reader_mode', readerMode);
  }, [fontSize, lineHeight, fontFamily, width, readerMode]);

  useEffect(() => {
    if (!activeStoryId) return;
    let active = true;
    setLoading(true);
    setError(null);
    setRecapText('');
    setRecapHeading('');
    audioReader.stop();

    const load = async () => {
      try {
        let fetched: Story | null = null;
        try {
          fetched = await fetchStoryById(activeStoryId);
        } catch {
          const cached = getOfflineStoriesMap()[activeStoryId];
          if (cached) fetched = cached;
        }
        if (!fetched) {
          if (active) setError('লেখাটি পাওয়া যায়নি।');
          return;
        }

        const isOwnerOrAdmin =
          user && (user.uid === fetched.authorId || isAdminRole(profile?.role));
        if ((fetched.hiddenByAdmin || fetched.status !== 'published') && !isOwnerOrAdmin) {
          if (active) setError('এই লেখাটি বর্তমানে প্রকাশের জন্য উন্মুক্ত নয়।');
          return;
        }

        if (active) {
          setStory(fetched);
          setSavedPos(getPositionBookmark(fetched.id));
          saveStoryOffline(fetched);
        }

        incrementStoryRead(activeStoryId).catch(() => {});

        const [cList, rList] = await Promise.all([
          fetchStoryComments(activeStoryId).catch(() => []),
          fetchStoryReviews(activeStoryId).catch(() => []),
        ]);
        if (active) {
          setComments(cList);
          setReviews(rList);
        }
      } catch (e) {
        if (active) setError(friendlyFirebaseError(e));
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [activeStoryId, profile?.role, user]);

  useEffect(() => {
    if (!story) return;
    let timer: number | undefined;
    const onScroll = () => {
      const top = window.scrollY || document.documentElement.scrollTop;
      const height = document.documentElement.scrollHeight - window.innerHeight;
      const pct = height > 0 ? Math.min(100, Math.max(0, Math.round((top / height) * 100))) : 100;
      setScrollPct(pct);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        recordProgress({
          storyId: story.id,
          seriesKey: story.seriesKey,
          episodeNumber: story.episodeNumber,
          title: story.title,
          author: story.author,
          scrollPct: pct,
          completed: pct >= 92,
          lastReadAt: Date.now(),
        });
      }, 600);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.clearTimeout(timer);
    };
  }, [story, recordProgress]);

  const siblings = useMemo(() => {
    if (!story?.seriesKey && !story?.seriesTitle) return [];
    const key = getCanonicalSeriesKey(story) || story.seriesKey;
    return filterEpisodesForSeries(stories, key);
  }, [stories, story]);

  const siblingIdx = siblings.findIndex((s) => s.id === story?.id);
  const prevEp = siblingIdx > 0 ? siblings[siblingIdx - 1] : null;
  const nextEp = siblingIdx >= 0 && siblingIdx < siblings.length - 1 ? siblings[siblingIdx + 1] : null;

  const toc = useMemo(() => (story ? getTableOfContents(story.body) : []), [story]);
  const { words, minutes } = useMemo(() => estimateReadingTime(story?.body || ''), [story?.body]);

  const hasPremium = isActivePremium(profile);

  // Paid stories/series strictly require purchase (or author/admin role), NOT Premium membership.
  const isLocked = !!(
    story &&
    !canReadPaidStory(
      story,
      user?.uid,
      profile?.role,
      myPurchases,
      siblings.map((ep) => ep.id)
    )
  );

  const storyTopAd = useMemo(() => {
    if (hasPremium) return null;
    return ads.find((a) => a.active && a.placement === 'story_top') || null;
  }, [ads, hasPremium]);

  const inlineAd = useMemo(() => {
    if (hasPremium) return null;
    return ads.find((a) => a.active && a.placement === 'story_inline') || null;
  }, [ads, hasPremium]);

  const avgRating = useMemo(() => {
    if (!reviews.length) return story?.averageRating || 0;
    return reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
  }, [reviews, story?.averageRating]);

  const canModerate = !!(user && story && (user.uid === story.authorId || isAdminRole(profile?.role)));

  const handleGenerateRecap = async () => {
    if (!story || isLocked || !requireAuth()) return;
    const usePrev = Boolean(prevEp && !prevEp.isPremium && prevEp.body);
    const target = usePrev ? prevEp! : story;
    setRecapBusy(true);
    try {
      const res = await callAiViaWorker(settings.paymentWorkerUrl, {
        task: 'recap',
        title: target.title,
        text: target.body,
        isPreviousEpisode: usePrev,
      });
      if (!res.ok || !res.recap) {
        notify(res.error || 'রিক্যাপ তৈরি করা যায়নি।', 'error');
        return;
      }
      setRecapHeading(
        usePrev
          ? `আগের পর্বের সংক্ষিপ্ত রিক্যাপ (পর্ব ${target.episodeNumber})`
          : 'এই লেখার সংক্ষিপ্ত সারাংশ'
      );
      setRecapText(res.recap);
    } finally {
      setRecapBusy(false);
    }
  };

  const handleSavePosition = () => {
    if (!story) return;
    savePositionBookmark(story.id, scrollPct);
    setSavedPos(scrollPct);
    notify(`পড়ার অবস্থান (${scrollPct}%) সংরক্ষিত হয়েছে।`, 'success');
  };

  const handleJumpSaved = () => {
    const targetY = (document.documentElement.scrollHeight - window.innerHeight) * (savedPos / 100);
    window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
  };

  const handleToggleFullscreen = () => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    if (next && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (!next && document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  };

  const handleAddComment = async () => {
    if (!story || !requireAuth() || !user || !profile) return;
    const text = commentText.trim();
    if (!text) return notify('মন্তব্য লিখুন।', 'warning');
    try {
      await addStoryComment(story.id, user.uid, profile.name, text, replyParentId);
      setCommentText('');
      setReplyParentId(null);
      setComments(await fetchStoryComments(story.id));
      notify('মন্তব্য প্রকাশ হয়েছে।', 'success');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  const handleEditComment = async (c: StoryComment) => {
    if (!story) return;
    const next = await askPrompt({
      title: 'মন্তব্য সম্পাদনা',
      message: 'আপনার মন্তব্য আপডেট করুন।',
      confirmText: 'সেভ করুন',
      inputLabel: 'মন্তব্য',
      inputPlaceholder: c.text,
    });
    if (!next || !next.trim()) return;
    try {
      await editStoryComment(story.id, c.id, next.trim());
      setComments(await fetchStoryComments(story.id));
      notify('মন্তব্য আপডেট হয়েছে।', 'success');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!story) return;
    const ok = await askConfirm({
      title: 'মন্তব্য মুছে ফেলবেন?',
      message: 'মুছে ফেলার পর এই মন্তব্যটি আর ফিরিয়ে আনা যাবে না।',
      confirmText: 'মুছুন',
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteStoryComment(story.id, commentId);
      setComments(await fetchStoryComments(story.id));
      notify('মন্তব্য মুছে ফেলা হয়েছে।', 'info');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  const handleSubmitReview = async () => {
    if (!story || !requireAuth() || !user || !profile) return;
    try {
      await submitStoryReview(story.id, user.uid, profile.name, reviewRating, reviewText.trim());
      setReviewText('');
      setReviews(await fetchStoryReviews(story.id));
      notify('আপনার রেটিং ও রিভিউ সংরক্ষিত হয়েছে।', 'success');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto py-12 space-y-4">
        <div className="h-8 w-40 rounded-lg bg-[var(--gg-surface)] animate-pulse" />
        <div className="h-12 w-3/4 rounded-lg bg-[var(--gg-surface)] animate-pulse" />
        <div className="h-96 rounded-2xl bg-[var(--gg-surface)] animate-pulse" />
      </div>
    );
  }

  if (error || !story) {
    return (
      <div className="max-w-xl mx-auto py-12 text-center rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-8">
        <h2 className="font-literary text-xl font-bold mb-2">{error || 'লেখাটি পাওয়া যায়নি।'}</h2>
        <button
          type="button"
          onClick={() => navigate('home')}
          className="mt-4 px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
        >
          হোমপেজে ফিরে যান
        </button>
      </div>
    );
  }

  const widthClass = width === 'narrow' ? 'max-w-xl' : width === 'wide' ? 'max-w-4xl' : 'max-w-2xl';
  const fontClass = fontFamily === 'sans' ? 'font-sans' : fontFamily === 'mono' ? 'font-mono-num' : 'font-literary';
  const surfaceStyle =
    readerMode === 'dark'
      ? 'bg-[#121b17] text-[#e9f1ec] border-[#25362e]'
      : readerMode === 'sepia'
        ? 'bg-[#fbf4e4] text-[#322618] border-[#dfd1b4]'
        : 'bg-[var(--gg-reader-bg)] text-[var(--gg-reader-ink)] border-[var(--gg-line)]';

  const topComments = comments.filter((c) => !c.parentId);
  const repliesByParent = new Map<string, StoryComment[]>();
  comments.filter((c) => c.parentId).forEach((c) => {
    const arr = repliesByParent.get(c.parentId!) || [];
    arr.push(c);
    repliesByParent.set(c.parentId!, arr);
  });

  const displayBody = isLocked
    ? story.previewText || story.body.slice(0, Math.min(700, Math.floor(story.body.length * 0.3)))
    : story.body;

  return (
    <div className="pb-16">
      {/* Reading Progress Bar */}
      <div className="fixed top-14 md:top-16 left-0 right-0 h-1 bg-black/5 z-30 pointer-events-none">
        <div
          className="h-full bg-[var(--gg-gold)] transition-[width] duration-150"
          style={{ width: `${scrollPct}%` }}
        />
      </div>

      <article className={`${isFullscreen ? 'max-w-5xl' : widthClass} mx-auto rounded-2xl border p-6 sm:p-10 mt-4 transition-colors ${surfaceStyle}`}>
        {/* Top Utility Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-5 mb-6 border-b border-current/10">
          <button
            type="button"
            onClick={() => goBack('home')}
            className="inline-flex items-center gap-1.5 text-sm font-medium opacity-80 hover:opacity-100"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            ফিরে যান
          </button>

          <div className="flex items-center gap-1.5">
            {toc.length > 0 && (
              <button
                type="button"
                onClick={() => setShowToc((v) => !v)}
                className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                aria-label="Toggle table of contents"
              >
                <List className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPrefs((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10"
              aria-label="Reading preferences"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              ফন্ট ও থিম
            </button>
            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Reading Preferences Drawer */}
        {showPrefs && (
          <div className="mb-6 p-4 rounded-xl border border-current/12 bg-black/4 space-y-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold opacity-70">থিম:</span>
                {(['default', 'sepia', 'dark'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setReaderMode(m)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize ${
                      readerMode === m ? 'bg-[var(--gg-brand)] text-white' : 'bg-black/5 hover:bg-black/10'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold opacity-70">ফন্ট:</span>
                <button
                  type="button"
                  onClick={() => setFontSize((s) => Math.max(14, s - 2))}
                  className="px-2.5 py-1 rounded-lg bg-black/5 hover:bg-black/10 text-xs font-bold"
                >
                  A-
                </button>
                <span className="font-mono-num text-xs w-10 text-center">{fontSize}px</span>
                <button
                  type="button"
                  onClick={() => setFontSize((s) => Math.min(28, s + 2))}
                  className="px-2.5 py-1 rounded-lg bg-black/5 hover:bg-black/10 text-xs font-bold"
                >
                  A+
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs">
                <span className="opacity-70 font-semibold">টাইপফেস:</span>
                <select
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value as ReaderFontFamily)}
                  className="rounded-lg border border-current/20 bg-transparent px-2 py-1 text-xs"
                >
                  <option value="serif">Serif (সাহিত্য)</option>
                  <option value="sans">Sans (আধুনিক)</option>
                  <option value="mono">Mono</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-xs">
                <span className="opacity-70 font-semibold">লাইন স্পেসিং:</span>
                <select
                  value={lineHeight}
                  onChange={(e) => setLineHeight(Number(e.target.value))}
                  className="rounded-lg border border-current/20 bg-transparent px-2 py-1 text-xs"
                >
                  <option value={1.6}>1.6</option>
                  <option value={1.9}>1.9</option>
                  <option value={2.2}>2.2</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-xs">
                <span className="opacity-70 font-semibold">প্রস্থ:</span>
                <select
                  value={width}
                  onChange={(e) => setWidth(e.target.value as ReaderWidth)}
                  className="rounded-lg border border-current/20 bg-transparent px-2 py-1 text-xs"
                >
                  <option value="narrow">Narrow</option>
                  <option value="medium">Medium</option>
                  <option value="wide">Wide</option>
                </select>
              </label>
            </div>
          </div>
        )}

        {/* Table of Contents */}
        {showToc && toc.length > 0 && (
          <div className="mb-6 p-4 rounded-xl border border-current/12 bg-black/4">
            <p className="text-xs font-semibold opacity-70 mb-2">সূচিপত্র (Table of Contents)</p>
            <ul className="space-y-1 text-sm">
              {toc.map((item) => (
                <li key={item.index}>{item.label}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Cover Image */}
        {story.coverUrl && isSafeHttpUrl(story.coverUrl) && (
          <div className="mb-6 aspect-[16/9] overflow-hidden rounded-xl bg-black/5">
            <img
              src={story.coverUrl}
              alt={story.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {/* Story Meta */}
        <div className="flex flex-wrap items-center gap-x-2 text-xs opacity-75 mb-2">
          <span className="font-semibold text-[var(--gg-gold)]">{story.category}</span>
          <span>·</span>
          <span>{story.lang}</span>
          <span>·</span>
          <span className="tabular-nums">{minutes} মিনিট পাঠ ({words} শব্দ)</span>
          {formatStoryDate(story.createdAt) && (
            <>
              <span>·</span>
              <span>{formatStoryDate(story.createdAt)}</span>
            </>
          )}
        </div>

        {story.seriesKey && (
          <p className="text-xs font-medium text-[var(--gg-brand)] mb-2 flex flex-wrap items-center gap-1.5">
            <span>
              {story.seriesTitle} · পর্ব {story.episodeNumber}
              {story.episodeTitle ? ` — ${story.episodeTitle}` : ''}
            </span>
            {story.isFinalEpisode && (
              <span className="font-bold text-[var(--gg-gold)]">· শেষ পর্ব (সমাপ্ত)</span>
            )}
          </p>
        )}

        <h1 className="font-literary text-3xl sm:text-4xl font-bold leading-tight text-balance">
          {story.title}
        </h1>

        <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pb-5 border-b border-current/10">
          <div className="flex items-center gap-2 text-sm">
            <span>লেখক:</span>
            <button
              type="button"
              onClick={() => navigate('author', { author: { id: story.authorId, name: story.author } })}
              className="font-semibold hover:underline inline-flex items-center gap-1"
            >
              {story.author}
              {getAuthorBadgeState(story.authorId, story.authorVerified, publicProfiles, user?.uid, profile).isVerified && (
                <BadgeCheck className="w-4 h-4 text-[var(--gg-info)]" aria-label="Verified badge" />
              )}
              {getAuthorBadgeState(story.authorId, story.authorVerified, publicProfiles, user?.uid, profile).isPremium && (
                <Crown className="w-4 h-4 text-[var(--gg-gold)]" aria-label="Premium member" />
              )}
            </button>
            <span className="opacity-60">·</span>
            <span className="opacity-75 tabular-nums">{story.reads || 0} পাঠ</span>
            {avgRating > 0 && (
              <>
                <span className="opacity-60">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums text-[var(--gg-gold)] font-semibold">
                  <Star className="w-3.5 h-3.5" fill="currentColor" /> {avgRating.toFixed(1)}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleFollowWriter(story.authorId, story.author)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                following.has(story.authorId)
                  ? 'bg-[var(--gg-brand-soft)] text-[var(--gg-brand)]'
                  : 'bg-[var(--gg-brand)] text-white hover:bg-[var(--gg-brand-hover)]'
              }`}
            >
              {following.has(story.authorId) ? 'ফলো করছেন' : 'ফলো করুন'}
            </button>
            <button
              type="button"
              onClick={() => openDonateModal({ authorId: story.authorId, authorName: story.author })}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] hover:opacity-85"
            >
              সহায়তা
            </button>
          </div>
        </div>

        {story.summary && (
          <p className="mt-5 text-sm italic opacity-80 leading-relaxed">{story.summary}</p>
        )}

        {!isLocked && (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={recapBusy}
              onClick={() => void handleGenerateRecap()}
              className="px-3.5 py-2 rounded-xl border border-current/15 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-50"
            >
              {recapBusy
                ? 'AI রিক্যাপ তৈরি হচ্ছে…'
                : prevEp && !prevEp.isPremium
                  ? `আগের পর্বের AI রিক্যাপ (পর্ব ${prevEp.episodeNumber})`
                  : 'AI সংক্ষিপ্ত রিক্যাপ'}
            </button>
          </div>
        )}

        {recapText && (
          <div className="mt-3 p-4 rounded-xl border border-current/15 bg-black/4 space-y-1.5 text-sm leading-relaxed">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--gg-brand)]">{recapHeading}</p>
              <button
                type="button"
                onClick={() => setRecapText('')}
                className="text-xs opacity-65 hover:opacity-100"
              >
                বন্ধ
              </button>
            </div>
            <p className="whitespace-pre-wrap">{recapText}</p>
          </div>
        )}

        {/* Audio TTS Player */}
        <div className="mt-6 p-3.5 rounded-xl bg-[var(--gg-brand-soft)] flex flex-wrap items-center gap-2.5 text-sm">
          <span className="inline-flex items-center gap-1.5 font-semibold text-xs mr-auto">
            <Volume2 className="w-4 h-4 text-[var(--gg-brand)]" aria-hidden="true" />
            {ttsState === 'playing'
              ? 'অডিও চলছে…'
              : ttsState === 'paused'
                ? 'বিরতি দেওয়া হয়েছে'
                : 'অডিওতে শুনুন'}
          </span>
          <button
            type="button"
            disabled={ttsState === 'playing' || !audioReader.isSupported() || isLocked}
            onClick={() =>
              audioReader.play(
                `${story.title}। লেখক ${story.author}। ${story.body}`,
                story.lang === 'English' ? 'en-US' : 'bn-BD',
                ttsRate
              )
            }
            className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold disabled:opacity-45"
          >
            শুনুন
          </button>
          <button
            type="button"
            disabled={ttsState !== 'playing'}
            onClick={() => audioReader.pause()}
            className="p-1.5 rounded-lg bg-black/10 disabled:opacity-40"
            aria-label="Pause audio"
          >
            <Pause className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={ttsState === 'stopped'}
            onClick={() => audioReader.stop()}
            className="p-1.5 rounded-lg bg-black/10 disabled:opacity-40"
            aria-label="Stop audio"
          >
            <Square className="w-4 h-4" />
          </button>
          <select
            aria-label="Audio playback speed"
            value={ttsRate}
            onChange={(e) => setTtsRate(Number(e.target.value))}
            className="rounded-lg border border-current/20 bg-transparent px-2 py-1 text-xs"
          >
            <option value={0.85}>0.85x</option>
            <option value={1}>1.0x</option>
            <option value={1.15}>1.15x</option>
            <option value={1.3}>1.3x</option>
          </select>
        </div>

        {/* Saved position jumper */}
        {savedPos > 5 && (
          <div className="mt-4 flex items-center justify-between text-xs px-3.5 py-2 rounded-lg bg-[var(--gg-gold-soft)]">
            <span>শেষ সংরক্ষিত অবস্থান: <strong className="font-mono-num">{savedPos}%</strong></span>
            <button type="button" onClick={handleJumpSaved} className="font-semibold text-[var(--gg-brand)] hover:underline">
              সেখানে যান →
            </button>
          </div>
        )}

        {/* Story Top Ad (between summary and main story body) */}
        {storyTopAd && <AdSlot ad={storyTopAd} variant="inline" className="mt-6" />}

        {/* Story Body */}
        <div
          className={`mt-8 whitespace-pre-wrap break-words ${fontClass}`}
          style={{ fontSize: `${fontSize}px`, lineHeight }}
        >
          {displayBody}
        </div>

        {/* Locked Paid Story / Series Gate */}
        {isLocked && (
          <div className="mt-8 p-6 rounded-2xl border border-[var(--gg-gold)]/45 bg-[var(--gg-gold-soft)] text-center space-y-3">
            <Lock className="w-7 h-7 mx-auto text-[var(--gg-gold)]" aria-hidden="true" />
            <h3 className="font-literary text-xl font-bold">
              {story.seriesKey ? 'এটি একটি পেইড সিরিজ' : 'এটি একটি পেইড লেখা'}
            </h3>
            <p className="text-sm opacity-85 max-w-md mx-auto">
              প্রিমিয়াম সদস্যপদ থাকলেও পেইড সিরিজ বা পেইড লেখা পড়তে হলে আলাদাভাবে কিনতে হবে।
              {story.price ? ` মূল্য: ৳${story.price}` : ''}
            </p>
            <button
              type="button"
              onClick={() => openPurchaseModal({ story, isSeries: !!story.seriesKey })}
              className="px-5 py-2.5 rounded-xl bg-[var(--gg-gold)] text-[#112e25] text-sm font-bold hover:opacity-90"
            >
              {story.price
                ? `৳${story.price} দিয়ে ${story.seriesKey ? 'সিরিজ কিনুন' : 'কিনুন'}`
                : story.seriesKey
                  ? 'পেইড সিরিজ কিনুন'
                  : 'লেখাটি কিনুন'}
            </button>
          </div>
        )}

        {/* Inline Ad Slot */}
        {inlineAd && <AdSlot ad={inlineAd} variant="inline" />}

        {/* Episode Navigation */}
        {story.seriesKey && (
          <div className="mt-10 pt-6 border-t border-current/10 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={!prevEp}
              onClick={() => prevEp && navigate('reader', { storyId: prevEp.id })}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-black/5 text-sm font-semibold disabled:opacity-35"
            >
              <ChevronLeft className="w-4 h-4" /> আগের পর্ব
            </button>
            <button
              type="button"
              onClick={() => navigate('series', { seriesKey: getCanonicalSeriesKey(story) || story.seriesKey! })}
              className="px-4 py-2 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-sm font-semibold"
            >
              সব পর্ব ({siblings.length})
            </button>
            <button
              type="button"
              disabled={!nextEp}
              onClick={() => nextEp && navigate('reader', { storyId: nextEp.id })}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-35"
            >
              {story.isFinalEpisode && !nextEp ? 'সমাপ্ত' : 'পরের পর্ব'} {!story.isFinalEpisode || nextEp ? <ChevronRight className="w-4 h-4" /> : null}
            </button>
          </div>
        )}

        {story.seriesKey && story.isFinalEpisode && (
          <div className="mt-6 rounded-2xl border border-[var(--gg-gold)]/45 bg-[var(--gg-gold-soft)]/70 px-5 py-4 text-center space-y-1">
            <p className="font-literary text-lg font-bold text-[var(--gg-ink)]">
              — সমাপ্ত —
            </p>
            <p className="text-xs text-[var(--gg-ink-soft)] leading-relaxed">
              এটি «{story.seriesTitle || story.title}» সিরিজের শেষ পর্ব। পড়ার জন্য ধন্যবাদ — নিচে আপনার রিভিউ বা মন্তব্য জানাতে পারেন।
            </p>
          </div>
        )}

        {/* Reader Interaction Bar */}
        <div className="mt-8 pt-6 border-t border-current/10 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleLikeStory(story.id)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-sm font-semibold"
          >
            <Heart className="w-4 h-4" aria-hidden="true" />
            লাইক ({story.likes || 0})
          </button>
          <button
            type="button"
            onClick={() => handleBookmarkStory(story)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black/5 text-sm font-semibold"
          >
            <Bookmark className="w-4 h-4" fill={bookmarks.has(story.id) ? 'currentColor' : 'none'} />
            {bookmarks.has(story.id) ? 'সংরক্ষিত' : 'সংরক্ষণ'}
          </button>
          <button
            type="button"
            onClick={() => {
              toggleFavorite(story.id);
              notify(favorites.has(story.id) ? 'প্রিয় তালিকা থেকে সরানো হয়েছে।' : 'প্রিয় তালিকায় যোগ হয়েছে।', 'success');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black/5 text-sm font-semibold"
          >
            <Star className="w-4 h-4" fill={favorites.has(story.id) ? 'currentColor' : 'none'} />
            প্রিয়
          </button>
          <button
            type="button"
            onClick={handleSavePosition}
            className="px-4 py-2 rounded-xl bg-black/5 text-sm font-semibold"
          >
            অবস্থান সেভ ({scrollPct}%)
          </button>
          <button
            type="button"
            onClick={() => handleShareStory(story.id, story.title)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black/5 text-sm font-semibold"
          >
            <Share2 className="w-4 h-4" aria-hidden="true" /> শেয়ার
          </button>
          <button
            type="button"
            onClick={() => openReportModal({ targetType: 'story', targetId: story.id, storyId: story.id, label: story.title })}
            className="ml-auto inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium text-[var(--gg-danger)] hover:bg-[var(--gg-danger-soft)]"
          >
            <Flag className="w-3.5 h-3.5" aria-hidden="true" /> রিপোর্ট
          </button>
        </div>

        {/* Ratings & Reviews */}
        <section className="mt-10 pt-6 border-t border-current/10 space-y-4">
          <h2 className="font-literary text-xl font-bold">রেটিং ও রিভিউ ({reviews.length})</h2>
          <div className="p-4 rounded-xl bg-black/4 space-y-3">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold mr-2">আপনার রেটিং:</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setReviewRating(n)}
                  aria-label={`Rate ${n} stars`}
                  className={n <= reviewRating ? 'text-[var(--gg-gold)]' : 'opacity-30'}
                >
                  <Star className="w-5 h-5" fill="currentColor" />
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              placeholder="গল্পটি সম্পর্কে আপনার অনুভূতি লিখুন…"
              className="w-full rounded-xl border border-current/15 bg-transparent px-3.5 py-2.5 text-sm"
            />
            <button
              type="button"
              onClick={handleSubmitReview}
              className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold"
            >
              রিভিউ জমা দিন
            </button>
          </div>
          <div className="space-y-3">
            {reviews.map((r) => (
              <div key={r.id} className="p-3.5 rounded-xl border border-current/10">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-bold">{r.name}</span>
                  <span className="text-[var(--gg-gold)] font-mono-num">{'★'.repeat(r.rating)}</span>
                </div>
                {r.text && <p className="text-sm opacity-90">{r.text}</p>}
              </div>
            ))}
          </div>
        </section>

        {/* Comments & Replies */}
        <section className="mt-10 pt-6 border-t border-current/10 space-y-4">
          <h2 className="font-literary text-xl font-bold">মন্তব্য ({comments.length})</h2>
          <div className="space-y-3">
            {topComments.map((c) => {
              const isOwner = user?.uid === c.uid;
              const replies = repliesByParent.get(c.id) || [];
              return (
                <div key={c.id} className="p-4 rounded-xl bg-black/4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold">
                      {c.name} {c.edited && <span className="text-xs font-normal opacity-60">(সম্পাদিত)</span>}
                    </p>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setReplyParentId(c.id)}
                        className="inline-flex items-center gap-1 opacity-75 hover:opacity-100"
                      >
                        <MessageSquareReply className="w-3.5 h-3.5" /> রিপ্লাই
                      </button>
                      {isOwner && (
                        <button type="button" onClick={() => handleEditComment(c)} className="opacity-75 hover:opacity-100">
                          এডিট
                        </button>
                      )}
                      {(canModerate || isOwner) && (
                        <button type="button" onClick={() => handleDeleteComment(c.id)} className="text-[var(--gg-danger)]">
                          মুছুন
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-sm leading-relaxed">{c.text}</p>
                  {replies.length > 0 && (
                    <div className="mt-2 pl-4 space-y-2 border-t border-current/10 pt-2">
                      {replies.map((rep) => (
                        <div key={rep.id} className="text-xs">
                          <span className="font-bold mr-1.5">{rep.name}:</span>
                          <span>{rep.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {topComments.length === 0 && (
              <p className="text-sm opacity-65">এখনো কোনো মন্তব্য নেই। প্রথম মন্তব্যটি আপনি লিখুন!</p>
            )}
          </div>

          <div className="space-y-2 pt-2">
            {replyParentId && (
              <div className="flex items-center justify-between text-xs text-[var(--gg-brand)]">
                <span>একটি মন্তব্যের রিপ্লাই লিখছেন</span>
                <button type="button" onClick={() => setReplyParentId(null)} className="underline">বাতিল</button>
              </div>
            )}
            <textarea
              rows={3}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="আপনার মন্তব্য লিখুন…"
              className="w-full rounded-xl border border-current/15 bg-transparent px-3.5 py-2.5 text-sm"
            />
            <button
              type="button"
              onClick={handleAddComment}
              className="px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
            >
              মন্তব্য পাঠান
            </button>
          </div>
        </section>
      </article>
    </div>
  );
};
