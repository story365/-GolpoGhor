import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanonicalUrl,
  buildSeoMetadata,
  buildSeriesShareUrl,
  buildStoryShareUrl,
  DEFAULT_OG_IMAGE,
  DEFAULT_SEO_DESCRIPTION,
  DEFAULT_SEO_TITLE,
  isNoIndexView,
  SITE_ORIGIN,
  truncateSeoText,
} from './seo';
import type { Story } from '../types';

const sampleStory: Story = {
  id: 'st-101',
  title: 'মেঘলা বিকেল',
  body: '<p>শহরের শেষে ছোট্ট এক বাড়ির বারান্দায় বসে ছিল রাহুল। হঠাৎ বৃষ্টি নেমে এল আর পুরোনো চিঠির গন্ধে ফিরে এল হারানো স্মৃতি।</p>',
  category: 'রোমান্টিক',
  lang: 'বাংলা',
  tags: ['বৃষ্টি', 'স্মৃতি'],
  coverUrl: 'https://example.com/cover.jpg',
  author: 'নীলাক্ষর',
  authorId: 'u-1',
  status: 'published',
  likes: 12,
  reads: 300,
  hiddenByAdmin: false,
  createdAt: { seconds: 1735000000 },
};

test('home SEO defaults meet snippet length guidelines', () => {
  const meta = buildSeoMetadata({ view: 'home' });
  assert.equal(meta.title, DEFAULT_SEO_TITLE);
  assert.equal(meta.description, DEFAULT_SEO_DESCRIPTION);
  assert.ok(meta.title.length >= 30 && meta.title.length <= 60, `title length=${meta.title.length}`);
  assert.ok(
    meta.description.length >= 120 && meta.description.length <= 160,
    `description length=${meta.description.length}`
  );
  assert.equal(meta.canonicalUrl, `${SITE_ORIGIN}/`);
  assert.equal(meta.ogImage, DEFAULT_OG_IMAGE);
  assert.equal(meta.robots, 'index, follow, max-image-preview:large');
  assert.ok(Array.isArray(meta.jsonLd['@graph']));
});

test('reader SEO builds Article schema and strips HTML', () => {
  const meta = buildSeoMetadata({
    view: 'reader',
    activeStoryId: 'st-101',
    stories: [sampleStory],
  });
  assert.equal(meta.ogType, 'article');
  assert.equal(meta.canonicalUrl, `${SITE_ORIGIN}/?story=st-101`);
  assert.equal(meta.ogImage, 'https://example.com/cover.jpg');
  assert.ok(!meta.description.includes('<p>'));
  assert.equal(meta.jsonLd['@type'], 'Article');
  assert.equal(meta.jsonLd.isAccessibleForFree, true);
});

test('paid story SEO never leaks locked full body into meta description', () => {
  const paidStory: Story = {
    ...sampleStory,
    id: 'st-paid',
    isPremium: true,
    body: 'SECRET_PAID_CHAPTER_BODY_DO_NOT_LEAK',
    summary: undefined,
    previewText: undefined,
    coverUrl: 'javascript:alert(1)',
  };
  const meta = buildSeoMetadata({
    view: 'reader',
    activeStoryId: 'st-paid',
    stories: [paidStory],
  });
  assert.ok(!meta.description.includes('SECRET_PAID_CHAPTER_BODY_DO_NOT_LEAK'));
  assert.equal(meta.ogImage, DEFAULT_OG_IMAGE);
  assert.equal(meta.jsonLd.isAccessibleForFree, false);
});

test('series SEO builds BookSeries schema and episode count title', () => {
  const ep1: Story = {
    ...sampleStory,
    id: 'ep-1',
    seriesKey: 'sr-1',
    seriesTitle: 'নীল কুয়াশা',
    episodeNumber: 1,
  };
  const ep2: Story = { ...ep1, id: 'ep-2', episodeNumber: 2 };
  const meta = buildSeoMetadata({
    view: 'series',
    activeSeriesKey: 'sr-1',
    stories: [ep1, ep2],
  });
  assert.ok(meta.title.includes('নীল কুয়াশা'));
  assert.ok(meta.title.includes('2 পর্ব'));
  assert.equal(meta.jsonLd['@type'], 'BookSeries');
  assert.equal(meta.canonicalUrl, `${SITE_ORIGIN}/?view=series&series=sr-1`);
});

