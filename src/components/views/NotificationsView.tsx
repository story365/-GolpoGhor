import React, { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, CheckCheck, RefreshCw, Send } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { markAllNotificationsRead, markNotificationRead } from '../../firebase/service';
import {
  disableBackgroundPush,
  enableBackgroundPush,
  getPushAvailability,
  isLocalPushEnabled,
  type PushAvailability,
} from '../../firebase/messaging';
import { sendPushViaWorker } from '../../firebase/pushApi';
import { formatStoryDate, sortNotificationsNewestFirst } from '../../utils/storyUtils';
import type { AppNotification } from '../../types';

const TYPE_LABELS: Record<AppNotification['type'], string> = {
  episode: 'নতুন পর্ব',
  story: 'নতুন গল্প',
  verification: 'ভেরিফিকেশন',
  moderation: 'মডারেশন',
  comment: 'মন্তব্য',
  follow: 'অনুসারী',
  message: 'মেসেজ',
  payment: 'পেমেন্ট',
  subscription: 'সাবস্ক্রিপশন',
  withdrawal: 'উইথড্র',
  announcement: 'ঘোষণা',
};

export const NotificationsView: React.FC = () => {
  const {
    user,
    settings,
    notifications,
    unreadNotifCount,
    refreshNotifications,
    navigate,
    openAuthModal,
    notify,
  } = useApp();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busyAll, setBusyAll] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pushInfo, setPushInfo] = useState<PushAvailability | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [pushError, setPushError] = useState('');

  useEffect(() => {
    let mounted = true;
    setPushEnabled(isLocalPushEnabled(user?.uid));
    getPushAvailability(settings.fcmVapidKey)
      .then((info) => {
        if (mounted) setPushInfo(info);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [user?.uid, settings.fcmVapidKey]);

  const handleTogglePush = async () => {
    if (!user) return openAuthModal('login');
    setPushBusy(true);
    try {
      if (pushEnabled && pushInfo?.permission === 'granted') {
        const res = await disableBackgroundPush(user.uid, settings.fcmVapidKey);
        setPushEnabled(false);
        setPushError('');
        notify(res.message, 'info');
      } else if (!pushInfo?.vapidConfigured) {
        if (typeof window === 'undefined' || !('Notification' in window)) {
          notify('এই ব্রাউজারে নোটিফিকেশন সমর্থিত নয়।', 'warning');
          return;
        }
        const permission =
          Notification.permission === 'granted'
            ? 'granted'
            : await Notification.requestPermission();
        setPushError('');
        if (permission === 'granted') {
          notify('ব্রাউজার নোটিফিকেশন অনুমতি চালু হয়েছে।', 'success');
        } else if (permission === 'denied') {
          notify('ব্রাউজার থেকে নোটিফিকেশন ব্লক করা হয়েছে।', 'warning');
        }
        const refreshed = await getPushAvailability(settings.fcmVapidKey);
        setPushInfo(refreshed);
      } else {
        setPushError('');
        const res = await enableBackgroundPush(user.uid, settings.fcmVapidKey);
        if (res.ok) {
          setPushEnabled(true);
          setPushError('');
          notify(res.message, 'success');
        } else {
          setPushError(res.message);
          notify(res.message, res.reason === 'denied' ? 'warning' : 'error');
        }
        const refreshed = await getPushAvailability(settings.fcmVapidKey);
        setPushInfo(refreshed);
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    if (!user) return openAuthModal('login');
    setTestBusy(true);
    try {
      const res = await sendPushViaWorker(settings.paymentWorkerUrl, {
        mode: 'user',
        targetUserId: user.uid,
        type: 'test',
        title: 'গল্পঘর — টেস্ট পুশ',
        body: 'দারুণ! আপনার ডিভাইসে Cloudflare → FCM পুশ নোটিফিকেশন ঠিকমতো কাজ করছে।',
        url: '/?view=notifications',
        tag: 'gg-test-push',
      });
      if (res.ok && (res.sent || 0) > 0) {
        notify(`টেস্ট পুশ পাঠানো হয়েছে (${res.sent}টি ডিভাইসে)!`, 'success');
      } else if (res.ok) {
        notify('কোনো সক্রিয় পুশ টোকেন পাওয়া যায়নি। "বন্ধ করুন" চেপে আবার "পুশ চালু করুন"।', 'warning');
      } else {
        notify(res.error || 'টেস্ট পুশ পাঠানো যায়নি।', 'error');
      }
    } finally {
      setTestBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-lg mx-auto py-14 text-center rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-8 space-y-4">
        <Bell className="w-9 h-9 mx-auto text-[var(--gg-brand)]" />
        <h1 className="font-literary text-2xl font-bold">নোটিফিকেশন</h1>
        <p className="text-sm text-[var(--gg-muted)]">আপনার নোটিফিকেশন দেখতে লগইন করুন।</p>
        <button
          type="button"
          onClick={() => openAuthModal('login')}
          className="px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold"
        >
          লগইন
        </button>
      </div>
    );
  }

  const ordered = sortNotificationsNewestFirst(notifications);
  const list = filter === 'unread' ? ordered.filter((n) => !n.read) : ordered;

  const markRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      await refreshNotifications();
    } catch {
      notify('আপডেট করা যায়নি।', 'warning');
    }
  };

  const handleMarkAllRead = async () => {
    const unreadIds = ordered.filter((n) => !n.read).map((n) => n.id);
    if (!unreadIds.length) return;
    setBusyAll(true);
    try {
      await markAllNotificationsRead(unreadIds);
      await refreshNotifications();
      notify('সকল নোটিফিকেশন পঠিত হিসেবে চিহ্নিত হয়েছে।', 'success');
    } catch {
      notify('সবগুলো আপডেট করা যায়নি।', 'warning');
    } finally {
      setBusyAll(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshNotifications();
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpenNotification = (n: AppNotification) => {
    if (!n.read) void markRead(n.id);
    if (!n.linkView) return;
    if (n.linkView === 'series' && n.linkId) {
      navigate('series', { seriesKey: n.linkId });
      return;
    }
    navigate(n.linkView, n.linkId ? { storyId: n.linkId } : undefined);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">Notification Center 2.0</p>
          <h1 className="font-literary text-3xl font-bold inline-flex items-center gap-2">
            নোটিফিকেশন
            {unreadNotifCount > 0 && (
              <span
                className="w-2.5 h-2.5 rounded-full bg-[var(--gg-danger)]"
                aria-label={`${unreadNotifCount} unread notifications`}
              />
            )}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'unread'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                filter === f ? 'bg-[var(--gg-brand)] text-white' : 'bg-[var(--gg-brand-soft)] text-[var(--gg-ink-soft)]'
              }`}
            >
              {f === 'all' ? `সব (${ordered.length})` : `অপঠিত (${unreadNotifCount})`}
            </button>
          ))}
          {unreadNotifCount > 0 && (
            <button
              type="button"
              disabled={busyAll}
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--gg-line)] bg-[var(--gg-surface)] text-xs font-semibold text-[var(--gg-brand)] hover:border-[var(--gg-brand)] disabled:opacity-50"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              সব পঠিত করুন
            </button>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefresh}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--gg-line)] bg-[var(--gg-surface)] text-xs font-semibold text-[var(--gg-ink-soft)] hover:border-[var(--gg-brand)] disabled:opacity-50"
            aria-label="Refresh notifications"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            রিফ্রেশ
          </button>
        </div>
      </div>

      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          {pushEnabled && pushInfo?.permission === 'granted' ? (
            <BellRing className="w-5 h-5 text-[var(--gg-brand)] shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <BellOff className="w-5 h-5 text-[var(--gg-muted)] shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--gg-ink)]">
              ফোনে / ব্রাউজারে পুশ নোটিফিকেশন
            </p>
            <p className="text-xs text-[var(--gg-muted)] mt-0.5 leading-relaxed">
              {!pushInfo
                ? 'ব্রাউজার সক্ষমতা যাচাই করা হচ্ছে…'
                : !pushInfo.supported
                  ? 'এই ব্রাউজারে ব্যাকগ্রাউন্ড পুশ নোটিফিকেশন সমর্থিত নয়।'
                  : pushInfo.permission === 'denied'
                    ? 'ব্রাউজার সেটিংস থেকে নোটিফিকেশন ব্লক করা আছে। অ্যাড্রেস বারের Lock আইকনে ক্লিক করে Notifications → Allow করে রিফ্রেশ করুন।'
                  : !pushInfo.vapidConfigured
                    ? pushInfo.permission === 'granted'
                      ? 'ব্রাউজার অনুমতি চালু আছে। অ্যাপ বন্ধ থাকলেও পুশ পেতে অ্যাডমিন সেটিংসে Firebase VAPID Key যুক্ত করুন।'
                      : 'ব্রাউজার নোটিফিকেশন অনুমতি দিন—অ্যাডমিন VAPID Key যুক্ত করলে ব্যাকগ্রাউন্ড পুশও চালু হয়ে যাবে।'
                    : pushEnabled && pushInfo.permission === 'granted'
                      ? 'চালু আছে — অ্যাপ বন্ধ থাকলেও নতুন পর্ব ও আপডেটের নোটিফিকেশন পাবেন।'
                      : 'চালু করলে অ্যাপ বন্ধ থাকলেও নতুন পর্ব, মন্তব্য ও পেমেন্টের আপডেট সরাসরি পাবেন।'}
            </p>
            {pushError && (
              <p className="text-xs text-[var(--gg-danger)] mt-1.5 leading-relaxed break-words">
                {pushError}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {pushEnabled && pushInfo?.permission === 'granted' && (
            <button
              type="button"
              disabled={testBusy}
              onClick={handleTestPush}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              {testBusy ? 'পাঠানো হচ্ছে…' : 'টেস্ট পুশ'}
            </button>
          )}
          <button
            type="button"
            disabled={
              pushBusy ||
              !pushInfo?.supported ||
              pushInfo.permission === 'denied' ||
              (!pushInfo.vapidConfigured && pushInfo.permission === 'granted')
            }
            onClick={handleTogglePush}
            className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap disabled:opacity-50 ${
              pushEnabled && pushInfo?.permission === 'granted'
                ? 'border border-[var(--gg-line)] bg-[var(--gg-paper)] text-[var(--gg-ink)]'
                : 'bg-[var(--gg-brand)] text-white'
            }`}
          >
            {pushBusy
              ? 'অপেক্ষা করুন…'
              : pushEnabled && pushInfo?.permission === 'granted'
                ? 'বন্ধ করুন'
                : !pushInfo?.vapidConfigured && pushInfo?.permission === 'granted'
                  ? 'অনুমতি চালু'
                  : !pushInfo?.vapidConfigured
                    ? 'অনুমতি দিন'
                    : 'পুশ চালু করুন'}
          </button>
        </div>
      </section>

      <div className="divide-y divide-[var(--gg-line)] rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] overflow-hidden">
        {list.map((n) => (
          <div
            key={n.id}
            className={`p-4 flex items-start justify-between gap-4 ${n.read ? 'opacity-75' : 'bg-[var(--gg-brand-soft)]/35'}`}
          >
            <div className="flex items-start gap-3 min-w-0">
              {!n.read && (
                <span
                  className="w-2.5 h-2.5 rounded-full bg-[var(--gg-danger)] shrink-0 mt-1.5"
                  aria-label="Unread"
                />
              )}
              <div className="space-y-1 min-w-0">
                <p className="font-semibold text-sm">{n.title}</p>
                <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed">{n.body}</p>
                <p className="text-xs text-[var(--gg-muted)]">
                  {TYPE_LABELS[n.type] || n.type}
                  {formatStoryDate(n.createdAt) ? ` · ${formatStoryDate(n.createdAt)}` : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {n.linkView && (
                <button
                  type="button"
                  onClick={() => handleOpenNotification(n)}
                  className="text-xs font-semibold text-[var(--gg-brand)] hover:underline whitespace-nowrap"
                >
                  দেখুন
                </button>
              )}
              {!n.read && (
                <button
                  type="button"
                  onClick={() => markRead(n.id)}
                  className="p-1.5 rounded-lg hover:bg-[var(--gg-brand-soft)]"
                  title="পঠিত হিসেবে চিহ্নিত করুন"
                  aria-label="Mark notification as read"
                >
                  <CheckCheck className="w-4 h-4 text-[var(--gg-brand)]" />
                </button>
              )}
            </div>
          </div>
        ))}
        {list.length === 0 && (
          <p className="p-10 text-center text-sm text-[var(--gg-muted)]">
            {filter === 'unread' ? 'কোনো অপঠিত নোটিফিকেশন নেই।' : 'কোনো নোটিফিকেশন নেই।'}
          </p>
        )}
      </div>
    </div>
  );
};

