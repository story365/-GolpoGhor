import React from 'react';
import { Crown, Globe, RefreshCw } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { APP_VERSION } from '../../firebase/config';
import { useOnlineStatus } from '../../utils/pwa';
import { isSafeHttpUrl } from '../../utils/storyUtils';
import { LanguageSwitcher } from '../ui/LanguageSwitcher';
import type { SiteSocialLinks } from '../../types';

interface SocialItem {
  key: keyof SiteSocialLinks;
  label: string;
  icon: React.ReactNode;
}

const SOCIAL_ITEMS: SocialItem[] = [
  {
    key: 'facebook',
    label: 'Facebook',
    icon: (
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
        <path d="M13.5 22v-8.2h2.8l.4-3.2h-3.2V8.6c0-.9.3-1.6 1.6-1.6h1.7V4.1c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.3H7.3v3.2h2.8V22h3.4z" />
      </svg>
    ),
  },
  {
    key: 'instagram',
    label: 'Instagram',
    icon: (
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current stroke-[1.9]" aria-hidden="true">
        <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.2" cy="6.8" r="1" className="fill-current stroke-none" />
      </svg>
    ),
  },
  {
    key: 'youtube',
    label: 'YouTube',
    icon: (
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
        <path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5a2.7 2.7 0 0 0-1.9 1.9C2 8.9 2 12 2 12s0 3.1.4 4.8a2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9c.4-1.7.4-4.8.4-4.8s0-3.1-.4-4.8zM10 15.1V8.9l5.2 3.1-5.2 3.1z" />
      </svg>
    ),
  },
  {
    key: 'tiktok',
    label: 'TikTok',
    icon: (
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
        <path d="M16.6 5.8A4.8 4.8 0 0 1 14 2h-3.1v13.2a2.7 2.7 0 1 1-2.2-2.6V9.4a5.9 5.9 0 1 0 5.3 5.8V8.8a7.8 7.8 0 0 0 4.6 1.5V7.2a4.8 4.8 0 0 1-2-.9z" />
      </svg>
    ),
  },
  {
    key: 'telegram',
    label: 'Telegram',
    icon: (
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
        <path d="M21.4 4.4 2.9 11.5c-1.2.5-1.2 1.2-.2 1.5l4.7 1.5 1.8 5.4c.2.6.4.8.9.8.5 0 .8-.2 1.1-.6l2.4-2.3 4.9 3.6c.9.5 1.5.2 1.7-.8l3.1-14.8c.3-1.3-.5-1.9-1.9-1.4zM8.8 14.1l9.1-5.7c.4-.3.8-.1.5.2l-7.6 6.8-.3 3.2-1.7-4.5z" />
      </svg>
    ),
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    icon: (
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
        <path d="M12 2a9.9 9.9 0 0 0-8.6 14.8L2 22l5.4-1.4A9.9 9.9 0 1 0 12 2zm0 18a8 8 0 0 1-4.1-1.1l-.3-.2-3.2.8.8-3.1-.2-.3A8 8 0 1 1 12 20zm4.4-6c-.2-.1-1.4-.7-1.6-.8-.2-.1-.4-.1-.6.1-.2.2-.6.8-.8 1-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-1.9-1.2 7.2 7.2 0 0 1-1.3-1.7c-.1-.2 0-.4.1-.5l.4-.4.2-.4c.1-.2 0-.3 0-.4l-.7-1.7c-.2-.4-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 2.9 2.9 0 0 0-.9 2.2c0 1.3.9 2.5 1 2.7.1.2 1.8 2.8 4.4 3.9 1.6.7 2.2.7 3 .6.5-.1 1.4-.6 1.6-1.2.2-.5.2-1 .1-1.1-.1-.1-.2-.2-.4-.3z" />
      </svg>
    ),
  },
  {
    key: 'x',
    label: 'X (Twitter)',
    icon: (
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
        <path d="M18.2 3h3l-6.6 7.5L22.4 21h-6.1l-4.8-6.3L6 21H3l7.1-8.1L2.6 3h6.3l4.3 5.8L18.2 3zm-1.1 16.2h1.7L7.9 4.7H6.1l11 14.5z" />
      </svg>
    ),
  },
  {
    key: 'website',
    label: 'Website',
    icon: <Globe className="w-4 h-4" aria-hidden="true" />,
  },
];

