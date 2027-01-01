import type { ReadingProgress, Story, UserRole } from '../types';

export const STORY_CATEGORIES = [
  'সব',
  'ছোটগল্প',
  'উপন্যাস',
  'কবিতা',
  'প্রেম',
  'Mystery',
  'Thriller',
  'সায়েন্স ফিকশন',
  'ইতিহাস',
  'অন্যান্য',
] as const;

export const STORY_LANGUAGES = ['বাংলা', 'English', 'हिन्दी', 'العربية', 'Español', '中文', 'Other'] as const;

export type SortMode = 'latest' | 'popular' | 'liked' | 'rated';

export function isPartEligible(category: string): boolean {
  return !['ছোটগল্প', 'কবিতা'].includes(category);
}

export function seriesSlug(value: string): string {
  return String(value || '')
    .normalize('NFC')
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{M}\p{N}\-_]/gu, '');
}

export function getCanonicalSeriesKey(
  story: Pick<Story, 'authorId' | 'seriesKey' | 'seriesTitle'>
): string | null {
  const titleSlug = story.seriesTitle ? seriesSlug(story.seriesTitle) : '';
  if (story.authorId && titleSlug) {
    return `${story.authorId}__${titleSlug}`;
  }
  const raw = String(story.seriesKey || '').trim();
  return raw || null;
}

export function filterEpisodesForSeries(stories: Story[], targetSeriesKey: string | null | undefined): Story[] {
  const rawTarget = String(targetSeriesKey || '').trim();
  if (!rawTarget) return [];
  const normTarget = rawTarget.normalize('NFC');
  const anchor = stories.find(
    (s) =>
      s.seriesKey === rawTarget ||
      String(s.seriesKey || '').trim().normalize('NFC') === normTarget ||
      getCanonicalSeriesKey(s) === normTarget
  );
  const canonTarget = anchor ? getCanonicalSeriesKey(anchor) : normTarget;
  return stories
    .filter((s) => {
      if (!s.seriesKey && !s.seriesTitle) return false;
      if (s.seriesKey === rawTarget) return true;
      if (String(s.seriesKey || '').trim().normalize('NFC') === normTarget) return true;
      const sCanon = getCanonicalSeriesKey(s);
      return Boolean(sCanon && canonTarget && sCanon === canonTarget);
    })
    .sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
}

export function estimateReadingTime(text: string): { words: number; minutes: number } {
  const cleaned = String(text || '').trim();
  if (!cleaned) return { words: 0, minutes: 0 };
  const words = cleaned.split(/\s+/).filter(Boolean).length;
  // Bengali/English mixed average comfortable reading speed ~180 wpm
  const minutes = Math.max(1, Math.ceil(words / 180));
  return { words, minutes };
}

export function getTimestampSeconds(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return value > 1e12 ? Math.floor(value / 1000) : value;
  if (typeof value === 'object' && value !== null) {
    const obj = value as { seconds?: number; toMillis?: () => number };
    if (typeof obj.seconds === 'number') return obj.seconds;
    if (typeof obj.toMillis === 'function') return Math.floor(obj.toMillis() / 1000);
  }
  return 0;
}

