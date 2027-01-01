import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppProvider, useApp } from './contexts/AppContext';
import { Header } from './components/layout/Header';
import { HeaderDiscountTicker } from './components/promo/HeaderDiscountTicker';
import { MobileNav } from './components/layout/MobileNav';
import { Footer } from './components/layout/Footer';
import { HomeView } from './components/views/HomeView';
import { DiscoverView } from './components/views/DiscoverView';
import { ReaderView } from './components/views/ReaderView';
import { SeriesView } from './components/views/SeriesView';
import { AuthorProfileView } from './components/views/AuthorProfileView';
import { LibraryView } from './components/views/LibraryView';
import { CommunityView } from './components/views/CommunityView';
import { WriterStudioView } from './components/views/WriterStudioView';
import { MembershipView } from './components/views/MembershipView';
import { NotificationsView } from './components/views/NotificationsView';
import { AdminPanelView } from './components/views/AdminPanelView';
import { InfoPageView } from './components/views/InfoPagesView';
import { AuthModal } from './components/modals/AuthModal';
import { StaffAuthModal } from './components/modals/StaffAuthModal';
import { DonateModal, ProfileModal, PurchaseModal, ReportModal, SupportModal } from './components/modals/UserModals';
import { DailyWelcomeAdModal } from './components/modals/DailyWelcomeAdModal';
import { PushPromptBanner } from './components/modals/PushPromptBanner';
import { AiAssistantWidget } from './components/modals/AiAssistantWidget';
import { SeoManager } from './components/seo/SeoManager';
import { ToastContainer } from './components/ui/Toast';
import { ConfirmDialog, Modal } from './components/ui/Modal';
import { LaunchSplash } from './components/ui/LaunchSplash';
import { isActivePremium, isNewerVersion, isSafeHttpUrl, isStaffRole } from './utils/storyUtils';
import { APP_VERSION } from './firebase/config';
import { verifyGatewayPayment } from './firebase/paymentApi';
import {
  enableBackgroundPush,
  isLocalPushEnabled,
  listenForegroundPush,
} from './firebase/messaging';

const DISMISSED_NOTICE_KEY = 'gg_dismissed_notice_id';

