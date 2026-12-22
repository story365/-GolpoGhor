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

export const STORY_LANGUAGES = ['বাংলা', 'English', 'हिन्दी', 'العربية', 'Other'] as const;

export type SortMode = 'latest' | 'popular' | 'liked' | 'rated';

export function isPartEligible(category: string): boolean {
  return !['ছোটগল্প', 'কবিতা'].includes(category);
}

export function seriesSlug(value: string): string {
  return String(value || '')
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}\-_]/gu, '');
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

export function isSafeHttpUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isCrossOriginHttpUrl(url: string | undefined | null, currentOrigin: string): boolean {
  if (!isSafeHttpUrl(url) || !currentOrigin) return false;
  try {
    return new URL(url!).origin !== currentOrigin;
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
  totalReads: number;
  totalLikes: number;
  latestUpdated: number;
}

export function groupSeriesAndStandalone(stories: Story[]): {
  series: SeriesGroup[];
  standalone: Story[];
} {
  const standalone: Story[] = [];
  const groups = new Map<string, Story[]>();

  for (const s of stories) {
    if (s.seriesKey) {
      const list = groups.get(s.seriesKey) || [];
      list.push(s);
      groups.set(s.seriesKey, list);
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
      if (!s.seriesKey) continue;
      const cur = bestEpisode.get(s.seriesKey);
      if (!cur || (Number(s.episodeNumber) || Infinity) < (Number(cur.episodeNumber) || Infinity)) {
        bestEpisode.set(s.seriesKey, s);
      }
    }
  }

  const seen = new Set<string>();
  const result: Story[] = [];
  for (const s of stories) {
    const key = s.seriesKey ? `series:${s.seriesKey}` : `story:${s.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(s.seriesKey && prefer === 'first_episode' ? bestEpisode.get(s.seriesKey) || s : s);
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

export function escapeHtmlAttr(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface ParsedAdInput {
  title: string;
  placement: 'home_banner' | 'story_inline' | 'sidebar';
  adType: 'banner' | 'script' | 'html' | 'iframe';
  targetUrl?: string;
  imageUrl?: string;
  scriptSrc?: string;
  iframeSrc?: string;
  containerId?: string;
  atOptions?: Record<string, unknown>;
  adHtml?: string;
  width?: number;
  height?: number;
  active: boolean;
  rawJson: string;
}

const VALID_PLACEMENTS = new Set(['home_banner', 'story_inline', 'sidebar']);
const SAFE_CONTAINER_ID_RE = /^[a-zA-Z0-9_-]{1,120}$/;

function clampAdDimension(value: unknown): number | undefined {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.round(Math.max(50, Math.min(1200, num)));
}

function parseSingleAdObject(rawObj: unknown, index: number): { ad?: ParsedAdInput; error?: string } {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
    return { error: `আইটেম #${index + 1} একটি বৈধ JSON অবজেক্ট হতে হবে।` };
  }
  const obj = rawObj as Record<string, unknown>;
  const placementRaw = typeof obj.placement === 'string' ? obj.placement.trim() : 'home_banner';
  const placement = (
    VALID_PLACEMENTS.has(placementRaw) ? placementRaw : 'home_banner'
  ) as ParsedAdInput['placement'];

  if (obj.placement !== undefined && !VALID_PLACEMENTS.has(placementRaw)) {
    return {
      error: `আইটেম #${index + 1}: placement অবশ্যই home_banner, story_inline অথবা sidebar হতে হবে।`,
    };
  }

  const titleRaw = typeof obj.title === 'string' ? obj.title.trim() : '';
  const active = typeof obj.active === 'boolean' ? obj.active : true;
  const width = clampAdDimension(obj.width ?? (obj.atOptions as Record<string, unknown> | undefined)?.width);
  const height = clampAdDimension(obj.height ?? (obj.atOptions as Record<string, unknown> | undefined)?.height);

  const scriptSrcRaw = typeof obj.scriptSrc === 'string' ? normalizeHttpUrl(obj.scriptSrc) : '';
  const iframeSrcRaw = typeof obj.iframeSrc === 'string' ? normalizeHttpUrl(obj.iframeSrc) : '';
  const targetUrlRaw = typeof obj.targetUrl === 'string' ? normalizeHttpUrl(obj.targetUrl) : '';
  const imageUrlRaw = typeof obj.imageUrl === 'string' ? normalizeHttpUrl(obj.imageUrl) : '';
  const containerIdRaw = typeof obj.containerId === 'string' ? obj.containerId.trim() : '';
  const htmlRaw =
    typeof obj.html === 'string'
      ? obj.html.trim()
      : typeof obj.code === 'string'
        ? obj.code.trim()
        : typeof obj.adHtml === 'string'
          ? obj.adHtml.trim()
          : '';

  if (scriptSrcRaw && !isSafeHttpUrl(scriptSrcRaw)) {
    return { error: `আইটেম #${index + 1}: scriptSrc একটি সঠিক http:// বা https:// URL হতে হবে।` };
  }
  if (iframeSrcRaw && !isSafeHttpUrl(iframeSrcRaw)) {
    return { error: `আইটেম #${index + 1}: iframeSrc একটি সঠিক http:// বা https:// URL হতে হবে।` };
  }
  if (targetUrlRaw && !isSafeHttpUrl(targetUrlRaw)) {
    return { error: `আইটেম #${index + 1}: targetUrl একটি সঠিক http:// বা https:// URL হতে হবে।` };
  }
  if (imageUrlRaw && !isSafeHttpUrl(imageUrlRaw)) {
    return { error: `আইটেম #${index + 1}: imageUrl একটি সঠিক http:// বা https:// URL হতে হবে।` };
  }
  if (containerIdRaw && !SAFE_CONTAINER_ID_RE.test(containerIdRaw)) {
    return { error: `আইটেম #${index + 1}: containerId-তে শুধু অক্ষর, সংখ্যা, - ও _ ব্যবহার করা যাবে।` };
  }

  let atOptions: Record<string, unknown> | undefined;
  if (obj.atOptions !== undefined) {
    if (!obj.atOptions || typeof obj.atOptions !== 'object' || Array.isArray(obj.atOptions)) {
      return { error: `আইটেম #${index + 1}: atOptions একটি JSON অবজেক্ট হতে হবে।` };
    }
    atOptions = obj.atOptions as Record<string, unknown>;
  }

  let adType: ParsedAdInput['adType'];
  if (iframeSrcRaw) {
    adType = 'iframe';
  } else if (scriptSrcRaw) {
    adType = 'script';
  } else if (htmlRaw) {
    if (htmlRaw.length > 15000) {
      return { error: `আইটেম #${index + 1}: HTML/Script কোডের দৈর্ঘ্য ১৫,০০০ অক্ষরের মধ্যে হতে হবে।` };
    }
    adType = 'html';
  } else if (targetUrlRaw) {
    adType = 'banner';
  } else {
    return {
      error: `আইটেম #${index + 1}: iframeSrc, scriptSrc (Adsterra), html/code অথবা targetUrl—এর মধ্যে অন্তত একটি দিন।`,
    };
  }

  const normalized: ParsedAdInput = {
    title: (titleRaw || (adType === 'banner' ? 'Sponsored Banner' : adType === 'iframe' ? `SafeFrame Ad (${placement})` : `Adsterra Ad (${placement})`)).slice(0, 120),
    placement,
    adType,
    active,
    ...(targetUrlRaw ? { targetUrl: targetUrlRaw } : {}),
    ...(imageUrlRaw ? { imageUrl: imageUrlRaw } : {}),
    ...(scriptSrcRaw ? { scriptSrc: scriptSrcRaw } : {}),
    ...(iframeSrcRaw ? { iframeSrc: iframeSrcRaw } : {}),
    ...(containerIdRaw ? { containerId: containerIdRaw } : {}),
    ...(atOptions ? { atOptions } : {}),
    ...(htmlRaw ? { adHtml: htmlRaw } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    rawJson: JSON.stringify(obj, null, 2).slice(0, 16000),
  };

  return { ad: normalized };
}

const STANDALONE_SCRIPT_RE = /^<script\b([^>]*)>\s*<\/script>$/i;
const SCRIPT_SRC_ATTR_RE = /\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i;

export function extractAtOptionsDimensions(html: string): { width?: number; height?: number } {
  const widthMatch = html.match(/['"]?width['"]?\s*:\s*['"]?(\d{2,4})['"]?/i);
  const heightMatch = html.match(/['"]?height['"]?\s*:\s*['"]?(\d{2,4})['"]?/i);
  const width = widthMatch ? clampAdDimension(widthMatch[1]) : undefined;
  const height = heightMatch ? clampAdDimension(heightMatch[1]) : undefined;
  return { width, height };
}

function parseRawAdSnippet(
  trimmed: string,
  defaults?: { title?: string; placement?: ParsedAdInput['placement'] }
): { ads: ParsedAdInput[]; error: string | null } {
  const placement: ParsedAdInput['placement'] =
    defaults?.placement && VALID_PLACEMENTS.has(defaults.placement)
      ? defaults.placement
      : 'home_banner';
  const baseTitle = (defaults?.title || '').trim();

  if (trimmed.length > 15000) {
    return { ads: [], error: 'HTML/Script কোডের দৈর্ঘ্য ১৫,০০০ অক্ষরের মধ্যে হতে হবে।' };
  }

  const standaloneMatch = trimmed.match(STANDALONE_SCRIPT_RE);
  if (standaloneMatch) {
    const attrs = standaloneMatch[1] || '';
    const srcMatch = attrs.match(SCRIPT_SRC_ATTR_RE);
    const rawSrc = (srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || '').trim();
    const scriptSrc = normalizeHttpUrl(rawSrc);
    if (!scriptSrc || !isSafeHttpUrl(scriptSrc)) {
      return {
        ads: [],
        error: 'script ট্যাগের src একটি সঠিক http:// বা https:// URL হতে হবে।',
      };
    }
    const ad: ParsedAdInput = {
      title: (baseTitle || `Adsterra Script (${placement})`).slice(0, 120),
      placement,
      adType: 'script',
      scriptSrc,
      active: true,
      rawJson: JSON.stringify({ title: baseTitle || `Adsterra Script (${placement})`, placement, scriptSrc, active: true }, null, 2),
    };
    return { ads: [ad], error: null };
  }

  const dims = extractAtOptionsDimensions(trimmed);
  const ad: ParsedAdInput = {
    title: (baseTitle || `Adsterra HTML (${placement})`).slice(0, 120),
    placement,
    adType: 'html',
    adHtml: trimmed,
    ...(dims.width ? { width: dims.width } : {}),
    ...(dims.height ? { height: dims.height } : {}),
    active: true,
    rawJson: JSON.stringify({ title: baseTitle || `Adsterra HTML (${placement})`, placement, html: trimmed, active: true }, null, 2).slice(0, 16000),
  };
  return { ads: [ad], error: null };
}

export function parseAdJsonInput(
  raw: string,
  defaults?: { title?: string; placement?: ParsedAdInput['placement'] }
): { ads: ParsedAdInput[]; error: string | null } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { ads: [], error: 'JSON অথবা <script> / HTML বিজ্ঞাপন কোড পেস্ট করুন।' };
  }

  // Allow direct pasting of Adsterra <script> or HTML ad snippets without requiring manual JSON wrapping
  if (trimmed.startsWith('<') && /<(script|div|iframe|ins|a)\b/i.test(trimmed)) {
    return parseRawAdSnippet(trimmed, defaults);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ads: [], error: 'JSON ফরম্যাট সঠিক নয়। কমা, কোটেশন (" ") ও ব্র্যাকেট যাচাই করুন অথবা সরাসরি <script>...</script> কোড পেস্ট করুন।' };
  }

  const list = Array.isArray(parsed) ? parsed : [parsed];
  if (list.length === 0) {
    return { ads: [], error: 'JSON অ্যারে খালি রাখা যাবে না।' };
  }
  if (list.length > 10) {
    return { ads: [], error: 'একবারে সর্বোচ্চ ১০টি বিজ্ঞাপন JSON যোগ করা যাবে।' };
  }

  const ads: ParsedAdInput[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const res = parseSingleAdObject(list[i], i);
    if (res.error || !res.ad) {
      return { ads: [], error: res.error || 'অবৈধ বিজ্ঞাপন JSON।' };
    }
    ads.push(res.ad);
  }

  return { ads, error: null };
}

const AD_HEIGHT_REPORTER_SCRIPT = `<script>(function(){function report(){try{var root=document.getElementById('gg-ad-root');var h=root?Math.ceil(root.getBoundingClientRect().height):0;var hasMedia=!!(root&&root.querySelector('iframe,img,ins,object,embed,canvas,a,svg'));parent.postMessage({type:'gg-ad-height',height:h,hasContent:h>8||hasMedia},'*');}catch(e){}}window.addEventListener('load',function(){report();setTimeout(report,800);setTimeout(report,2200);setTimeout(report,4000);});if(typeof ResizeObserver!=='undefined'){try{new ResizeObserver(report).observe(document.documentElement);}catch(e){}}setTimeout(report,400);})();<\/script>`;

export function buildSandboxedAdSrcDoc(ad: {
  scriptSrc?: string;
  containerId?: string;
  atOptions?: Record<string, unknown>;
  adHtml?: string;
}): string {
  const safeStyle =
    'margin:0;padding:0;background:transparent;display:flex;align-items:center;justify-content:center;min-height:100%;overflow:hidden;font-family:system-ui,sans-serif;';

  if (ad.scriptSrc && isSafeHttpUrl(ad.scriptSrc)) {
    const parts: string[] = [];
    if (ad.containerId && SAFE_CONTAINER_ID_RE.test(ad.containerId)) {
      parts.push(`<div id="${escapeHtmlAttr(ad.containerId)}"></div>`);
    }
    if (ad.atOptions && typeof ad.atOptions === 'object' && !Array.isArray(ad.atOptions)) {
      const safeJson = JSON.stringify(ad.atOptions).replace(/</g, '\\u003c');
      parts.push(`<script type="text/javascript">window.atOptions = ${safeJson};<\/script>`);
      // Banner scripts using atOptions rely on synchronous document.write()
      parts.push(`<script type="text/javascript" data-cfasync="false" src="${escapeHtmlAttr(ad.scriptSrc)}"><\/script>`);
    } else {
      parts.push(`<script async="async" data-cfasync="false" src="${escapeHtmlAttr(ad.scriptSrc)}"><\/script>`);
    }
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="${safeStyle}"><div id="gg-ad-root" style="width:100%;display:flex;align-items:center;justify-content:center;">${parts.join('')}</div>${AD_HEIGHT_REPORTER_SCRIPT}</body></html>`;
  }

  if (ad.adHtml) {
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="${safeStyle}"><div id="gg-ad-root" style="width:100%;display:flex;align-items:center;justify-content:center;">${ad.adHtml}</div>${AD_HEIGHT_REPORTER_SCRIPT}</body></html>`;
  }

  return '';
}

