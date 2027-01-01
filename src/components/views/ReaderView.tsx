import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Heart,
  Share2,
  BadgeCheck,
  Crown,
  Volume2,
  Play,
  Pause,
  Square,
  SkipBack,
  SkipForward,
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
  Languages,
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
import { audioReader, type TTSSnapshot } from '../../utils/tts';
import { isFemaleVoiceName, isNaturalVoiceName } from '../../utils/ttsVoice';
import { friendlyFirebaseError } from '../../firebase/config';
import { callAiViaWorker } from '../../firebase/aiApi';
import { AdSlot } from '../ads/AdSlot';
import { UserAvatar } from '../ui/UserAvatar';
import {
  getBcp47ForLangName,
  getDefaultTranslateTarget,
  getTextDirForLangName,
  localizeCategory,
  TRANSLATE_TARGET_LANGS,
  type TranslateTargetLang,
} from '../../utils/i18n';
import { splitTextForTranslation } from '../../utils/translationUtils';
import { calculatePriceBreakdown, getBestSeriesDiscount } from '../../utils/promoUtils';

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
    discounts,
    uiLang,
    tr,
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
  const [ttsSnap, setTtsSnap] = useState<TTSSnapshot>(() => audioReader.getSnapshot());
  const [ttsRate, setTtsRate] = useState<number>(() => {
    const saved = Number(localStorage.getItem('gg_tts_rate') || 1);
    return Number.isFinite(saved) && saved >= 0.7 && saved <= 1.5 ? saved : 1;
  });
  const [ttsVoiceMap, setTtsVoiceMap] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('gg_tts_voice_map') || '{}') || {};
    } catch {
      return {};
    }
  });
  const [voicesTick, setVoicesTick] = useState(0);

  // AI Recap state
  const [recapBusy, setRecapBusy] = useState(false);
  const [recapText, setRecapText] = useState('');
  const [recapHeading, setRecapHeading] = useState('');

  // AI Story Translation state (in-memory cache keyed by storyId:targetLang)
  const [targetLang, setTargetLang] = useState<TranslateTargetLang>(() =>
    getDefaultTranslateTarget(undefined, uiLang)
  );
  const [translateBusy, setTranslateBusy] = useState(false);
  const [translateProgress, setTranslateProgress] = useState<{ done: number; total: number } | null>(null);
  const [activeTranslationKey, setActiveTranslationKey] = useState<string | null>(null);
  const [translationCache, setTranslationCache] = useState<
    Record<string, { lang: string; title: string; summary: string; text: string }>
  >({});

  useEffect(() => {
    audioReader.setSnapshotListener(setTtsSnap);
    const unsubVoices = audioReader.subscribeVoices(() => setVoicesTick((n) => n + 1));
    return () => {
      unsubVoices();
      audioReader.setSnapshotListener(undefined);
      audioReader.stop();
    };
  }, []);

  const ttsState = ttsSnap.state;
  const activeAudioLangName =
    activeTranslationKey && translationCache[activeTranslationKey]
      ? translationCache[activeTranslationKey].lang
      : story?.lang;
  const activeAudioBcp47 = getBcp47ForLangName(activeAudioLangName, uiLang);
  const activeAudioLangKey = activeAudioBcp47.split('-')[0].toLowerCase();
  const selectedVoiceUri = ttsVoiceMap[activeAudioLangKey] || '';
  const availableVoices = useMemo(
    () => audioReader.getVoicesForLang(activeAudioBcp47, true),
    [activeAudioBcp47, voicesTick]
  );
  const hasNaturalFemaleVoice = useMemo(
    () => availableVoices.some((v) => isFemaleVoiceName(v.name) && isNaturalVoiceName(v.name)),
    [availableVoices]
  );
  const selectedVoiceLabel = useMemo(() => {
    if (ttsSnap.activeVoiceName) return ttsSnap.activeVoiceName;
    if (selectedVoiceUri) {
      const found = availableVoices.find((v) => (v.voiceURI || v.name) === selectedVoiceUri);
      if (found) return found.name;
    }
    return availableVoices[0]?.name || '';
  }, [ttsSnap.activeVoiceName, selectedVoiceUri, availableVoices]);

  const handleChangeTtsRate = (nextRate: number) => {
    setTtsRate(nextRate);
    try {
      localStorage.setItem('gg_tts_rate', String(nextRate));
    } catch {
      // ignore storage errors
    }
    audioReader.setRate(nextRate);
  };

  const handleChangeTtsVoice = (nextUri: string) => {
    setTtsVoiceMap((prev) => {
      const updated = { ...prev };
      if (nextUri) updated[activeAudioLangKey] = nextUri;
      else delete updated[activeAudioLangKey];
      try {
        localStorage.setItem('gg_tts_voice_map', JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
      return updated;
    });
    audioReader.setVoice(nextUri || undefined);
  };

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
    setActiveTranslationKey(null);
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
    setTargetLang(getDefaultTranslateTarget(story?.lang, uiLang));
  }, [story?.id, story?.lang, uiLang]);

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

  const storyTopAds = useMemo(() => {
    if (hasPremium) return [];
    return ads.filter((a) => a.active && a.placement === 'story_top');
  }, [ads, hasPremium]);

  const inlineAds = useMemo(() => {
    if (hasPremium) return [];
    return ads.filter((a) => a.active && a.placement === 'story_inline');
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

  const handleTranslateStory = async () => {
    if (!story || isLocked || !requireAuth()) return;
    const cacheKey = `${story.id}:${targetLang}`;
    if (translationCache[cacheKey]) {
      setActiveTranslationKey(cacheKey);
      audioReader.stop();
      return;
    }
    setTranslateBusy(true);
    setTranslateProgress(null);
    try {
      const chunks = splitTextForTranslation(story.body, 6000);
      if (chunks.length === 0) {
        notify('অনুবাদের জন্য পর্যাপ্ত লেখা পাওয়া যায়নি।', 'warning');
        return;
      }
      if (chunks.length > 1) {
        setTranslateProgress({ done: 0, total: chunks.length });
      }
      let translatedTitle = story.title;
      let translatedSummary = story.summary || '';
      const translatedParts: string[] = [];

      for (let i = 0; i < chunks.length; i += 1) {
        const res = await callAiViaWorker(settings.paymentWorkerUrl, {
          task: 'translate_story',
          title: story.title,
          summary: i === 0 ? story.summary || '' : '',
          text: chunks[i],
          targetLang,
        });
        if (!res.ok || !res.translatedText) {
          notify(res.error || 'Could not translate story.', 'error');
          return;
        }
        if (i === 0) {
          translatedTitle = res.translatedTitle || story.title;
          translatedSummary = res.translatedSummary ?? (story.summary || '');
        }
        translatedParts.push(res.translatedText.trim());
        if (chunks.length > 1) {
          setTranslateProgress({ done: i + 1, total: chunks.length });
        }
      }

      setTranslationCache((prev) => ({
        ...prev,
        [cacheKey]: {
          lang: targetLang,
          title: translatedTitle,
          summary: translatedSummary,
          text: translatedParts.join('\n\n'),
        },
      }));
      setActiveTranslationKey(cacheKey);
      audioReader.stop();
      notify(tr('readerShowingTranslated', { lang: targetLang }), 'success');
    } finally {
      setTranslateBusy(false);
      setTranslateProgress(null);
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
        <h2 className="font-literary text-xl font-bold mb-2">{error || 'Story not found'}</h2>
        <button
          type="button"
          onClick={() => navigate('home')}
          className="mt-4 px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
        >
          {tr('readerGoHome')}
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

  const activeTranslation =
    !isLocked && activeTranslationKey ? translationCache[activeTranslationKey] || null : null;
  const displayTitle = activeTranslation?.title || story.title;
  const displaySummary = activeTranslation ? activeTranslation.summary : story.summary;
  const activeLangName = activeTranslation?.lang || story.lang;
  const displayDir = getTextDirForLangName(activeLangName);
  const displayBcp47 = getBcp47ForLangName(activeLangName, uiLang);
  const displayBody = isLocked
    ? story.previewText || story.body.slice(0, Math.min(700, Math.floor(story.body.length * 0.3)))
    : activeTranslation?.text || story.body;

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
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
            {tr('backBtn')}
          </button>

          <div className="flex items-center gap-1.5">
            {toc.length > 0 && (
              <button
                type="button"
                onClick={() => setShowToc((v) => !v)}
                className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                aria-label={tr('readerTocTitle')}
              >
                <List className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPrefs((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10"
              aria-label={tr('readerPrefsBtn')}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              {tr('readerPrefsBtn')}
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
                <span className="text-xs font-semibold opacity-70">{tr('readerThemeLabel')}</span>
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
                <span className="text-xs font-semibold opacity-70">{tr('readerFontLabel')}</span>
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
                <span className="opacity-70 font-semibold">{tr('readerTypefaceLabel')}</span>
                <select
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value as ReaderFontFamily)}
                  className="rounded-lg border border-current/20 bg-transparent px-2 py-1 text-xs"
                >
                  <option value="serif">Serif</option>
                  <option value="sans">Sans</option>
                  <option value="mono">Mono</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-xs">
                <span className="opacity-70 font-semibold">{tr('readerLineHeightLabel')}</span>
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
                <span className="opacity-70 font-semibold">{tr('readerWidthLabel')}</span>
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
            <p className="text-xs font-semibold opacity-70 mb-2">{tr('readerTocTitle')}</p>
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
          <span className="font-semibold text-[var(--gg-gold)]">{localizeCategory(story.category, uiLang)}</span>
          <span>·</span>
          <span>{story.lang}</span>
          <span>·</span>
          <span className="tabular-nums">{tr('minReadWords', { n: minutes, w: words })}</span>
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
              {story.seriesTitle} · {tr('episodeLabel', { n: story.episodeNumber || 1 })}
              {story.episodeTitle ? ` — ${story.episodeTitle}` : ''}
            </span>
            {story.isFinalEpisode && (
              <span className="font-bold text-[var(--gg-gold)]">· {tr('finalEpisode')} ({tr('completed')})</span>
            )}
          </p>
        )}

        <h1
          dir={displayDir}
          lang={displayBcp47}
          className="font-literary text-3xl sm:text-4xl font-bold leading-tight text-balance"
        >
          {displayTitle}
        </h1>

        <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pb-5 border-b border-current/10">
          <div className="flex items-center gap-2 text-sm">
            <span>{tr('readerAuthorLabel')}</span>
            <button
              type="button"
              onClick={() => navigate('author', { author: { id: story.authorId, name: story.author } })}
              className="font-semibold hover:underline inline-flex items-center gap-1.5"
            >
              <UserAvatar
                src={publicProfiles[story.authorId]?.avatarUrl}
                name={story.author}
                size="sm"
              />
              {story.author}
              {getAuthorBadgeState(story.authorId, story.authorVerified, publicProfiles, user?.uid, profile).isVerified && (
                <BadgeCheck className="w-4 h-4 text-[var(--gg-info)]" aria-label="Verified badge" />
              )}
              {getAuthorBadgeState(story.authorId, story.authorVerified, publicProfiles, user?.uid, profile).isPremium && (
                <Crown className="w-4 h-4 text-[var(--gg-gold)]" aria-label="Premium member" />
              )}
            </button>
            <span className="opacity-60">·</span>
            <span className="opacity-75 tabular-nums">{tr('readsCount', { n: story.reads || 0 })}</span>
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
              {following.has(story.authorId) ? tr('followingBtn') : tr('followBtn')}
            </button>
            <button
              type="button"
              onClick={() => openDonateModal({ authorId: story.authorId, authorName: story.author })}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] hover:opacity-85"
            >
              {tr('supportWriterBtn')}
            </button>
          </div>
        </div>

        {displaySummary && (
          <p
            dir={displayDir}
            lang={displayBcp47}
            className="mt-5 text-sm italic opacity-80 leading-relaxed"
          >
            {displaySummary}
          </p>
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
                ? tr('readerRecapBusy')
                : prevEp && !prevEp.isPremium
                  ? tr('readerRecapPrevBtn', { n: prevEp.episodeNumber || 1 })
                  : tr('readerRecapBtn')}
            </button>

            <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-current/15 px-2.5 py-1.5 text-xs">
              <Languages className="w-3.5 h-3.5 text-[var(--gg-brand)] shrink-0" aria-hidden="true" />
              <span className="font-semibold opacity-75">{tr('readerTranslateLabel')}</span>
              <select
                aria-label={tr('readerTranslateLabel')}
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value as TranslateTargetLang)}
                className="rounded-lg border border-current/20 bg-transparent px-2 py-1 text-xs font-medium"
              >
                {TRANSLATE_TARGET_LANGS.map((langOption) => (
                  <option key={langOption} value={langOption} className="text-[#18211d] bg-white">
                    {langOption}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={translateBusy}
                onClick={() => void handleTranslateStory()}
                className="px-2.5 py-1 rounded-lg bg-[var(--gg-brand)] text-white font-semibold disabled:opacity-50 whitespace-nowrap"
              >
                {translateBusy
                  ? translateProgress && translateProgress.total > 1
                    ? `${tr('readerTranslateBusy')} (${translateProgress.done}/${translateProgress.total})`
                    : tr('readerTranslateBusy')
                  : tr('readerTranslateBtn')}
              </button>
            </div>
          </div>
        )}

        {activeTranslation && (
          <div className="mt-3 px-3.5 py-2 rounded-xl bg-[var(--gg-brand-soft)] text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--gg-brand)]">
              {tr('readerShowingTranslated', { lang: activeTranslation.lang })}
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveTranslationKey(null);
                audioReader.stop();
              }}
              className="font-semibold underline text-[var(--gg-ink)] hover:text-[var(--gg-brand)]"
            >
              {tr('readerShowOriginal')}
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
                {tr('closeBtn')}
              </button>
            </div>
            <p className="whitespace-pre-wrap">{recapText}</p>
          </div>
        )}

        {/* Audio TTS Player */}
        <div className="mt-6 p-4 rounded-2xl bg-[var(--gg-brand-soft)] border border-[var(--gg-brand)]/15 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {ttsState === 'playing' ? (
                <div className="flex items-end gap-0.5 h-4 w-4 shrink-0" aria-hidden="true">
                  <span className="gg-audio-bar w-1 h-3 rounded-sm bg-[var(--gg-brand)]" style={{ animationDelay: '0ms' }} />
                  <span className="gg-audio-bar w-1 h-4 rounded-sm bg-[var(--gg-brand)]" style={{ animationDelay: '180ms' }} />
                  <span className="gg-audio-bar w-1 h-2.5 rounded-sm bg-[var(--gg-brand)]" style={{ animationDelay: '340ms' }} />
                </div>
              ) : (
                <Volume2 className="w-4 h-4 text-[var(--gg-brand)] shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight">
                  {ttsState === 'playing'
                    ? tr('readerAudioPlaying')
                    : ttsState === 'paused'
                      ? tr('readerAudioPaused')
                      : tr('readerAudioTitle')}
                </p>
                {selectedVoiceLabel && (
                  <p className="text-[11px] opacity-75 truncate mt-0.5">
                    {selectedVoiceLabel.replace(/^Microsoft\s+/i, '').replace(/\s+Online\s+\(Natural\)/i, '')}
                    {(ttsSnap.isFemaleVoice || isFemaleVoiceName(selectedVoiceLabel)) && (
                      <span className="ms-1.5 font-semibold text-[var(--gg-brand)]">
                        · {tr('readerAudioFemaleBadge')}
                      </span>
                    )}
                    {(ttsSnap.isNaturalVoice || isNaturalVoiceName(selectedVoiceLabel)) && (
                      <span className="ms-1.5 font-semibold text-[var(--gg-gold)]">
                        · {tr('readerAudioNaturalBadge')}
                      </span>
                    )}
                  </p>
                )}
              </div>
            </div>

            {ttsSnap.totalChunks > 0 && ttsState !== 'stopped' && (
              <span className="text-[11px] font-mono-num opacity-80 whitespace-nowrap">
                {tr('readerAudioProgress', { cur: ttsSnap.currentChunk, total: ttsSnap.totalChunks })}
              </span>
            )}
          </div>

          <div className="h-1.5 w-full rounded-full bg-current/10 overflow-hidden" aria-hidden="true">
            <div
              className="h-full rounded-full bg-[var(--gg-brand)] transition-[width] duration-300"
              style={{ width: `${ttsSnap.percent}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={ttsState === 'stopped' || ttsSnap.currentChunk <= 1}
                onClick={() => audioReader.skipPrev()}
                className="p-2 rounded-xl bg-black/8 dark:bg-white/10 hover:bg-black/15 disabled:opacity-35 transition-colors"
                aria-label={tr('readerAudioPrevSentence')}
                title={tr('readerAudioPrevSentence')}
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>

              {ttsState === 'playing' ? (
                <button
                  type="button"
                  onClick={() => audioReader.pause()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold hover:bg-[var(--gg-brand-hover)] transition-colors"
                >
                  <Pause className="w-3.5 h-3.5" />
                  {tr('readerAudioPause')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!audioReader.isSupported() || isLocked}
                  onClick={() => {
                    if (ttsState === 'paused') {
                      audioReader.resume();
                    } else {
                      audioReader.play(
                        `${displayTitle}. ${story.author}. ${displayBody}`,
                        displayBcp47,
                        {
                          rate: ttsRate,
                          voiceURI: selectedVoiceUri || undefined,
                          preferFemale: true,
                        }
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold hover:bg-[var(--gg-brand-hover)] disabled:opacity-45 transition-colors"
                >
                  <Play className="w-3.5 h-3.5" fill="currentColor" />
                  {ttsState === 'paused' ? tr('readerAudioResume') : tr('readerAudioListen')}
                </button>
              )}

              <button
                type="button"
                disabled={ttsState === 'stopped'}
                onClick={() => audioReader.stop()}
                className="p-2 rounded-xl bg-black/8 dark:bg-white/10 hover:bg-black/15 disabled:opacity-35 transition-colors"
                aria-label={tr('readerAudioStop')}
                title={tr('readerAudioStop')}
              >
                <Square className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                disabled={ttsState === 'stopped' || ttsSnap.currentChunk >= ttsSnap.totalChunks}
                onClick={() => audioReader.skipNext()}
                className="p-2 rounded-xl bg-black/8 dark:bg-white/10 hover:bg-black/15 disabled:opacity-35 transition-colors"
                aria-label={tr('readerAudioNextSentence')}
                title={tr('readerAudioNextSentence')}
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 ms-auto min-w-0 max-w-full">
              <select
                aria-label={tr('readerAudioSpeed')}
                value={ttsRate}
                onChange={(e) => handleChangeTtsRate(Number(e.target.value))}
                className="rounded-lg border border-current/20 bg-transparent px-2 py-1.5 text-xs font-medium tabular-nums"
              >
                <option value={0.8} className="text-[#18211d] bg-white">0.8x</option>
                <option value={0.9} className="text-[#18211d] bg-white">0.9x</option>
                <option value={1} className="text-[#18211d] bg-white">1.0x</option>
                <option value={1.1} className="text-[#18211d] bg-white">1.1x</option>
                <option value={1.25} className="text-[#18211d] bg-white">1.25x</option>
              </select>

              {availableVoices.length > 0 && (
                <select
                  aria-label={tr('readerAudioVoiceLabel')}
                  value={selectedVoiceUri}
                  onChange={(e) => handleChangeTtsVoice(e.target.value)}
                  className="rounded-lg border border-current/20 bg-transparent px-2 py-1.5 text-xs max-w-[190px] truncate"
                >
                  <option value="" className="text-[#18211d] bg-white">
                    {tr('readerAudioAutoVoice')}
                  </option>
                  {availableVoices.map((v) => {
                    const uri = v.voiceURI || v.name;
                    const shortName = v.name
                      .replace(/^Microsoft\s+/i, '')
                      .replace(/\s+Online\s+\(Natural\)/i, '')
                      .slice(0, 34);
                    const tags: string[] = [];
                    if (isFemaleVoiceName(v.name)) tags.push('♀');
                    if (isNaturalVoiceName(v.name)) tags.push('HD');
                    return (
                      <option key={uri} value={uri} className="text-[#18211d] bg-white">
                        {shortName}{tags.length ? ` (${tags.join(' ')})` : ''}
                      </option>
                    );
                  })}
                </select>
              )}
            </div>
          </div>

          {!hasNaturalFemaleVoice && (
            <p className="text-[11px] opacity-65">{tr('readerAudioNoVoiceHint')}</p>
          )}
        </div>

        {/* Saved position jumper */}
        {savedPos > 5 && (
          <div className="mt-4 flex items-center justify-between text-xs px-3.5 py-2 rounded-lg bg-[var(--gg-gold-soft)]">
            <span>{tr('readerSavedPos')} <strong className="font-mono-num">{savedPos}%</strong></span>
            <button type="button" onClick={handleJumpSaved} className="font-semibold text-[var(--gg-brand)] hover:underline">
              {tr('readerJumpSaved')}
            </button>
          </div>
        )}

        {/* Story Top Ad (between summary and main story body) */}
        {storyTopAds.length > 0 && <AdSlot ads={storyTopAds} variant="inline" className="mt-6" />}

        {/* Story Body */}
        <div
          dir={displayDir}
          lang={displayBcp47}
          className={`mt-8 whitespace-pre-wrap break-words ${fontClass}`}
          style={{ fontSize: `${fontSize}px`, lineHeight }}
        >
          {displayBody}
        </div>

        {/* Locked Paid Story / Series Gate */}
        {isLocked && (() => {
          const lockDiscount = getBestSeriesDiscount(discounts, {
            seriesKey: story.seriesKey || null,
            storyId: story.id,
          });
          const lockPricing = calculatePriceBreakdown({
            basePrice: Number(story.price) || 0,
            discount: lockDiscount,
          });
          return (
            <div className="mt-8 p-6 rounded-2xl border border-[var(--gg-gold)]/45 bg-[var(--gg-gold-soft)] text-center space-y-3">
              <Lock className="w-7 h-7 mx-auto text-[var(--gg-gold)]" aria-hidden="true" />
              <h3 className="font-literary text-xl font-bold">
                {story.seriesKey ? tr('readerLockedSeriesTitle') : tr('readerLockedStoryTitle')}
              </h3>
              {lockPricing.discountPercent > 0 && (
                <p className="inline-flex items-center gap-1.5 rounded-full bg-[var(--gg-gold)] text-[#10261e] px-3 py-0.5 text-xs font-bold">
                  {lockPricing.discountTitle || 'বিশেষ ছাড়'} · -{lockPricing.discountPercent}%
                </p>
              )}
              <p className="text-sm opacity-85 max-w-md mx-auto">
                {tr('readerLockedNote')}
                {lockPricing.finalAmount ? (
                  <>
                    {' '}· <strong className="tabular-nums">৳{lockPricing.finalAmount}</strong>
                    {lockPricing.totalSaved > 0 && (
                      <span className="ms-1.5 line-through opacity-65 tabular-nums">৳{lockPricing.originalAmount}</span>
                    )}
                  </>
                ) : null}
              </p>
              <button
                type="button"
                onClick={() => openPurchaseModal({ story, isSeries: !!story.seriesKey })}
                className="px-5 py-2.5 rounded-xl bg-[var(--gg-gold)] text-[#112e25] text-sm font-bold hover:opacity-90"
              >
                {lockPricing.finalAmount
                  ? `${tr('paidLabel')} · ৳${lockPricing.finalAmount}${lockPricing.discountPercent > 0 ? ` (-${lockPricing.discountPercent}%)` : ''}`
                  : tr('paidLabel')}
              </button>
            </div>
          );
        })()}

        {/* Inline Ad Slot */}
        {inlineAds.length > 0 && <AdSlot ads={inlineAds} variant="inline" />}

        {/* Episode Navigation */}
        {story.seriesKey && (
          <div className="mt-10 pt-6 border-t border-current/10 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={!prevEp}
              onClick={() => prevEp && navigate('reader', { storyId: prevEp.id })}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-black/5 text-sm font-semibold disabled:opacity-35"
            >
              <ChevronLeft className="w-4 h-4 rtl:rotate-180" /> {tr('readerPrevEpisode')}
            </button>
            <button
              type="button"
              onClick={() => navigate('series', { seriesKey: getCanonicalSeriesKey(story) || story.seriesKey! })}
              className="px-4 py-2 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-sm font-semibold"
            >
              {tr('readerAllEpisodesCount', { n: siblings.length })}
            </button>
            <button
              type="button"
              disabled={!nextEp}
              onClick={() => nextEp && navigate('reader', { storyId: nextEp.id })}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-35"
            >
              {story.isFinalEpisode && !nextEp ? tr('completed') : tr('readerNextEpisode')} {!story.isFinalEpisode || nextEp ? <ChevronRight className="w-4 h-4 rtl:rotate-180" /> : null}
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
            {tr('readerLikeBtn', { n: story.likes || 0 })}
          </button>
          <button
            type="button"
            onClick={() => handleBookmarkStory(story)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black/5 text-sm font-semibold"
          >
            <Bookmark className="w-4 h-4" fill={bookmarks.has(story.id) ? 'currentColor' : 'none'} />
            {bookmarks.has(story.id) ? tr('readerSavedBtn') : tr('readerSaveBtn')}
          </button>
          <button
            type="button"
            onClick={() => {
              toggleFavorite(story.id);
              notify(favorites.has(story.id) ? tr('libRemoveBtn') : tr('readerFavBtn'), 'success');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black/5 text-sm font-semibold"
          >
            <Star className="w-4 h-4" fill={favorites.has(story.id) ? 'currentColor' : 'none'} />
            {tr('readerFavBtn')}
          </button>
          <button
            type="button"
            onClick={handleSavePosition}
            className="px-4 py-2 rounded-xl bg-black/5 text-sm font-semibold"
          >
            {tr('readerSavePosBtn', { n: scrollPct })}
          </button>
          <button
            type="button"
            onClick={() => handleShareStory(story.id, story.title)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black/5 text-sm font-semibold"
          >
            <Share2 className="w-4 h-4" aria-hidden="true" /> {tr('shareBtn')}
          </button>
          <button
            type="button"
            onClick={() => openReportModal({ targetType: 'story', targetId: story.id, storyId: story.id, label: story.title })}
            className="ms-auto inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium text-[var(--gg-danger)] hover:bg-[var(--gg-danger-soft)]"
          >
            <Flag className="w-3.5 h-3.5" aria-hidden="true" /> {tr('readerReportBtn')}
          </button>
        </div>

        {/* Ratings & Reviews */}
        <section className="mt-10 pt-6 border-t border-current/10 space-y-4">
          <h2 className="font-literary text-xl font-bold">{tr('readerReviewsTitle', { n: reviews.length })}</h2>
          <div className="p-4 rounded-xl bg-black/4 space-y-3">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold me-2">{tr('readerYourRating')}</span>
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
              placeholder={tr('readerReviewPlaceholder')}
              className="w-full rounded-xl border border-current/15 bg-transparent px-3.5 py-2.5 text-sm"
            />
            <button
              type="button"
              onClick={handleSubmitReview}
              className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold"
            >
              {tr('readerSubmitReview')}
            </button>
          </div>
          <div className="space-y-3">
            {reviews.map((r) => (
              <div key={r.id} className="p-3.5 rounded-xl border border-current/10">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-bold inline-flex items-center gap-1.5">
                    <UserAvatar
                      src={publicProfiles[r.uid]?.avatarUrl}
                      name={r.name}
                      size="xs"
                    />
                    {r.name}
                  </span>
                  <span className="text-[var(--gg-gold)] font-mono-num">{'★'.repeat(r.rating)}</span>
                </div>
                {r.text && <p className="text-sm opacity-90">{r.text}</p>}
              </div>
            ))}
          </div>
        </section>

        {/* Comments & Replies */}
        <section className="mt-10 pt-6 border-t border-current/10 space-y-4">
          <h2 className="font-literary text-xl font-bold">{tr('readerCommentsTitle', { n: comments.length })}</h2>
          <div className="space-y-3">
            {topComments.map((c) => {
              const isOwner = user?.uid === c.uid;
              const replies = repliesByParent.get(c.id) || [];
              return (
                <div key={c.id} className="p-4 rounded-xl bg-black/4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold inline-flex items-center gap-1.5">
                      <UserAvatar
                        src={publicProfiles[c.uid]?.avatarUrl}
                        name={c.name}
                        size="xs"
                      />
                      <span>
                        {c.name} {c.edited && <span className="text-xs font-normal opacity-60">({tr('readerEditBtn')})</span>}
                      </span>
                    </p>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setReplyParentId(c.id)}
                        className="inline-flex items-center gap-1 opacity-75 hover:opacity-100"
                      >
                        <MessageSquareReply className="w-3.5 h-3.5" /> {tr('readerReplyBtn')}
                      </button>
                      {isOwner && (
                        <button type="button" onClick={() => handleEditComment(c)} className="opacity-75 hover:opacity-100">
                          {tr('readerEditBtn')}
                        </button>
                      )}
                      {(canModerate || isOwner) && (
                        <button type="button" onClick={() => handleDeleteComment(c.id)} className="text-[var(--gg-danger)]">
                          {tr('readerDeleteBtn')}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-sm leading-relaxed">{c.text}</p>
                  {replies.length > 0 && (
                    <div className="mt-2 ps-4 space-y-2 border-t border-current/10 pt-2">
                      {replies.map((rep) => (
                        <div key={rep.id} className="text-xs flex items-start gap-1.5">
                          <UserAvatar
                            src={publicProfiles[rep.uid]?.avatarUrl}
                            name={rep.name}
                            size="xs"
                            className="mt-0.5"
                          />
                          <div>
                            <span className="font-bold me-1.5">{rep.name}:</span>
                            <span>{rep.text}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {topComments.length === 0 && (
              <p className="text-sm opacity-65">{tr('readerNoComments')}</p>
            )}
          </div>

          <div className="space-y-2 pt-2">
            {replyParentId && (
              <div className="flex items-center justify-between text-xs text-[var(--gg-brand)]">
                <span>{tr('readerReplyBtn')}</span>
                <button type="button" onClick={() => setReplyParentId(null)} className="underline">{tr('readerCancelBtn')}</button>
              </div>
            )}
            <textarea
              rows={3}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={tr('readerCommentPlaceholder')}
              className="w-full rounded-xl border border-current/15 bg-transparent px-3.5 py-2.5 text-sm"
            />
            <button
              type="button"
              onClick={handleAddComment}
              className="px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
            >
              {tr('readerSendComment')}
            </button>
          </div>
        </section>
      </article>
    </div>
  );
};
