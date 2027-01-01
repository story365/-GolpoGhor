import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  PenTool,
  BadgeCheck,
  Wallet,
  Eye,
  Heart,
  BookOpen,
  ImagePlus,
  Bold,
  Italic,
  Heading2,
  Quote,
  Lock,
  RefreshCw,
  Sparkles,
  Trash2,
  Loader2,
  TicketPercent,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  fetchMyStories,
  fetchMyVerificationRequest,
  fetchMyWithdrawals,
  fetchMyWriterEarnings,
  fetchStoryById,
  saveStoryDoc,
  submitVerificationRequest,
  submitWithdrawalRequest,
  updateSeriesPricing,
  uploadImageAsset,
} from '../../firebase/service';
import type { PaymentTransaction, Story, StoryStatus, VerificationRequest, WithdrawalRequest } from '../../types';
import {
  calculateWriterEarningsSummary,
  canPublishRole,
  estimateReadingTime,
  formatScheduledDateTime,
  formatStoryDate,
  fromDateTimeLocalValue,
  groupSeriesAndStandalone,
  hasVerificationBadge,
  isFutureScheduledTime,
  isPartEligible,
  isSafeHttpUrl,
  normalizeHttpUrl,
  seriesSlug,
  STORY_CATEGORIES,
  STORY_LANGUAGES,
  toDateTimeLocalValue,
  validateStoryPayload,
} from '../../utils/storyUtils';
import { friendlyFirebaseError } from '../../firebase/config';
import { callAiViaWorker, type AiPlotIdea } from '../../firebase/aiApi';
import { POSTER_STYLE_OPTIONS, type PosterStyleKey } from '../../utils/posterUtils';
import { WriterPromosSection } from '../studio/WriterPromosSection';

type StudioTab = 'dashboard' | 'editor' | 'stories' | 'promos' | 'verification' | 'earnings';

const AUTOSAVE_KEY = 'gg_writer_draft_autosave_v2';