test('author SEO builds ProfilePage schema with safe social links only', () => {
  const meta = buildSeoMetadata({
    view: 'author',
    activeAuthor: { id: 'u-1', name: 'নীলাক্ষর' },
    stories: [sampleStory],
    publicProfiles: {
      'u-1': {
        uid: 'u-1',
        displayName: 'নীলাক্ষর',
        bio: 'বাংলা গল্প ও উপন্যাস লেখক।',
        facebook: 'https://facebook.com/nilakkhor',
        website: 'javascript:void(0)',
      },
    },
  });
  assert.equal(meta.ogType, 'profile');
  assert.equal(meta.jsonLd['@type'], 'ProfilePage');
  const entity = meta.jsonLd.mainEntity as { sameAs?: string[] };
  assert.deepEqual(entity.sameAs, ['https://facebook.com/nilakkhor']);
});

test('private views return noindex, nofollow', () => {
  for (const v of ['admin', 'studio', 'notifications', 'library'] as const) {
    assert.equal(isNoIndexView(v), true);
    assert.equal(buildSeoMetadata({ view: v }).robots, 'noindex, nofollow');
  }
  assert.equal(isNoIndexView('discover'), false);
  assert.equal(buildCanonicalUrl('discover'), `${SITE_ORIGIN}/?view=discover`);
});

test('truncateSeoText trims gracefully on word boundaries', () => {
  assert.equal(truncateSeoText('  একটি   সহজ   পরীক্ষা ', 50), 'একটি সহজ পরীক্ষা');
  const long = truncateSeoText('alpha beta gamma delta epsilon zeta', 18);
  assert.ok(long.endsWith('…'));
  assert.ok(long.length <= 18);
});

test('buildStoryShareUrl defaults to branded domain and supports optional worker proxy', () => {
  assert.equal(
    buildStoryShareUrl('st-101', {
      paymentWorkerUrl: 'https://golpoghor-pay.md1anik22110.workers.dev/',
      shareBaseUrl: 'https://golpoghor.2bd.net',
    }),
    'https://golpoghor.2bd.net/?story=st-101'
  );
  assert.equal(
    buildStoryShareUrl('st-101', {
      paymentWorkerUrl: 'https://golpoghor-pay.md1anik22110.workers.dev/',
      shareBaseUrl: 'https://golpoghor.2bd.net',
      useWorkerShareProxy: true,
    }),
    'https://golpoghor-pay.md1anik22110.workers.dev/share?story=st-101'
  );
  assert.equal(
    buildStoryShareUrl('st 2', {
      paymentWorkerUrl: 'javascript:alert(1)',
      shareBaseUrl: 'https://golpoghor.2bd.net/',
      useWorkerShareProxy: true,
    }),
    'https://golpoghor.2bd.net/?story=st%202'
  );
  assert.equal(
    buildStoryShareUrl('st-9', {
      fallbackOrigin: 'https://example.com/app',
    }),
    'https://example.com/app/?story=st-9'
  );
});

test('buildSeriesShareUrl builds clean branded series page URLs', () => {
  assert.equal(
    buildSeriesShareUrl('u1__নদীর-গল্প', {
      shareBaseUrl: 'https://golpoghor.2bd.net/',
    }),
    `https://golpoghor.2bd.net/?view=series&series=${encodeURIComponent('u1__নদীর-গল্প')}`
  );
  assert.equal(
    buildSeriesShareUrl('sr 42', {
      shareBaseUrl: 'javascript:alert(1)',
    }),
    'https://golpoghor.2bd.net/?view=series&series=sr%2042'
  );
  assert.equal(buildSeriesShareUrl(''), SITE_ORIGIN);
});
