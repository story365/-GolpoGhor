import type { AppView } from '../types';

export const ALLOWED_DEEP_LINK_VIEWS: ReadonlySet<AppView> = new Set([
  'home',
  'discover',
  'library',
  'community',
  'studio',
  'notifications',
  'membership',
  'admin',
  'reader',
  'series',
  'author',
  'about',
  'contact',
  'privacy',
  'terms',
]);

export interface RouteSnapshot {
  view: AppView;
  storyId: string | null;
  seriesKey: string | null;
  author: { id: string; name: string } | null;
  editId: string | null;
  dmPeer: { uid: string; name: string } | null;
}

export interface HistoryStateRecord {
  __ggNav: true;
  depth: number;
  route: RouteSnapshot;
}

export function createEmptyRoute(view: AppView = 'home'): RouteSnapshot {
  return {
    view,
    storyId: null,
    seriesKey: null,
    author: null,
    editId: null,
    dmPeer: null,
  };
}

export function normalizeRoute(input: Partial<RouteSnapshot> & { view: AppView }): RouteSnapshot {
  const author =
    input.author && typeof input.author.id === 'string' && input.author.id.trim()
      ? { id: input.author.id.trim(), name: String(input.author.name || '').trim() }
      : null;

  const dmPeer =
    input.dmPeer && typeof input.dmPeer.uid === 'string' && input.dmPeer.uid.trim()
      ? { uid: input.dmPeer.uid.trim(), name: String(input.dmPeer.name || '').trim() }
      : null;

  return {
    view: input.view,
    storyId: typeof input.storyId === 'string' && input.storyId.trim() ? input.storyId.trim() : null,
    seriesKey:
      typeof input.seriesKey === 'string' && input.seriesKey.trim() ? input.seriesKey.trim() : null,
    author,
    editId: typeof input.editId === 'string' && input.editId.trim() ? input.editId.trim() : null,
    dmPeer,
  };
}

export function isSameRouteSnapshot(a: RouteSnapshot, b: RouteSnapshot): boolean {
  return (
    a.view === b.view &&
    a.storyId === b.storyId &&
    a.seriesKey === b.seriesKey &&
    (a.author?.id ?? null) === (b.author?.id ?? null) &&
    (a.author?.name ?? null) === (b.author?.name ?? null) &&
    a.editId === b.editId &&
    (a.dmPeer?.uid ?? null) === (b.dmPeer?.uid ?? null) &&
    (a.dmPeer?.name ?? null) === (b.dmPeer?.name ?? null)
  );
}

export function parseRouteFromSearch(search: string): RouteSnapshot {
  const params = new URLSearchParams(search || '');
  const storyParam = params.get('story')?.trim() || null;
  const seriesParam = params.get('series')?.trim() || null;
  const authorIdParam = params.get('author')?.trim() || null;
  const authorNameParam = params.get('authorName')?.trim() || '';
  const editParam = params.get('edit')?.trim() || null;
  const dmUidParam = params.get('dm')?.trim() || null;
  const dmNameParam = params.get('dmName')?.trim() || '';
  const viewParam = (params.get('view')?.trim() || '') as AppView;

  if (storyParam && (!viewParam || viewParam === 'reader')) {
    return normalizeRoute({ view: 'reader', storyId: storyParam });
  }

  if (viewParam === 'series' && seriesParam) {
    return normalizeRoute({ view: 'series', seriesKey: seriesParam });
  }

  if (viewParam === 'author' && authorIdParam) {
    return normalizeRoute({
      view: 'author',
      author: { id: authorIdParam, name: authorNameParam },
    });
  }

  if (viewParam === 'studio') {
    return normalizeRoute({ view: 'studio', editId: editParam });
  }

  if (viewParam === 'community') {
    return normalizeRoute({
      view: 'community',
      dmPeer: dmUidParam ? { uid: dmUidParam, name: dmNameParam } : null,
    });
  }

  if (
    viewParam &&
    ALLOWED_DEEP_LINK_VIEWS.has(viewParam) &&
    viewParam !== 'admin' &&
    viewParam !== 'series' &&
    viewParam !== 'author' &&
    viewParam !== 'reader'
  ) {
    return createEmptyRoute(viewParam);
  }

  return createEmptyRoute('home');
}

export function buildRouteUrl(route: RouteSnapshot, pathname = '/'): string {
  const safePath = pathname || '/';
  const params = new URLSearchParams();

  switch (route.view) {
    case 'home':
      return safePath;
    case 'reader':
      if (route.storyId) {
        params.set('story', route.storyId);
      } else {
        params.set('view', 'reader');
      }
      break;
    case 'series':
      params.set('view', 'series');
      if (route.seriesKey) params.set('series', route.seriesKey);
      break;
    case 'author':
      params.set('view', 'author');
      if (route.author?.id) params.set('author', route.author.id);
      if (route.author?.name) params.set('authorName', route.author.name);
      break;
    case 'studio':
      params.set('view', 'studio');
      if (route.editId) params.set('edit', route.editId);
      break;
    case 'community':
      params.set('view', 'community');
      if (route.dmPeer?.uid) params.set('dm', route.dmPeer.uid);
      if (route.dmPeer?.name) params.set('dmName', route.dmPeer.name);
      break;
    default:
      params.set('view', route.view);
      break;
  }

  const query = params.toString();
  return query ? `${safePath}?${query}` : safePath;
}

export function createHistoryState(route: RouteSnapshot, depth: number): HistoryStateRecord {
  return {
    __ggNav: true,
    depth: Math.max(0, Math.floor(depth)),
    route: normalizeRoute(route),
  };
}

export function isHistoryStateRecord(value: unknown): value is HistoryStateRecord {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<HistoryStateRecord>;
  return (
    candidate.__ggNav === true &&
    typeof candidate.depth === 'number' &&
    Number.isFinite(candidate.depth) &&
    candidate.depth >= 0 &&
    !!candidate.route &&
    typeof candidate.route === 'object' &&
    typeof candidate.route.view === 'string' &&
    ALLOWED_DEEP_LINK_VIEWS.has(candidate.route.view as AppView)
  );
}