export function formatStoryDate(value: unknown, locale: 'bn' | 'en' = 'bn'): string {
  const secs = getTimestampSeconds(value);
  if (!secs) return '';
  try {
    return new Date(secs * 1000).toLocaleDateString(locale === 'bn' ? 'bn-BD' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export function parseScheduledTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return 0;
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value === 'object' && value !== null) {
    const obj = value as { seconds?: number; toMillis?: () => number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

export function toDateTimeLocalValue(value: unknown): string {
  const ms = parseScheduledTimestampMs(value);
  if (!ms) return '';
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromDateTimeLocalValue(localValue: string | null | undefined): string | null {
  const trimmed = String(localValue || '').trim();
  if (!trimmed) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = m[6] ? Number(m[6]) : 0;
  if (
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hour < 0 || hour > 23 ||
    minute < 0 || minute > 59 ||
    second < 0 || second > 59
  ) {
    return null;
  }
  const d = new Date(year, month - 1, day, hour, minute, second, 0);
  if (
    !Number.isFinite(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hour ||
    d.getMinutes() !== minute
  ) {
    return null;
  }
  return d.toISOString();
}

export function isFutureScheduledTime(value: unknown, nowMs: number = Date.now()): boolean {
  const ms = parseScheduledTimestampMs(value);
  return ms > nowMs;
}

export function isScheduledStoryDue(
  story: Pick<Story, 'status' | 'scheduledAt' | 'scheduledAtTs'>,
  nowMs: number = Date.now()
): boolean {
  if (story.status !== 'scheduled') return false;
  const ms =
    parseScheduledTimestampMs(story.scheduledAtTs) || parseScheduledTimestampMs(story.scheduledAt);
  return ms > 0 && ms <= nowMs;
}

export function isStoryPubliclyVisible(
  story: Pick<Story, 'status' | 'hiddenByAdmin' | 'scheduledAt' | 'scheduledAtTs'>,
  nowMs: number = Date.now()
): boolean {
  if (story.hiddenByAdmin === true) return false;
  if (story.status === 'published') return true;
  return isScheduledStoryDue(story, nowMs);
}

export function mergePublicStories(
  published: Story[],
  scheduledCandidates: Story[],
  nowMs: number = Date.now()
): Story[] {
  const byId = new Map<string, Story>();
  for (const s of published) {
    if (isStoryPubliclyVisible(s, nowMs)) byId.set(s.id, s);
  }
  for (const s of scheduledCandidates) {
    if (!byId.has(s.id) && isStoryPubliclyVisible(s, nowMs)) byId.set(s.id, s);
  }
  return Array.from(byId.values());
}

export function formatScheduledDateTime(value: unknown, locale: 'bn' | 'en' = 'bn'): string {
  const ms = parseScheduledTimestampMs(value);
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleString(locale === 'bn' ? 'bn-BD' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function isSafeHttpUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeHttpUrl(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function isNewerVersion(latest?: string | null, current?: string | null): boolean {
  const parse = (v?: string | null) =>
    String(v || '')
      .replace(/^v/i, '')
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const a = parse(latest);
  const b = parse(current);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i += 1) {
    const ai = a[i] || 0;
    const bi = b[i] || 0;
    if (ai > bi) return true;
    if (ai < bi) return false;
  }
  return false;
}

export function filterAndSortStories(
  stories: Story[],
  opts: {
    search?: string;
    category?: string;
    lang?: string;
    sort?: SortMode;
    onlyPremium?: boolean;
    onlyFree?: boolean;
  }
): Story[] {
  const q = (opts.search || '').trim().toLowerCase();
  const cat = opts.category || 'সব';
  const lang = opts.lang || 'সব';
  const sort = opts.sort || 'latest';

  const filtered = stories.filter((s) => {
    if (cat !== 'সব' && s.category !== cat) return false;
    if (lang !== 'সব' && s.lang !== lang) return false;
    if (opts.onlyPremium && !s.isPremium) return false;
    if (opts.onlyFree && s.isPremium) return false;
    if (!q) return true;
    const haystack = [
      s.title,
      s.author,
      s.category,
      s.lang,
      s.topic,
      s.summary,
      s.seriesTitle,
      ...(Array.isArray(s.tags) ? s.tags : []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  const arr = [...filtered];
  if (sort === 'popular') {
    return arr.sort((a, b) => (b.reads || 0) - (a.reads || 0));
  }
  if (sort === 'liked') {
    return arr.sort((a, b) => (b.likes || 0) - (a.likes || 0));
  }
  if (sort === 'rated') {
    return arr.sort((a, b) => (b.averageRating || 0) - (a.averageRating || 0));
  }
  return arr.sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
}

export interface SeriesGroup {
  key: string;
  title: string;
  author: string;
  authorId: string;
  authorVerified?: boolean;
  category: string;
  topic?: string | null;
  lang: string;
  coverUrl?: string | null;
  episodes: Story[];
  completed?: boolean;
  totalReads: number;
  totalLikes: number;
  latestUpdated: number;
}

export function isSeriesCompleted(episodes: { isFinalEpisode?: boolean | null }[]): boolean {
  return episodes.some((ep) => ep.isFinalEpisode === true);
}

export function groupSeriesAndStandalone(stories: Story[]): {
  series: SeriesGroup[];
  standalone: Story[];
} {
  const standalone: Story[] = [];
  const groups = new Map<string, Story[]>();

  for (const s of stories) {
    const canonKey = s.seriesKey || s.seriesTitle ? getCanonicalSeriesKey(s) : null;
    if (canonKey) {
      const list = groups.get(canonKey) || [];
      list.push(s);
      groups.set(canonKey, list);
    } else {
      standalone.push(s);
    }
  }

  const series: SeriesGroup[] = [];
  for (const [key, eps] of groups.entries()) {
    eps.sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
    const first = eps[0];
    series.push({
      key,
      title: first.seriesTitle || first.title,
      author: first.author,
      authorId: first.authorId,
      authorVerified: eps.some((e) => e.authorVerified),
      category: first.category,
      topic: first.topic,
      lang: first.lang,
      coverUrl: eps.find((e) => e.coverUrl)?.coverUrl || null,
      episodes: eps,
      completed: isSeriesCompleted(eps),
      totalReads: eps.reduce((acc, e) => acc + (e.reads || 0), 0),
      totalLikes: eps.reduce((acc, e) => acc + (e.likes || 0), 0),
      latestUpdated: Math.max(...eps.map((e) => getTimestampSeconds(e.updatedAt || e.createdAt))),
    });
  }

  return { series, standalone };
}

export function dedupeStoriesBySeries(
  stories: Story[],
  prefer: 'first_seen' | 'first_episode' = 'first_seen'
): Story[] {
  const bestEpisode = new Map<string, Story>();
  if (prefer === 'first_episode') {
    for (const s of stories) {
      const canonKey = s.seriesKey || s.seriesTitle ? getCanonicalSeriesKey(s) : null;
      if (!canonKey) continue;
      const cur = bestEpisode.get(canonKey);
      if (!cur || (Number(s.episodeNumber) || Infinity) < (Number(cur.episodeNumber) || Infinity)) {
        bestEpisode.set(canonKey, s);
      }
    }
  }

  const seen = new Set<string>();
  const result: Story[] = [];
  for (const s of stories) {
    const canonKey = s.seriesKey || s.seriesTitle ? getCanonicalSeriesKey(s) : null;
    const key = canonKey ? `series:${canonKey}` : `story:${s.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(canonKey && prefer === 'first_episode' ? bestEpisode.get(canonKey) || s : s);
  }
  return result;
}

export function buildRecommendations(
  stories: Story[],
  history: Record<string, ReadingProgress>,
  followedAuthorIds: Set<string>,
  limit = 6
): Story[] {
  const completedIds = new Set(
    Object.values(history)
      .filter((h) => h.completed)
      .map((h) => h.storyId)
  );
  const readStoryIds = new Set(Object.keys(history));
  const preferredCategories = new Map<string, number>();

  for (const s of stories) {
    if (readStoryIds.has(s.id)) {
      preferredCategories.set(s.category, (preferredCategories.get(s.category) || 0) + 1);
    }
  }

  const scored = stories
    .filter((s) => !completedIds.has(s.id))
    .map((s) => {
      let score = 0;
      score += (preferredCategories.get(s.category) || 0) * 10;
      if (followedAuthorIds.has(s.authorId)) score += 15;
      if (s.featured || s.editorsChoice) score += 8;
      score += Math.min(20, (s.reads || 0) / 50);
      score += Math.min(15, (s.likes || 0) / 10);
      score += (s.averageRating || 0) * 2;
      if (readStoryIds.has(s.id)) score -= 6;
      return { story: s, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((x) => x.story);
}

export function paginate<T>(items: T[], page: number, pageSize: number): {
  items: T[];
  totalPages: number;
  safePage: number;
} {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    totalPages,
    safePage,
  };
}

export function isStaffRole(role?: UserRole | null): boolean {
  return !!role && ['super_admin', 'admin', 'moderator', 'support'].includes(role);
}

export function isAdminRole(role?: UserRole | null): boolean {
  return !!role && ['super_admin', 'admin'].includes(role);
}

export function canPublishRole(role?: UserRole | null): boolean {
  return !!role && ['author', 'writer', 'admin', 'super_admin'].includes(role);
}

export function canModerateRole(role?: UserRole | null): boolean {
  return !!role && ['super_admin', 'admin', 'moderator'].includes(role);
}

export function canManageSupport(role?: UserRole | null): boolean {
  return !!role && ['super_admin', 'admin', 'support'].includes(role);
}

export function buildDirectThreadId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${trimmed.replace(/"/g, '""')}"`;
}

export function validateStoryPayload(input: {
  title: string;
  body: string;
  category: string;
  topic?: string;
  isEpisode?: boolean;
  seriesTitle?: string;
  episodeNumber?: number | null;
  episodeTitle?: string;
}): string | null {
  if (!input.title.trim()) return 'শিরোনাম লিখুন। (Title is required.)';
  if (input.title.trim().length > 200) return 'শিরোনাম ২০০ অক্ষরের মধ্যে হতে হবে।';
  if (!input.body.trim()) return 'সম্পূর্ণ লেখা লিখুন। (Story content is required.)';
  if (input.body.trim().length > 100000) return 'লেখার দৈর্ঘ্য সীমা অতিক্রম করেছে।';
  if (input.category === 'অন্যান্য' && !(input.topic || '').trim()) {
    return 'অন্যান্য ক্যাটাগরির জন্য বিষয় লিখুন।';
  }
  if (input.isEpisode && isPartEligible(input.category)) {
    if (!(input.seriesTitle || '').trim()) return 'সিরিজের নাম লিখুন।';
    if (!Number.isInteger(input.episodeNumber) || (input.episodeNumber || 0) < 1) {
      return 'সঠিক পর্ব নম্বর দিন (১ বা তার বেশি)।';
    }
    if (!(input.episodeTitle || '').trim()) return 'পর্বের নাম লিখুন।';
  }
  return null;
}

export function getTableOfContents(body: string): { label: string; index: number }[] {
  const lines = String(body || '').split('\n');
  const toc: { label: string; index: number }[] = [];
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) return;
    if (/^(#{1,3}\s+|অধ্যায়\s+|পরিচ্ছেদ\s+|Chapter\s+|Part\s+)/i.test(line)) {
      toc.push({ label: line.replace(/^#{1,3}\s+/, '').slice(0, 60), index: idx });
    }
  });
  return toc;
}

export type AdPlacementKey =
  | 'home_banner'
  | 'story_top'
  | 'story_inline'
  | 'sidebar'
  | 'discover_banner'
  | 'community_banner'
  | 'series_banner'
  | 'daily_interstitial';

export interface AdPlacementSpec {
  key: AdPlacementKey;
  label: string;
  locationLabel: string;
  recommendedSize: string;
  ratio: string;
  maxFileSize: string;
  formats: string;
}

export const AD_PLACEMENT_SPECS: Record<AdPlacementKey, AdPlacementSpec> = {
  home_banner: {
    key: 'home_banner',
    label: 'হোমপেজ ব্যানার (Homepage Banner)',
    locationLabel: 'হোমপেজের প্রধান ফিডের মাঝে পুরো প্রস্থজুড়ে',
    recommendedSize: '1200 × 300 px',
    ratio: '4:1',
    maxFileSize: 'সর্বোচ্চ 250 KB',
    formats: 'JPG / PNG / WebP',
  },
  story_top: {
    key: 'story_top',
    label: 'গল্পের শুরুতে (Story Top)',
    locationLabel: 'গল্পের সারসংক্ষেপ (Summary) ও মূল গল্প শুরুর মাঝে',
    recommendedSize: '960 × 320 px',
    ratio: '3:1',
    maxFileSize: 'সর্বোচ্চ 180 KB',
    formats: 'JPG / PNG / WebP',
  },
  story_inline: {
    key: 'story_inline',
    label: 'গল্পের ভেতরে (Story Inline)',
    locationLabel: 'প্রতিটি গল্প পড়ার সময় নিচের অংশে',
    recommendedSize: '960 × 320 px',
    ratio: '3:1',
    maxFileSize: 'সর্বোচ্চ 180 KB',
    formats: 'JPG / PNG / WebP',
  },
  sidebar: {
    key: 'sidebar',
    label: 'সাইডবার কার্ড (Sidebar)',
    locationLabel: 'হোমপেজের ডান পাশের লেখক তালিকার নিচে',
    recommendedSize: '640 × 360 px',
    ratio: '16:9',
    maxFileSize: 'সর্বোচ্চ 150 KB',
    formats: 'JPG / PNG / WebP',
  },
  discover_banner: {
    key: 'discover_banner',
    label: 'খুঁজুন পেজ ব্যানার (Discover Banner)',
    locationLabel: 'খুঁজুন (Discover) পেজে সার্চ বক্সের নিচে',
    recommendedSize: '1200 × 300 px',
    ratio: '4:1',
    maxFileSize: 'সর্বোচ্চ 250 KB',
    formats: 'JPG / PNG / WebP',
  },
  community_banner: {
    key: 'community_banner',
    label: 'কমিউনিটি ব্যানার (Community Banner)',
    locationLabel: 'কমিউনিটি ফিডে পোস্ট বক্সের নিচে',
    recommendedSize: '1200 × 300 px',
    ratio: '4:1',
    maxFileSize: 'সর্বোচ্চ 250 KB',
    formats: 'JPG / PNG / WebP',
  },
  series_banner: {
    key: 'series_banner',
    label: 'সিরিজ পেজ ব্যানার (Series Banner)',
    locationLabel: 'ধারাবাহিক সিরিজের পর্ব তালিকার নিচে',
    recommendedSize: '1200 × 300 px',
    ratio: '4:1',
    maxFileSize: 'সর্বোচ্চ 250 KB',
    formats: 'JPG / PNG / WebP',
  },
  daily_interstitial: {
    key: 'daily_interstitial',
    label: 'দৈনিক ওয়েলকাম বিজ্ঞাপন (Daily 15s)',
    locationLabel: 'দিনে ১ বার প্রথম অ্যাপে প্রবেশে (১৫ সে. পর অটো ব্যাক, ৭ সে. পর ফিরে যাওয়া যাবে)',
    recommendedSize: '900 × 1200 px বা 1200 × 675 px',
    ratio: '3:4 / 16:9',
    maxFileSize: 'সর্বোচ্চ 300 KB',
    formats: 'JPG / PNG / WebP',
  },
};

export const DAILY_AD_STORAGE_KEY = 'gg_daily_ad_last_date';
export const DAILY_AD_DURATION_SECONDS = 15;
export const DAILY_AD_SKIP_AFTER_SECONDS = 7;

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shouldShowDailyAd(lastShownDate: string | null | undefined, now: Date = new Date()): boolean {
  if (!lastShownDate) return true;
  return lastShownDate.trim() !== getLocalDateKey(now);
}

export function canSkipDailyAd(
  remainingSeconds: number,
  durationSeconds: number = DAILY_AD_DURATION_SECONDS,
  skipAfterSeconds: number = DAILY_AD_SKIP_AFTER_SECONDS
): boolean {
  return durationSeconds - remainingSeconds >= skipAfterSeconds;
}

export function isValidBannerAd(ad: {
  targetUrl?: unknown;
  adType?: unknown;
}): boolean {
  if (typeof ad.adType === 'string' && ad.adType !== 'banner') {
    return false;
  }
  return typeof ad.targetUrl === 'string' && isSafeHttpUrl(ad.targetUrl);
}

export function isActivePremium(
  profile: { membershipTier?: string | null; membershipExpiry?: string | null } | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!profile || profile.membershipTier !== 'premium') return false;
  const expiryRaw = profile.membershipExpiry;
  if (!expiryRaw) return true;
  const parsed = Date.parse(String(expiryRaw));
  if (!Number.isFinite(parsed)) return true;
  return parsed > nowMs;
}

export function isEarnedWriterTransaction(tx: {
  status?: unknown;
  type?: unknown;
}): boolean {
  const status = String(tx.status || '').toLowerCase();
  const type = String(tx.type || '').toLowerCase();
  const verified = status === 'verified' || status === 'paid' || status === 'completed';
  return verified && (type === 'donation' || type === 'story_purchase');
}

export function getTransactionSortMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'string') return Date.parse(value) || 0;
  if (typeof value === 'number') return value > 1e12 ? value : value * 1000;
  if (typeof value === 'object' && value !== null) {
    const obj = value as { seconds?: number; toMillis?: () => number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

export function calculateWriterEarningsSummary(
  transactions: { amount?: number | string; status?: unknown; type?: unknown }[],
  withdrawals: { amount?: number | string; status?: unknown }[]
): {
  totalEarned: number;
  paidOut: number;
  pendingWithdraw: number;
  available: number;
} {
  const totalEarned = transactions
    .filter((tx) => isEarnedWriterTransaction(tx))
    .reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
  const paidOut = withdrawals
    .filter((w) => w.status === 'approved' || w.status === 'paid')
    .reduce((sum, w) => sum + (Number(w.amount) || 0), 0);
  const pendingWithdraw = withdrawals
    .filter((w) => w.status === 'pending')
    .reduce((sum, w) => sum + (Number(w.amount) || 0), 0);
  const available = Math.max(0, totalEarned - paidOut - pendingWithdraw);
  return { totalEarned, paidOut, pendingWithdraw, available };
}

export function hasPremiumBadge(
  profile: { membershipTier?: string | null; membershipExpiry?: string | null } | null | undefined,
  nowMs: number = Date.now()
): boolean {
  return isActivePremium(profile, nowMs);
}

export function hasVerificationBadge(
  profile: { verified?: boolean | null; membershipTier?: string | null; membershipExpiry?: string | null } | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!profile) return false;
  return profile.verified === true || isActivePremium(profile, nowMs);
}

export function isVerifiedStoryPurchase(tx: {
  status?: unknown;
  type?: unknown;
}): boolean {
  const status = String(tx.status || '').toLowerCase();
  const type = String(tx.type || '').toLowerCase();
  return (status === 'verified' || status === 'paid' || status === 'completed') && type === 'story_purchase';
}

export function hasPurchasedPaidStory(
  story: { id: string; seriesKey?: string | null },
  purchases: { status?: unknown; type?: unknown; targetId?: string | null; seriesKey?: string | null }[],
  sameSeriesStoryIds?: Iterable<string>
): boolean {
  const seriesIdSet = sameSeriesStoryIds ? new Set(sameSeriesStoryIds) : null;
  for (const tx of purchases) {
    if (!isVerifiedStoryPurchase(tx)) continue;
    const tid = String(tx.targetId || '').trim();
    const txSeries = String(tx.seriesKey || '').trim();
    if (tid && tid === story.id) return true;
    if (story.seriesKey) {
      if (txSeries && txSeries === story.seriesKey) return true;
      if (tid && tid === story.seriesKey) return true;
      if (tid && seriesIdSet && seriesIdSet.has(tid)) return true;
    }
  }
  return false;
}

export function canReadPaidStory(
  story: { id: string; authorId: string; isPremium?: boolean; seriesKey?: string | null },
  userUid: string | null | undefined,
  userRole: UserRole | null | undefined,
  purchases: { status?: unknown; type?: unknown; targetId?: string | null; seriesKey?: string | null }[],
  sameSeriesStoryIds?: Iterable<string>
): boolean {
  if (!story.isPremium) return true;
  if (userUid && userUid === story.authorId) return true;
  if (isAdminRole(userRole)) return true;
  if (!userUid) return false;
  // Intentionally NEVER grants access from Premium membership; paid stories/series require purchase.
  return hasPurchasedPaidStory(story, purchases, sameSeriesStoryIds);
}

export function sortNotificationsNewestFirst<T extends { createdAt?: unknown }>(list: T[]): T[] {
  return [...list].sort((a, b) => getTransactionSortMs(b.createdAt) - getTransactionSortMs(a.createdAt));
}

export function countUnreadNotifications(list: { read?: boolean }[]): number {
  return list.reduce((sum, n) => sum + (n.read ? 0 : 1), 0);
}

export function getAuthorBadgeState(
  authorId: string | null | undefined,
  authorVerifiedFlag: boolean | null | undefined,
  publicProfiles:
    | Record<
        string,
        | {
            verified?: boolean | null;
            membershipTier?: string | null;
            membershipExpiry?: string | null;
          }
        | undefined
      >
    | null
    | undefined,
  currentUserUid?: string | null,
  currentProfile?: {
    verified?: boolean | null;
    membershipTier?: string | null;
    membershipExpiry?: string | null;
  } | null,
  nowMs: number = Date.now()
): { isPremium: boolean; isVerified: boolean } {
  const pub = authorId && publicProfiles ? publicProfiles[authorId] : undefined;
  const isSelf = Boolean(authorId && currentUserUid && authorId === currentUserUid);
  const isPremium =
    hasPremiumBadge(pub, nowMs) || (isSelf && hasPremiumBadge(currentProfile, nowMs));
  const isVerified =
    Boolean(authorVerifiedFlag) ||
    hasVerificationBadge(pub, nowMs) ||
    (isSelf && hasVerificationBadge(currentProfile, nowMs));
  return { isPremium, isVerified };
}

export function getDailyAdMode(
  ad: { imageUrl?: string | null; targetUrl?: string | null } | null | undefined
): 'none' | 'fullscreen_image' | 'fullscreen_embed' {
  if (!ad || !isValidBannerAd(ad)) return 'none';
  const hasImage = Boolean(ad.imageUrl && isSafeHttpUrl(ad.imageUrl));
  return hasImage ? 'fullscreen_image' : 'fullscreen_embed';
}

export const PUSH_PROMPT_DISMISS_KEY = 'gg_push_prompt_dismissed_at';
export const PUSH_PROMPT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

export function shouldShowPushPrompt(opts: {
  signedIn: boolean;
  allowLoggedOut?: boolean;
  supported: boolean;
  vapidConfigured: boolean;
  permission: string;
  alreadyEnabled: boolean;
  dismissedAtMs?: number | null;
  suppressed?: boolean;
  nowMs?: number;
}): boolean {
  if ((!opts.signedIn && !opts.allowLoggedOut) || opts.suppressed) return false;
  if (!opts.supported || !opts.vapidConfigured) return false;
  if (opts.permission !== 'default' || opts.alreadyEnabled) return false;
  const now = opts.nowMs ?? Date.now();
  const dismissed = Number(opts.dismissedAtMs || 0);
  if (dismissed > 0 && now - dismissed < PUSH_PROMPT_SNOOZE_MS) return false;
  return true;
}

export function getFirstLoginNotifSeenKey(uid: string): string {
  return `gg_notif_prompt_seen_${uid}`;
}

export function shouldShowFirstLoginNotifPopup(opts: {
  signedIn: boolean;
  hasNotificationApi: boolean;
  permission: string;
  alreadyEnabled: boolean;
  seenBefore: boolean;
  suppressed?: boolean;
}): boolean {
  if (!opts.signedIn || opts.suppressed) return false;
  if (!opts.hasNotificationApi) return false;
  if (opts.permission !== 'default' || opts.alreadyEnabled) return false;
  if (opts.seenBefore) return false;
  return true;
}
