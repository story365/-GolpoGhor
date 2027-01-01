import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AD_PLACEMENT_SPECS,
  buildDirectThreadId,
  buildRecommendations,
  calculateWriterEarningsSummary,
  canPublishRole,
  canReadPaidStory,
  canSkipDailyAd,
  countUnreadNotifications,
  dedupeStoriesBySeries,
  estimateReadingTime,
  filterAndSortStories,
  filterEpisodesForSeries,
  formatScheduledDateTime,
  fromDateTimeLocalValue,
  getAuthorBadgeState,
  getCanonicalSeriesKey,
  getDailyAdMode,
  getLocalDateKey,
  getTransactionSortMs,
  groupSeriesAndStandalone,
  hasPremiumBadge,
  hasPurchasedPaidStory,
  hasVerificationBadge,
  isActivePremium,
  isEarnedWriterTransaction,
  isFutureScheduledTime,
  isNewerVersion,
  isPartEligible,
  isSafeHttpUrl,
  isScheduledStoryDue,
  isSeriesCompleted,
  isStaffRole,
  isStoryPubliclyVisible,
  isValidBannerAd,
  mergePublicStories,
  normalizeHttpUrl,
  paginate,
  PUSH_PROMPT_SNOOZE_MS,
  seriesSlug,
  getFirstLoginNotifSeenKey,
  shouldShowDailyAd,
  shouldShowFirstLoginNotifPopup,
  shouldShowPushPrompt,
  sortNotificationsNewestFirst,
  toDateTimeLocalValue,
  validateStoryPayload,
} from './storyUtils';
import type { Story } from '../types';

const sampleStories: Story[] = [
  {
    id: 's1',
    title: 'বর্ষার রাত',
    body: 'একটা গল্প যেখানে বৃষ্টি পড়ে সারারাত। '.repeat(20),
    category: 'ছোটগল্প',
    lang: 'বাংলা',
    author: 'রাহুল',
    authorId: 'u1',
    status: 'published',
    likes: 12,
    reads: 250,
    hiddenByAdmin: false,
    averageRating: 4.8,
    createdAt: { seconds: 1000 },
  },
  {
    id: 's2',
    title: 'নদীর ওপারে',
    body: 'দ্বিতীয় পর্ব শুরু হচ্ছে এখানে।',
    category: 'উপন্যাস',
    lang: 'বাংলা',
    seriesKey: 'u2__নদী',
    seriesTitle: 'নদী',
    episodeNumber: 2,
    episodeTitle: 'দ্বিতীয় যাত্রা',
    author: 'তানিয়া',
    authorId: 'u2',
    authorVerified: true,
    status: 'published',
    likes: 35,
    reads: 500,
    hiddenByAdmin: false,
    averageRating: 4.5,
    createdAt: { seconds: 2000 },
  },
  {
    id: 's3',
    title: 'নদীর শুরু',
    body: 'প্রথম পর্ব।',
    category: 'উপন্যাস',
    lang: 'বাংলা',
    seriesKey: 'u2__নদী',
    seriesTitle: 'নদী',
    episodeNumber: 1,
    episodeTitle: 'প্রথম দেখা',
    author: 'তানিয়া',
    authorId: 'u2',
    status: 'published',
    likes: 20,
    reads: 600,
    hiddenByAdmin: false,
    averageRating: 4.9,
    createdAt: { seconds: 1500 },
  },
];

test('isPartEligible excludes short stories and poems', () => {
  assert.equal(isPartEligible('ছোটগল্প'), false);
  assert.equal(isPartEligible('কবিতা'), false);
  assert.equal(isPartEligible('উপন্যাস'), true);
  assert.equal(isPartEligible('Thriller'), true);
});

test('estimateReadingTime computes words and positive reading minutes', () => {
  assert.deepEqual(estimateReadingTime(''), { words: 0, minutes: 0 });
  const r = estimateReadingTime('word '.repeat(360));
  assert.equal(r.words, 360);
  assert.equal(r.minutes, 2);
});

