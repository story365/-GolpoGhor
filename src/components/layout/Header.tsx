import React, { useEffect, useRef, useState } from 'react';
import { BadgeCheck, Bell, ShieldCheck, SunMedium, Moon, BookOpenText, Download, MessageCircle, Crown } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { DEFAULT_LOGO_PATH } from '../../firebase/config';
import { hasPremiumBadge, hasVerificationBadge, isStaffRole } from '../../utils/storyUtils';
import { usePWAInstall } from '../../utils/pwa';
import { Modal } from '../ui/Modal';
import { LanguageSwitcher } from '../ui/LanguageSwitcher';
import { UserAvatar } from '../ui/UserAvatar';
import { HeaderDiscountTicker } from '../promo/HeaderDiscountTicker';
import type { AppView } from '../../types';
import type { TranslationKey } from '../../utils/i18n';

const NAV_ITEMS: { id: AppView; key: TranslationKey }[] = [
  { id: 'home', key: 'navHome' },
  { id: 'discover', key: 'navDiscover' },
  { id: 'library', key: 'navLibrary' },
  { id: 'community', key: 'navCommunity' },
  { id: 'studio', key: 'navStudio' },
];

export const Header: React.FC = () => {
  const {
    view,
    navigate,
    user,
    profile,
    settings,
    theme,
    cycleTheme,
    unreadNotifCount,
    openAuthModal,
    openProfileModal,
    openStaffModal,
    openSupportModal,
    notify,
    tr,
  } = useApp();

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const handleInstallClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') notify('গল্পঘর অ্যাপ ইনস্টল হয়েছে।', 'success');
    } else if (isIOS) {
      setShowIOSGuide(true);
    } else {
      notify("ব্রাউজারের মেনু থেকে 'Add to Home Screen' বা 'Install App' বেছে নিন।", 'info');
    }
  };

  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  const handleBrandTap = (e: React.MouseEvent) => {
    e.preventDefault();
    tapCountRef.current += 1;
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 1800);
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      openStaffModal();
      return;
    }
    navigate('home');
  };

  const customLogoSrc = (settings.logoUrl || '').trim();
  const [logoStage, setLogoStage] = useState<'custom' | 'default' | 'svg'>(
    customLogoSrc ? 'custom' : 'default'
  );
  useEffect(() => {
    setLogoStage(customLogoSrc ? 'custom' : 'default');
  }, [customLogoSrc]);
  const logoSrc = logoStage === 'custom' && customLogoSrc ? customLogoSrc : DEFAULT_LOGO_PATH;

  const showAdminNav = isStaffRole(profile?.role);
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'sepia' ? BookOpenText : SunMedium;

  return (
    <>
    <header className="sticky top-0 z-40 border-b border-[var(--gg-line)] bg-[var(--gg-surface)]/95 backdrop-blur-md">
      <HeaderDiscountTicker />
      <div className="max-w-7xl mx-auto h-14 md:h-16 px-2.5 sm:px-4 md:px-6 flex items-center justify-between gap-1.5 sm:gap-4 md:gap-6">
        {/* Zone 1: Brand mark & single-line wordmark */}
        <a
          href="/"
          onClick={handleBrandTap}
          className="flex items-center gap-2 sm:gap-2.5 shrink-0 whitespace-nowrap group"
          aria-label="GolpoGhor Home"
        >
          <span className="w-8 h-8 md:w-9 md:h-9 rounded-xl overflow-hidden bg-[#10131a] flex items-center justify-center shrink-0 ring-1 ring-[#d5ab60]/50">
            {logoStage !== 'svg' ? (
              <img
                src={logoSrc}
                alt="গল্পঘর"
                className="w-full h-full object-contain"
                onError={() =>
                  setLogoStage((prev) => (prev === 'custom' ? 'default' : 'svg'))
                }
              />
            ) : (
              <svg
                viewBox="0 0 512 512"
                className="w-6 h-6"
                aria-hidden="true"
              >
                <path
                  d="M168 132h176c14 0 26 12 26 26v212c0 8-9 13-16 8l-98-68-98 68c-7 5-16 0-16-8V158c0-14 12-26 26-26z"
                  fill="none"
                  stroke="#f8f6ef"
                  strokeWidth="30"
                  strokeLinejoin="round"
                />
                <path
                  d="M216 196h80M216 244h52"
                  stroke="#d7b068"
                  strokeWidth="26"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </span>
          <span className="hidden min-[360px]:inline font-literary text-lg sm:text-xl font-bold tracking-tight text-[var(--gg-brand)] whitespace-nowrap shrink-0">
            {tr('brandName')}
          </span>
        </a>

        {/* Zone 2: Clean single-line text navigation (desktop) */}
        <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const active =
              view === item.id ||
              (item.id === 'discover' && view === 'series') ||
              (item.id === 'home' && view === 'reader');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  active
                    ? 'text-[var(--gg-brand)] border-[var(--gg-brand)] font-semibold'
                    : 'text-[var(--gg-ink-soft)] border-transparent hover:text-[var(--gg-ink)]'
                }`}
              >
                {tr(item.key)}
              </button>
            );
          })}
          {showAdminNav && (
            <button
              type="button"
              onClick={() => navigate('admin')}
              className={`inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                view === 'admin'
                  ? 'text-[var(--gg-brand)] border-[var(--gg-brand)] font-semibold'
                  : 'text-[var(--gg-gold)] border-transparent hover:text-[var(--gg-ink)]'
              }`}
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              {tr('navAdmin')}
            </button>
          )}
        </nav>

        {/* Zone 3: Support, Install, Theme, Notifications & Account */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <LanguageSwitcher variant="header" />

          <button
            type="button"
            onClick={openSupportModal}
            className="h-8 w-8 sm:h-9 sm:w-9 lg:w-auto lg:px-2.5 rounded-lg flex items-center justify-center gap-1.5 text-[var(--gg-brand)] bg-[var(--gg-brand-soft)] hover:bg-[var(--gg-brand)] hover:text-white transition-colors shrink-0 whitespace-nowrap"
            aria-label={tr('navSupport')}
            title={tr('navSupport')}
          >
            <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden lg:inline text-xs font-semibold">{tr('navSupport')}</span>
          </button>

          {!isInstalled && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="flex h-8 w-8 sm:h-9 sm:w-9 lg:w-auto lg:px-2.5 rounded-lg items-center justify-center gap-1.5 border border-[var(--gg-brand)]/35 text-[var(--gg-brand)] hover:bg-[var(--gg-brand-soft)] transition-colors shrink-0 whitespace-nowrap"
              aria-label={tr('navInstall')}
              title={tr('navInstall')}
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline text-xs font-semibold">{tr('navInstall')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={cycleTheme}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-[var(--gg-ink-soft)] hover:bg-[var(--gg-brand-soft)] hover:text-[var(--gg-brand)] transition-colors shrink-0"
            aria-label={`Switch theme (current: ${theme})`}
            title={`Theme: ${theme}`}
          >
            <ThemeIcon className="w-4 h-4" />
          </button>

          {user && (
            <button
              type="button"
              onClick={() => navigate('notifications')}
              className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-[var(--gg-ink-soft)] hover:bg-[var(--gg-brand-soft)] hover:text-[var(--gg-brand)] transition-colors shrink-0"
              aria-label={`${tr('navNotifications')}${unreadNotifCount ? ` (${unreadNotifCount})` : ''}`}
              title={tr('navNotifications')}
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && (
                <span
                  data-testid="notif-unread-dot"
                  className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-[var(--gg-danger)] ring-2 ring-[var(--gg-surface)]"
                  aria-hidden="true"
                />
              )}
            </button>
          )}

          {user ? (
            (() => {
              const fullName = (profile?.name || user.displayName || 'Account').trim();
              const isPrem = hasPremiumBadge(profile);
              const isVer = hasVerificationBadge(profile);
              const avatarSrc = profile?.avatarUrl || user.photoURL;
              return (
                <button
                  type="button"
                  onClick={() => openProfileModal()}
                  aria-label={`${fullName} — প্রোফাইল`}
                  title={`${fullName}${isVer ? ' (Verified)' : ''}${isPrem ? ' (Premium)' : ''}`}
                  className={`relative w-8 h-8 sm:w-9 sm:h-9 rounded-full shrink-0 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gg-brand)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--gg-surface)] ${
                    isPrem
                      ? 'ring-2 ring-[#d5ab60] ring-offset-1 ring-offset-[var(--gg-surface)]'
                      : 'ring-[1.5px] ring-[var(--gg-brand)]/35 hover:ring-[var(--gg-brand)]/70'
                  }`}
                >
                  <UserAvatar
                    src={avatarSrc}
                    name={fullName}
                    size="full"
                    tone="brand"
                  />
                  {isVer ? (
                    <span
                      className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[var(--gg-surface)] flex items-center justify-center shadow-xs"
                      aria-hidden="true"
                    >
                      <BadgeCheck className="w-3 h-3 text-[var(--gg-info)]" />
                    </span>
                  ) : isPrem ? (
                    <span
                      className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#d5ab60] ring-[1.5px] ring-[var(--gg-surface)] flex items-center justify-center shadow-xs"
                      aria-hidden="true"
                    >
                      <Crown className="w-2.5 h-2.5 text-[#10131a]" />
                    </span>
                  ) : null}
                </button>
              );
            })()
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="inline-flex items-center justify-center px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--gg-brand)] text-white hover:bg-[var(--gg-brand-hover)] transition-colors whitespace-nowrap shrink-0"
            >
              {tr('navLogin')}
            </button>
          )}
        </div>
      </div>
    </header>

    {showIOSGuide && (
      <Modal title="iPhone / iPad-এ গল্পঘর ইনস্টল করুন" onClose={() => setShowIOSGuide(false)} maxWidth="max-w-sm">
        <ol className="list-decimal list-inside space-y-2 text-sm text-[var(--gg-ink-soft)] leading-relaxed">
          <li>Safari ব্রাউজারের নিচের <strong>Share</strong> আইকনে ট্যাপ করুন।</li>
          <li>স্ক্রল করে <strong>Add to Home Screen</strong> নির্বাচন করুন।</li>
          <li>উপরের ডানদিকে <strong>Add</strong> চাপুন।</li>
        </ol>
      </Modal>
    )}
    </>
  );
};
