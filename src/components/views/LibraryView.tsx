import React, { useEffect, useMemo, useState } from 'react';
import { BookMarked, Bookmark, Star, CheckCircle2, Clock, Users, PenLine } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { fetchMyStories } from '../../firebase/service';
import type { Story } from '../../types';
import { getOfflineStoriesMap } from '../../utils/offlineCache';
import { localizeCategory } from '../../utils/i18n';

type LibTab = 'saved' | 'continue' | 'favorites' | 'completed' | 'history' | 'following' | 'mine';

export const LibraryView: React.FC = () => {
  const {
    user,
    stories,
    bookmarks,
    favorites,
    following,
    history,
    handleBookmarkStory,
    handleFollowWriter,
    navigate,
    openAuthModal,
    uiLang,
    tr,
  } = useApp();

  const [tab, setTab] = useState<LibTab>('saved');
  const [myStories, setMyStories] = useState<Story[]>([]);

  useEffect(() => {
    if (!user) return;
    fetchMyStories(user.uid).then(setMyStories).catch(() => {});
  }, [user]);

  const offlineMap = useMemo(() => getOfflineStoriesMap(), [bookmarks.size, stories.length]);

  const savedStories = useMemo(() => {
    const ids = new Set([...bookmarks, ...Object.keys(offlineMap)]);
    const list: Story[] = [];
    ids.forEach((id) => {
      const s = stories.find((st) => st.id === id) || offlineMap[id];
      if (s && s.status === 'published' && !s.hiddenByAdmin) list.push(s);
    });
    return list;
  }, [bookmarks, offlineMap, stories]);

  const favoriteStories = useMemo(
    () => stories.filter((s) => favorites.has(s.id)),
    [stories, favorites]
  );

  const historyList = useMemo(
    () => Object.values(history).sort((a, b) => b.lastReadAt - a.lastReadAt),
    [history]
  );

  const continueList = historyList.filter((h) => !h.completed && h.scrollPct > 3);
  const completedList = historyList.filter((h) => h.completed);

  const followedAuthors = useMemo(() => {
    return [...following].map((uid) => {
      const found = stories.find((s) => s.authorId === uid);
      return { uid, name: found?.author || `Writer (${uid.slice(0, 6)})`, count: stories.filter((s) => s.authorId === uid).length };
    });
  }, [following, stories]);

  const tabs: { id: LibTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'saved', label: tr('libTabSaved', { n: savedStories.length }), icon: Bookmark },
    { id: 'continue', label: tr('libTabContinue', { n: continueList.length }), icon: BookMarked },
    { id: 'favorites', label: tr('libTabFav', { n: favoriteStories.length }), icon: Star },
    { id: 'completed', label: tr('libTabCompleted', { n: completedList.length }), icon: CheckCircle2 },
    { id: 'history', label: tr('libTabHistory', { n: historyList.length }), icon: Clock },
    { id: 'following', label: tr('libTabFollowing', { n: followedAuthors.length }), icon: Users },
    { id: 'mine', label: tr('libTabMine', { n: myStories.length }), icon: PenLine },
  ];

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">{tr('libKicker')}</p>
          <h1 className="font-literary text-3xl font-bold">{tr('libTitle')}</h1>
        </div>
        {!user && (
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
          >
            {tr('libLoginSync')}
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {tabs.map((t) => {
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
              <Icon className="w-4 h-4" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 md:p-6">
        {tab === 'saved' && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {savedStories.map((s) => (
              <div key={s.id} className="p-4 rounded-xl border border-[var(--gg-line)] flex flex-col justify-between gap-3">
                <div>
                  <h3 className="font-literary font-bold">{s.title}</h3>
                  <p className="text-xs text-[var(--gg-muted)] mt-1">{s.author}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('reader', { storyId: s.id })}
                    className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold"
                  >
                    {tr('readBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBookmarkStory(s)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-semibold"
                  >
                    {tr('libRemoveBtn')}
                  </button>
                </div>
              </div>
            ))}
            {savedStories.length === 0 && (
              <p className="text-sm text-[var(--gg-muted)] col-span-full py-6 text-center">
                {tr('libEmptySaved')}
              </p>
            )}
          </div>
        )}

        {(tab === 'continue' || tab === 'completed' || tab === 'history') && (
          <div className="divide-y divide-[var(--gg-line)]">
            {(tab === 'continue' ? continueList : tab === 'completed' ? completedList : historyList).map((h) => (
              <div key={h.storyId} className="py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-literary font-bold truncate">{h.title}</p>
                  <p className="text-xs text-[var(--gg-muted)] tabular-nums">
                    {h.author} · {h.completed ? tr('completed') : `${h.scrollPct}%`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('reader', { storyId: h.storyId })}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold shrink-0"
                >
                  {h.completed ? tr('libRereadBtn') : tr('libResumeBtn')}
                </button>
              </div>
            ))}
            {(tab === 'continue' ? continueList : tab === 'completed' ? completedList : historyList).length === 0 && (
              <p className="text-sm text-[var(--gg-muted)] py-6 text-center">{tr('libEmptyHistory')}</p>
            )}
          </div>
        )}

        {tab === 'favorites' && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {favoriteStories.map((s) => (
              <div key={s.id} className="p-4 rounded-xl border border-[var(--gg-line)] flex flex-col justify-between gap-3">
                <div>
                  <h3 className="font-literary font-bold">{s.title}</h3>
                  <p className="text-xs text-[var(--gg-muted)] mt-1">{s.author}</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('reader', { storyId: s.id })}
                  className="w-fit px-3 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold"
                >
                  {tr('readBtn')}
                </button>
              </div>
            ))}
            {favoriteStories.length === 0 && (
              <p className="text-sm text-[var(--gg-muted)] col-span-full py-6 text-center">{tr('libEmptyFav')}</p>
            )}
          </div>
        )}

        {tab === 'following' && (
          <div className="divide-y divide-[var(--gg-line)]">
            {followedAuthors.map((a) => (
              <div key={a.uid} className="py-3.5 flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => navigate('author', { author: { id: a.uid, name: a.name } })}
                  className="text-start"
                >
                  <p className="font-bold text-[var(--gg-ink)] hover:text-[var(--gg-brand)]">{a.name}</p>
                  <p className="text-xs text-[var(--gg-muted)] tabular-nums">{tr('homeCatalogCount', { stories: a.count, series: 0 }).split('·')[0].trim()}</p>
                </button>
                <button
                  type="button"
                  onClick={() => handleFollowWriter(a.uid, a.name)}
                  className="px-3.5 py-1.5 rounded-lg border border-[var(--gg-line)] text-xs font-semibold"
                >
                  {tr('libUnfollowBtn')}
                </button>
              </div>
            ))}
            {followedAuthors.length === 0 && (
              <p className="text-sm text-[var(--gg-muted)] py-6 text-center">{tr('libEmptyFollowing')}</p>
            )}
          </div>
        )}

        {tab === 'mine' && (
          <div className="divide-y divide-[var(--gg-line)]">
            {myStories.map((s) => (
              <div key={s.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-literary font-bold">{s.title}</p>
                  <p className="text-xs text-[var(--gg-muted)]">
                    <strong className="text-[var(--gg-ink-soft)]">{s.status}</strong> · {localizeCategory(s.category, uiLang)}
                    {s.seriesKey ? ` · ${s.seriesTitle} / ${tr('episodeLabel', { n: s.episodeNumber || 1 })}` : ''}
                  </p>
                  {s.status === 'rejected' && s.adminNote && (
                    <p className="text-xs text-[var(--gg-danger)] mt-1">{s.adminNote}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => navigate('studio', { editId: s.id })}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold w-fit"
                >
                  {tr('libEditBtn')}
                </button>
              </div>
            ))}
            {myStories.length === 0 && (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm text-[var(--gg-muted)]">{tr('libEmptyMine')}</p>
                <button
                  type="button"
                  onClick={() => navigate('studio')}
                  className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
                >
                  {tr('homeWriteNewBtn')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
