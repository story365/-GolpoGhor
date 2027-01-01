import React, { useEffect, useState } from 'react';
import { isSafeHttpUrl } from '../../utils/storyUtils';
import { getUserInitials } from '../../utils/posterUtils';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'full';
type AvatarTone = 'soft' | 'brand';

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'w-5 h-5 text-[10px]',
  sm: 'w-7 h-7 text-xs',
  md: 'w-9 h-9 text-sm',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-20 h-20 text-2xl',
  full: 'w-full h-full text-xs sm:text-sm',
};

const TONE_CLASSES: Record<AvatarTone, string> = {
  soft: 'bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] ring-1 ring-[var(--gg-brand)]/20',
  brand: 'bg-[var(--gg-brand)] text-white ring-0',
};

interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  size?: AvatarSize;
  tone?: AvatarTone;
  className?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  size = 'sm',
  tone = 'soft',
  className = '',
}) => {
  const safeSrc = src && isSafeHttpUrl(src.trim()) ? src.trim() : '';
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);

  const sizeClass = SIZE_CLASSES[size];
  const label = (name || 'User').trim();

  if (safeSrc && !failed) {
    return (
      <img
        src={safeSrc}
        alt={label}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} rounded-full object-cover shrink-0 bg-[var(--gg-surface-alt)] ${tone === 'soft' ? 'ring-1 ring-[var(--gg-line)]' : ''} ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-full shrink-0 inline-flex items-center justify-center font-bold select-none ${TONE_CLASSES[tone]} ${className}`}
    >
      {getUserInitials(name)}
    </span>
  );
};
