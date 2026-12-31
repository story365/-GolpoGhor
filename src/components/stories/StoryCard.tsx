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
import { getTextDirForLangName, localizeCategory } from '../../utils/i18n';
import { UserAvatar } from '../ui/UserAvatar';

export const StoryCard: React.FC<{ story: Story; compact?: boolean }> = ({ story, compact }) => {
  const { bookmarks, user, profile, publicProfiles, navigate, handleLikeStory, handleBookmarkStory, handleShareStory, uiLang, tr } = useApp();
  const isSaved = bookmarks.has(story.id);
  const { minutes } = estimateReadingTime(story.body);
  const dateLabel = formatStoryDate(story.createdAt);
  const authorBadges = getAuthorBadgeState(story.authorId, story.authorVerified, publicProfiles, user?.uid, profile);
  const storyDir = getTextDirForLangName(story.lang);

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
          <span className="font-medium text-[var(--gg-gold)]">{localizeCategory(story.category, uiLang)}</span>
          <span aria-hidden="true">·</span>
          <span>{story.lang || 'বাংলা'}</span>
          {minutes > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{tr('minRead', { n: minutes })}</span>
            </>
          )}
          {story.isPremium && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-medium text-[var(--gg-gold)]">
                <Lock className="w-3 h-3" aria-hidden="true" /> {story.price ? `${tr('paidLabel')} ৳${story.price}` : tr('paidLabel')}
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => navigate('reader', { storyId: story.id })}
          className="text-start group block w-full"
        >
          <h3 dir={storyDir} className="font-literary text-lg font-bold leading-snug text-[var(--gg-ink)] group-hover:text-[var(--gg-brand)] transition-colors line-clamp-2">
            {story.title}
          </h3>
        </button>

        {story.seriesKey && (
          <p className="text-xs text-[var(--gg-muted)] mt-1">
            {story.seriesTitle} · {tr('episodeLabel', { n: story.episodeNumber || 1 })}
            {story.episodeTitle ? ` · ${story.episodeTitle}` : ''}
            {story.isFinalEpisode ? (
              <span className="font-semibold text-[var(--gg-gold)]"> · {tr('finalEpisode')}</span>
            ) : null}
          </p>
        )}

        <div className="flex items-center gap-1.5 text-xs text-[var(--gg-muted)] mt-1.5">
          <UserAvatar
            src={publicProfiles[story.authorId]?.avatarUrl}
            name={story.author}
            size="xs"
          />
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
          <p dir={storyDir} className="text-sm text-[var(--gg-ink-soft)] leading-relaxed mt-3 line-clamp-2">
            {story.summary}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-4 mt-4 border-t border-[var(--gg-line)]">
        <div className="flex items-center gap-3 text-xs text-[var(--gg-muted)] tabular-nums">
          <span>{tr('readsCount', { n: story.reads || 0 })}</span>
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
            className="ms-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] hover:bg-[var(--gg-brand)] hover:text-white transition-colors whitespace-nowrap"
          >
            {tr('readBtn')}
          </button>
        </div>
      </div>
    </article>
  );
};

export const SeriesCard: React.FC<{ group: SeriesGroup }> = ({ group }) => {
  const { navigate, user, profile, publicProfiles, uiLang, tr } = useApp();
  const authorBadges = getAuthorBadgeState(group.authorId, group.authorVerified, publicProfiles, user?.uid, profile);
  return (
    <article className="flex flex-col justify-between h-full rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 transition-colors hover:border-[var(--gg-brand)]/40">
      <div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--gg-muted)] mb-2">
          <span className="font-semibold text-[var(--gg-brand)]">{tr('seriesLabel')}</span>
          <span aria-hidden="true">·</span>
          <span>{localizeCategory(group.category, uiLang)}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{tr('episodesCount', { n: group.episodes.length })}</span>
          {group.completed && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[var(--gg-gold)]">{tr('completed')}</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => navigate('series', { seriesKey: group.key })}
          className="text-start group block w-full"
        >
          <h3 dir={getTextDirForLangName(group.episodes[0]?.lang)} className="font-literary text-lg font-bold text-[var(--gg-ink)] group-hover:text-[var(--gg-brand)] transition-colors line-clamp-2">
            {group.title}
          </h3>
        </button>
        <div className="flex items-center gap-1.5 text-xs text-[var(--gg-muted)] mt-1.5">
          <UserAvatar
            src={publicProfiles[group.authorId]?.avatarUrl}
            name={group.author}
            size="xs"
          />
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
          <p className="text-xs text-[var(--gg-muted)] mt-2">{tr('topicLabel')} {group.topic}</p>
        )}
      </div>

      <div className="flex items-center justify-between pt-4 mt-4 border-t border-[var(--gg-line)]">
        <span className="text-xs text-[var(--gg-muted)] tabular-nums">
          {tr('readsCount', { n: group.totalReads })} · {tr('likesCount', { n: group.totalLikes })}
        </span>
        <button
          type="button"
          onClick={() => navigate('series', { seriesKey: group.key })}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--gg-brand)] text-white hover:bg-[var(--gg-brand-hover)] transition-colors whitespace-nowrap"
        >
          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
          {tr('allEpisodesBtn')}
        </button>
      </div>
    </article>
  );
};
