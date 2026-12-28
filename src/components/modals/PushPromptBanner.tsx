import React, { useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  enableBackgroundPush,
  getPushAvailability,
  isLocalPushEnabled,
} from '../../firebase/messaging';
import {
  PUSH_PROMPT_DISMISS_KEY,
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

export const PushPromptBanner: React.FC<PushPromptBannerProps> = ({ suppressed = false }) => {
  const { user, settings, notify, openAuthModal } = useApp();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (suppressed) {
      setVisible(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      getPushAvailability(settings.fcmVapidKey)
        .then((info) => {
          if (cancelled) return;
          const show = shouldShowPushPrompt({
            signedIn: Boolean(user?.uid),
            allowLoggedOut: true,
            supported: info.supported,
            vapidConfigured: info.vapidConfigured,
            permission: info.permission,
            alreadyEnabled: user?.uid ? isLocalPushEnabled(user.uid) : false,
            dismissedAtMs: readDismissedAt(),
            suppressed,
          });
          setVisible(show);
        })
        .catch(() => {
          if (!cancelled) setVisible(false);
        });
    }, 1200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [user?.uid, settings.fcmVapidKey, suppressed]);

  const handleDismiss = () => {
    try {
      window.localStorage.setItem(PUSH_PROMPT_DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
    setVisible(false);
  };

  const handleEnable = async () => {
    if (!user?.uid) {
      setVisible(false);
      notify('নোটিফিকেশন চালু করতে প্রথমে লগইন করুন।', 'info');
      openAuthModal('login');
      return;
    }
    setBusy(true);
    try {
      const res = await enableBackgroundPush(user.uid, settings.fcmVapidKey);
      if (res.ok) {
        notify(res.message, 'success');
        setVisible(false);
      } else {
        notify(res.message, res.reason === 'denied' ? 'warning' : 'info');
        if (res.reason === 'denied') {
          setVisible(false);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  if (!visible) return null;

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
            onClick={handleEnable}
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
