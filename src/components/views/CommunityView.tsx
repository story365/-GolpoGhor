import React, { useEffect, useMemo, useState } from 'react';
import {
  MessageSquare,
  Users,
  Send,
  Flag,
  ShieldBan,
  Plus,
  BadgeCheck,
  Crown,
  BookOpen,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  addPostReply,
  createCommunityPost,
  createReadingClub,
  fetchCommunityPosts,
  fetchDirectThreads,
  fetchPostReplies,
  fetchReadingClubs,
  fetchThreadMessages,
  joinReadingClub,
  sendDirectMessage,
} from '../../firebase/service';
import type { CommunityPost, CommunityReply, DirectMessage, DirectThread, ReadingClub } from '../../types';
import { friendlyFirebaseError } from '../../firebase/config';
import {
  buildDirectThreadId,
  formatStoryDate,
  getAuthorBadgeState,
  isActivePremium,
} from '../../utils/storyUtils';
import { AdSlot } from '../ads/AdSlot';
import { UserAvatar } from '../ui/UserAvatar';

type CommTab = 'feed' | 'clubs' | 'messages';

export const CommunityView: React.FC = () => {
  const {
    user,
    profile,
    publicProfiles,
    ads,
    activeDmPeer,
    blockedUsers,
    toggleBlockUser,
    openReportModal,
    requireAuth,
    notify,
    tr,
  } = useApp();

  const communityAds = useMemo(() => {
    if (isActivePremium(profile)) return [];
    return ads.filter((a) => a.active && a.placement === 'community_banner');
  }, [ads, profile]);

  const [tab, setTab] = useState<CommTab>(activeDmPeer ? 'messages' : 'feed');

  // Feed state
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [postType, setPostType] = useState<CommunityPost['type']>('discussion');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [openRepliesFor, setOpenRepliesFor] = useState<string | null>(null);
  const [repliesMap, setRepliesMap] = useState<Record<string, CommunityReply[]>>({});
  const [replyDraft, setReplyDraft] = useState('');

  // Clubs state
  const [clubs, setClubs] = useState<ReadingClub[]>([]);
  const [clubName, setClubName] = useState('');
  const [clubDesc, setClubDesc] = useState('');
  const [clubChallenge, setClubChallenge] = useState('');

  // DM state
  const [threads, setThreads] = useState<DirectThread[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [selectedPeer, setSelectedPeer] = useState<{ uid: string; name: string } | null>(activeDmPeer);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [dmText, setDmText] = useState('');

  useEffect(() => {
    if (activeDmPeer) {
      setTab('messages');
      setSelectedPeer(activeDmPeer);
      if (user) {
        setSelectedThreadId(buildDirectThreadId(user.uid, activeDmPeer.uid));
      }
    }
  }, [activeDmPeer, user]);

  useEffect(() => {
    fetchCommunityPosts().then(setPosts).catch(() => {});
    fetchReadingClubs().then(setClubs).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    fetchDirectThreads(user.uid).then(setThreads).catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!selectedThreadId || !user) return;
    fetchThreadMessages(selectedThreadId).then(setMessages).catch(() => setMessages([]));
  }, [selectedThreadId, user]);

  const handlePublishPost = async () => {
    if (!requireAuth() || !user || !profile) return;
    if (!postBody.trim()) return notify('পোস্টের বার্তা লিখুন।', 'warning');
    try {
      await createCommunityPost({
        authorId: user.uid,
        authorName: profile.name,
        authorVerified: !!profile.verified,
        type: postType,
        title: postTitle.trim(),
        body: postBody.trim(),
      });
      setPostTitle('');
      setPostBody('');
      setPosts(await fetchCommunityPosts());
      notify('কমিউনিটি পোস্ট প্রকাশ হয়েছে।', 'success');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  const toggleReplies = async (postId: string) => {
    if (openRepliesFor === postId) {
      setOpenRepliesFor(null);
      return;
    }
    setOpenRepliesFor(postId);
    try {
      const list = await fetchPostReplies(postId);
      setRepliesMap((prev) => ({ ...prev, [postId]: list }));
    } catch {}
  };

  const handleReply = async (postId: string) => {
    if (!requireAuth() || !user || !profile) return;
    if (!replyDraft.trim()) return;
    try {
      await addPostReply(postId, user.uid, profile.name, replyDraft.trim());
      setReplyDraft('');
      const list = await fetchPostReplies(postId);
      setRepliesMap((prev) => ({ ...prev, [postId]: list }));
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  const handleCreateClub = async () => {
    if (!requireAuth() || !user || !profile) return;
    if (!clubName.trim() || !clubDesc.trim()) {
      return notify('ক্লাবের নাম ও বিবরণ লিখুন।', 'warning');
    }
    try {
      await createReadingClub({
        name: clubName.trim(),
        description: clubDesc.trim(),
        challenge: clubChallenge.trim(),
        ownerId: user.uid,
        ownerName: profile.name,
      });
      setClubName('');
      setClubDesc('');
      setClubChallenge('');
      setClubs(await fetchReadingClubs());
      notify('রিডিং ক্লাব তৈরি হয়েছে।', 'success');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  const handleJoinClub = async (club: ReadingClub) => {
    if (!requireAuth() || !user || !profile) return;
    try {
      await joinReadingClub(club.id, user.uid, profile.name);
      setClubs(await fetchReadingClubs());
      notify(`${club.name} ক্লাবে যোগ দিয়েছেন।`, 'success');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  const handleSendDm = async () => {
    if (!requireAuth() || !user || !profile || !selectedPeer) return;
    if (blockedUsers.has(selectedPeer.uid)) {
      return notify('এই ব্যবহারকারী ব্লক করা আছে। মেসেজ পাঠাতে আগে আনব্লক করুন।', 'warning');
    }
    if (!dmText.trim()) return;
    try {
      const tid = await sendDirectMessage(profile, selectedPeer.uid, selectedPeer.name, dmText.trim());
      setDmText('');
      setSelectedThreadId(tid);
      setMessages(await fetchThreadMessages(tid));
      setThreads(await fetchDirectThreads(user.uid));
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  const visiblePosts = posts.filter((p) => !blockedUsers.has(p.authorId));

  return (
    <div className="space-y-6 pb-10">
      <div>
        <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">{tr('commKicker')}</p>
        <h1 className="font-literary text-3xl font-bold">{tr('commTitle')}</h1>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setTab('feed')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap ${
            tab === 'feed' ? 'bg-[var(--gg-brand)] text-white' : 'bg-[var(--gg-brand-soft)] text-[var(--gg-ink-soft)]'
          }`}
        >
          <MessageSquare className="w-4 h-4" /> {tr('commTabFeed')}
        </button>
        <button
          type="button"
          onClick={() => setTab('clubs')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap ${
            tab === 'clubs' ? 'bg-[var(--gg-brand)] text-white' : 'bg-[var(--gg-brand-soft)] text-[var(--gg-ink-soft)]'
          }`}
        >
          <BookOpen className="w-4 h-4" /> {tr('commTabClubs', { n: clubs.length })}
        </button>
        <button
          type="button"
          onClick={() => setTab('messages')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap ${
            tab === 'messages' ? 'bg-[var(--gg-brand)] text-white' : 'bg-[var(--gg-brand-soft)] text-[var(--gg-ink-soft)]'
          }`}
        >
          <Users className="w-4 h-4" /> {tr('commTabMessages', { n: threads.length })}
        </button>
      </div>

      {tab === 'feed' && (
        <div className="space-y-6 max-w-3xl">
          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['discussion', 'update', 'announcement', 'prompt'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPostType(t)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize ${
                    postType === t ? 'bg-[var(--gg-brand)] text-white' : 'bg-[var(--gg-surface-alt)] text-[var(--gg-ink-soft)]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={postTitle}
              onChange={(e) => setPostTitle(e.target.value)}
              placeholder={tr('commPostTitlePlaceholder')}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
            />
            <textarea
              rows={3}
              value={postBody}
              onChange={(e) => setPostBody(e.target.value)}
              placeholder={tr('commPostBodyPlaceholder')}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
            />
            <button
              type="button"
              onClick={handlePublishPost}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
            >
              <Send className="w-4 h-4" /> {tr('commPostBtn')}
            </button>
          </section>

          {communityAds.length > 0 && <AdSlot ads={communityAds} variant="banner" />}

          <div className="space-y-4">
            {visiblePosts.map((p) => (
              <article key={p.id} className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      src={publicProfiles[p.authorId]?.avatarUrl}
                      name={p.authorName}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold flex items-center gap-1 flex-wrap">
                        {p.authorName}
                        {getAuthorBadgeState(p.authorId, p.authorVerified, publicProfiles, user?.uid, profile).isVerified && (
                          <BadgeCheck className="w-4 h-4 text-[var(--gg-info)]" aria-label="Verified badge" />
                        )}
                        {getAuthorBadgeState(p.authorId, p.authorVerified, publicProfiles, user?.uid, profile).isPremium && (
                          <Crown className="w-4 h-4 text-[var(--gg-gold)]" aria-label="Premium member" />
                        )}
                      </p>
                      <p className="text-xs text-[var(--gg-muted)]">
                        {p.type} · {formatStoryDate(p.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {user?.uid !== p.authorId && (
                      <button
                        type="button"
                        onClick={() => toggleBlockUser(p.authorId, p.authorName)}
                        className="p-1.5 rounded-lg text-[var(--gg-muted)] hover:text-[var(--gg-ink)]"
                        title="Block user"
                        aria-label={`Block ${p.authorName}`}
                      >
                        <ShieldBan className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openReportModal({ targetType: 'post', targetId: p.id, label: p.title || 'Community Post' })}
                      className="p-1.5 rounded-lg text-[var(--gg-muted)] hover:text-[var(--gg-danger)]"
                      title="Report post"
                      aria-label="Report post"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {p.title && <h3 className="font-literary text-lg font-bold">{p.title}</h3>}
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{p.body}</p>
                <div className="pt-2 border-t border-[var(--gg-line)] flex items-center gap-4 text-xs text-[var(--gg-muted)]">
                  <button
                    type="button"
                    onClick={() => toggleReplies(p.id)}
                    className="font-semibold hover:text-[var(--gg-brand)]"
                  >
                    {tr('commCommentsBtn', { n: p.replyCount || 0 })}
                  </button>
                </div>

                {openRepliesFor === p.id && (
                  <div className="pt-2 space-y-2">
                    {(repliesMap[p.id] || []).map((r) => (
                      <div key={r.id} className="p-2.5 rounded-lg bg-[var(--gg-paper)] text-xs flex items-start gap-2">
                        <UserAvatar
                          src={publicProfiles[r.authorId]?.avatarUrl}
                          name={r.authorName}
                          size="xs"
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <strong className="me-1.5">{r.authorName}:</strong>
                          {r.body}
                        </div>
                      </div>
                    ))}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        placeholder={tr('commReplyPlaceholder')}
                        className="flex-1 rounded-lg border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleReply(p.id)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold"
                      >
                        {tr('commSendBtn')}
                      </button>
                    </div>
                  </div>
                )}
              </article>
            ))}
            {visiblePosts.length === 0 && (
              <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-8 text-center text-sm text-[var(--gg-muted)]">
                {tr('commNoPosts')}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'clubs' && (
        <div className="grid lg:grid-cols-[0.9fr_1.1fr] gap-6">
          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3 h-fit">
            <h2 className="font-literary text-xl font-bold flex items-center gap-2">
              <Plus className="w-5 h-5 text-[var(--gg-brand)]" /> {tr('commNewClub')}
            </h2>
            <input
              type="text"
              value={clubName}
              onChange={(e) => setClubName(e.target.value)}
              placeholder={tr('commNewClub')}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
            />
            <textarea
              rows={3}
              value={clubDesc}
              onChange={(e) => setClubDesc(e.target.value)}
              placeholder={tr('commPostBodyPlaceholder')}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
            />
            <input
              type="text"
              value={clubChallenge}
              onChange={(e) => setClubChallenge(e.target.value)}
              placeholder={tr('commPostTitlePlaceholder')}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
            />
            <button
              type="button"
              onClick={handleCreateClub}
              className="w-full py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
            >
              {tr('commCreateClub')}
            </button>
          </section>

          <div className="space-y-4">
            {clubs.map((c) => (
              <div key={c.id} className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 flex flex-col justify-between gap-3">
                <div>
                  <h3 className="font-literary text-lg font-bold">{c.name}</h3>
                  <p className="text-xs text-[var(--gg-muted)] mt-0.5 tabular-nums">
                    {c.ownerName} · {c.memberCount}
                  </p>
                  <p className="text-sm text-[var(--gg-ink-soft)] mt-2">{c.description}</p>
                  {c.challenge && (
                    <p className="text-xs text-[var(--gg-gold)] font-medium mt-2">
                      {c.challenge}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleJoinClub(c)}
                  className="w-fit px-4 py-1.5 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold"
                >
                  {tr('commJoinClub')}
                </button>
              </div>
            ))}
            {clubs.length === 0 && (
              <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-8 text-center text-sm text-[var(--gg-muted)]">
                {tr('commNoClubs')}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'messages' && (
        <div className="grid md:grid-cols-[280px_1fr] gap-4 min-h-[400px]">
          <aside className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-3 space-y-1">
            <p className="px-2 py-1 text-xs font-semibold text-[var(--gg-muted)]">{tr('commThreadsLabel')}</p>
            {threads.map((t) => {
              const otherUid = t.participants.find((id) => id !== user?.uid) || '';
              const otherName = t.participantNames?.[otherUid] || 'User';
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelectedThreadId(t.id);
                    setSelectedPeer({ uid: otherUid, name: otherName });
                  }}
                  className={`w-full text-start p-2.5 rounded-xl transition-colors ${
                    selectedThreadId === t.id ? 'bg-[var(--gg-brand-soft)]' : 'hover:bg-[var(--gg-paper)]'
                  }`}
                >
                  <p className="text-sm font-bold truncate">{otherName}</p>
                  <p className="text-xs text-[var(--gg-muted)] truncate">{t.lastMessage}</p>
                </button>
              );
            })}
            {!user && <p className="p-3 text-xs text-[var(--gg-muted)]">{tr('commLoginMessages')}</p>}
            {user && threads.length === 0 && (
              <p className="p-3 text-xs text-[var(--gg-muted)]">{tr('commSelectThread')}</p>
            )}
          </aside>

          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 flex flex-col justify-between gap-4">
            {selectedPeer ? (
              <>
                <div className="flex items-center justify-between border-b border-[var(--gg-line)] pb-3">
                  <p className="font-bold">{selectedPeer.name}</p>
                  <button
                    type="button"
                    onClick={() => toggleBlockUser(selectedPeer.uid, selectedPeer.name)}
                    className="text-xs font-semibold text-[var(--gg-danger)]"
                  >
                    {blockedUsers.has(selectedPeer.uid) ? 'Unblock' : 'Block'}
                  </button>
                </div>
                <div className="flex-1 space-y-2.5 max-h-80 overflow-y-auto">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`max-w-[80%] p-3 rounded-xl text-sm ${
                        m.senderId === user?.uid
                          ? 'ms-auto bg-[var(--gg-brand)] text-white'
                          : 'me-auto bg-[var(--gg-paper)] text-[var(--gg-ink)]'
                      }`}
                    >
                      <p>{m.text}</p>
                    </div>
                  ))}
                  {messages.length === 0 && (
                    <p className="text-xs text-[var(--gg-muted)] text-center py-8">—</p>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={dmText}
                    onChange={(e) => setDmText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') void handleSendDm(); }}
                    placeholder={tr('commMsgPlaceholder')}
                    className="flex-1 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleSendDm}
                    className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
                  >
                    {tr('commSendBtn')}
                  </button>
                </div>
              </>
            ) : (
              <div className="m-auto text-center text-sm text-[var(--gg-muted)]">
                {tr('commSelectThread')}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
