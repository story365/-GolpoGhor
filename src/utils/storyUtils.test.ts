import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDirectThreadId,
  buildRecommendations,
  buildSandboxedAdSrcDoc,
  canPublishRole,
  dedupeStoriesBySeries,
  estimateReadingTime,
  filterAndSortStories,
  groupSeriesAndStandalone,
  isNewerVersion,
  isPartEligible,
  isCrossOriginHttpUrl,
  isSafeHttpUrl,
  isStaffRole,
  normalizeHttpUrl,
  paginate,
  parseAdJsonInput,
  seriesSlug,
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

test('parseAdJsonInput parses Adsterra script, array batch, and rejects unsafe URLs', () => {
  const valid = parseAdJsonInput(
    JSON.stringify({
      title: 'Adsterra Sidebar',
      placement: 'sidebar',
      scriptSrc: 'https://www.highperformanceformat.com/abc/invoke.js',
      atOptions: { key: 'abc', format: 'iframe', width: 300, height: 250 },
    })
  );
  assert.equal(valid.error, null);
  assert.equal(valid.ads.length, 1);
  assert.equal(valid.ads[0].adType, 'script');
  assert.equal(valid.ads[0].width, 300);
  assert.equal(valid.ads[0].height, 250);

  const unsafe = parseAdJsonInput(
    JSON.stringify({
      title: 'Bad Ad',
      placement: 'home_banner',
      scriptSrc: 'javascript:alert(1)',
    })
  );
  assert.ok(unsafe.error);
  assert.equal(unsafe.ads.length, 0);

  const invalidJson = parseAdJsonInput('{bad json}');
  assert.ok(invalidJson.error);
});

test('buildSandboxedAdSrcDoc escapes closing script tags and attribute quotes', () => {
  const srcDoc = buildSandboxedAdSrcDoc({
    scriptSrc: 'https://www.highperformanceformat.com/abc/invoke.js',
    containerId: 'container-abc',
    atOptions: { key: '</script><script>alert(1)</script>' },
  });
  assert.ok(srcDoc.includes('id="container-abc"'));
  assert.ok(!srcDoc.includes('</script><script>alert(1)'));
  assert.ok(srcDoc.includes('\\u003c/script>'));
});

test('parseAdJsonInput accepts direct Adsterra <script> and HTML snippets safely', () => {
  const scriptRes = parseAdJsonInput(
    '<script data-cfasync="false" src="https://bauval.org/14/b667e9ea1501386b5b853bc3f545f71c"></script>',
    { title: 'Adsterra Banner', placement: 'home_banner' }
  );
  assert.equal(scriptRes.error, null);
  assert.equal(scriptRes.ads.length, 1);
  assert.equal(scriptRes.ads[0].adType, 'script');
  assert.equal(scriptRes.ads[0].title, 'Adsterra Banner');
  assert.equal(scriptRes.ads[0].placement, 'home_banner');
  assert.equal(scriptRes.ads[0].scriptSrc, 'https://bauval.org/14/b667e9ea1501386b5b853bc3f545f71c');

  const badScriptRes = parseAdJsonInput('<script src="javascript:alert(1)"></script>');
  assert.ok(badScriptRes.error);
  assert.equal(badScriptRes.ads.length, 0);

  const htmlSnippet = parseAdJsonInput(
    '<script>atOptions = {\'key\': \'abc\', \'format\': \'iframe\', \'height\': 90, \'width\': 728, \'params\': {}}</script><script src="https://example.com/invoke.js"></script>',
    { placement: 'home_banner' }
  );
  assert.equal(htmlSnippet.error, null);
  assert.equal(htmlSnippet.ads[0].adType, 'html');
  assert.equal(htmlSnippet.ads[0].placement, 'home_banner');
  assert.equal(htmlSnippet.ads[0].width, 728);
  assert.equal(htmlSnippet.ads[0].height, 90);

  const atOptionsSrcDoc = buildSandboxedAdSrcDoc({
    scriptSrc: 'https://www.highperformanceformat.com/abc/invoke.js',
    atOptions: { key: 'abc', width: 728, height: 90 },
  });
  assert.ok(!atOptionsSrcDoc.includes('async="async"'));
  assert.ok(atOptionsSrcDoc.includes('gg-ad-height'));
});

test('isCrossOriginHttpUrl and SafeFrame iframeSrc parsing enforce origin isolation', () => {
  assert.equal(isCrossOriginHttpUrl('https://ads.example.com/slot.html', 'https://golpoghor.app'), true);
  assert.equal(isCrossOriginHttpUrl('https://golpoghor.app/ad.html', 'https://golpoghor.app'), false);
  assert.equal(isCrossOriginHttpUrl('javascript:alert(1)', 'https://golpoghor.app'), false);

  const safeFrame = parseAdJsonInput(
    JSON.stringify({
      title: 'SafeFrame Banner',
      placement: 'home_banner',
      iframeSrc: 'https://ads.example.com/banner.html',
      width: 728,
      height: 90,
    })
  );
  assert.equal(safeFrame.error, null);
  assert.equal(safeFrame.ads[0].adType, 'iframe');
  assert.equal(safeFrame.ads[0].iframeSrc, 'https://ads.example.com/banner.html');
});

