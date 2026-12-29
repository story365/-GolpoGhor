import type { AppView, PublicProfile, Story } from '../types';
import { buildRouteUrl, createEmptyRoute, normalizeRoute } from './navigationHistory';
import { filterEpisodesForSeries, getTimestampSeconds, isSafeHttpUrl } from './storyUtils';

export const SITE_ORIGIN = 'https://golpoghor.2bd.net';
export const SITE_NAME = 'GolpoGhor — গল্পঘর';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og-image.jpg?v=2`;
export const DEFAULT_SEO_TITLE = 'GolpoGhor — গল্পঘর | বাংলা গল্প, উপন্যাস ও কবিতার পাঠাগার';
export const DEFAULT_SEO_DESCRIPTION =
  'গল্পঘর (GolpoGhor)-এ বাংলা গল্প, উপন্যাস, ধারাবাহিক সিরিজ ও কবিতা পড়ুন এবং নিজের লেখা প্রকাশ করুন। আজই আপনার প্রিয় গল্প খুঁজুন।';
export const DEFAULT_SEO_KEYWORDS =
  'গল্পঘর, GolpoGhor, বাংলা গল্প, বাংলা উপন্যাস, ধারাবাহিক গল্প, রোমান্টিক গল্প, থ্রিলার গল্প, ভূতের গল্প, বাংলা কবিতা, Bangla golpo, Bangla story, Bangla novel';

const NOINDEX_VIEWS: ReadonlySet<AppView> = new Set([
  'admin',
  'studio',
  'notifications',
  'library',
]);

export interface SeoInput {
  view: AppView;
  activeStoryId?: string | null;
  activeSeriesKey?: string | null;
  activeAuthor?: { id: string; name: string } | null;
  stories?: Story[];
  publicProfiles?: Record<string, PublicProfile>;
  siteLogoUrl?: string | null;
}

export interface SeoMetadata {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType: 'website' | 'article' | 'profile';
  ogImage: string;
  ogImageAlt: string;
  robots: string;
  keywords: string;
  jsonLd: Record<string, unknown>;
}

export function cleanPlainText(raw: string | undefined | null): string {
  if (!raw) return '';
  return String(raw)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncateSeoText(raw: string | undefined | null, maxLength: number): string {
  const cleaned = cleanPlainText(raw);
  if (!cleaned || maxLength <= 0) return '';
  if (cleaned.length <= maxLength) return cleaned;
  const sliced = cleaned.slice(0, Math.max(1, maxLength - 1));
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = (lastSpace >= Math.floor(maxLength * 0.6) ? sliced.slice(0, lastSpace) : sliced)
    .replace(/[.,;:।—–-]+$/g, '')
    .trim();
  return `${trimmed}…`;
}

export function isNoIndexView(view: AppView): boolean {
  return NOINDEX_VIEWS.has(view);
}

export function buildCanonicalUrl(
  view: AppView,
  opts: {
    storyId?: string | null;
    seriesKey?: string | null;
    author?: { id: string; name: string } | null;
  } = {}
): string {
  const route = normalizeRoute({
    ...createEmptyRoute(view),
    view,
    storyId: view === 'reader' ? opts.storyId ?? null : null,
    seriesKey: view === 'series' ? opts.seriesKey ?? null : null,
    author: view === 'author' ? opts.author ?? null : null,
  });
  const relative = buildRouteUrl(route, '/');
  return `${SITE_ORIGIN}${relative}`;
}

export function buildStoryShareUrl(
  storyId: string,
  opts: {
    paymentWorkerUrl?: string | null;
    shareBaseUrl?: string | null;
    fallbackOrigin?: string | null;
    useWorkerShareProxy?: boolean;
  } = {}
): string {
  const cleanId = String(storyId || '').trim();
  if (!cleanId) return SITE_ORIGIN;
  const workerRaw = String(opts.paymentWorkerUrl || '').trim();
  if (opts.useWorkerShareProxy && workerRaw && isSafeHttpUrl(workerRaw)) {
    try {
      const workerOrigin = new URL(workerRaw).origin;
      return `${workerOrigin}/share?story=${encodeURIComponent(cleanId)}`;
    } catch {
      // fall through to standard branded site URL
    }
  }
  const baseRaw = String(opts.shareBaseUrl || '').trim();
  if (baseRaw && isSafeHttpUrl(baseRaw)) {
    return `${baseRaw.replace(/\/+$/, '')}/?story=${encodeURIComponent(cleanId)}`;
  }
  const fallbackRaw = String(opts.fallbackOrigin || '').trim();
  if (fallbackRaw && isSafeHttpUrl(fallbackRaw)) {
    return `${fallbackRaw.replace(/\/+$/, '')}/?story=${encodeURIComponent(cleanId)}`;
  }
  return `${SITE_ORIGIN}/?story=${encodeURIComponent(cleanId)}`;
}

export function buildSeriesShareUrl(
  seriesKey: string,
  opts: {
    shareBaseUrl?: string | null;
    fallbackOrigin?: string | null;
  } = {}
): string {
  const cleanKey = String(seriesKey || '').trim();
  if (!cleanKey) return SITE_ORIGIN;
  const query = `?view=series&series=${encodeURIComponent(cleanKey)}`;
  const baseRaw = String(opts.shareBaseUrl || '').trim();
  if (baseRaw && isSafeHttpUrl(baseRaw)) {
    return `${baseRaw.replace(/\/+$/, '')}/${query}`;
  }
  const fallbackRaw = String(opts.fallbackOrigin || '').trim();
  if (fallbackRaw && isSafeHttpUrl(fallbackRaw)) {
    return `${fallbackRaw.replace(/\/+$/, '')}/${query}`;
  }
  return `${SITE_ORIGIN}/${query}`;
}

function toIsoDate(value: unknown): string | undefined {
  const seconds = getTimestampSeconds(value);
  if (!seconds) return undefined;
  try {
    return new Date(seconds * 1000).toISOString();
  } catch {
    return undefined;
  }
}

function buildBaseGraph(logoUrl?: string | null): Record<string, unknown>[] {
  const resolvedLogo =
    logoUrl && isSafeHttpUrl(logoUrl) ? logoUrl.trim() : `${SITE_ORIGIN}/pwa-512x512.png`;
  return [
    {
      '@type': 'Organization',
      '@id': `${SITE_ORIGIN}/#organization`,
      name: SITE_NAME,
      alternateName: ['গল্পঘর', 'GolpoGhor'],
      url: `${SITE_ORIGIN}/`,
      logo: {
        '@type': 'ImageObject',
        url: resolvedLogo,
      },
      description: DEFAULT_SEO_DESCRIPTION,
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_ORIGIN}/#website`,
      name: SITE_NAME,
      alternateName: 'গল্পঘর',
      url: `${SITE_ORIGIN}/`,
      inLanguage: 'bn',
      description: DEFAULT_SEO_DESCRIPTION,
      publisher: {
        '@id': `${SITE_ORIGIN}/#organization`,
      },
      potentialAction: {
        '@type': 'SearchAction',
        target: `${SITE_ORIGIN}/?view=discover&q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
  ];
}

function pickSafeImage(candidate: string | null | undefined): string {
  if (candidate && isSafeHttpUrl(candidate)) return candidate.trim();
  return DEFAULT_OG_IMAGE;
}

export function buildSeoMetadata(input: SeoInput): SeoMetadata {
  const {
    view,
    activeStoryId = null,
    activeSeriesKey = null,
    activeAuthor = null,
    stories = [],
    publicProfiles = {},
    siteLogoUrl = null,
  } = input;

  const baseRobots = isNoIndexView(view)
    ? 'noindex, nofollow'
    : 'index, follow, max-image-preview:large';

  const canonicalUrl = buildCanonicalUrl(view, {
    storyId: activeStoryId,
    seriesKey: activeSeriesKey,
    author: activeAuthor,
  });

  if (view === 'reader' && activeStoryId) {
    const story = stories.find((item) => item.id === activeStoryId);
    if (story) {
      const displayTitle =
        story.seriesTitle && story.episodeNumber
          ? `${story.seriesTitle} — পর্ব ${story.episodeNumber}${story.episodeTitle ? `: ${story.episodeTitle}` : ''}`
          : story.title;
      const pageTitle = truncateSeoText(`${displayTitle} | গল্পঘর`, 72);
      const safeBodyTeaser = story.isPremium
        ? story.summary || story.previewText || `গল্পঘরে ${story.author}-এর পেইড গল্প «${displayTitle}» সম্পর্কে জানুন ও পড়ুন।`
        : story.summary || story.previewText || story.body;
      const description = truncateSeoText(
        safeBodyTeaser || `${story.author}-এর লেখা ${story.category} গল্প «${displayTitle}» পড়ুন গল্পঘরে।`,
        158
      );
      const ogImage = pickSafeImage(story.coverUrl);
      const published = toIsoDate(story.createdAt);
      const modified = toIsoDate(story.updatedAt) || published;
      const storyKeywords = [
        story.title,
        story.seriesTitle || '',
        story.author,
        story.category,
        ...(story.tags || []),
        'বাংলা গল্প',
        'গল্পঘর',
      ]
        .map((k) => cleanPlainText(k))
        .filter(Boolean)
        .join(', ');

      return {
        title: pageTitle,
        description,
        canonicalUrl,
        ogType: 'article',
        ogImage,
        ogImageAlt: `${displayTitle} — ${story.author}`,
        robots: baseRobots,
        keywords: storyKeywords || DEFAULT_SEO_KEYWORDS,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: displayTitle,
          description,
          inLanguage: story.lang === 'English' ? 'en' : 'bn',
          image: [ogImage],
          url: canonicalUrl,
          mainEntityOfPage: canonicalUrl,
          articleSection: story.category || 'গল্প',
          isAccessibleForFree: !story.isPremium,
          author: {
            '@type': 'Person',
            name: story.author || 'গল্পঘর লেখক',
          },
          publisher: {
            '@type': 'Organization',
            name: SITE_NAME,
            url: `${SITE_ORIGIN}/`,
          },
          ...(published ? { datePublished: published } : {}),
          ...(modified ? { dateModified: modified } : {}),
        },
      };
    }
  }

  if (view === 'series' && activeSeriesKey) {
    const episodes = filterEpisodesForSeries(stories, activeSeriesKey);
    const first = episodes[0];
    if (first) {
      const seriesTitle = first.seriesTitle || first.title;
      const pageTitle = truncateSeoText(`${seriesTitle} (${episodes.length} পর্ব) | গল্পঘর`, 72);
      const authorNames = [...new Set(episodes.map((ep) => ep.author).filter(Boolean))].join(', ');
      const description = truncateSeoText(
        first.summary ||
          `«${seriesTitle}» ধারাবাহিক সিরিজের মোট ${episodes.length}টি পর্ব পড়ুন গল্পঘরে। লেখক: ${authorNames || 'গল্পঘর লেখক'}।`,
        158
      );
      const ogImage = pickSafeImage(first.coverUrl);

      return {
        title: pageTitle,
        description,
        canonicalUrl,
        ogType: 'website',
        ogImage,
        ogImageAlt: `${seriesTitle} ধারাবাহিক সিরিজ`,
        robots: baseRobots,
        keywords: `${seriesTitle}, ধারাবাহিক গল্প, ${first.category}, ${authorNames}, গল্পঘর`,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'BookSeries',
          name: seriesTitle,
          description,
          url: canonicalUrl,
          image: ogImage,
          inLanguage: first.lang === 'English' ? 'en' : 'bn',
          genre: first.category || 'বাংলা সাহিত্য',
          author: {
            '@type': 'Person',
            name: first.author || 'গল্পঘর লেখক',
          },
          publisher: {
            '@type': 'Organization',
            name: SITE_NAME,
            url: `${SITE_ORIGIN}/`,
          },
        },
      };
    }
  }

  if (view === 'author' && activeAuthor?.id) {
    const profile = publicProfiles[activeAuthor.id];
    const authorStories = stories.filter((item) => item.authorId === activeAuthor.id);
    const authorName = profile?.displayName || activeAuthor.name || authorStories[0]?.author || 'লেখক';
    const pageTitle = truncateSeoText(`${authorName} — লেখকের প্রোফাইল | গল্পঘর`, 72);
    const description = truncateSeoText(
      profile?.bio ||
        `${authorName}-এর প্রকাশিত ${authorStories.length}টি বাংলা গল্প ও ধারাবাহিক সিরিজ পড়ুন গল্পঘরে।`,
      158
    );
    const ogImage = pickSafeImage(profile?.coverUrl || profile?.avatarUrl);
    const sameAs = [profile?.website, profile?.facebook, profile?.instagram, profile?.youtube].filter(
      (link): link is string => !!link && isSafeHttpUrl(link)
    );

    return {
      title: pageTitle,
      description,
      canonicalUrl,
      ogType: 'profile',
      ogImage,
      ogImageAlt: `${authorName} — গল্পঘর লেখক`,
      robots: baseRobots,
      keywords: `${authorName}, বাংলা লেখক, গল্পঘর লেখক, বাংলা গল্প`,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'ProfilePage',
        url: canonicalUrl,
        name: pageTitle,
        mainEntity: {
          '@type': 'Person',
          name: authorName,
          description,
          image: ogImage,
          ...(sameAs.length ? { sameAs } : {}),
        },
      },
    };
  }

  const staticMeta: Record<AppView, { title: string; description: string }> = {
    home: {
      title: DEFAULT_SEO_TITLE,
      description: DEFAULT_SEO_DESCRIPTION,
    },
    discover: {
      title: 'গল্প ও সিরিজ খুঁজুন | GolpoGhor — গল্পঘর',
      description:
        'ক্যাটাগরি, ভাষা ও জনপ্রিয়তা অনুযায়ী বাংলা গল্প, রোমান্টিক ও থ্রিলার উপন্যাস, ভূতের গল্প ও ধারাবাহিক সিরিজ খুঁজুন গল্পঘরে।',
    },
    reader: {
      title: 'গল্প পাঠক | GolpoGhor — গল্পঘর',
      description: DEFAULT_SEO_DESCRIPTION,
    },
    series: {
      title: 'ধারাবাহিক সিরিজ | GolpoGhor — গল্পঘর',
      description: 'গল্পঘরে প্রকাশিত জনপ্রিয় ধারাবাহিক বাংলা গল্প ও উপন্যাসের সব পর্ব এক জায়গায় পড়ুন।',
    },
    author: {
      title: 'লেখকের প্রোফাইল | GolpoGhor — গল্পঘর',
      description: 'গল্পঘরের প্রতিভাবান লেখকদের জীবনী ও প্রকাশিত সব গল্প দেখুন।',
    },
    community: {
      title: 'পাঠক-লেখক কমিউনিটি | GolpoGhor — গল্পঘর',
      description:
        'বাংলা সাহিত্যের পাঠক ও লেখকদের সাথে আড্ডা দিন, রিডিং ক্লাবে যোগ দিন এবং প্রিয় গল্প নিয়ে মতামত ভাগ করুন গল্পঘর কমিউনিটিতে।',
    },
    membership: {
      title: 'প্রিমিয়াম মেম্বারশিপ | GolpoGhor — গল্পঘর',
      description:
        'বিজ্ঞাপনমুক্ত পড়া, প্রিমিয়াম ব্যাজ, ভেরিফিকেশন ব্যাজ ও ভবিষ্যৎ লেভেল-আপ সুবিধা উপভোগ করতে গল্পঘর প্রিমিয়াম মেম্বারশিপ নিন।',
    },
    about: {
      title: 'আমাদের সম্পর্কে | GolpoGhor — গল্পঘর',
      description:
        'গল্পঘর (GolpoGhor) একটি আধুনিক বাংলা ও বহুভাষিক গল্প, উপন্যাস ও কবিতা প্রকাশ এবং পাঠের নিরাপদ ডিজিটাল পাঠাগার।',
    },
    contact: {
      title: 'যোগাযোগ | GolpoGhor — গল্পঘর',
      description: 'গল্পঘর টিমের সাথে যোগাযোগ করুন—মতামত, সহায়তা, লেখক ভেরিফিকেশন বা পেমেন্ট সংক্রান্ত যেকোনো প্রশ্নে।',
    },
    privacy: {
      title: 'গোপনীয়তা নীতি | GolpoGhor — গল্পঘর',
      description: 'গল্পঘর (GolpoGhor) কীভাবে ব্যবহারকারীর তথ্য সংগ্রহ, সংরক্ষণ ও সুরক্ষিত রাখে তা জানুন আমাদের গোপনীয়তা নীতিতে।',
    },
    terms: {
      title: 'ব্যবহারের শর্তাবলি | GolpoGhor — গল্পঘর',
      description: 'গল্পঘর (GolpoGhor) প্ল্যাটফর্মে লেখা প্রকাশ, পড়া, প্রিমিয়াম সদস্যপদ ও উইথড্রয়াল সংক্রান্ত শর্তাবলি পড়ুন।',
    },
    library: {
      title: 'আমার লাইব্রেরি | GolpoGhor — গল্পঘর',
      description: 'আপনার সংরক্ষিত বুকমার্ক, প্রিয় গল্প ও পড়ার ইতিহাস দেখুন গল্পঘর লাইব্রেরিতে।',
    },
    studio: {
      title: 'লেখক স্টুডিও | GolpoGhor — গল্পঘর',
      description: 'নতুন গল্প লিখুন, ড্রাফট সংরক্ষণ করুন এবং আয় ও উইথড্রয়াল পরিচালনা করুন গল্পঘর লেখক স্টুডিওতে।',
    },
    notifications: {
      title: 'নোটিফিকেশন | GolpoGhor — গল্পঘর',
      description: 'নতুন পর্ব, মন্তব্য, অনুসারী ও পেমেন্ট সংক্রান্ত আপনার সব নোটিফিকেশন দেখুন।',
    },
    admin: {
      title: 'অ্যাডমিন প্যানেল | GolpoGhor — গল্পঘর',
      description: 'গল্পঘর অ্যাডমিন ম্যানেজমেন্ট প্যানেল।',
    },
  };

  const chosen = staticMeta[view] || staticMeta.home;

  return {
    title: chosen.title,
    description: chosen.description,
    canonicalUrl,
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE,
    ogImageAlt: 'GolpoGhor — গল্পঘর | বাংলা গল্প, উপন্যাস ও কবিতার পাঠাগার',
    robots: baseRobots,
    keywords: DEFAULT_SEO_KEYWORDS,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': buildBaseGraph(siteLogoUrl),
    },
  };
}