export const Footer: React.FC = () => {
  const { navigate, settings, swUpdateReady, applyUpdate, tr } = useApp();
  const isOnline = useOnlineStatus();

  const activeSocials = SOCIAL_ITEMS.map((item) => ({
    ...item,
    url: settings.socialLinks?.[item.key]?.trim() || '',
  })).filter((item) => isSafeHttpUrl(item.url));

  return (
    <>
      {!isOnline && (
        <div
          className="fixed bottom-18 md:bottom-4 start-4 z-50 px-3.5 py-2 rounded-xl bg-[var(--gg-gold)] text-white text-xs font-semibold shadow-md"
          role="status"
        >
          {tr('offlineBanner')}
        </div>
      )}

      {swUpdateReady && (
        <div className="fixed bottom-18 md:bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold shadow-lg">
          <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{tr('swUpdateTitle')}</span>
          <button
            type="button"
            onClick={applyUpdate}
            className="px-2.5 py-1 rounded-lg bg-white text-[var(--gg-brand)] font-bold hover:opacity-90"
          >
            {tr('updateNow')}
          </button>
        </div>
      )}

      <footer className="mt-16 pb-20 md:pb-10 border-t border-[var(--gg-line)] bg-[var(--gg-surface)]/50">
        <div className="max-w-7xl mx-auto px-4 md:px-6 py-10 flex flex-col gap-6">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <p className="font-literary text-lg font-bold text-[var(--gg-brand)]">গল্পঘর — GolpoGhor</p>
              <p className="text-sm text-[var(--gg-muted)] mt-1">
                {tr('footerTagline')} · © {new Date().getFullYear()} · v{APP_VERSION}
              </p>
              <p className="text-xs text-[var(--gg-muted)] mt-1">
                Developed by <strong className="text-[var(--gg-ink-soft)]">MD SAMIUL ISLAM SHAON</strong>
              </p>
              <nav aria-label={tr('footerAbout')} className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-[var(--gg-ink-soft)]">
                <button
                  type="button"
                  onClick={() => navigate('about')}
                  className="hover:text-[var(--gg-brand)] transition-colors whitespace-nowrap"
                >
                  {tr('footerAbout')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('contact')}
                  className="hover:text-[var(--gg-brand)] transition-colors whitespace-nowrap"
                >
                  {tr('footerContact')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('privacy')}
                  className="hover:text-[var(--gg-brand)] transition-colors whitespace-nowrap"
                >
                  {tr('footerPrivacy')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('terms')}
                  className="hover:text-[var(--gg-brand)] transition-colors whitespace-nowrap"
                >
                  {tr('footerTerms')}
                </button>
              </nav>
            </div>

            <div className="flex flex-col items-start md:items-end gap-3">
              {activeSocials.length > 0 && (
                <div className="flex flex-col items-start md:items-end gap-1.5">
                  <span className="text-[11px] font-medium text-[var(--gg-muted)]">{tr('footerConnect')}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {activeSocials.map((item) => (
                      <a
                        key={item.key}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={item.label}
                        title={item.label}
                        className="w-9 h-9 inline-flex items-center justify-center rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] text-[var(--gg-ink-soft)] hover:border-[var(--gg-brand)] hover:text-[var(--gg-brand)] transition-colors"
                      >
                        {item.icon}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => navigate('membership')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] hover:opacity-85 transition-opacity whitespace-nowrap"
              >
                <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                {tr('footerPremium')}
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--gg-line)]/70">
            <LanguageSwitcher variant="footer" />
          </div>
        </div>
      </footer>
    </>
  );
};