test('filterAndSortStories filters by category/search and sorts properly', () => {
  const byCat = filterAndSortStories(sampleStories, { category: 'উপন্যাস', sort: 'popular' });
  assert.equal(byCat.length, 2);
  assert.equal(byCat[0].id, 's3');

  const bySearch = filterAndSortStories(sampleStories, { search: 'বর্ষার' });
  assert.equal(bySearch.length, 1);
  assert.equal(bySearch[0].id, 's1');

  const byRating = filterAndSortStories(sampleStories, { sort: 'rated' });
  assert.equal(byRating[0].id, 's3');
});

test('groupSeriesAndStandalone sorts episodes ascending by episodeNumber', () => {
  const grouped = groupSeriesAndStandalone(sampleStories);
  assert.equal(grouped.standalone.length, 1);
  assert.equal(grouped.series.length, 1);
  assert.equal(grouped.series[0].episodes[0].episodeNumber, 1);
  assert.equal(grouped.series[0].episodes[1].episodeNumber, 2);
  assert.equal(grouped.series[0].authorVerified, true);
});

test('buildRecommendations excludes completed stories and boosts followed authors', () => {
  const recs = buildRecommendations(
    sampleStories,
    { s3: { storyId: 's3', title: 'নদীর শুরু', author: 'তানিয়া', scrollPct: 100, completed: true, lastReadAt: 1 } },
    new Set(['u2'])
  );
  assert.equal(recs.some((r) => r.id === 's3'), false);
  assert.equal(recs[0].id, 's2');
});

test('RBAC helpers distinguish staff and publishing roles', () => {
  assert.equal(isStaffRole('reader'), false);
  assert.equal(isStaffRole('author'), false);
  assert.equal(isStaffRole('moderator'), true);
  assert.equal(isStaffRole('super_admin'), true);
  assert.equal(canPublishRole('reader'), false);
  assert.equal(canPublishRole('author'), true);
  assert.equal(canPublishRole('writer'), true);
});

