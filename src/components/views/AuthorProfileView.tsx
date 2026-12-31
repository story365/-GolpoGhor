import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BadgeCheck, Crown, ExternalLink, HeartHandshake, MessageCircle } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { fetchFollowerCount, fetchPublicProfile } from '../../firebase/service';
import type { PublicProfile } from '../../types';
import { getAuthorBadgeState, isSafeHttpUrl } from '../../utils/storyUtils';
import { StoryCard } from '../stories/StoryCard';
import { UserAvatar } from '../ui/UserAvatar';

export const AuthorProfileView: React.FC = () => {
  const {
    activeAuthor,
    stories,
    user,
    profile,
    publicProfiles,
    following,
    handleFollowWriter,
    navigate,
    goBack,
    openDonateModal,
    requireAuth,
  } = useApp();

  const [pubProfile, setPubProfile] = useState<PublicProfile | null>(null);
  const [followerCount, setFollowerCount] = useState(0);

  useEffect(() => {
    if (!activeAuthor?.id) return;
    fetchPublicProfile(activeAuthor.id).then(setPubProfile).catch(() => setPubProfile(null));
    fetchFollowerCount(activeAuthor.id).then(setFollowerCount).catch(() => setFollowerCount(0));
  }, [activeAuthor?.id]);

  const authorStories = useMemo(() => {
    if (!activeAuthor?.id) return [];
    return stories.filter((s) => s.authorId === activeAuthor.id);
  }, [stories, activeAuthor?.id]);

  if (!activeAuthor) return null;

  const totalReads = authorStories.reduce((acc, s) => acc + (s.reads || 0), 0);
  const totalLikes = authorStories.reduce((acc, s) => acc + (s.likes || 0), 0);
  const authorBadgeMap = useMemo(() => {
    if (!activeAuthor?.id || !pubProfile) return publicProfiles;
    return { ...publicProfiles, [activeAuthor.id]: pubProfile };
  }, [activeAuthor?.id, pubProfile, publicProfiles]);
  const badges = getAuthorBadgeState(
    activeAuthor.id,
    authorStories.some((s) => s.authorVerified),
    authorBadgeMap,
    user?.uid,
    profile
  );
  const verified = badges.isVerified;
  const isPremiumMember = badges.isPremium;
  const displayName = pubProfile?.displayName || activeAuthor.name;
  const isFol = following.has(activeAuthor.id);

  const socialLinks = [
    { label: 'Website', url: pubProfile?.website },
    { label: 'Facebook', url: pubProfile?.facebook },
    { label: 'Instagram', url: pubProfile?.instagram },
    { label: 'YouTube', url: pubProfile?.youtube },
  ].filter((l) => isSafeHttpUrl(l.url));

  return (
    <div className="space-y-8 pb-10">
      <button
        type="button"
        onClick={() => goBack('home')}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gg-muted)] hover:text-[var(--gg-brand)]"
      >
        <ArrowLeft className="w-4 h-4" /> ফিরে যান
      </button>

      <section className="rounded-3xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-6 md:p-10">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-start gap-5 max-w-2xl">
            <UserAvatar
              src={pubProfile?.avatarUrl || publicProfiles[activeAuthor.id]?.avatarUrl}
              name={displayName}
              size="xl"
              className="ring-2 ring-[var(--gg-brand)]/25"
            />
            <div className="space-y-3 min-w-0">
              <p className="text-xs font-semibold text-[var(--gg-gold)]">লেখক প্রোফাইল</p>
              <h1 className="font-literary text-3xl md:text-4xl font-bold flex flex-wrap items-center gap-2">
                {displayName}
                {verified && <BadgeCheck className="w-6 h-6 text-[var(--gg-info)]" aria-label="Verified badge" />}
                {isPremiumMember && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] text-xs font-bold">
                    <Crown className="w-3.5 h-3.5" aria-hidden="true" /> প্রিমিয়াম
                  </span>
                )}
              </h1>
            {pubProfile?.bio && (
              <p className="text-sm md:text-base text-[var(--gg-ink-soft)] leading-relaxed">{pubProfile.bio}</p>
            )}
            <div className="flex flex-wrap items-center gap-4 pt-1 text-sm text-[var(--gg-muted)] tabular-nums">
              <span><strong className="text-[var(--gg-ink)]">{authorStories.length}</strong>টি লেখা</span>
              <span><strong className="text-[var(--gg-ink)]">{followerCount}</strong> অনুসারী</span>
              <span><strong className="text-[var(--gg-ink)]">{totalReads}</strong> মোট পাঠ</span>
              <span><strong className="text-[var(--gg-ink)]">{totalLikes}</strong> মোট লাইক</span>
            </div>
            {socialLinks.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {socialLinks.map((s) => (
                  <a
                    key={s.label}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--gg-brand)] hover:underline"
                  >
                    {s.label} <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
            )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleFollowWriter(activeAuthor.id, displayName)}
              className={`px-5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                isFol
                  ? 'bg-[var(--gg-brand-soft)] text-[var(--gg-brand)]'
                  : 'bg-[var(--gg-brand)] text-white hover:bg-[var(--gg-brand-hover)]'
              }`}
            >
              {isFol ? 'ফলো করছেন' : 'ফলো করুন'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!requireAuth()) return;
                navigate('community', { dmPeer: { uid: activeAuthor.id, name: displayName } });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[var(--gg-line)] text-sm font-semibold hover:border-[var(--gg-brand)]"
            >
              <MessageCircle className="w-4 h-4" /> মেসেজ
            </button>
            <button
              type="button"
              onClick={() => openDonateModal({ authorId: activeAuthor.id, authorName: displayName })}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] text-sm font-semibold"
            >
              <HeartHandshake className="w-4 h-4" /> সহায়তা
            </button>
          </div>
        </div>
      </section>

      <section>
        <h2 className="font-literary text-2xl font-bold mb-5">প্রকাশিত লেখাসমূহ</h2>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {authorStories.map((s) => (
            <StoryCard key={s.id} story={s} />
          ))}
        </div>
        {authorStories.length === 0 && (
          <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-8 text-center text-sm text-[var(--gg-muted)]">
            এই লেখকের এখনো কোনো প্রকাশিত লেখা নেই।
          </div>
        )}
      </section>
    </div>
  );
};
