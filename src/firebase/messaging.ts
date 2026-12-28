import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported,
  onMessage,
  type Messaging,
} from 'firebase/messaging';
import { db, firebaseApp } from './config';

export interface PushAvailability {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  vapidConfigured: boolean;
}

export interface ForegroundPushPayload {
  title: string;
  body: string;
  url?: string;
}

let messagingPromise: Promise<Messaging | null> | null = null;

function getLocalPushFlagKey(uid: string): string {
  return `gg_fcm_enabled_${uid}`;
}

export function isLocalPushEnabled(uid: string | null | undefined): boolean {
  if (!uid || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(getLocalPushFlagKey(uid)) === '1';
  } catch {
    return false;
  }
}

function setLocalPushEnabled(uid: string, enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.setItem(getLocalPushFlagKey(uid), '1');
    } else {
      window.localStorage.removeItem(getLocalPushFlagKey(uid));
    }
  } catch {
    // ignore storage errors
  }
}

export function resolveVapidKey(settingsVapidKey?: string | null): string {
  const fromSettings = String(settingsVapidKey || '').trim();
  if (fromSettings) return fromSettings;
  const fromEnv = String(import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
  return fromEnv;
}

async function getMessagingInstance(): Promise<Messaging | null> {
  if (typeof window === 'undefined') return null;
  if (!messagingPromise) {
    messagingPromise = isSupported()
      .then((ok) => (ok ? getMessaging(firebaseApp) : null))
      .catch(() => null);
  }
  return messagingPromise;
}

async function computeTokenDocId(token: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const encoded = new TextEncoder().encode(token);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `web_${hex.slice(0, 40)}`;
  }
  let hash = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `web_${Math.abs(hash).toString(16)}_${token.length}`;
}

export async function getPushAvailability(settingsVapidKey?: string | null): Promise<PushAvailability> {
  const hasBrowserApis =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;
  const vapidConfigured = Boolean(resolveVapidKey(settingsVapidKey));
  if (!hasBrowserApis) {
    return { supported: false, permission: 'unsupported', vapidConfigured };
  }
  const fcmSupported = await isSupported().catch(() => false);
  return {
    supported: fcmSupported,
    permission: Notification.permission,
    vapidConfigured,
  };
}

export async function enableBackgroundPush(
  uid: string,
  settingsVapidKey?: string | null
): Promise<{ ok: boolean; reason?: 'unsupported' | 'denied' | 'missing_vapid' | 'error'; message: string }> {
  const vapidKey = resolveVapidKey(settingsVapidKey);
  if (!vapidKey) {
    return {
      ok: false,
      reason: 'missing_vapid',
      message: 'অ্যাডমিন সেটিংসে Firebase Web Push VAPID Key এখনো যুক্ত করা হয়নি।',
    };
  }

  const availability = await getPushAvailability(vapidKey);
  if (!availability.supported) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'এই ব্রাউজারে ব্যাকগ্রাউন্ড পুশ নোটিফিকেশন সমর্থিত নয়।',
    };
  }

  const permission =
    Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();

  if (permission !== 'granted') {
    setLocalPushEnabled(uid, false);
    return {
      ok: false,
      reason: 'denied',
      message: 'ব্রাউজার থেকে নোটিফিকেশন অনুমতি দেওয়া হয়নি। সেটিংস থেকে Allow করুন।',
    };
  }

  try {
    const messaging = await getMessagingInstance();
    if (!messaging) {
      return {
        ok: false,
        reason: 'unsupported',
        message: 'এই ডিভাইসে পুশ মেসেজিং চালু করা যাচ্ছে না।',
      };
    }

    const registration =
      (await navigator.serviceWorker.getRegistration('/')) ||
      (await navigator.serviceWorker.register('/sw.js', { scope: '/' }));
    await navigator.serviceWorker.ready;

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
    if (!token) {
      return {
        ok: false,
        reason: 'error',
        message: 'পুশ টোকেন পাওয়া যায়নি। আবার চেষ্টা করুন।',
      };
    }

    const tokenId = await computeTokenDocId(token);
    await setDoc(
      doc(db, 'users', uid, 'fcmTokens', tokenId),
      {
        token,
        platform: 'web',
        userAgent: String(navigator.userAgent || '').slice(0, 380),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    setLocalPushEnabled(uid, true);
    return {
      ok: true,
      message: 'পুশ নোটিফিকেশন চালু হয়েছে! এখন অ্যাপ বন্ধ থাকলেও নতুন আপডেট পাবেন।',
    };
  } catch {
    return {
      ok: false,
      reason: 'error',
      message: 'পুশ নোটিফিকেশন চালু করা যায়নি। Firestore rules ও VAPID Key যাচাই করুন।',
    };
  }
}

export async function disableBackgroundPush(
  uid: string,
  settingsVapidKey?: string | null
): Promise<{ ok: boolean; message: string }> {
  try {
    const messaging = await getMessagingInstance();
    const vapidKey = resolveVapidKey(settingsVapidKey);
    if (messaging && vapidKey && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration('/');
      if (registration && Notification.permission === 'granted') {
        const token = await getToken(messaging, {
          vapidKey,
          serviceWorkerRegistration: registration,
        }).catch(() => '');
        if (token) {
          const tokenId = await computeTokenDocId(token);
          await deleteDoc(doc(db, 'users', uid, 'fcmTokens', tokenId)).catch(() => {});
        }
      }
      await deleteToken(messaging).catch(() => {});
    }
    setLocalPushEnabled(uid, false);
    return { ok: true, message: 'এই ডিভাইসে পুশ নোটিফিকেশন বন্ধ করা হয়েছে।' };
  } catch {
    setLocalPushEnabled(uid, false);
    return { ok: true, message: 'এই ডিভাইসে পুশ নোটিফিকেশন বন্ধ করা হয়েছে।' };
  }
}

export function listenForegroundPush(
  onPayload: (payload: ForegroundPushPayload) => void
): () => void {
  let active = true;
  let unsubscribe: (() => void) | null = null;

  getMessagingInstance()
    .then((messaging) => {
      if (!active || !messaging) return;
      unsubscribe = onMessage(messaging, (msg) => {
        const title = msg.notification?.title || msg.data?.title || 'গল্পঘর';
        const body = msg.notification?.body || msg.data?.body || 'নতুন আপডেট এসেছে।';
        const url = msg.data?.url || msg.fcmOptions?.link || undefined;
        onPayload({ title, body, url });
      });
    })
    .catch(() => {});

  return () => {
    active = false;
    if (unsubscribe) unsubscribe();
  };
}
