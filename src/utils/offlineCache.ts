import type { ReadingProgress, Story } from '../types';

const OFFLINE_STORIES_KEY = 'gg_offline_stories_v2';
const READING_HISTORY_KEY = 'gg_reading_history_v2';
const POSITION_BOOKMARKS_KEY = 'gg_position_bookmarks_v2';

export function getOfflineStoriesMap(): Record<string, Story> {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_STORIES_KEY) || '{}') as Record<string, Story>;
  } catch {
    return {};
  }
}

export function saveStoryOffline(story: Story): void {
  if (!story?.id) return;
  try {
    const map = getOfflineStoriesMap();
    map[story.id] = { ...story, savedAt: Date.now() };
    const entries = Object.entries(map).sort((a, b) => (b[1].savedAt || 0) - (a[1].savedAt || 0));
    const bounded = Object.fromEntries(entries.slice(0, 40));
    localStorage.setItem(OFFLINE_STORIES_KEY, JSON.stringify(bounded));
  } catch {
    // Storage quota exceeded — ignore gracefully
  }
}

export function removeStoryOffline(id: string): void {
  try {
    const map = getOfflineStoriesMap();
    delete map[id];
    localStorage.setItem(OFFLINE_STORIES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function getReadingHistory(): Record<string, ReadingProgress> {
  try {
    return JSON.parse(localStorage.getItem(READING_HISTORY_KEY) || '{}') as Record<string, ReadingProgress>;
  } catch {
    return {};
  }
}

export function saveReadingProgress(progress: ReadingProgress): Record<string, ReadingProgress> {
  const map = getReadingHistory();
  const prev = map[progress.storyId];
  map[progress.storyId] = {
    ...progress,
    completed: progress.completed || prev?.completed || progress.scrollPct >= 92,
  };
  try {
    localStorage.setItem(READING_HISTORY_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
  return map;
}

export function getPositionBookmark(storyId: string): number {
  try {
    const map = JSON.parse(localStorage.getItem(POSITION_BOOKMARKS_KEY) || '{}') as Record<string, number>;
    return Number(map[storyId] || 0);
  } catch {
    return 0;
  }
}

export function savePositionBookmark(storyId: string, scrollPct: number): void {
  try {
    const map = JSON.parse(localStorage.getItem(POSITION_BOOKMARKS_KEY) || '{}') as Record<string, number>;
    map[storyId] = Math.round(scrollPct);
    localStorage.setItem(POSITION_BOOKMARKS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function getRecentSearches(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem('gg_recent_searches_v2') || '[]');
    return Array.isArray(raw) ? raw.slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function addRecentSearch(term: string): void {
  const clean = term.trim();
  if (!clean) return;
  try {
    const existing = getRecentSearches().filter((t) => t.toLowerCase() !== clean.toLowerCase());
    localStorage.setItem('gg_recent_searches_v2', JSON.stringify([clean, ...existing].slice(0, 8)));
  } catch {
    // Ignore
  }
}