const AppShell: React.FC = () => {
  const {
    view,
    user,
    settings,
    profile,
    ads,
    confirmState,
    latestNewStoryAlert,
    dismissNewStoryAlert,
    navigate,
    notify,
    refreshProfile,
    refreshNotifications,
    refreshMyPurchases,
    swUpdateReady,
    applyUpdate,
    tr,
  } = useApp();
  const handledPayReturnRef = useRef(false);
  const [dismissedNoticeId, setDismissedNoticeId] = useState<string>(() => {
    try {
      return localStorage.getItem(DISMISSED_NOTICE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [updateBannerHidden, setUpdateBannerHidden] = useState(false);
  const [splashDone, setSplashDone] = useState(false);

  // Global SecurePay BD return verification (covers donations returning to ?view=home and subscriptions)
  useEffect(() => {
    if (handledPayReturnRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const payStatus = params.get('payStatus');
    if (!payStatus) return;

    const cleanParams = () => {
      const next = new URLSearchParams(window.location.search);
      next.delete('payStatus');
      next.delete('txId');
      next.delete('transaction_id');
      next.delete('trx_id');
      const qs = next.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    };

    if (payStatus === 'cancel') {
      handledPayReturnRef.current = true;
      cleanParams();
      notify('পেমেন্টটি বাতিল করা হয়েছে। আপনি চাইলে আবার চেষ্টা করতে পারেন।', 'info');
      return;
    }

    if (payStatus !== 'success') return;
    const returnedTrx = (params.get('transaction_id') || params.get('trx_id') || '').trim();
    const returnedTxId = (params.get('txId') || '').trim();
    const workerUrlRaw = (settings.paymentWorkerUrl || '').trim();
    const workerUrl = isSafeHttpUrl(workerUrlRaw) ? workerUrlRaw : '';

    if (!returnedTrx) {
      handledPayReturnRef.current = true;
      cleanParams();
      notify('পেমেন্ট সম্পন্ন হয়ে থাকলে আপনার TrxID জমা দিন।', 'info');
      return;
    }

    if (!user || !workerUrl) return;

    handledPayReturnRef.current = true;
    notify('আপনার পেমেন্ট স্বয়ংক্রিয়ভাবে যাচাই করা হচ্ছে…', 'info');
    verifyGatewayPayment(workerUrl, returnedTrx, returnedTxId)
      .then(async (res) => {
        if (res.ok && res.autoApproved) {
          await Promise.all([refreshProfile(), refreshNotifications(), refreshMyPurchases()]);
          notify(
            view === 'membership'
              ? 'অভিনন্দন! আপনার পেমেন্ট স্বয়ংক্রিয়ভাবে যাচাই হয়েছে এবং প্রিমিয়াম চালু হয়েছে।'
              : 'ধন্যবাদ! আপনার পেমেন্ট যাচাই সম্পন্ন হয়েছে।',
            'success'
          );
        } else if (res.ok) {
          notify('আপনার পেমেন্ট SecurePay BD-তে নিশ্চিত হয়েছে। অ্যাডমিন দ্রুত অনুমোদন করবেন।', 'success');
        } else {
          notify(res.message || res.error || 'অটো-যাচাই সম্পন্ন হয়নি। অনুগ্রহ করে TrxID জমা দিন।', 'warning');
        }
      })
      .finally(() => {
        cleanParams();
      });
  }, [user, settings.paymentWorkerUrl, view, notify, refreshProfile, refreshNotifications, refreshMyPurchases]);

  useEffect(() => {
    if (!user?.uid) return;
    return listenForegroundPush((payload) => {
      notify(`${payload.title}: ${payload.body}`, 'info');
      void refreshNotifications();
    });
  }, [user?.uid, notify, refreshNotifications]);

  // Auto-sync FCM token after login if user already granted notification permission earlier
  useEffect(() => {
    if (!user?.uid || !settings.fcmVapidKey) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    if (isLocalPushEnabled(user.uid)) return;
    void enableBackgroundPush(user.uid, settings.fcmVapidKey);
  }, [user?.uid, settings.fcmVapidKey]);

  const showNoticeModal = !!(
    settings.noticeActive &&
    (settings.noticeTitle?.trim() || settings.noticeBody?.trim()) &&
    (settings.noticeId || 'default') !== dismissedNoticeId
  );

  const showUpdateBanner =
    !updateBannerHidden && isNewerVersion(settings.latestVersion, APP_VERSION);

  const dismissNotice = () => {
    const id = settings.noticeId || 'default';
    setDismissedNoticeId(id);
    try {
      localStorage.setItem(DISMISSED_NOTICE_KEY, id);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    setUpdateBannerHidden(false);
  }, [settings.latestVersion]);

  const maintenanceBlocked = settings.maintenanceMode && !isStaffRole(profile?.role);

  const dailyInterstitialAds = useMemo(() => {
    if (isActivePremium(profile)) return [];
    return ads.filter((a) => a.active && a.placement === 'daily_interstitial');
  }, [ads, profile]);

  const renderView = () => {
    if (maintenanceBlocked) {
      return (
        <section className="max-w-xl mx-auto my-16 rounded-3xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-10 text-center space-y-3">
          <p className="text-xs font-semibold text-[var(--gg-gold)]">{tr('maintenanceKicker')}</p>
          <h1 className="font-literary text-2xl font-bold">{tr('maintenanceTitle')}</h1>
          <p className="text-sm text-[var(--gg-muted)]">{tr('maintenanceBody')}</p>
        </section>
      );
    }

    switch (view) {
      case 'discover':
        return <DiscoverView />;
      case 'reader':
        return <ReaderView />;
      case 'series':
        return <SeriesView />;
      case 'author':
        return <AuthorProfileView />;
      case 'library':
        return <LibraryView />;
      case 'community':
        return <CommunityView />;
      case 'studio':
        return <WriterStudioView />;
      case 'membership':
        return <MembershipView />;
      case 'notifications':
        return <NotificationsView />;
      case 'admin':
        return <AdminPanelView />;
      case 'about':
      case 'contact':
      case 'privacy':
      case 'terms':
        return <InfoPageView page={view} />;
      case 'home':
      default:
        return <HomeView />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--gg-paper)] text-[var(--gg-ink)]">
      <SeoManager />
      <Header />
      <HeaderDiscountTicker />
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 md:px-6 pt-6 md:pt-8">
        {swUpdateReady && (
          <div className="mb-6 rounded-2xl border border-[var(--gg-brand)]/40 bg-[var(--gg-brand-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--gg-ink)]">
              <strong className="text-[var(--gg-brand)] me-2">{tr('swUpdateTitle')}</strong>
              {tr('swUpdateBody')}
            </p>
            <button
              type="button"
              onClick={applyUpdate}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold hover:opacity-90 shrink-0"
            >
              {tr('swUpdateBtn')}
            </button>
          </div>
        )}
        {showUpdateBanner && (
          <div className="mb-6 rounded-2xl border border-[var(--gg-brand)]/35 bg-[var(--gg-brand-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-[var(--gg-ink)]">
              <strong className="text-[var(--gg-brand)] me-2">
                v{settings.latestVersion}
              </strong>
              {settings.updateNotes && <span>{settings.updateNotes}</span>}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isSafeHttpUrl(settings.updateUrl) ? (
                <a
                  href={settings.updateUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold hover:opacity-90"
                >
                  {tr('updateNow')}
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => globalThis.location.reload()}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold hover:opacity-90"
                >
                  {tr('refreshBtn')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setUpdateBannerHidden(true)}
                className="px-2.5 py-1.5 rounded-lg text-xs text-[var(--gg-muted)] hover:text-[var(--gg-ink)]"
              >
                {tr('laterBtn')}
              </button>
            </div>
          </div>
        )}
        {latestNewStoryAlert && (
          <div
            role="status"
            aria-live="polite"
            className="mb-6 rounded-2xl border border-[var(--gg-gold)]/45 bg-[var(--gg-gold-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="text-sm text-[var(--gg-ink)] min-w-0">
              <strong className="text-[var(--gg-gold)] me-2">{tr('newStoryAlert')}</strong>
              <span className="font-semibold">
                {latestNewStoryAlert.seriesTitle && latestNewStoryAlert.episodeNumber
                  ? `${latestNewStoryAlert.seriesTitle} · ${tr('episodeLabel', { n: latestNewStoryAlert.episodeNumber })}`
                  : latestNewStoryAlert.title}
              </span>
              <span className="text-[var(--gg-muted)] ms-2 text-xs">— {latestNewStoryAlert.author}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const storyId = latestNewStoryAlert.id;
                  dismissNewStoryAlert();
                  navigate('reader', { storyId });
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold hover:opacity-90"
              >
                {tr('readNow')}
              </button>
              <button
                type="button"
                onClick={dismissNewStoryAlert}
                className="px-2.5 py-1.5 rounded-lg text-xs text-[var(--gg-muted)] hover:text-[var(--gg-ink)]"
              >
                {tr('closeBtn')}
              </button>
            </div>
          </div>
        )}
        {renderView()}
      </main>
      <Footer />
      <MobileNav />

      {/* Global Modals & Feedback */}
      <AuthModal />
      <StaffAuthModal />
      <ProfileModal />
      <SupportModal />
      <ReportModal />
      <DonateModal />
      <PurchaseModal />
      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          confirmText={confirmState.confirmText}
          cancelText={confirmState.cancelText}
          destructive={confirmState.destructive}
          inputLabel={confirmState.inputLabel}
          inputPlaceholder={confirmState.inputPlaceholder}
          onResolve={confirmState.resolve}
        />
      )}
      <ToastContainer />
      {showNoticeModal && splashDone && (
        <Modal
          title={settings.noticeTitle?.trim() || 'গুরুত্বপূর্ণ নোটিশ'}
          onClose={dismissNotice}
          maxWidth="max-w-md"
        >
          <div className="space-y-4">
            <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed whitespace-pre-line">
              {settings.noticeBody}
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={dismissNotice}
                className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
              >
                {tr('understoodBtn')}
              </button>
            </div>
          </div>
        </Modal>
      )}
      <DailyWelcomeAdModal
        ads={dailyInterstitialAds}
        suppressed={
          !splashDone ||
          maintenanceBlocked ||
          view === 'admin' ||
          showNoticeModal ||
          /[?&]payStatus=/.test(window.location.search)
        }
      />
      <PushPromptBanner
        suppressed={
          !splashDone ||
          maintenanceBlocked ||
          view === 'admin' ||
          view === 'notifications' ||
          showNoticeModal ||
          /[?&]payStatus=/.test(window.location.search)
        }
      />
      <AiAssistantWidget
        suppressed={
          !splashDone ||
          maintenanceBlocked ||
          view === 'admin' ||
          /[?&]payStatus=/.test(window.location.search)
        }
      />
      <LaunchSplash onComplete={() => setSplashDone(true)} />
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
