import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRouteUrl,
  createEmptyRoute,
  createHistoryState,
  isHistoryStateRecord,
  isSameRouteSnapshot,
  normalizeRoute,
  parseRouteFromSearch,
} from './navigationHistory';

test('parseRouteFromSearch resolves home, reader, series, author, studio, and community routes', () => {
  assert.deepEqual(parseRouteFromSearch(''), createEmptyRoute('home'));
  assert.deepEqual(
    parseRouteFromSearch('?story=abc123'),
    normalizeRoute({ view: 'reader', storyId: 'abc123' })
  );
  assert.deepEqual(
    parseRouteFromSearch('?view=discover'),
    createEmptyRoute('discover')
  );
  assert.deepEqual(
    parseRouteFromSearch('?view=series&series=u1__bakergonj'),
    normalizeRoute({ view: 'series', seriesKey: 'u1__bakergonj' })
  );
  assert.deepEqual(
    parseRouteFromSearch('?view=author&author=u1&authorName=Nilakshar'),
    normalizeRoute({ view: 'author', author: { id: 'u1', name: 'Nilakshar' } })
  );
  assert.deepEqual(
    parseRouteFromSearch('?view=studio&edit=s99'),
    normalizeRoute({ view: 'studio', editId: 's99' })
  );
  assert.deepEqual(
    parseRouteFromSearch('?view=community&dm=u2&dmName=Rahim'),
    normalizeRoute({ view: 'community', dmPeer: { uid: 'u2', name: 'Rahim' } })
  );
});

test('parseRouteFromSearch falls back to home for admin or incomplete deep links', () => {
  assert.deepEqual(parseRouteFromSearch('?view=admin'), createEmptyRoute('home'));
  assert.deepEqual(parseRouteFromSearch('?view=series'), createEmptyRoute('home'));
  assert.deepEqual(parseRouteFromSearch('?view=author'), createEmptyRoute('home'));
  assert.deepEqual(parseRouteFromSearch('?view=unknown_view'), createEmptyRoute('home'));
});

test('buildRouteUrl round-trips query URLs while preserving pathname', () => {
  assert.equal(buildRouteUrl(createEmptyRoute('home'), '/'), '/');
  assert.equal(buildRouteUrl(normalizeRoute({ view: 'reader', storyId: 'st 1' }), '/'), '/?story=st+1');

  const seriesRoute = normalizeRoute({ view: 'series', seriesKey: 'u1__নদী' });
  const seriesUrl = buildRouteUrl(seriesRoute, '/app/');
  assert.ok(seriesUrl.startsWith('/app/?'));
  assert.deepEqual(parseRouteFromSearch(seriesUrl.split('?')[1]), seriesRoute);

  const authorRoute = normalizeRoute({ view: 'author', author: { id: 'u9', name: 'তানিয়া' } });
  const authorUrl = buildRouteUrl(authorRoute, '/');
  assert.deepEqual(parseRouteFromSearch(authorUrl.split('?')[1]), authorRoute);

  for (const infoView of ['about', 'contact', 'privacy', 'terms'] as const) {
    const infoRoute = createEmptyRoute(infoView);
    const infoUrl = buildRouteUrl(infoRoute, '/');
    assert.equal(infoUrl, `/?view=${infoView}`);
    assert.deepEqual(parseRouteFromSearch(infoUrl.split('?')[1]), infoRoute);
  }
});

test('isSameRouteSnapshot detects identical vs changed routes and params', () => {
  const a = normalizeRoute({ view: 'reader', storyId: 's1' });
  const b = normalizeRoute({ view: 'reader', storyId: 's1' });
  const c = normalizeRoute({ view: 'reader', storyId: 's2' });
  const d = createEmptyRoute('discover');

  assert.equal(isSameRouteSnapshot(a, b), true);
  assert.equal(isSameRouteSnapshot(a, c), false);
  assert.equal(isSameRouteSnapshot(a, d), false);
});

test('createHistoryState and isHistoryStateRecord validate history entries strictly', () => {
  const state = createHistoryState(normalizeRoute({ view: 'library' }), 2);
  assert.equal(isHistoryStateRecord(state), true);
  assert.equal(state.depth, 2);
  assert.equal(isHistoryStateRecord(null), false);
  assert.equal(isHistoryStateRecord({ __ggNav: true, depth: -1, route: { view: 'home' } }), false);
  assert.equal(isHistoryStateRecord({ __ggNav: true, depth: 0, route: { view: 'bogus' } }), false);
});
