import React, { useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { markNotificationRead } from '../../firebase/service';
import { formatStoryDate } from '../../utils/storyUtils';

export const NotificationsView: React.FC = () => {
  const { user, notifications, refreshNotifications, navigate, openAuthModal, notify } = useApp();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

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

  const list = filter === 'unread' ? notifications.filter((n) => !n.read) : notifications;

  const markRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      await refreshNotifications();
    } catch {
      notify('আপডেট করা যায়নি।', 'warning');
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">Notification Center 2.0</p>
          <h1 className="font-literary text-3xl font-bold">নোটিফিকেশন</h1>
        </div>
        <div className="flex items-center gap-2">
          {(['all', 'unread'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                filter === f ? 'bg-[var(--gg-brand)] text-white' : 'bg-[var(--gg-brand-soft)] text-[var(--gg-ink-soft)]'
              }`}
            >
              {f === 'all' ? 'সব' : 'অপঠিত'}
            </button>
          ))}
        </div>
      </div>

      <div className="divide-y divide-[var(--gg-line)] rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] overflow-hidden">
        {list.map((n) => (
          <div
            key={n.id}
            className={`p-4 flex items-start justify-between gap-4 ${n.read ? 'opacity-75' : 'bg-[var(--gg-brand-soft)]/30'}`}
          >
            <div className="space-y-1 min-w-0">
              <p className="font-semibold text-sm">{n.title}</p>
              <p className="text-sm text-[var(--gg-ink-soft)]">{n.body}</p>
              <p className="text-xs text-[var(--gg-muted)]">
                {n.type} · {formatStoryDate(n.createdAt)}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {n.linkView && (
                <button
                  type="button"
                  onClick={() => {
                    void markRead(n.id);
                    navigate(n.linkView!, n.linkId ? { storyId: n.linkId } : undefined);
                  }}
                  className="text-xs font-semibold text-[var(--gg-brand)] hover:underline"
                >
                  দেখুন
                </button>
              )}
              {!n.read && (
                <button
                  type="button"
                  onClick={() => markRead(n.id)}
                  className="p-1.5 rounded-lg hover:bg-[var(--gg-brand-soft)]"
                  title="Mark as read"
                  aria-label="Mark notification as read"
                >
                  <CheckCheck className="w-4 h-4 text-[var(--gg-brand)]" />
                </button>
              )}
            </div>
          </div>
        ))}
        {list.length === 0 && (
          <p className="p-10 text-center text-sm text-[var(--gg-muted)]">কোনো নোটিফিকেশন নেই।</p>
        )}
      </div>
    </div>
  );
};
