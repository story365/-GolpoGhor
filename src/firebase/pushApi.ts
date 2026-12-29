import { auth } from './config';
import { isSafeHttpUrl } from '../utils/storyUtils';

const DEFAULT_WORKER_URL = 'https://golpoghor-pay.md1anik22110.workers.dev';

export interface PushSendResult {
  ok: boolean;
  sent?: number;
  failed?: number;
  cleaned?: number;
  totalTokens?: number;
  error?: string;
}

export type PushSendPayload =
  | {
      mode: 'broadcast';
      title: string;
      body: string;
      url?: string;
      tag?: string;
    }
  | {
      mode: 'users';
      targetUserIds: string[];
      title: string;
      body: string;
      url?: string;
      tag?: string;
    }
  | {
      mode: 'user';
      targetUserId: string;
      type?: 'comment' | 'follow' | 'message' | 'moderation' | 'test';
      title: string;
      body: string;
      url?: string;
      tag?: string;
    };

export function resolvePushWorkerBase(rawUrl?: string | null): string | null {
  const fromSettings = String(rawUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/health$/i, '');
  if (fromSettings && isSafeHttpUrl(fromSettings)) return fromSettings;

  const fromEnv = String(import.meta.env.VITE_PAYMENT_WORKER_URL || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/health$/i, '');
  if (fromEnv && isSafeHttpUrl(fromEnv)) return fromEnv;

  return DEFAULT_WORKER_URL;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 12000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function sendPushViaWorker(
  workerUrl: string | undefined | null,
  payload: PushSendPayload
): Promise<PushSendResult> {
  const base = resolvePushWorkerBase(workerUrl);
  if (!base) return { ok: false, error: 'Worker URL পাওয়া যায়নি।' };

  const currentUser = auth.currentUser;
  if (!currentUser) return { ok: false, error: 'লগইন করা প্রয়োজন।' };

  try {
    const idToken = await currentUser.getIdToken();
    const res = await fetchWithTimeout(`${base}/push/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<PushSendResult>;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || `পুশ পাঠানো যায়নি (${res.status})।`,
      };
    }
    return {
      ok: true,
      sent: Number(data.sent) || 0,
      failed: Number(data.failed) || 0,
      cleaned: Number(data.cleaned) || 0,
      totalTokens: Number(data.totalTokens) || 0,
    };
  } catch {
    return {
      ok: false,
      error: 'Cloudflare Worker-এ সংযোগ করা যায়নি। নতুন worker.js Deploy করা হয়েছে কিনা দেখুন।',
    };
  }
}

export async function checkPushWorkerReady(workerUrl?: string | null): Promise<boolean> {
  const base = resolvePushWorkerBase(workerUrl);
  if (!base) return false;
  try {
    const res = await fetchWithTimeout(`${base}/health`, { method: 'GET' }, 5000);
    if (!res.ok) return false;
    const data = (await res.json().catch(() => ({}))) as { pushReady?: boolean };
    return Boolean(data.pushReady);
  } catch {
    return false;
  }
}
