import React from 'react';
import { Bookmark, Heart, Share2, BadgeCheck, Crown, Lock, BookOpen } from 'lucide-react';
import type { Story } from '../../types';
import { useApp } from '../../contexts/AppContext';
import {
  estimateReadingTime,
  formatStoryDate,
  getAuthorBadgeState,
  isSafeHttpUrl,
} from '../../utils/storyUtils';
import type { SeriesGroup } from '../../utils/storyUtils';

export const StoryCard: React.FC<{ story: Story; compact?: boolean }> = ({ story, compact }) => {
  const { bookmarks, user, profile, publicProfiles, navigate, handleLikeStory, handleBookmarkStory, handleShareStory } = useApp();
  const isSaved = bookmarks.has(story.id);
  const { minutes } = estimateReadingTime(story.body);
  const dateLabel = formatStoryDate(story.createdAt);
  const authorBadges = getAuthorBadgeState(story.authorId, story.authorVerified, publicProfiles, user?.uid, profile);

  return (
    <article className="flex flex-col justify-between h-full rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 transition-colors hover:border-[var(--gg-brand)]/40">
      <div>
        {!compact && story.coverUrl && isSafeHttpUrl(story.coverUrl) && (
          <div className="mb-4 aspect-[16/9] overflow-hidden rounded-xl bg-[var(--gg-surface-alt)]">
            <img
              src={story.coverUrl}
              alt={story.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--gg-muted)] mb-2">
          <span className="font-medium text-[var(--gg-gold)]">{story.category || 'অন্যান্য'}</span>
          <span aria-hidden="true">·</span>
          <span>{story.lang || 'বাংলা'}</span>
          {minutes > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{minutes} মি. পাঠ</span>
            </>
          )}
          {story.isPremium && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-medium text-[var(--gg-gold)]">
                <Lock className="w-3 h-3" aria-hidden="true" /> {story.price ? `পেইড ৳${story.price}` : 'পেইড'}
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => navigate('reader', { storyId: story.id })}
          className="text-left group block w-full"
        >
          <h3 className="font-literary text-lg font-bold leading-snug text-[var(--gg-ink)] group-hover:text-[var(--gg-brand)] transition-colors line-clamp-2">
            {story.title}
          </h3>
        </button>

        {story.seriesKey && (
          <p className="text-xs text-[var(--gg-muted)] mt-1">
            {story.seriesTitle} · পর্ব {story.episodeNumber}
            {story.episodeTitle ? ` · ${story.episodeTitle}` : ''}
            {story.isFinalEpisode ? (
              <span className="font-semibold text-[var(--gg-gold)]"> · শেষ পর্ব</span>
            ) : null}
          </p>
        )}

        <div className="flex items-center gap-1.5 text-xs text-[var(--gg-muted)] mt-1.5">
          <button
            type="button"
            onClick={() => navigate('author', { author: { id: story.authorId, name: story.author } })}
            className="hover:text-[var(--gg-brand)] underline-offset-2 hover:underline font-medium text-[var(--gg-ink-soft)]"
          >
            {story.author}
          </button>
          {authorBadges.isVerified && (
            <BadgeCheck className="w-3.5 h-3.5 text-[var(--gg-info)] shrink-0" aria-label="Verified badge" />
          )}
          {authorBadges.isPremium && (
            <Crown className="w-3.5 h-3.5 text-[var(--gg-gold)] shrink-0" aria-label="Premium member" />
          )}
          {dateLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span>{dateLabel}</span>
            </>
          )}
        </div>

        {!compact && story.summary && (
          <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed mt-3 line-clamp-2">
            {story.summary}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-4 mt-4 border-t border-[var(--gg-line)]">
        <div className="flex items-center gap-3 text-xs text-[var(--gg-muted)] tabular-nums">
          <span>{story.reads || 0} পাঠ</span>
          <button
            type="button"
            onClick={() => handleLikeStory(story.id)}
            className="inline-flex items-center gap-1 hover:text-[var(--gg-brand)] transition-colors"
            aria-label={`Like ${story.title}`}
          >
            <Heart className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{story.likes || 0}</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleBookmarkStory(story)}
            className={`p-2 rounded-lg transition-colors ${
              isSaved
                ? 'text-[var(--gg-gold)] bg-[var(--gg-gold-soft)]'
                : 'text-[var(--gg-muted)] hover:text-[var(--gg-ink)] hover:bg-[var(--gg-brand-soft)]'
            }`}
            aria-label={isSaved ? `Remove ${story.title} from library` : `Save ${story.title} to library`}
          >
            <Bookmark className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            onClick={() => handleShareStory(story.id, story.title)}
            className="p-2 rounded-lg text-[var(--gg-muted)] hover:text-[var(--gg-ink)] hover:bg-[var(--gg-brand-soft)] transition-colors"
            aria-label={`Share ${story.title}`}
          >
            <Share2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => navigate('reader', { storyId: story.id })}
            className="ml-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] hover:bg-[var(--gg-brand)] hover:text-white transition-colors whitespace-nowrap"
          >
            পড়ুন
          </button>
        </div>
      </div>
    </article>
  );
};

export const SeriesCard: React.FC<{ group: SeriesGroup }> = ({ group }) => {
  const { navigate, user, profile, publicProfiles } = useApp();
  const authorBadges = getAuthorBadgeState(group.authorId, group.authorVerified, publicProfiles, user?.uid, profile);
  return (
    <article className="flex flex-col justify-between h-full rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 transition-colors hover:border-[var(--gg-brand)]/40">
      <div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--gg-muted)] mb-2">
          <span className="font-semibold text-[var(--gg-brand)]">ধারাবাহিক সিরিজ</span>
          <span aria-hidden="true">·</span>
          <span>{group.category}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{group.episodes.length} পর্ব</span>
          {group.completed && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[var(--gg-gold)]">সমাপ্ত</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => navigate('series', { seriesKey: group.key })}
          className="text-left group block w-full"
        >
          <h3 className="font-literary text-lg font-bold text-[var(--gg-ink)] group-hover:text-[var(--gg-brand)] transition-colors line-clamp-2">
            {group.title}
          </h3>
        </button>
        <div className="flex items-center gap-1.5 text-xs text-[var(--gg-muted)] mt-1.5">
          <button
            type="button"
            onClick={() => navigate('author', { author: { id: group.authorId, name: group.author } })}
            className="hover:text-[var(--gg-brand)] hover:underline text-[var(--gg-ink-soft)] font-medium"
          >
            {group.author}
          </button>
          {authorBadges.isVerified && (
            <BadgeCheck className="w-3.5 h-3.5 text-[var(--gg-info)]" aria-label="Verified badge" />
          )}
          {authorBadges.isPremium && (
            <Crown className="w-3.5 h-3.5 text-[var(--gg-gold)]" aria-label="Premium member" />
          )}
        </div>
        {group.topic && (
          <p className="text-xs text-[var(--gg-muted)] mt-2">বিষয়: {group.topic}</p>
        )}
      </div>

      <div className="flex items-center justify-between pt-4 mt-4 border-t border-[var(--gg-line)]">
        <span className="text-xs text-[var(--gg-muted)] tabular-nums">
          {group.totalReads} পাঠ · {group.totalLikes} লাইক
        </span>
        <button
          type="button"
          onClick={() => navigate('series', { seriesKey: group.key })}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--gg-brand)] text-white hover:bg-[var(--gg-brand-hover)] transition-colors whitespace-nowrap"
        >
          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
          সব পর্ব
        </button>
      </div>
    </article>
  );
};
