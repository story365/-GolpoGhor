import React, { useEffect, useState } from 'react';
import { BellRing, BookOpen, MessageCircle, ShieldCheck, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  enableBackgroundPush,
  getPushAvailability,
  isLocalPushEnabled,
} from '../../firebase/messaging';
import {
  getFirstLoginNotifSeenKey,
  PUSH_PROMPT_DISMISS_KEY,
  shouldShowFirstLoginNotifPopup,
  shouldShowPushPrompt,
} from '../../utils/storyUtils';

interface PushPromptBannerProps {
  suppressed?: boolean;
}

function readDismissedAt(): number | null {
  try {
    const raw = window.localStorage.getItem(PUSH_PROMPT_DISMISS_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function hasSeenFirstLoginPrompt(uid: string): boolean {
  try {
    return window.localStorage.getItem(getFirstLoginNotifSeenKey(uid)) === '1';
  } catch {
    return false;
  }
}

function markFirstLoginPromptSeen(uid: string): void {
  try {
    window.localStorage.setItem(getFirstLoginNotifSeenKey(uid), '1');
  } catch {
    // ignore storage errors
  }
}

export const PushPromptBanner: React.FC<PushPromptBannerProps> = ({ suppressed = false }) => {
  const { user, profile, settings, notify, openAuthModal } = useApp();
  const [mode, setMode] = useState<'none' | 'modal' | 'banner'>('none');
  const [vapidReady, setVapidReady] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (suppressed) {
      setMode('none');
      return;
    }

    let cancelled = false;
    const delayMs = user?.uid ? 650 : 1400;
    const timer = window.setTimeout(() => {
      const hasNotificationApi = typeof window !== 'undefined' && 'Notification' in window;
      const rawPermission = hasNotificationApi ? Notification.permission : 'unsupported';

      getPushAvailability(settings.fcmVapidKey)
        .then((info) => {
          if (cancelled) return;
          setVapidReady(info.vapidConfigured && info.supported);

          // 1. First-login centered permission popup for newly signed-in users
          if (
            user?.uid &&
            shouldShowFirstLoginNotifPopup({
              signedIn: true,
              hasNotificationApi,
              permission: rawPermission,
              alreadyEnabled: isLocalPushEnabled(user.uid),
              seenBefore: hasSeenFirstLoginPrompt(user.uid),
              suppressed,
            })
          ) {
            setMode('modal');
            return;
          }

          // 2. Gentle bottom banner fallback (for guests or returning users after snooze)
          const showBanner = shouldShowPushPrompt({
            signedIn: Boolean(user?.uid),
            allowLoggedOut: true,
            supported: info.supported,
            vapidConfigured: info.vapidConfigured,
            permission: info.permission,
            alreadyEnabled: user?.uid ? isLocalPushEnabled(user.uid) : false,
            dismissedAtMs: readDismissedAt(),
            suppressed,
          });
          setMode(showBanner ? 'banner' : 'none');
        })
        .catch(() => {
          if (cancelled) return;
          if (
            user?.uid &&
            shouldShowFirstLoginNotifPopup({
              signedIn: true,
              hasNotificationApi,
              permission: rawPermission,
              alreadyEnabled: isLocalPushEnabled(user.uid),
              seenBefore: hasSeenFirstLoginPrompt(user.uid),
              suppressed,
            })
          ) {
            setMode('modal');
          } else {
            setMode('none');
          }
        });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [user?.uid, settings.fcmVapidKey, suppressed]);

  const handleDismiss = () => {
    if (user?.uid && mode === 'modal') {
      markFirstLoginPromptSeen(user.uid);
    }
    try {
      window.localStorage.setItem(PUSH_PROMPT_DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
    setMode('none');
  };

  const handleEnable = async () => {
    if (!user?.uid) {
      setMode('none');
      notify('নোটিফিকেশন চালু করতে প্রথমে লগইন করুন।', 'info');
      openAuthModal('login');
      return;
    }

    setBusy(true);
    try {
      if (vapidReady) {
        const res = await enableBackgroundPush(user.uid, settings.fcmVapidKey);
        markFirstLoginPromptSeen(user.uid);
        if (res.ok) {
          notify(res.message, 'success');
          setMode('none');
        } else {
          notify(res.message, res.reason === 'denied' ? 'warning' : 'info');
          setMode('none');
        }
        return;
      }

      if (typeof window === 'undefined' || !('Notification' in window)) {
        markFirstLoginPromptSeen(user.uid);
        notify('এই ব্রাউজারে নোটিফিকেশন সমর্থিত নয়।', 'warning');
        setMode('none');
        return;
      }

      const permission =
        Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission();
      markFirstLoginPromptSeen(user.uid);
      if (permission === 'granted') {
        notify('নোটিফিকেশন অনুমতি চালু হয়েছে! এখন গল্পঘরের সকল আপডেট পাবেন।', 'success');
      } else if (permission === 'denied') {
        notify('ব্রাউজার থেকে নোটিফিকেশন বন্ধ রাখা হয়েছে। পরে সেটিংস থেকে চালু করতে পারবেন।', 'warning');
      }
      setMode('none');
    } catch {
      markFirstLoginPromptSeen(user.uid);
      notify('নোটিফিকেশন অনুমতি নেওয়া যায়নি। পরে নোটিফিকেশন পেজ থেকে চেষ্টা করুন।', 'warning');
      setMode('none');
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'none') return null;

  if (mode === 'modal') {
    const firstName = (profile?.name || user?.displayName || '').trim().split(/\s+/)[0];
    return (
      <div
        className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gg-notif-popup-title"
      >
        <div className="w-full max-w-sm rounded-3xl border border-[var(--gg-line)] bg-[var(--gg-surface)] shadow-2xl overflow-hidden">
          <div className="relative bg-gradient-to-br from-[#164b3b] via-[#1b5a46] to-[#123d30] px-6 pt-7 pb-6 text-white text-center">
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="বন্ধ করুন"
              className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/90 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#d5ab60]/20 ring-1 ring-[#d5ab60]/50 flex items-center justify-center mb-3">
              <BellRing className="w-7 h-7 text-[#f4d18c]" aria-hidden="true" />
            </div>
            <h2 id="gg-notif-popup-title" className="font-literary text-xl font-bold leading-snug">
              {firstName ? `স্বাগতম, ${firstName}!` : 'গল্পঘরে স্বাগতম!'}
            </h2>
            <p className="text-xs text-white/85 mt-1.5 leading-relaxed">
              গুরুত্বপূর্ণ আপডেট মিস করতে না চাইলে নোটিফিকেশন চালু করুন।
            </p>
          </div>

          <div className="p-5 space-y-4">
            <ul className="space-y-2.5 text-xs text-[var(--gg-ink-soft)]">
              <li className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] flex items-center justify-center shrink-0">
                  <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span>প্রিয় লেখকের নতুন গল্প ও পর্বের খবর সাথে সাথে</span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] flex items-center justify-center shrink-0">
                  <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span>নতুন মন্তব্য, রিপ্লাই, ফলো ও মেসেজের আপডেট</span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span>পেমেন্ট, অনুমোদন ও অ্যাকাউন্ট সংক্রান্ত জরুরি বার্তা</span>
              </li>
            </ul>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleEnable()}
                className="w-full py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-bold hover:bg-[var(--gg-brand-hover)] disabled:opacity-50 transition-colors"
              >
                {busy ? 'চালু হচ্ছে…' : 'নোটিফিকেশন চালু করুন'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDismiss}
                className="w-full py-2 rounded-xl border border-[var(--gg-line)] text-xs font-semibold text-[var(--gg-muted)] hover:text-[var(--gg-ink)] hover:bg-[var(--gg-surface-alt)] transition-colors"
              >
                এখন না, পরে করব
              </button>
            </div>
            <p className="text-[11px] text-center text-[var(--gg-muted)]">
              যেকোনো সময় নোটিফিকেশন পেজ থেকে বন্ধ করতে পারবেন।
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="নোটিফিকেশন চালু করুন"
      className="fixed bottom-20 md:bottom-5 left-3 right-3 md:left-auto md:right-5 md:w-[360px] z-[65] rounded-2xl border border-[var(--gg-brand)]/35 bg-[var(--gg-surface)] shadow-xl p-4 flex items-start gap-3"
    >
      <div className="w-9 h-9 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] flex items-center justify-center shrink-0 mt-0.5">
        <BellRing className="w-4 h-4" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="pr-5">
          <p className="text-sm font-bold text-[var(--gg-ink)] leading-snug">
            নতুন গল্প ও পর্বের আপডেট পেতে চান?
          </p>
          <p className="text-xs text-[var(--gg-muted)] leading-relaxed mt-1">
            {user?.uid
              ? 'নোটিফিকেশন চালু করলে নতুন পর্ব, মন্তব্য ও পেমেন্টের খবর সাথে সাথে পাবেন।'
              : 'লগইন করে নোটিফিকেশন চালু করলে নতুন গল্প ও পর্বের খবর সাথে সাথে পাবেন।'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleEnable()}
            className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            {busy ? 'চালু হচ্ছে…' : 'চালু করুন'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleDismiss}
            className="px-3 py-1.5 rounded-lg border border-[var(--gg-line)] text-xs font-semibold text-[var(--gg-ink-soft)] hover:text-[var(--gg-ink)] whitespace-nowrap"
          >
            পরে
          </button>
        </div>
      </div>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="বন্ধ করুন"
        className="p-1 rounded-lg text-[var(--gg-muted)] hover:text-[var(--gg-ink)] shrink-0"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
};