export const WriterStudioView: React.FC = () => {
  const { user, profile, settings, editingStoryId, openAuthModal, notify, askConfirm, navigate, refreshStories, refreshDiscounts } = useApp();
  const [tab, setTab] = useState<StudioTab>(editingStoryId ? 'editor' : 'dashboard');
  const [myStories, setMyStories] = useState<Story[]>([]);
  const [loading, setLoading] = useState(false);

  // Editor state
  const [editId, setEditId] = useState<string | null>(editingStoryId);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('ছোটগল্প');
  const [lang, setLang] = useState('বাংলা');
  const [topic, setTopic] = useState('');
  const [tags, setTags] = useState('');
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [isEpisode, setIsEpisode] = useState(false);
  const [seriesTitle, setSeriesTitle] = useState('');
  const [episodeNumber, setEpisodeNumber] = useState<string>('1');
  const [episodeTitle, setEpisodeTitle] = useState('');
  const [isFinalEpisode, setIsFinalEpisode] = useState(false);
  const [isPremium, setIsPremium] = useState(false);
  const [price, setPrice] = useState<string>('0');
  const [scheduledAt, setScheduledAt] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [posterStyle, setPosterStyle] = useState<PosterStyleKey>('literary');
  const [generatingPoster, setGeneratingPoster] = useState(false);
  const [seriesPrices, setSeriesPrices] = useState<Record<string, string>>({});
  const [busySeriesKey, setBusySeriesKey] = useState<string | null>(null);

  // AI writing assistant state
  const [aiBusy, setAiBusy] = useState<'proofread' | 'titles' | 'summary' | 'ideas' | null>(null);
  const [aiCorrected, setAiCorrected] = useState<string | null>(null);
  const [aiTitles, setAiTitles] = useState<string[]>([]);
  const [aiSummaryDraft, setAiSummaryDraft] = useState<{ summary: string; tags: string[] } | null>(null);
  const [aiIdeas, setAiIdeas] = useState<AiPlotIdea[]>([]);

  // Verification state
  const [verStatement, setVerStatement] = useState('');
  const [verPortfolio, setVerPortfolio] = useState('');
  const [myVerReq, setMyVerReq] = useState<VerificationRequest | null>(null);
  const [submittingVer, setSubmittingVer] = useState(false);

  // Withdrawal & earnings state
  const [wdMethod, setWdMethod] = useState<'bkash' | 'nagad' | 'bank'>('bkash');
  const [wdAccount, setWdAccount] = useState('');
  const [wdAmount, setWdAmount] = useState('');
  const [myWithdrawals, setMyWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [myEarnings, setMyEarnings] = useState<PaymentTransaction[]>([]);
  const [earningsPermissionBlocked, setEarningsPermissionBlocked] = useState(false);

  const loadMine = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [storiesList, wdList, verReq, earningsRes] = await Promise.allSettled([
        fetchMyStories(user.uid),
        fetchMyWithdrawals(user.uid),
        fetchMyVerificationRequest(user.uid),
        fetchMyWriterEarnings(user.uid),
      ]);
      if (storiesList.status === 'fulfilled') setMyStories(storiesList.value);
      if (wdList.status === 'fulfilled') setMyWithdrawals(wdList.value);
      if (verReq.status === 'fulfilled') setMyVerReq(verReq.value);
      if (earningsRes.status === 'fulfilled') {
        setMyEarnings(earningsRes.value.transactions);
        setEarningsPermissionBlocked(earningsRes.value.permissionBlocked);
      }
    } catch {
      // Keep current list
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMine();
  }, [user?.uid]);

  useEffect(() => {
    if (tab === 'earnings' && user?.uid) {
      void loadMine();
    }
  }, [tab]);

  const populateEditorFromStory = (st: Story) => {
    setEditId(st.id);
    setTitle(st.title || '');
    setCategory(st.category || 'ছোটগল্প');
    setLang(st.lang || 'বাংলা');
    setTopic(st.topic || '');
    setTags((st.tags || []).join(', '));
    setSummary(st.summary || '');
    setBody(st.body || '');
    setCoverUrl(st.coverUrl || '');
    setIsEpisode(!!st.seriesKey);
    setSeriesTitle(st.seriesTitle || '');
    setEpisodeNumber(st.episodeNumber ? String(st.episodeNumber) : '1');
    setEpisodeTitle(st.episodeTitle || '');
    setIsFinalEpisode(!!st.isFinalEpisode);
    setIsPremium(!!st.isPremium);
    setPrice(st.price ? String(st.price) : '0');
    setScheduledAt(toDateTimeLocalValue(st.scheduledAt));
  };

  useEffect(() => {
    if (!editingStoryId) return;
    setTab('editor');
    setEditId(editingStoryId);
    fetchStoryById(editingStoryId).then((st) => {
      if (!st) return;
      populateEditorFromStory(st);
    }).catch(() => {});
  }, [editingStoryId]);

  // Restore local draft when creating new story
  useEffect(() => {
    if (editId) return;
    try {
      const saved = JSON.parse(localStorage.getItem(AUTOSAVE_KEY) || 'null');
      if (saved && (saved.title || saved.body) && !title && !body) {
        setTitle(saved.title || '');
        setSummary(saved.summary || '');
        setBody(saved.body || '');
        setCategory(saved.category || 'ছোটগল্প');
      }
    } catch {
      // Ignore
    }
  }, [editId]);

  // Debounced auto-save to localStorage
  useEffect(() => {
    if (editId || (!title && !body)) return;
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ title, summary, body, category, savedAt: Date.now() }));
      } catch {
        // Ignore
      }
    }, 1000);
    return () => window.clearTimeout(t);
  }, [editId, title, summary, body, category]);

  const stats = useMemo(() => {
    const published = myStories.filter((s) => s.status === 'published');
    const episodes = myStories.filter((s) => !!s.seriesKey);
    const totalReads = myStories.reduce((sum, s) => sum + (s.reads || 0), 0);
    const totalLikes = myStories.reduce((sum, s) => sum + (s.likes || 0), 0);
    const pending = myStories.filter((s) => s.status === 'pending');
    return { published: published.length, episodes: episodes.length, totalReads, totalLikes, pending: pending.length };
  }, [myStories]);

  const mySeriesGroups = useMemo(() => groupSeriesAndStandalone(myStories).series, [myStories]);

  const minWithdraw = Math.max(100, Math.round(Number(settings.minWithdrawalAmount) || 500));

  const earningsSummary = useMemo(
    () => calculateWriterEarningsSummary(myEarnings, myWithdrawals),
    [myEarnings, myWithdrawals]
  );

  const resetEditor = () => {
    setEditId(null);
    setTitle('');
    setSummary('');
    setBody('');
    setTopic('');
    setTags('');
    setCoverUrl('');
    setIsEpisode(false);
    setSeriesTitle('');
    setEpisodeNumber('1');
    setEpisodeTitle('');
    setIsFinalEpisode(false);
    setIsPremium(false);
    setPrice('0');
    setScheduledAt('');
    setAiCorrected(null);
    setAiTitles([]);
    setAiSummaryDraft(null);
    setAiIdeas([]);
    localStorage.removeItem(AUTOSAVE_KEY);
  };

  const runWriterAi = async (mode: 'proofread' | 'titles' | 'summary' | 'ideas') => {
    if (!user) return openAuthModal('login');
    const cleanBody = body.trim();
    const cleanTitle = title.trim();
    if (mode === 'proofread' && cleanBody.length < 15) {
      return notify('সংশোধনের জন্য অন্তত ১৫ অক্ষরের লেখা লিখুন।', 'warning');
    }
    if (mode === 'summary' && cleanBody.length < 40) {
      return notify('সারাংশ ও ট্যাগের জন্য অন্তত ৪০ অক্ষরের লেখা লিখুন।', 'warning');
    }
    if ((mode === 'titles' || mode === 'ideas') && cleanBody.length < 30 && cleanTitle.length < 3) {
      return notify('AI সাজেশনের জন্য গল্পের শিরোনাম বা কিছুটা অংশ লিখুন।', 'warning');
    }

    setAiBusy(mode);
    try {
      const taskMap = {
        proofread: 'proofread',
        titles: 'suggest_titles',
        summary: 'summarize_and_tags',
        ideas: 'plot_ideas',
      } as const;
      const res = await callAiViaWorker(settings.paymentWorkerUrl, {
        task: taskMap[mode],
        title: cleanTitle,
        text: cleanBody,
        category,
        lang,
      });
      if (!res.ok) {
        notify(res.error || 'AI সহায়তা পাওয়া যায়নি।', 'error');
        return;
      }
      if (mode === 'proofread' && res.correctedText) {
        setAiCorrected(res.correctedText);
        notify('সংশোধিত খসড়া প্রস্তুত! দেখে নিন ও চাইলে এডিটরে বসান।', 'success');
      } else if (mode === 'titles' && res.titles?.length) {
        setAiTitles(res.titles);
      } else if (mode === 'summary' && (res.summary || res.tags?.length)) {
        setAiSummaryDraft({ summary: res.summary || '', tags: res.tags || [] });
      } else if (mode === 'ideas' && res.ideas?.length) {
        setAiIdeas(res.ideas);
      } else {
        notify('কোনো সাজেশন পাওয়া যায়নি। আবার চেষ্টা করুন।', 'info');
      }
    } finally {
      setAiBusy(null);
    }
  };

  const applyFormat = (prefix: string, suffix = '') => {
    setBody((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : ' '}${prefix}শিরোনাম বা টেক্সট${suffix}`);
  };

  const handleCoverUpload = async (file: File | undefined) => {
    if (!file || !user) return;
    setUploadingCover(true);
    try {
      const url = await uploadImageAsset(`covers/${user.uid}`, file, settings.paymentWorkerUrl);
      setCoverUrl(url);
      notify('কভার ছবি আপলোড হয়েছে।', 'success');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleGenerateAiPoster = async () => {
    if (!user) return openAuthModal('login');
    const cleanTitle = title.trim();
    const cleanSummary = summary.trim();
    const cleanBody = body.trim();
    if (cleanTitle.length < 2 && cleanSummary.length < 15 && cleanBody.length < 20) {
      notify('AI পোস্টার তৈরির জন্য গল্পের শিরোনাম অথবা কিছুটা বিবরণ লিখুন।', 'warning');
      return;
    }
    setGeneratingPoster(true);
    try {
      const res = await callAiViaWorker(settings.paymentWorkerUrl, {
        task: 'generate_cover_poster',
        title: cleanTitle,
        summary: cleanSummary,
        text: cleanBody.slice(0, 1200),
        category,
        lang,
        posterStyle,
      });
      if (!res.ok || !res.posterUrl || !isSafeHttpUrl(res.posterUrl)) {
        notify(res.error || 'AI পোস্টার তৈরি করা যায়নি। একটু পরে আবার চেষ্টা করুন।', 'error');
        return;
      }
      setCoverUrl(res.posterUrl);
      notify('AI দিয়ে গল্পের পোস্টার তৈরি ও যুক্ত হয়েছে!', 'success');
    } finally {
      setGeneratingPoster(false);
    }
  };

  const handleSaveStory = async (status: StoryStatus) => {
    if (!user || !profile) return openAuthModal('login');
    if (!canPublishRole(profile.role)) {
      notify('গল্প প্রকাশ করতে Writer অ্যাকাউন্ট প্রয়োজন। অ্যাডমিনকে রিকোয়েস্ট করুন।', 'warning');
      return;
    }
    const epNum = isEpisode ? Number(episodeNumber) : null;
    const err = validateStoryPayload({
      title,
      body,
      category,
      topic,
      isEpisode,
      seriesTitle,
      episodeNumber: epNum,
      episodeTitle,
    });
    if (err) {
      notify(err, 'warning');
      return;
    }

    const rawSchedule = scheduledAt.trim();
    const isoScheduled = rawSchedule ? fromDateTimeLocalValue(rawSchedule) : null;
    if (rawSchedule && !isoScheduled) {
      notify('সঠিক প্রকাশের তারিখ ও সময় নির্বাচন করুন।', 'warning');
      return;
    }
    if (status === 'pending' && isoScheduled && !isFutureScheduledTime(isoScheduled)) {
      notify('সিডিউল করার সময় বর্তমান সময়ের পরের হতে হবে।', 'warning');
      return;
    }
    const cleanTags = tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 15);

    const trimmedSeriesTitle = seriesTitle.trim();
    let resolvedSeriesKey: string | null = null;
    if (isEpisode && isPartEligible(category)) {
      const targetSlug = seriesSlug(trimmedSeriesTitle);
      const canonicalKey = `${user.uid}__${targetSlug}`;
      const matchingExisting = myStories.filter(
        (s) => s.seriesKey && seriesSlug(s.seriesTitle || '') === targetSlug
      );
      if (matchingExisting.some((s) => s.seriesKey === canonicalKey)) {
        resolvedSeriesKey = canonicalKey;
      } else if (matchingExisting.length > 0) {
        const sortedExisting = [...matchingExisting].sort(
          (a, b) => (a.episodeNumber || 999999) - (b.episodeNumber || 999999)
        );
        resolvedSeriesKey = sortedExisting[0].seriesKey || canonicalKey;
      } else {
        resolvedSeriesKey = canonicalKey;
      }
    }

    setSaving(true);
    try {
      await saveStoryDoc(
        {
          title: title.trim(),
          body: body.trim(),
          summary: summary.trim(),
          category,
          lang,
          topic: category === 'অন্যান্য' ? topic.trim() : null,
          tags: cleanTags,
          coverUrl: coverUrl.trim() || null,
          seriesTitle: isEpisode && isPartEligible(category) ? trimmedSeriesTitle : null,
          seriesKey: resolvedSeriesKey,
          episodeNumber: isEpisode && isPartEligible(category) ? epNum : null,
          episodeTitle: isEpisode && isPartEligible(category) ? episodeTitle.trim() : null,
          isFinalEpisode: isEpisode && isPartEligible(category) ? isFinalEpisode : false,
          author: profile.name,
          authorId: user.uid,
          authorVerified: !!profile.verified,
          isPremium,
          price: isPremium ? Math.max(0, Number(price) || 0) : 0,
          scheduledAt: isoScheduled,
          status,
        },
        editId
      );
      localStorage.removeItem(AUTOSAVE_KEY);
      notify(
        status === 'draft'
          ? isoScheduled
            ? 'নির্ধারিত সময়সহ ড্রাফট সংরক্ষিত হয়েছে।'
            : 'ড্রাফট সংরক্ষিত হয়েছে।'
          : isoScheduled
            ? `রিভিউ-এর জন্য জমা দেওয়া হয়েছে (সিডিউল: ${formatScheduledDateTime(isoScheduled)})।`
            : 'রিভিউ-এর জন্য জমা দেওয়া হয়েছে। অ্যাডমিন অনুমোদনের পর প্রকাশিত হবে।',
        'success'
      );
      resetEditor();
      if (editingStoryId) {
        navigate('studio', { editId: null, replace: true });
      }
      await loadMine();
      void refreshStories();
      setTab('stories');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitVerification = async () => {
    if (!user || !profile) return;
    const stmt = verStatement.trim();
    if (stmt.length < 10) {
      return notify('কেন ভেরিফিকেশন চান তা অন্তত ১০ অক্ষরে বিস্তারিত লিখুন।', 'warning');
    }
    const normPortfolio = verPortfolio.trim() ? normalizeHttpUrl(verPortfolio) : '';
    if (normPortfolio && !isSafeHttpUrl(normPortfolio)) {
      return notify('পোর্টফোলিও লিংকটি সঠিক http:// বা https:// URL হতে হবে।', 'warning');
    }
    setSubmittingVer(true);
    try {
      await submitVerificationRequest({
        uid: user.uid,
        name: profile.name,
        email: profile.email,
        statement: stmt,
        ...(normPortfolio ? { portfolioUrl: normPortfolio } : {}),
      });
      setVerStatement('');
      setVerPortfolio('');
      notify('ভেরিফিকেশন আবেদন জমা হয়েছে।', 'success');
      await loadMine();
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setSubmittingVer(false);
    }
  };

  const handleWithdrawal = async () => {
    if (!user || !profile) return;
    const amt = Number(wdAmount);
    if (!wdAccount.trim() || !Number.isFinite(amt) || amt < minWithdraw) {
      return notify(`সঠিক অ্যাকাউন্ট তথ্য ও ন্যূনতম ৳${minWithdraw} পরিমাণ লিখুন।`, 'warning');
    }
    if (!earningsPermissionBlocked && amt > earningsSummary.available) {
      return notify(`আপনার উত্তোলনযোগ্য ব্যালেন্স ৳${earningsSummary.available}। এর বেশি উত্তোলন করা যাবে না।`, 'warning');
    }
    const masked =
      wdAccount.length > 4
        ? `${'*'.repeat(wdAccount.length - 4)}${wdAccount.slice(-4)}`
        : wdAccount;
    try {
      await submitWithdrawalRequest({
        writerId: user.uid,
        writerName: profile.name,
        method: wdMethod,
        accountMasked: masked,
        amount: amt,
      });
      setWdAccount('');
      setWdAmount('');
      notify('উইথড্র আবেদন জমা হয়েছে। যাচাইয়ের পর অ্যাডমিন অনুমোদন করবেন।', 'success');
      void loadMine();
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  const handleToggleSeriesPricing = async (seriesKey: string, makePaid: boolean) => {
    if (!user) return;
    const rawPrice = Number(seriesPrices[seriesKey] ?? 0);
    if (makePaid && (!Number.isFinite(rawPrice) || rawPrice < 10)) {
      return notify('পেইড সিরিজের জন্য ন্যূনতম ১০ টাকা মূল্য দিন।', 'warning');
    }
    setBusySeriesKey(seriesKey);
    try {
      const count = await updateSeriesPricing(user.uid, seriesKey, makePaid, makePaid ? rawPrice : 0);
      await Promise.all([loadMine(), refreshStories()]);
      notify(
        makePaid
          ? `এই সিরিজের ${count}টি পর্ব এখন Paid (৳${Math.round(rawPrice)}) করা হয়েছে।`
          : `এই সিরিজের ${count}টি পর্ব এখন Free করা হয়েছে।`,
        'success'
      );
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setBusySeriesKey(null);
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto py-14 text-center rounded-3xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-8 space-y-4">
        <PenTool className="w-10 h-10 mx-auto text-[var(--gg-brand)]" />
        <h1 className="font-literary text-3xl font-bold">রাইটার স্টুডিও</h1>
        <p className="text-sm text-[var(--gg-muted)]">
          গল্প লেখা, ধারাবাহিক পর্ব পরিচালনা, বিশ্লেষণ দেখা এবং ভেরিফিকেশন আবেদনের জন্য লগইন করুন।
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('login')}
          className="px-6 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
        >
          লগইন / রেজিস্ট্রেশন
        </button>
      </div>
    );
  }

  const eligible = isPartEligible(category);
  const { words, minutes } = estimateReadingTime(body);

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">Writer Studio 2.0</p>
          <h1 className="font-literary text-3xl font-bold flex items-center gap-2">
            লেখক ড্যাশবোর্ড
            {profile?.verified && <BadgeCheck className="w-6 h-6 text-[var(--gg-info)]" />}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => { resetEditor(); setTab('editor'); }}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold whitespace-nowrap"
        >
          <PenTool className="w-4 h-4" /> নতুন লেখা
        </button>
      </div>

      {!canPublishRole(profile?.role) && (
        <div className="rounded-xl border border-[var(--gg-gold)]/40 bg-[var(--gg-gold-soft)] p-4 text-sm text-[var(--gg-ink)]">
          আপনার বর্তমান অ্যাকাউন্টের ধরন: <strong>{profile?.role || 'reader'}</strong>। গল্প প্রকাশ করতে Writer অ্যাকাউন্ট প্রয়োজন—সাহায্য বা প্রোফাইল থেকে অ্যাডমিনকে অনুরোধ পাঠান।
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pb-1">
        {(
          [
            { id: 'dashboard', label: 'ড্যাশবোর্ড', icon: BarChart3 },
            { id: 'editor', label: editId ? 'লেখা সম্পাদনা' : 'নতুন লেখা', icon: PenTool },
            { id: 'stories', label: `আমার লেখা (${myStories.length})`, icon: BookOpen },
            { id: 'promos', label: 'ছাড় ও কুপন', icon: TicketPercent },
            { id: 'verification', label: 'ভেরিফিকেশন', icon: BadgeCheck },
            { id: 'earnings', label: 'আয় ও উত্তোলন', icon: Wallet },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                tab === t.id
                  ? 'bg-[var(--gg-brand)] text-white'
                  : 'bg-[var(--gg-brand-soft)] text-[var(--gg-ink-soft)]'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
            <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5">
              <p className="text-xs text-[var(--gg-muted)]">প্রকাশিত গল্প</p>
              <p className="text-3xl font-bold text-[var(--gg-brand)] mt-1">{stats.published}</p>
            </div>
            <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5">
              <p className="text-xs text-[var(--gg-muted)]">মোট পর্ব (Episodes)</p>
              <p className="text-3xl font-bold text-[var(--gg-ink)] mt-1">{stats.episodes}</p>
            </div>
            <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5">
              <p className="text-xs text-[var(--gg-muted)] flex items-center gap-1">
                <Eye className="w-3.5 h-3.5" /> মোট পাঠ
              </p>
              <p className="text-3xl font-bold text-[var(--gg-ink)] mt-1">{stats.totalReads}</p>
            </div>
            <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5">
              <p className="text-xs text-[var(--gg-muted)] flex items-center gap-1">
                <Heart className="w-3.5 h-3.5" /> মোট লাইক
              </p>
              <p className="text-3xl font-bold text-[var(--gg-gold)] mt-1">{stats.totalLikes}</p>
            </div>
          </div>

          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 md:p-6">
            <h2 className="font-literary text-xl font-bold mb-4">গল্পভিত্তিক পারফরম্যান্স</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[var(--gg-line)] text-xs text-[var(--gg-muted)]">
                  <tr>
                    <th className="py-2.5 pr-4">শিরোনাম</th>
                    <th className="py-2.5 pr-4">ধরন</th>
                    <th className="py-2.5 pr-4">স্ট্যাটাস</th>
                    <th className="py-2.5 pr-4 text-right">পাঠ</th>
                    <th className="py-2.5 text-right">লাইক</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--gg-line)] tabular-nums">
                  {myStories.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 pr-4 font-medium">{s.title}</td>
                      <td className="py-3 pr-4 text-[var(--gg-muted)]">{s.category}</td>
                      <td className="py-3 pr-4">{s.status}</td>
                      <td className="py-3 pr-4 text-right">{s.reads || 0}</td>
                      <td className="py-3 text-right">{s.likes || 0}</td>
                    </tr>
                  ))}
                  {!loading && myStories.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[var(--gg-muted)]">
                        এখনো কোনো লেখা তৈরি করেননি।
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {!profile?.verified && (
            <section className="rounded-2xl border border-[var(--gg-brand)]/30 bg-[var(--gg-brand-soft)] p-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-literary text-lg font-bold flex items-center gap-2 text-[var(--gg-brand)]">
                  <BadgeCheck className="w-5 h-5" />
                  ভেরিফিকেশন ব্যাজ পাওয়ার শর্তাবলি
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('verification')}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold"
                >
                  {myVerReq?.status === 'pending' ? 'আবেদনের অবস্থা দেখুন' : 'ভেরিফিকেশন আবেদন'}
                </button>
              </div>
              <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed whitespace-pre-line">
                {settings.verificationCriteria?.trim() ||
                  '• নিয়মিত মৌলিক গল্প বা ধারাবাহিক পর্ব প্রকাশ করুন।\n• প্রোফাইলে আপনার পরিচিতি ও লেখার বিবরণ পরিষ্কারভাবে দিন।\n• কোনো কপিরাইট লঙ্ঘন বা কমিউনিটি নীতিমালা ভঙ্গের রেকর্ড থাকা যাবে না।'}
              </p>
              {myVerReq?.status === 'pending' && (
                <p className="text-xs font-semibold text-[var(--gg-gold)]">
                  স্ট্যাটাস: আপনার আবেদনটি বর্তমানে অ্যাডমিন পর্যালোচনায় রয়েছে।
                </p>
              )}
              {(myVerReq?.status === 'rejected' || profile?.verificationStatus === 'rejected') && (
                <div className="rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] p-3 text-xs text-[var(--gg-danger)] space-y-1">
                  <p className="font-bold">পূর্বের ভেরিফিকেশন আবেদন প্রত্যাখ্যান করা হয়েছে</p>
                  {(myVerReq?.adminNote || profile?.verificationNote) && (
                    <p className="text-[var(--gg-ink)]">
                      <strong>কারণ:</strong> {myVerReq?.adminNote || profile?.verificationNote}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {tab === 'editor' && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 md:p-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--gg-line)]">
            <h2 className="font-literary text-xl font-bold">{editId ? 'লেখা সম্পাদনা করুন' : 'নতুন লেখা লিখুন'}</h2>
            <div className="flex items-center gap-2 sm:gap-3 text-xs text-[var(--gg-muted)] tabular-nums">
              <span>{words} শব্দ · {minutes} মি. পাঠ</span>
              {editId && (
                <button
                  type="button"
                  onClick={() => {
                    resetEditor();
                    if (editingStoryId) navigate('studio', { editId: null, replace: true });
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[var(--gg-line)] text-[var(--gg-ink-soft)] hover:text-[var(--gg-brand)] font-semibold"
                >
                  নতুন লেখা
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewOpen((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] font-semibold"
              >
                {previewOpen ? 'এডিটর দেখুন' : 'প্রিভিউ'}
              </button>
            </div>
          </div>

          {previewOpen ? (
            <article className="max-w-2xl mx-auto py-4 space-y-4">
              {coverUrl && isSafeHttpUrl(coverUrl) && (
                <div className="max-w-xs mx-auto aspect-[2/3] overflow-hidden rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface-alt)]">
                  <img
                    src={coverUrl}
                    alt={title || 'Story cover'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              <p className="text-xs text-[var(--gg-gold)] font-semibold">{category} · {lang}</p>
              <h1 className="font-literary text-3xl font-bold">{title || 'শিরোনামহীন লেখা'}</h1>
              {summary && <p className="text-sm italic text-[var(--gg-muted)]">{summary}</p>}
              <div className="font-literary text-lg leading-loose whitespace-pre-wrap pt-4 border-t border-[var(--gg-line)]">
                {body || 'আপনার গল্প এখানে দেখা যাবে…'}
              </div>
            </article>
          ) : (
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <label className="block">
                  <span className="text-xs font-semibold block mb-1.5">শিরোনাম *</span>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="গল্প বা পর্বের শিরোনাম"
                    className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs font-semibold block mb-1.5">ধরন (Category)</span>
                    <select
                      value={category}
                      onChange={(e) => {
                        setCategory(e.target.value);
                        if (!isPartEligible(e.target.value)) setIsEpisode(false);
                      }}
                      className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2.5 text-sm"
                    >
                      {STORY_CATEGORIES.slice(1).map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-xs font-semibold block mb-1.5">ভাষা</span>
                    <select
                      value={lang}
                      onChange={(e) => setLang(e.target.value)}
                      className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2.5 text-sm"
                    >
                      {STORY_LANGUAGES.map((l) => (
                        <option key={l} value={l}>{l}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              {category === 'অন্যান্য' && (
                <label className="block">
                  <span className="text-xs font-semibold block mb-1.5">বিষয় (অন্যান্য ক্যাটাগরির জন্য আবশ্যক) *</span>
                  <input
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="যেমন: ইতিহাস, সামাজিক ঘটনা, সায়েন্স ফিকশন"
                    className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
                  />
                </label>
              )}

              {eligible && (
                <div className="p-4 rounded-xl bg-[var(--gg-brand-soft)] space-y-3">
                  <label className="flex items-center gap-2.5 text-sm font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isEpisode}
                      onChange={(e) => setIsEpisode(e.target.checked)}
                      className="w-4 h-4 accent-[var(--gg-brand)]"
                    />
                    এটি একটি ধারাবাহিক সিরিজ / পর্ব আকারে প্রকাশ করুন
                  </label>
                  {isEpisode && (
                    <div className="grid sm:grid-cols-3 gap-3 pt-1">
                      <input
                        type="text"
                        list="gg-existing-series-list"
                        value={seriesTitle}
                        onChange={(e) => setSeriesTitle(e.target.value)}
                        placeholder="সিরিজের নাম"
                        className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3 py-2 text-sm"
                      />
                      <datalist id="gg-existing-series-list">
                        {mySeriesGroups.map((g) => (
                          <option key={g.key} value={g.title} />
                        ))}
                      </datalist>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={episodeNumber}
                        onChange={(e) => setEpisodeNumber(e.target.value)}
                        placeholder="পর্ব নম্বর (যেমন 1)"
                        className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3 py-2 text-sm"
                      />
                      <input
                        type="text"
                        value={episodeTitle}
                        onChange={(e) => setEpisodeTitle(e.target.value)}
                        placeholder="পর্বের নাম"
                        className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3 py-2 text-sm"
                      />
                    </div>
                  )}
                  {isEpisode && (
                    <label className="flex items-center gap-2.5 text-xs font-semibold text-[var(--gg-ink)] pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isFinalEpisode}
                        onChange={(e) => setIsFinalEpisode(e.target.checked)}
                        className="w-4 h-4 accent-[var(--gg-gold)]"
                      />
                      এটি এই সিরিজের শেষ পর্ব (সমাপ্ত) হিসেবে চিহ্নিত করুন
                    </label>
                  )}
                </div>
              )}

              <label className="block">
                <span className="text-xs font-semibold block mb-1.5">কীওয়ার্ড / ট্যাগ (কমা দিয়ে)</span>
                <input
                  type="text"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="রহস্য, গ্রামবাংলা, ভালোবাসা"
                  className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
                />
              </label>

              <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                  <div className="w-24 aspect-[2/3] shrink-0 rounded-xl overflow-hidden border border-[var(--gg-line)] bg-[var(--gg-surface-alt)] flex flex-col items-center justify-center text-[var(--gg-muted)] text-[11px] text-center p-2">
                    {coverUrl && isSafeHttpUrl(coverUrl) ? (
                      <img
                        src={coverUrl}
                        alt={title || 'গল্পের কভার'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <>
                        <ImagePlus className="w-5 h-5 mb-1 opacity-60" aria-hidden="true" />
                        <span>কভার নেই</span>
                      </>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[var(--gg-ink)]">গল্পের কভার ও AI পোস্টার</p>
                        <p className="text-[11px] text-[var(--gg-muted)]">
                          নিজের ছবি আপলোড করুন (সর্বোচ্চ 2MB) অথবা গল্পের শিরোনাম/সারাংশ থেকে এক ক্লিকেই AI পোস্টার বানান।
                        </p>
                      </div>
                      {coverUrl && (
                        <button
                          type="button"
                          onClick={() => setCoverUrl('')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[var(--gg-danger)] bg-[var(--gg-danger-soft)] hover:opacity-90"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> ছবি সরান
                        </button>
                      )}
                    </div>

                    <div className="grid sm:grid-cols-2 gap-2.5 items-end">
                      <label className="block">
                        <span className="text-[11px] font-semibold text-[var(--gg-muted)] block mb-1">
                          {uploadingCover ? 'আপলোড হচ্ছে…' : 'ফাইল আপলোড (PNG / JPG / WEBP)'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={uploadingCover || generatingPoster}
                          onChange={(e) => {
                            void handleCoverUpload(e.target.files?.[0]);
                            e.currentTarget.value = '';
                          }}
                          className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3 py-2 text-xs disabled:opacity-50"
                        />
                      </label>

                      <div className="flex flex-col gap-1">
                        <span className="text-[11px] font-semibold text-[var(--gg-muted)]">পোস্টারের স্টাইল (AI)</span>
                        <select
                          aria-label="AI পোস্টারের স্টাইল"
                          value={posterStyle}
                          onChange={(e) => setPosterStyle(e.target.value as PosterStyleKey)}
                          disabled={generatingPoster}
                          className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3 py-2 text-xs disabled:opacity-50"
                        >
                          {POSTER_STYLE_OPTIONS.map((opt) => (
                            <option key={opt.key} value={opt.key}>
                              {opt.label} — {opt.hint}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={generatingPoster || uploadingCover}
                        onClick={() => void handleGenerateAiPoster()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold hover:bg-[var(--gg-brand-hover)] disabled:opacity-50 transition-colors"
                      >
                        {generatingPoster ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {generatingPoster
                          ? 'পোস্টার তৈরি হচ্ছে…'
                          : coverUrl
                            ? 'AI দিয়ে নতুন পোস্টার বানান'
                            : 'AI পোস্টার তৈরি করুন'}
                      </button>
                      <span className="text-[11px] text-[var(--gg-muted)]">
                        পোস্টারটি টেক্সট-মুক্ত শিল্পকর্ম হিসেবে স্বয়ংক্রিয়ভাবে কভারে সেভ হবে।
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--gg-brand)]">AI লেখা সহায়ক (সবার জন্য)</p>
                    <p className="text-[11px] text-[var(--gg-muted)]">
                      বানান সংশোধন, শিরোনাম, সারাংশ-ট্যাগ ও পরের পর্বের আইডিয়া এক ক্লিকেই তৈরি করুন।
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(aiBusy)}
                      onClick={() => void runWriterAi('proofread')}
                      className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      {aiBusy === 'proofread' ? 'সংশোধন চলছে…' : 'বানান ঠিক করুন'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(aiBusy)}
                      onClick={() => void runWriterAi('titles')}
                      className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      {aiBusy === 'titles' ? 'খুঁজছে…' : 'শিরোনাম সাজেশন'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(aiBusy)}
                      onClick={() => void runWriterAi('summary')}
                      className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      {aiBusy === 'summary' ? 'তৈরি হচ্ছে…' : 'সারাংশ ও ট্যাগ'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(aiBusy)}
                      onClick={() => void runWriterAi('ideas')}
                      className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      {aiBusy === 'ideas' ? 'ভাবছে…' : 'পরের পর্বের আইডিয়া'}
                    </button>
                  </div>
                </div>

                {aiTitles.length > 0 && (
                  <div className="pt-2 border-t border-[var(--gg-line)] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-[var(--gg-ink)]">প্রস্তাবিত শিরোনাম (ক্লিক করে বসান):</p>
                      <button type="button" onClick={() => setAiTitles([])} className="text-[11px] text-[var(--gg-muted)] hover:underline">বাদ দিন</button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {aiTitles.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setTitle(t);
                            setAiTitles([]);
                            notify('শিরোনাম এডিটরে বসানো হয়েছে।', 'success');
                          }}
                          className="text-xs px-3 py-1.5 rounded-lg border border-[var(--gg-line)] bg-[var(--gg-surface)] text-[var(--gg-ink)] hover:border-[var(--gg-brand)] text-left"
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {aiSummaryDraft && (
                  <div className="pt-2 border-t border-[var(--gg-line)] space-y-2 text-xs">
                    {aiSummaryDraft.summary && (
                      <p className="text-[var(--gg-ink-soft)] leading-relaxed">
                        <strong>সারাংশ:</strong> {aiSummaryDraft.summary}
                      </p>
                    )}
                    {aiSummaryDraft.tags.length > 0 && (
                      <p className="text-[var(--gg-muted)]">
                        <strong>ট্যাগ:</strong> {aiSummaryDraft.tags.join(', ')}
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (aiSummaryDraft.summary) setSummary(aiSummaryDraft.summary);
                          if (aiSummaryDraft.tags.length) setTags(aiSummaryDraft.tags.join(', '));
                          setAiSummaryDraft(null);
                          notify('সারাংশ ও ট্যাগ বসানো হয়েছে।', 'success');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white font-semibold"
                      >
                        এডিটরে বসান
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiSummaryDraft(null)}
                        className="px-2.5 py-1.5 rounded-lg text-[var(--gg-muted)] hover:underline"
                      >
                        বাতিল
                      </button>
                    </div>
                  </div>
                )}

                {aiIdeas.length > 0 && (
                  <div className="pt-2 border-t border-[var(--gg-line)] space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-[var(--gg-ink)]">পরের পর্বের প্লট আইডিয়া:</p>
                      <button type="button" onClick={() => setAiIdeas([])} className="text-[11px] text-[var(--gg-muted)] hover:underline">বন্ধ</button>
                    </div>
                    <ul className="space-y-1.5 text-xs text-[var(--gg-ink-soft)]">
                      {aiIdeas.map((idea, idx) => (
                        <li key={idx} className="leading-relaxed">
                          <strong className="text-[var(--gg-ink)]">{idx + 1}. {idea.heading}:</strong> {idea.detail}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiCorrected && (
                  <div className="pt-2 border-t border-[var(--gg-line)] space-y-2 text-xs">
                    <p className="font-semibold text-[var(--gg-ink)]">সংশোধিত লেখা (মিলিয়ে দেখে তারপর বসান):</p>
                    <div className="max-h-56 overflow-y-auto rounded-lg border border-[var(--gg-line)] bg-[var(--gg-surface)] p-3 whitespace-pre-wrap leading-relaxed font-literary text-sm text-[var(--gg-ink)]">
                      {aiCorrected}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBody(aiCorrected);
                          setAiCorrected(null);
                          notify('সংশোধিত লেখা এডিটরে বসানো হয়েছে।', 'success');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white font-semibold"
                      >
                        মূল লেখায় বসান
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiCorrected(null)}
                        className="px-2.5 py-1.5 rounded-lg text-[var(--gg-muted)] hover:underline"
                      >
                        বাতিল
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <label className="block">
                <span className="text-xs font-semibold block mb-1.5">সংক্ষিপ্ত পরিচিতি (Summary)</span>
                <textarea
                  rows={2}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="পাঠকের আগ্রহ জাগাতে ২ লাইনের সারাংশ লিখুন"
                  className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
                />
              </label>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold">সম্পূর্ণ লেখা *</span>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => applyFormat('অধ্যায় ১: ')} className="p-1.5 rounded hover:bg-[var(--gg-brand-soft)]" title="Heading" aria-label="Insert chapter heading">
                      <Heading2 className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => applyFormat('**', '**')} className="p-1.5 rounded hover:bg-[var(--gg-brand-soft)]" title="Bold" aria-label="Insert bold text">
                      <Bold className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => applyFormat('_', '_')} className="p-1.5 rounded hover:bg-[var(--gg-brand-soft)]" title="Italic" aria-label="Insert italic text">
                      <Italic className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => applyFormat('“', '”')} className="p-1.5 rounded hover:bg-[var(--gg-brand-soft)]" title="Quote" aria-label="Insert quote">
                      <Quote className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <textarea
                  rows={14}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="আপনার গল্প লেখা শুরু করুন… (ড্রাফট স্বয়ংক্রিয়ভাবে ব্রাউজারে সেভ হয়)"
                  className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-4 py-3 text-base font-literary leading-relaxed"
                />
              </div>

              <div className="p-4 rounded-xl border border-[var(--gg-gold)]/35 bg-[var(--gg-gold-soft)]/50 space-y-3">
                <label className="flex items-center gap-2.5 text-sm font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPremium}
                    onChange={(e) => setIsPremium(e.target.checked)}
                    className="w-4 h-4 accent-[var(--gg-gold)]"
                  />
                  <Lock className="w-4 h-4 text-[var(--gg-gold)]" />
                  এটি একটি পেইড লেখা বা সিরিজ পর্ব করুন
                </label>
                {isPremium && (
                  <div className="grid sm:grid-cols-2 gap-3 items-center">
                    <label className="block">
                      <span className="text-xs font-semibold block mb-1">মূল্য (BDT)</span>
                      <input
                        type="number"
                        min={0}
                        step={5}
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        placeholder="যেমন: 50"
                        className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] px-3 py-2 text-sm"
                      />
                    </label>
                    <p className="text-xs text-[var(--gg-muted)] sm:pt-5">
                      পেইড লেখা বা সিরিজ পড়তে পাঠকদের আলাদাভাবে কিনতে হবে (প্রিমিয়াম সদস্যপদে এটি অন্তর্ভুক্ত নয়)। রাইটার ও অ্যাডমিনের জন্য সবসময় খোলা থাকে।
                    </p>
                  </div>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-4 items-end">
                <label className="block">
                  <span className="text-xs font-semibold block mb-1.5">প্রকাশের সময়সূচি (ঐচ্ছিক)</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="flex-1 min-w-0 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
                    />
                    {scheduledAt && (
                      <button
                        type="button"
                        onClick={() => setScheduledAt('')}
                        className="px-2.5 py-2 rounded-xl border border-[var(--gg-line)] text-xs text-[var(--gg-muted)] hover:text-[var(--gg-danger)] shrink-0"
                      >
                        বাদ
                      </button>
                    )}
                  </div>
                </label>
                <p className="text-xs text-[var(--gg-muted)] pb-2">
                  {scheduledAt
                    ? `নির্ধারিত সময়: ${formatScheduledDateTime(fromDateTimeLocalValue(scheduledAt)) || 'অবৈধ সময়'}`
                    : 'সিডিউলড পাবলিকেশনের জন্য Cloud Functions সক্রিয় থাকতে হবে।'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[var(--gg-line)]">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveStory('draft')}
                  className="px-5 py-2.5 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-sm font-semibold disabled:opacity-50"
                >
                  ড্রাফট রাখুন
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveStory('pending')}
                  className="px-6 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? 'জমা হচ্ছে…' : 'রিভিউ-এর জন্য জমা দিন'}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'stories' && (
        <div className="space-y-6">
          {mySeriesGroups.length > 0 && (
            <section className="rounded-2xl border border-[var(--gg-gold)]/35 bg-[var(--gg-surface)] p-5 md:p-6 space-y-4">
              <div>
                <h2 className="font-literary text-xl font-bold flex items-center gap-2">
                  <Lock className="w-5 h-5 text-[var(--gg-gold)]" />
                  আমার সিরিজসমূহ — Paid / Free করুন
                </h2>
                <p className="text-xs text-[var(--gg-muted)] mt-1">
                  যেকোনো সিরিজের সব পর্ব একসাথে পেইড অথবা ফ্রি করতে পারবেন। পেইড সিরিজ পড়তে পাঠককে আলাদাভাবে কিনতে হবে।
                </p>
              </div>
              <div className="divide-y divide-[var(--gg-line)]">
                {mySeriesGroups.map((g) => {
                  const anyPaid = g.episodes.some((ep) => ep.isPremium);
                  const currentPrice = g.episodes.find((ep) => ep.price)?.price || 0;
                  const inputVal = seriesPrices[g.key] ?? (currentPrice ? String(currentPrice) : '50');
                  return (
                    <div key={g.key} className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-literary font-bold text-lg truncate">{g.title}</p>
                        <p className="text-xs text-[var(--gg-muted)] tabular-nums">
                          {g.episodes.length}টি পর্ব · {anyPaid ? `Paid (৳${currentPrice})` : 'Free'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <input
                          type="number"
                          min={10}
                          step={5}
                          aria-label={`${g.title} price`}
                          value={inputVal}
                          onChange={(e) => setSeriesPrices((prev) => ({ ...prev, [g.key]: e.target.value }))}
                          placeholder="BDT"
                          className="w-24 rounded-lg border border-[var(--gg-line)] bg-[var(--gg-paper)] px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busySeriesKey === g.key}
                          onClick={() => handleToggleSeriesPricing(g.key, true)}
                          className="px-3 py-1.5 rounded-lg bg-[var(--gg-gold)] text-[#112e25] text-xs font-bold disabled:opacity-60"
                        >
                          পেইড সিরিজ করুন
                        </button>
                        {anyPaid && (
                          <button
                            type="button"
                            disabled={busySeriesKey === g.key}
                            onClick={() => handleToggleSeriesPricing(g.key, false)}
                            className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold disabled:opacity-60"
                          >
                            ফ্রি করুন
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 md:p-6 divide-y divide-[var(--gg-line)]">
            {myStories.map((s) => (
              <div key={s.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-literary font-bold text-lg flex items-center gap-2">
                    {s.title}
                    {s.isPremium && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--gg-gold)]">
                        <Lock className="w-3.5 h-3.5" /> {s.price ? `৳${s.price}` : 'Paid'}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[var(--gg-muted)] mt-0.5 tabular-nums">
                    {s.category} ·{' '}
                    {s.status === 'scheduled'
                      ? 'সিডিউলড'
                      : s.status === 'published'
                        ? 'প্রকাশিত'
                        : s.status === 'pending'
                          ? 'অপেক্ষমাণ'
                          : s.status === 'rejected'
                            ? 'রিজেক্টেড'
                            : 'ড্রাফট'}{' '}
                    · {s.reads || 0} পাঠ · {s.likes || 0} লাইক
                    {s.seriesKey ? ` · ${s.seriesTitle} / পর্ব ${s.episodeNumber}` : ''}
                    {s.seriesKey && s.isFinalEpisode ? ' · শেষ পর্ব (সমাপ্ত)' : ''}
                  </p>
                  {s.scheduledAt && s.status !== 'published' && (
                    <p className="text-xs text-[var(--gg-brand)] font-medium mt-0.5 tabular-nums">
                      প্রকাশের সময়সূচি: {formatScheduledDateTime(s.scheduledAt)}
                    </p>
                  )}
                  {s.status === 'rejected' && s.adminNote && (
                    <p className="text-xs text-[var(--gg-danger)] mt-1">অ্যাডমিন নোট: {s.adminNote}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {s.status === 'published' && (
                    <button
                      type="button"
                      onClick={() => navigate('reader', { storyId: s.id })}
                      className="px-3.5 py-1.5 rounded-lg border border-[var(--gg-line)] text-xs font-semibold"
                    >
                      দেখুন
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      populateEditorFromStory(s);
                      setTab('editor');
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold"
                  >
                    সম্পাদনা
                  </button>
                </div>
              </div>
            ))}
            {myStories.length === 0 && (
              <p className="text-sm text-[var(--gg-muted)] py-8 text-center">কোনো লেখা পাওয়া যায়নি।</p>
            )}
          </section>
        </div>
      )}

      {tab === 'verification' && (
        <section className="max-w-2xl rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-6 space-y-5">
          <h2 className="font-literary text-xl font-bold">লেখক ভেরিফিকেশন</h2>

          {/* Admin-managed Verification Criteria Note */}
          <div className="rounded-xl border border-[var(--gg-brand)]/30 bg-[var(--gg-brand-soft)] p-4 space-y-1.5">
            <p className="text-xs font-bold text-[var(--gg-brand)]">
              ভেরিফিকেশন পাওয়ার শর্তাবলি ও আবেদনের নিয়ম
            </p>
            <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed whitespace-pre-line">
              {settings.verificationCriteria?.trim() ||
                '• নিয়মিত মৌলিক গল্প বা ধারাবাহিক পর্ব প্রকাশ করুন।\n• প্রোফাইলে আপনার পরিচিতি ও লেখার বিবরণ পরিষ্কারভাবে দিন।\n• কোনো কপিরাইট লঙ্ঘন বা কমিউনিটি নীতিমালা ভঙ্গের রেকর্ড থাকা যাবে না।'}
            </p>
          </div>

          {hasVerificationBadge(profile) ? (
            <p className="text-sm text-[var(--gg-brand)] font-semibold flex items-center gap-2">
              <BadgeCheck className="w-5 h-5 text-[var(--gg-info)]" />
              {profile?.verified
                ? 'আপনার অ্যাকাউন্টটি Verified Writer হিসেবে স্বীকৃত।'
                : 'আপনার প্রিমিয়াম সদস্যপদ সক্রিয় থাকায় ভেরিফিকেশন ব্যাজ চালু আছে।'}
            </p>
          ) : (
            <>
              {myVerReq?.status === 'pending' && (
                <div className="rounded-xl border border-[var(--gg-gold)]/40 bg-[var(--gg-gold-soft)] p-4 text-sm space-y-1">
                  <p className="font-bold text-[var(--gg-gold)]">আপনার আবেদনটি পর্যালোচনাধীন রয়েছে</p>
                  <p className="text-xs text-[var(--gg-ink-soft)] whitespace-pre-line">{myVerReq.statement}</p>
                </div>
              )}

              {(myVerReq?.status === 'rejected' || profile?.verificationStatus === 'rejected') && (
                <div className="rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] p-4 text-sm space-y-1">
                  <p className="font-bold text-[var(--gg-danger)]">আপনার পূর্বের আবেদনটি প্রত্যাখ্যান করা হয়েছে</p>
                  {(myVerReq?.adminNote || profile?.verificationNote) && (
                    <p className="text-xs text-[var(--gg-ink)] leading-relaxed whitespace-pre-line">
                      <strong>অ্যাডমিন নোট / কারণ:</strong> {myVerReq?.adminNote || profile?.verificationNote}
                    </p>
                  )}
                  <p className="text-xs text-[var(--gg-muted)] pt-1">
                    উপরের শর্তাবলি পূরণ করে আপনি আবার নতুন আবেদন জমা দিতে পারবেন।
                  </p>
                </div>
              )}

              <p className="text-sm text-[var(--gg-muted)]">
                অ্যাডমিন রিভিউ-এর মাধ্যমে ভেরিফায়েড লেখক ব্যাজ পেতে আপনার পরিচিতি ও লেখালেখির তথ্য দিন।
              </p>
              <label className="block">
                <span className="text-xs font-semibold block mb-1.5">কেন ভেরিফিকেশন চান? * (কমপক্ষে ১০ অক্ষর)</span>
                <textarea
                  rows={3}
                  value={verStatement}
                  onChange={(e) => setVerStatement(e.target.value)}
                  placeholder="আপনার প্রকাশিত লেখা ও পরিচিতি সংক্ষেপে লিখুন…"
                  className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold block mb-1.5">পোর্টফোলিও বা সোশ্যাল লিংক (ঐচ্ছিক)</span>
                <input
                  type="url"
                  value={verPortfolio}
                  onChange={(e) => setVerPortfolio(e.target.value)}
                  placeholder="https://"
                  className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
                />
              </label>
              <button
                type="button"
                disabled={submittingVer}
                onClick={handleSubmitVerification}
                className="px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-60"
              >
                {submittingVer
                  ? 'জমা হচ্ছে…'
                  : myVerReq?.status === 'pending'
                    ? 'আবেদন আপডেট করুন'
                    : 'আবেদন জমা দিন'}
              </button>
            </>
          )}
        </section>
      )}

      {tab === 'promos' && user && (
        <WriterPromosSection
          ownerId={user.uid}
          seriesGroups={mySeriesGroups}
          myStories={myStories}
          refreshDiscounts={refreshDiscounts}
          notify={notify}
          askConfirm={askConfirm}
        />
      )}

      {tab === 'earnings' && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-literary text-xl font-bold">লেখক আয় ও উত্তোলন</h2>
              <p className="text-xs text-[var(--gg-muted)] mt-0.5">
                ন্যূনতম উত্তোলন পরিমাণ: <strong className="text-[var(--gg-ink)]">৳{minWithdraw}</strong>
              </p>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadMine()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] text-xs font-semibold hover:border-[var(--gg-brand)] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              রিফ্রেশ
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-4">
              <p className="text-xs text-[var(--gg-muted)]">মোট যাচাইকৃত আয়</p>
              <p className="text-2xl font-bold mt-1 text-[var(--gg-brand)]">৳{earningsSummary.totalEarned}</p>
            </div>
            <div className="rounded-xl border border-[var(--gg-brand)]/40 bg-[var(--gg-brand-soft)] p-4">
              <p className="text-xs text-[var(--gg-ink-soft)]">উত্তোলনযোগ্য ব্যালেন্স</p>
              <p className="text-2xl font-bold mt-1 text-[var(--gg-brand)]">৳{earningsSummary.available}</p>
            </div>
            <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-4">
              <p className="text-xs text-[var(--gg-muted)]">অপেক্ষমাণ উত্তোলন</p>
              <p className="text-2xl font-bold mt-1 text-[var(--gg-gold)]">৳{earningsSummary.pendingWithdraw}</p>
            </div>
            <div className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-4">
              <p className="text-xs text-[var(--gg-muted)]">উত্তোলন সম্পন্ন</p>
              <p className="text-2xl font-bold mt-1">৳{earningsSummary.paidOut}</p>
            </div>
          </div>

          {earningsPermissionBlocked && (
            <div className="p-4 rounded-xl border border-[var(--gg-gold)]/40 bg-[var(--gg-gold-soft)] text-xs leading-relaxed">
              <strong>নোট:</strong> পাঠকদের পেমেন্ট থেকে সরাসরি আয় হিসাব দেখতে অ্যাডমিনকে সর্বশেষ <code>firestore.rules</code> ডিপ্লয় করতে হবে। আপাতত আপনি নিচের ফর্ম থেকে উত্তোলনের আবেদন পাঠাতে পারবেন।
            </div>
          )}

          <div className="grid sm:grid-cols-3 gap-4 max-w-2xl">
            <label className="block">
              <span className="text-xs font-semibold block mb-1.5">মাধ্যম</span>
              <select
                value={wdMethod}
                onChange={(e) => setWdMethod(e.target.value as 'bkash' | 'nagad' | 'bank')}
                className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
              >
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="bank">Bank Transfer</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold block mb-1.5">নম্বর / অ্যাকাউন্ট (PIN নয়)</span>
              <input
                type="text"
                value={wdAccount}
                onChange={(e) => setWdAccount(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold block mb-1.5">পরিমাণ (BDT · ন্যূনতম ৳{minWithdraw})</span>
              <input
                type="number"
                min={minWithdraw}
                value={wdAmount}
                onChange={(e) => setWdAmount(e.target.value)}
                placeholder={String(minWithdraw)}
                className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={handleWithdrawal}
            className="px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold hover:opacity-90"
          >
            উইথড্র আবেদন পাঠান
          </button>

          <div className="pt-5 border-t border-[var(--gg-line)] space-y-3">
            <h3 className="font-literary text-lg font-bold">আমার যাচাইকৃত আয় ({myEarnings.length})</h3>
            {myEarnings.length === 0 ? (
              <p className="text-xs text-[var(--gg-muted)]">এখনো কোনো যাচাইকৃত ডোনেশন বা গল্প বিক্রির আয় নেই।</p>
            ) : (
              <div className="divide-y divide-[var(--gg-line)]">
                {myEarnings.map((tx) => (
                  <div key={tx.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm tabular-nums">
                    <div>
                      <p className="font-semibold">
                        {tx.type === 'donation' ? 'পাঠক সহায়তা' : 'গল্প / সিরিজ বিক্রি'} · {tx.userName || 'পাঠক'}
                      </p>
                      <p className="text-xs text-[var(--gg-muted)] font-mono-num">
                        {tx.provider}
                        {tx.referenceId ? ` · TrxID: ${tx.referenceId}` : ''}
                        {formatStoryDate(tx.createdAt) ? ` · ${formatStoryDate(tx.createdAt)}` : ''}
                      </p>
                    </div>
                    <span className="font-bold text-[var(--gg-brand)]">+৳{tx.amount}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-5 border-t border-[var(--gg-line)] space-y-3">
            <h3 className="font-literary text-lg font-bold">আমার উত্তোলন আবেদনসমূহ ({myWithdrawals.length})</h3>
            {myWithdrawals.length === 0 ? (
              <p className="text-xs text-[var(--gg-muted)]">এখনো কোনো উত্তোলন আবেদন করেননি।</p>
            ) : (
              <div className="divide-y divide-[var(--gg-line)]">
                {myWithdrawals.map((w) => (
                  <div key={w.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm tabular-nums">
                    <div>
                      <p className="font-semibold">৳{w.amount} · {w.method.toUpperCase()}</p>
                      <p className="text-xs text-[var(--gg-muted)]">{w.accountMasked}</p>
                    </div>
                    <span className="text-xs font-semibold text-[var(--gg-gold)]">{w.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