test('URL safety and thread ID symmetry', () => {
  assert.equal(isSafeHttpUrl('https://golpoghor.app'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(buildDirectThreadId('b', 'a'), buildDirectThreadId('a', 'b'));
  assert.equal(seriesSlug('My Novel 1'), 'my-novel-1');
});

test('validateStoryPayload catches missing required fields', () => {
  assert.ok(validateStoryPayload({ title: '', body: 'text', category: 'ছোটগল্প' }));
  assert.ok(validateStoryPayload({ title: 'Title', body: 'text', category: 'অন্যান্য', topic: '' }));
  assert.ok(
    validateStoryPayload({
      title: 'T',
      body: 'B',
      category: 'উপন্যাস',
      isEpisode: true,
      seriesTitle: 'Series',
      episodeNumber: 0,
      episodeTitle: 'Ep 1',
    })
  );
  assert.equal(validateStoryPayload({ title: 'Valid', body: 'Body', category: 'ছোটগল্প' }), null);
});

test('paginate slices items safely across boundaries', () => {
  const res = paginate([1, 2, 3, 4, 5], 2, 2);
  assert.deepEqual(res.items, [3, 4]);
  assert.equal(res.totalPages, 3);
  assert.equal(res.safePage, 2);
  assert.equal(paginate([1, 2], 9, 2).safePage, 1);
});

test('dedupeStoriesBySeries keeps one entry per series while preserving standalone stories', () => {
  const firstSeen = dedupeStoriesBySeries(sampleStories, 'first_seen');
  assert.equal(firstSeen.length, 2);
  assert.deepEqual(firstSeen.map((s) => s.id), ['s1', 's2']);

  const firstEp = dedupeStoriesBySeries(sampleStories, 'first_episode');
  assert.equal(firstEp.length, 2);
  assert.deepEqual(firstEp.map((s) => s.id), ['s1', 's3']);
});

test('normalizeHttpUrl and isNewerVersion behave reliably', () => {
  assert.equal(normalizeHttpUrl('golpoghor.com/promo'), 'https://golpoghor.com/promo');
  assert.equal(normalizeHttpUrl('https://example.com'), 'https://example.com');
  assert.equal(normalizeHttpUrl(''), '');
  assert.equal(isNewerVersion('2.1.0', '2.0.0'), true);
  assert.equal(isNewerVersion('v2.0.1', '2.0.0'), true);
  assert.equal(isNewerVersion('2.0.0', '2.0.0'), false);
  assert.equal(isNewerVersion('1.9.9', '2.0.0'), false);
});

test('isValidBannerAd accepts safe banner ads and rejects legacy script/unsafe entries', () => {
  assert.equal(isValidBannerAd({ targetUrl: 'https://example.com/offer' }), true);
  assert.equal(isValidBannerAd({ targetUrl: 'https://example.com', adType: 'banner' }), true);
  assert.equal(isValidBannerAd({ targetUrl: 'https://example.com', adType: 'script' }), false);
  assert.equal(isValidBannerAd({ targetUrl: 'https://example.com', adType: 'html' }), false);
  assert.equal(isValidBannerAd({ targetUrl: 'https://example.com', adType: 'iframe' }), false);
  assert.equal(isValidBannerAd({ targetUrl: 'javascript:alert(1)' }), false);
  assert.equal(isValidBannerAd({}), false);
});

test('AD_PLACEMENT_SPECS defines recommended sizes for all eight banner placements', () => {
  assert.equal(Object.keys(AD_PLACEMENT_SPECS).length, 8);
  assert.equal(AD_PLACEMENT_SPECS.home_banner.recommendedSize, '1200 × 300 px');
  assert.equal(AD_PLACEMENT_SPECS.story_top.recommendedSize, '960 × 320 px');
  assert.equal(AD_PLACEMENT_SPECS.story_inline.recommendedSize, '960 × 320 px');
  assert.equal(AD_PLACEMENT_SPECS.sidebar.recommendedSize, '640 × 360 px');
  assert.equal(AD_PLACEMENT_SPECS.discover_banner.recommendedSize, '1200 × 300 px');
  assert.equal(AD_PLACEMENT_SPECS.community_banner.recommendedSize, '1200 × 300 px');
  assert.equal(AD_PLACEMENT_SPECS.series_banner.recommendedSize, '1200 × 300 px');
  assert.ok(AD_PLACEMENT_SPECS.daily_interstitial.recommendedSize.includes('900 × 1200'));
});

test('daily welcome ad date gating and skip countdown helpers behave reliably', () => {
  const day1 = new Date(2026, 11, 22, 10, 0, 0);
  const day2 = new Date(2026, 11, 23, 0, 1, 0);
  assert.equal(getLocalDateKey(day1), '2026-12-22');
  assert.equal(shouldShowDailyAd(null, day1), true);
  assert.equal(shouldShowDailyAd('', day1), true);
  assert.equal(shouldShowDailyAd('2026-12-22', day1), false);
  assert.equal(shouldShowDailyAd('2026-12-22', day2), true);

  assert.equal(canSkipDailyAd(15, 15, 7), false);
  assert.equal(canSkipDailyAd(9, 15, 7), false);
  assert.equal(canSkipDailyAd(8, 15, 7), true);
  assert.equal(canSkipDailyAd(0, 15, 7), true);
});

test('isActivePremium respects membershipExpiry and treats expired trials as inactive', () => {
  const now = Date.parse('2026-12-23T12:00:00.000Z');
  assert.equal(isActivePremium(null, now), false);
  assert.equal(isActivePremium({ membershipTier: 'free' }, now), false);
  assert.equal(isActivePremium({ membershipTier: 'premium', membershipExpiry: null }, now), true);
  assert.equal(
    isActivePremium({ membershipTier: 'premium', membershipExpiry: '2026-12-26T12:00:00.000Z' }, now),
    true
  );
  assert.equal(
    isActivePremium({ membershipTier: 'premium', membershipExpiry: '2026-12-22T12:00:00.000Z' }, now),
    false
  );
});

test('calculateWriterEarningsSummary counts only verified donations/purchases and subtracts withdrawals', () => {
  assert.equal(isEarnedWriterTransaction({ status: 'verified', type: 'donation' }), true);
  assert.equal(isEarnedWriterTransaction({ status: 'paid', type: 'story_purchase' }), true);
  assert.equal(isEarnedWriterTransaction({ status: 'pending_gateway', type: 'donation' }), false);
  assert.equal(isEarnedWriterTransaction({ status: 'verified', type: 'subscription' }), false);

  const summary = calculateWriterEarningsSummary(
    [
      { amount: 250, status: 'verified', type: 'donation' },
      { amount: 100, status: 'paid', type: 'story_purchase' },
      { amount: 500, status: 'pending_gateway', type: 'donation' },
      { amount: 149, status: 'verified', type: 'subscription' },
    ],
    [
      { amount: 100, status: 'paid' },
      { amount: 50, status: 'pending' },
      { amount: 200, status: 'rejected' },
    ]
  );
  assert.deepEqual(summary, {
    totalEarned: 350,
    paidOut: 100,
    pendingWithdraw: 50,
    available: 200,
  });

  assert.ok(getTransactionSortMs('2026-12-23T12:00:00.000Z') > getTransactionSortMs({ seconds: 1000 }));
});

test('canReadPaidStory strictly blocks unpurchased paid series even for active premium users', () => {
  const paidEpisode = {
    id: 'ep2',
    authorId: 'writer1',
    isPremium: true,
    seriesKey: 'writer1__mystery',
  };
  const freeStory = { id: 'free1', authorId: 'writer1', isPremium: false };

  // Free stories are readable by anyone
  assert.equal(canReadPaidStory(freeStory, null, null, []), true);
  // Logged out or non-buyer cannot read paid episode
  assert.equal(canReadPaidStory(paidEpisode, null, null, []), false);
  assert.equal(canReadPaidStory(paidEpisode, 'reader1', 'reader', []), false);
  // Pending purchase does NOT unlock
  assert.equal(
    canReadPaidStory(paidEpisode, 'reader1', 'reader', [
      { status: 'pending_gateway', type: 'story_purchase', targetId: 'ep2', seriesKey: 'writer1__mystery' },
    ]),
    false
  );
  // Subscription transaction does NOT unlock paid series!
  assert.equal(
    canReadPaidStory(paidEpisode, 'reader1', 'reader', [
      { status: 'verified', type: 'subscription', targetId: 'monthly' },
    ]),
    false
  );
  // Buying exact episode unlocks
  assert.equal(
    canReadPaidStory(paidEpisode, 'reader1', 'reader', [
      { status: 'verified', type: 'story_purchase', targetId: 'ep2' },
    ]),
    true
  );
  // Buying series (via seriesKey or sibling episode id) unlocks episode
  assert.equal(
    hasPurchasedPaidStory(paidEpisode, [
      { status: 'verified', type: 'story_purchase', targetId: 'ep1', seriesKey: 'writer1__mystery' },
    ]),
    true
  );
  assert.equal(
    hasPurchasedPaidStory(
      paidEpisode,
      [{ status: 'paid', type: 'story_purchase', targetId: 'ep1' }],
      ['ep1', 'ep2']
    ),
    true
  );
  // Author and admin can always read
  assert.equal(canReadPaidStory(paidEpisode, 'writer1', 'author', []), true);
  assert.equal(canReadPaidStory(paidEpisode, 'admin1', 'admin', []), true);
});

test('hasPremiumBadge and hasVerificationBadge reflect active premium and admin verification', () => {
  const now = Date.parse('2026-12-23T12:00:00.000Z');
  const activePrem = { verified: false, membershipTier: 'premium', membershipExpiry: '2026-12-26T12:00:00.000Z' };
  const expiredPrem = { verified: false, membershipTier: 'premium', membershipExpiry: '2026-12-22T12:00:00.000Z' };
  const adminVerified = { verified: true, membershipTier: 'free' };

  assert.equal(hasPremiumBadge(activePrem, now), true);
  assert.equal(hasVerificationBadge(activePrem, now), true);
  assert.equal(hasPremiumBadge(expiredPrem, now), false);
  assert.equal(hasVerificationBadge(expiredPrem, now), false);
  assert.equal(hasPremiumBadge(adminVerified, now), false);
  assert.equal(hasVerificationBadge(adminVerified, now), true);
});

test('notification helpers sort newest first and count unread items accurately', () => {
  const list = [
    { id: 'n1', read: true, createdAt: { seconds: 100 } },
    { id: 'n2', read: false, createdAt: '2026-12-23T10:00:00.000Z' },
    { id: 'n3', read: false, createdAt: { seconds: 500 } },
  ];
  const sorted = sortNotificationsNewestFirst(list);
  assert.deepEqual(sorted.map((n) => n.id), ['n2', 'n3', 'n1']);
  assert.equal(countUnreadNotifications(sorted), 2);
});

test('getAuthorBadgeState exposes active premium and verification badges to other users', () => {
  const now = Date.parse('2026-12-24T12:00:00.000Z');
  const pubMap = {
    writerPrem: {
      membershipTier: 'premium',
      membershipExpiry: '2026-12-27T12:00:00.000Z',
    },
    writerExpired: {
      membershipTier: 'premium',
      membershipExpiry: '2026-12-20T12:00:00.000Z',
    },
    writerAdminVer: {
      verified: true,
      membershipTier: 'free',
    },
  };

  assert.deepEqual(
    getAuthorBadgeState('writerPrem', false, pubMap, 'viewer1', null, now),
    { isPremium: true, isVerified: true }
  );
  assert.deepEqual(
    getAuthorBadgeState('writerExpired', false, pubMap, 'viewer1', null, now),
    { isPremium: false, isVerified: false }
  );
  assert.deepEqual(
    getAuthorBadgeState('writerAdminVer', false, pubMap, 'viewer1', null, now),
    { isPremium: false, isVerified: true }
  );
  assert.deepEqual(
    getAuthorBadgeState('selfUser', false, {}, 'selfUser', { membershipTier: 'premium', membershipExpiry: '2026-12-28T00:00:00.000Z' }, now),
    { isPremium: true, isVerified: true }
  );
});

test('getDailyAdMode opens direct-link ads full-screen with GolpoGhor running in background', () => {
  assert.equal(getDailyAdMode(null), 'none');
  assert.equal(
    getDailyAdMode({ targetUrl: 'https://ads.example.com/direct' }),
    'fullscreen_embed'
  );
  assert.equal(
    getDailyAdMode({ targetUrl: 'https://ads.example.com/direct', imageUrl: 'https://cdn.example.com/banner.jpg' }),
    'fullscreen_image'
  );
  assert.equal(
    getDailyAdMode({ targetUrl: 'javascript:alert(1)' }),
    'none'
  );
});

test('multi-post scheduling helpers round-trip local datetime and reject invalid inputs', () => {
  const inputA = '2027-01-15T09:30';
  const inputB = '2027-01-20T21:45';
  const isoA = fromDateTimeLocalValue(inputA);
  const isoB = fromDateTimeLocalValue(inputB);
  assert.ok(isoA && isoA.endsWith('Z'));
  assert.ok(isoB && isoB.endsWith('Z'));
  assert.notEqual(isoA, isoB);
  assert.equal(toDateTimeLocalValue(isoA), inputA);
  assert.equal(toDateTimeLocalValue(isoB), inputB);

  // Firestore-like timestamp object
  const secsA = Math.floor(Date.parse(isoA) / 1000);
  assert.equal(toDateTimeLocalValue({ seconds: secsA }), inputA);

  // Invalid / empty / calendar rollover inputs
  assert.equal(fromDateTimeLocalValue(''), null);
  assert.equal(fromDateTimeLocalValue('not-a-date'), null);
  assert.equal(fromDateTimeLocalValue('2027-02-31T10:00'), null);
  assert.equal(toDateTimeLocalValue(''), '');
  assert.equal(toDateTimeLocalValue(null), '');

  // Future check
  const now = Date.parse('2026-12-28T00:00:00.000Z');
  assert.equal(isFutureScheduledTime(isoA, now), true);
  assert.equal(isFutureScheduledTime('2026-12-27T00:00:00.000Z', now), false);
  assert.ok(formatScheduledDateTime(isoA, 'bn').length > 0);
});

test('isSeriesCompleted and groupSeriesAndStandalone detect finished series', () => {
  assert.equal(isSeriesCompleted([]), false);
  assert.equal(isSeriesCompleted([{ isFinalEpisode: false }]), false);
  assert.equal(isSeriesCompleted([{ isFinalEpisode: false }, { isFinalEpisode: true }]), true);

  const groupedOngoing = groupSeriesAndStandalone(sampleStories);
  assert.equal(groupedOngoing.series[0].completed, false);

  const withFinale = sampleStories.map((s) => (s.id === 's2' ? { ...s, isFinalEpisode: true } : s));
  const groupedDone = groupSeriesAndStandalone(withFinale);
  assert.equal(groupedDone.series[0].completed, true);
});

test('shouldShowPushPrompt gates properly on auth, browser support, permission, and 7-day snooze', () => {
  const now = Date.parse('2026-12-28T12:00:00.000Z');
  const base = {
    signedIn: true,
    supported: true,
    vapidConfigured: true,
    permission: 'default',
    alreadyEnabled: false,
    dismissedAtMs: null,
    suppressed: false,
    nowMs: now,
  };
  assert.equal(shouldShowPushPrompt(base), true);
  assert.equal(shouldShowPushPrompt({ ...base, signedIn: false }), false);
  assert.equal(shouldShowPushPrompt({ ...base, signedIn: false, allowLoggedOut: true }), true);
  assert.equal(shouldShowPushPrompt({ ...base, suppressed: true }), false);
  assert.equal(shouldShowPushPrompt({ ...base, supported: false }), false);
  assert.equal(shouldShowPushPrompt({ ...base, vapidConfigured: false }), false);
  assert.equal(shouldShowPushPrompt({ ...base, permission: 'granted' }), false);
  assert.equal(shouldShowPushPrompt({ ...base, permission: 'denied' }), false);
  assert.equal(shouldShowPushPrompt({ ...base, alreadyEnabled: true }), false);
  assert.equal(shouldShowPushPrompt({ ...base, dismissedAtMs: now - 1000 }), false);
  assert.equal(
    shouldShowPushPrompt({ ...base, dismissedAtMs: now - PUSH_PROMPT_SNOOZE_MS - 1 }),
    true
  );
});

test('shouldShowFirstLoginNotifPopup shows once per user when permission is default', () => {
  assert.equal(getFirstLoginNotifSeenKey('uid_42'), 'gg_notif_prompt_seen_uid_42');
  const base = {
    signedIn: true,
    hasNotificationApi: true,
    permission: 'default',
    alreadyEnabled: false,
    seenBefore: false,
    suppressed: false,
  };
  assert.equal(shouldShowFirstLoginNotifPopup(base), true);
  assert.equal(shouldShowFirstLoginNotifPopup({ ...base, signedIn: false }), false);
  assert.equal(shouldShowFirstLoginNotifPopup({ ...base, hasNotificationApi: false }), false);
  assert.equal(shouldShowFirstLoginNotifPopup({ ...base, permission: 'granted' }), false);
  assert.equal(shouldShowFirstLoginNotifPopup({ ...base, permission: 'denied' }), false);
  assert.equal(shouldShowFirstLoginNotifPopup({ ...base, alreadyEnabled: true }), false);
  assert.equal(shouldShowFirstLoginNotifPopup({ ...base, seenBefore: true }), false);
  assert.equal(shouldShowFirstLoginNotifPopup({ ...base, suppressed: true }), false);
});

test('Bengali seriesSlug preserves vowel marks and merges split legacy/stripped series keys', () => {
  assert.equal(seriesSlug('বাকেরগঞ্জ এক্সপ্রেস'), 'বাকেরগঞ্জ-এক্সপ্রেস');
  // In Unicode NFC, Bengali precomposed 'য়' (U+09DF) normalizes to 'য' + '়' (U+09AF U+09BC)
  assert.equal(seriesSlug('বৃষ্টির ছায়ায় কুয়াশার গান'), 'বৃষ্টির ছায়ায় কুয়াশার গান'.replace(/\s+/g, '-'));
  assert.equal(seriesSlug('ছায়ায়'.normalize('NFD')), seriesSlug('ছায়ায়'.normalize('NFC')));

  const authorId = 'y3tGbbcwh7g5dV3zMiDWiCROA3w1';
  const legacyKey = `${authorId}__বাকেরগঞ্জ-এক্সপ্রেস`;
  const strippedKey = `${authorId}__বকরগঞজ-একসপরস`;

  const splitSeries: Story[] = [
    ...Array.from({ length: 11 }, (_, idx) => ({
      id: `bk-${idx + 1}`,
      title: `বাকেরগঞ্জ এক্সপ্রেস - পর্ব ${idx + 1}`,
      body: 'গল্পের অংশ',
      category: 'উপন্যাস',
      lang: 'বাংলা',
      seriesKey: legacyKey,
      seriesTitle: 'বাকেরগঞ্জ এক্সপ্রেস',
      episodeNumber: idx + 1,
      episodeTitle: `পর্ব ${idx + 1}`,
      author: 'নীলাক্ষর',
      authorId,
      status: 'published' as const,
      likes: 1,
      reads: 10,
      hiddenByAdmin: false,
      createdAt: { seconds: 1000 + idx },
    })),
    {
      id: 'bk-12',
      title: 'বাকেরগঞ্জ এক্সপ্রেস - পর্ব ১২',
      body: 'নতুন পর্ব',
      category: 'উপন্যাস',
      lang: 'বাংলা',
      seriesKey: strippedKey,
      seriesTitle: 'বাকেরগঞ্জ এক্সপ্রেস',
      episodeNumber: 12,
      episodeTitle: 'পর্ব ১২',
      author: 'নীলাক্ষর',
      authorId,
      status: 'published' as const,
      likes: 5,
      reads: 20,
      hiddenByAdmin: false,
      createdAt: { seconds: 2000 },
    },
  ];

  // Both legacy and stripped keys resolve to the exact same canonical key
  assert.equal(getCanonicalSeriesKey(splitSeries[0]), legacyKey);
  assert.equal(getCanonicalSeriesKey(splitSeries[11]), legacyKey);

  // groupSeriesAndStandalone merges all 12 episodes into 1 series in order 1..12
  const grouped = groupSeriesAndStandalone(splitSeries);
  assert.equal(grouped.series.length, 1);
  assert.equal(grouped.series[0].episodes.length, 12);
  assert.equal(grouped.series[0].episodes[0].episodeNumber, 1);
  assert.equal(grouped.series[0].episodes[11].episodeNumber, 12);

  // dedupeStoriesBySeries returns 1 entry instead of 2 split cards
  assert.equal(dedupeStoriesBySeries(splitSeries, 'first_seen').length, 1);
  assert.equal(dedupeStoriesBySeries(splitSeries, 'first_episode').length, 1);

  // filterEpisodesForSeries returns all 12 episodes whether queried by legacy OR stripped key
  const byLegacy = filterEpisodesForSeries(splitSeries, legacyKey);
  const byStripped = filterEpisodesForSeries(splitSeries, strippedKey);
  assert.equal(byLegacy.length, 12);
  assert.equal(byStripped.length, 12);
  assert.deepEqual(byLegacy.map((s) => s.episodeNumber), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(byStripped.map((s) => s.episodeNumber), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

  // Also verify precomposed 'য়' (U+09DF) vs decomposed 'য়' (U+09AF U+09BC) merge cleanly
  const rainSeries: Story[] = [
    {
      id: 'rn-1',
      title: 'বৃষ্টির ছায়ায় কুয়াশার গান - পর্ব ১',
      body: 'পর্ব ১',
      category: 'উপন্যাস',
      lang: 'বাংলা',
      seriesKey: `${authorId}__বৃষ্টির-ছায়ায়-কুয়াশার-গান`,
      seriesTitle: 'বৃষ্টির ছায়ায় কুয়াশার গান',
      episodeNumber: 1,
      author: 'নীলাক্ষর',
      authorId,
      status: 'published',
      likes: 1,
      reads: 1,
      hiddenByAdmin: false,
      createdAt: { seconds: 100 },
    },
    {
      id: 'rn-10',
      title: 'বৃষ্টির ছায়ায় কুয়াশার গান - পর্ব ১০',
      body: 'পর্ব ১০',
      category: 'উপন্যাস',
      lang: 'বাংলা',
      seriesKey: `${authorId}__বষটর-ছয়য়-কয়শর-গন`,
      seriesTitle: 'বৃষ্টির ছায়ায় কুয়াশার গান',
      episodeNumber: 10,
      author: 'নীলাক্ষর',
      authorId,
      status: 'published',
      likes: 1,
      reads: 1,
      hiddenByAdmin: false,
      createdAt: { seconds: 200 },
    },
  ];
  assert.equal(groupSeriesAndStandalone(rainSeries).series.length, 1);
  assert.equal(
    filterEpisodesForSeries(rainSeries, `${authorId}__বৃষ্টির-ছায়ায়-কুয়াশার-গান`).length,
    2
  );
  assert.equal(
    filterEpisodesForSeries(rainSeries, `${authorId}__বষটর-ছয়য়-কয়শর-গন`).length,
    2
  );
});

test('scheduled story visibility and merge helpers release posts at exact scheduled time without exposing early drafts', () => {
  const now = Date.parse('2026-12-29T09:00:00.000Z'); // 3:00 PM Dhaka
  const dueIso = '2026-12-29T09:00:00.000Z';
  const pastIso = '2026-12-29T08:55:00.000Z';
  const futureIso = '2026-12-29T09:05:00.000Z';

  const make = (over: Partial<Story>): Story => ({
    id: 'id',
    title: 'T',
    body: 'B',
    category: 'উপন্যাস',
    lang: 'বাংলা',
    author: 'A',
    authorId: 'u1',
    status: 'scheduled',
    likes: 0,
    reads: 0,
    hiddenByAdmin: false,
    ...over,
  });

  const dueExact = make({ id: 'due-exact', scheduledAt: dueIso });
  const dueTs = make({ id: 'due-ts', scheduledAtTs: { seconds: Math.floor(Date.parse(pastIso) / 1000) } });
  const futureStory = make({ id: 'future', scheduledAt: futureIso });
  const hiddenDue = make({ id: 'hidden-due', scheduledAt: pastIso, hiddenByAdmin: true });
  const pendingDue = make({ id: 'pending-due', status: 'pending', scheduledAt: pastIso });
  const published = make({ id: 'pub', status: 'published' });

  // Due detection
  assert.equal(isScheduledStoryDue(dueExact, now), true);
  assert.equal(isScheduledStoryDue(dueTs, now), true);
  assert.equal(isScheduledStoryDue(futureStory, now), false);
  assert.equal(isScheduledStoryDue(pendingDue, now), false);

  // Public visibility
  assert.equal(isStoryPubliclyVisible(published, now), true);
  assert.equal(isStoryPubliclyVisible(dueExact, now), true);
  assert.equal(isStoryPubliclyVisible(dueTs, now), true);
  assert.equal(isStoryPubliclyVisible(futureStory, now), false);
  assert.equal(isStoryPubliclyVisible(hiddenDue, now), false);
  assert.equal(isStoryPubliclyVisible(pendingDue, now), false);

  // Merge deduplicates and filters strictly
  const merged = mergePublicStories([published], [published, dueExact, dueTs, futureStory, hiddenDue, pendingDue], now);
  assert.deepEqual(
    merged.map((s) => s.id),
    ['pub', 'due-exact', 'due-ts']
  );
});
