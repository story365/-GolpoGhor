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

  const formatPushError = (stage: 'sw' | 'token' | 'firestore', err: unknown): string => {
    const e = err as { code?: string; name?: string; message?: string } | null;
    const rawCode = String(e?.code || e?.name || '').trim();
    const msg = String(e?.message || '').toLowerCase();
    const codeLabel = rawCode ? ` [${rawCode.slice(0, 60)}]` : '';

    if (stage === 'firestore') {
      if (rawCode === 'permission-denied') {
        return `Firestore rules-এ fcmTokens সেভ করার অনুমতি নেই। Firebase Console-এ নতুন firestore.rules Publish করুন।${codeLabel}`;
      }
      return `পুশ টোকেন ডাটাবেজে সেভ করা যায়নি।${codeLabel}`;
    }

    if (stage === 'sw') {
      return `Service Worker চালু করা যায়নি। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।${codeLabel}`;
    }

    if (
      rawCode === 'AbortError' ||
      msg.includes('push service error') ||
      msg.includes('registration failed')
    ) {
      return `এই ব্রাউজার বা নেটওয়ার্ক থেকে Google Push Service ব্লক করা আছে (AdBlock/VPN/বিকল্প ব্রাউজার)। Chrome ব্যবহার করুন অথবা Brave হলে "Use Google services for push messaging" চালু করুন।${codeLabel}`;
    }
    if (rawCode === 'messaging/token-subscribe-failed' || msg.includes('applicationserverkey') || msg.includes('vapid')) {
      return `VAPID Key বা FCM রেজিস্ট্রেশনে সমস্যা হয়েছে। Admin Settings-এর VAPID Key Firebase Cloud Messaging থেকে যাচাই করুন।${codeLabel}`;
    }
    if (rawCode === 'messaging/failed-service-worker-registration') {
      return `Service Worker রেজিস্ট্রেশন ব্যর্থ হয়েছে। পেজটি একবার রিফ্রেশ করে আবার চেষ্টা করুন।${codeLabel}`;
    }
    if (msg.includes('api key') || rawCode.includes('installations')) {
      return `Firebase Cloud Messaging API বা Web API Key রেস্ট্রিকশনে সমস্যা হচ্ছে।${codeLabel}`;
    }
    return `পুশ নোটিফিকেশন চালু করা যায়নি।${codeLabel}`;
  };

  let swReg: ServiceWorkerRegistration;
  try {
    const existingReg = await navigator.serviceWorker.getRegistration('/');
    if (!existingReg) {
      await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    }
    swReg = await navigator.serviceWorker.ready;
  } catch (err) {
    return {
      ok: false,
      reason: 'error',
      message: formatPushError('sw', err),
    };
  }

  let token = '';
  try {
    const messaging = await getMessagingInstance();
    if (!messaging) {
      return {
        ok: false,
        reason: 'unsupported',
        message: 'এই ডিভাইসে পুশ মেসেজিং চালু করা যাচ্ছে না।',
      };
    }

    try {
      token = await getToken(messaging, {
        vapidKey,
        serviceWorkerRegistration: swReg,
      });
    } catch (firstErr) {
      const fe = firstErr as { name?: string; code?: string; message?: string } | null;
      const feText = `${fe?.name || ''} ${fe?.code || ''} ${fe?.message || ''}`.toLowerCase();
      const shouldResetSub =
        feText.includes('invalidstateerror') ||
        feText.includes('applicationserverkey') ||
        feText.includes('subscription') ||
        feText.includes('token-subscribe-failed');
      if (!shouldResetSub) throw firstErr;
      const oldSub = await swReg.pushManager?.getSubscription().catch(() => null);
      if (oldSub) {
        await oldSub.unsubscribe().catch(() => {});
      }
      token = await getToken(messaging, {
        vapidKey,
        serviceWorkerRegistration: swReg,
      });
    }

    if (!token) {
      return {
        ok: false,
        reason: 'error',
        message: 'পুশ টোকেন পাওয়া যায়নি। আবার চেষ্টা করুন।',
      };
    }
  } catch (err) {
    return {
      ok: false,
      reason: 'error',
      message: formatPushError('token', err),
    };
  }

  try {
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
  } catch (err) {
    return {
      ok: false,
      reason: 'error',
      message: formatPushError('firestore', err),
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
