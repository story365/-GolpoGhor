import React, { useEffect, useMemo, useState } from 'react';
import { BookMarked, Bookmark, Star, CheckCircle2, Clock, Users, PenLine } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { fetchMyStories } from '../../firebase/service';
import type { Story } from '../../types';
import { getOfflineStoriesMap } from '../../utils/offlineCache';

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
    { id: 'saved', label: `সংরক্ষিত (${savedStories.length})`, icon: Bookmark },
    { id: 'continue', label: `চলমান (${continueList.length})`, icon: BookMarked },
    { id: 'favorites', label: `প্রিয় (${favoriteStories.length})`, icon: Star },
    { id: 'completed', label: `সম্পন্ন (${completedList.length})`, icon: CheckCircle2 },
    { id: 'history', label: `ইতিহাস (${historyList.length})`, icon: Clock },
    { id: 'following', label: `অনুসরণ (${followedAuthors.length})`, icon: Users },
    { id: 'mine', label: `আমার লেখা (${myStories.length})`, icon: PenLine },
  ];

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">ব্যক্তিগত পাঠাগার</p>
          <h1 className="font-literary text-3xl font-bold">আমার লাইব্রেরি</h1>
        </div>
        {!user && (
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
          >
            সিঙ্ক করতে লগইন করুন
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
                  <p className="text-xs text-[var(--gg-muted)] mt-1">{s.author} · অফলাইনে উপলব্ধ</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('reader', { storyId: s.id })}
                    className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold"
                  >
                    পড়ুন
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBookmarkStory(s)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-semibold"
                  >
                    সরান
                  </button>
                </div>
              </div>
            ))}
            {savedStories.length === 0 && (
              <p className="text-sm text-[var(--gg-muted)] col-span-full py-6 text-center">
                এখনো কোনো গল্প সংরক্ষণ করেননি।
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
                    {h.author} · {h.completed ? 'সম্পন্ন' : `${h.scrollPct}% পড়া`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('reader', { storyId: h.storyId })}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold shrink-0"
                >
                  {h.completed ? 'আবার পড়ুন' : 'চালিয়ে যান'}
                </button>
              </div>
            ))}
            {(tab === 'continue' ? continueList : tab === 'completed' ? completedList : historyList).length === 0 && (
              <p className="text-sm text-[var(--gg-muted)] py-6 text-center">কোনো পাঠের ইতিহাস নেই।</p>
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
                  পড়ুন
                </button>
              </div>
            ))}
            {favoriteStories.length === 0 && (
              <p className="text-sm text-[var(--gg-muted)] col-span-full py-6 text-center">প্রিয় তালিকায় কোনো লেখা নেই।</p>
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
                  className="text-left"
                >
                  <p className="font-bold text-[var(--gg-ink)] hover:text-[var(--gg-brand)]">{a.name}</p>
                  <p className="text-xs text-[var(--gg-muted)] tabular-nums">{a.count}টি প্রকাশিত লেখা</p>
                </button>
                <button
                  type="button"
                  onClick={() => handleFollowWriter(a.uid, a.name)}
                  className="px-3.5 py-1.5 rounded-lg border border-[var(--gg-line)] text-xs font-semibold"
                >
                  আনফলো
                </button>
              </div>
            ))}
            {followedAuthors.length === 0 && (
              <p className="text-sm text-[var(--gg-muted)] py-6 text-center">কোনো লেখককে ফলো করছেন না।</p>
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
                    স্ট্যাটাস: <strong className="text-[var(--gg-ink-soft)]">{s.status}</strong> · {s.category}
                    {s.seriesKey ? ` · ${s.seriesTitle} / পর্ব ${s.episodeNumber}` : ''}
                  </p>
                  {s.status === 'rejected' && s.adminNote && (
                    <p className="text-xs text-[var(--gg-danger)] mt-1">অ্যাডমিন নোট: {s.adminNote}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => navigate('studio', { editId: s.id })}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold w-fit"
                >
                  সম্পাদনা
                </button>
              </div>
            ))}
            {myStories.length === 0 && (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm text-[var(--gg-muted)]">আপনার এখনো কোনো লেখা বা ড্রাফট নেই।</p>
                <button
                  type="button"
                  onClick={() => navigate('studio')}
                  className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
                >
                  নতুন লেখা লিখুন
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
