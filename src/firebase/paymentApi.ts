import { auth } from './config';
import { isSafeHttpUrl } from '../utils/storyUtils';

export interface GatewayHealthResult {
  ok: boolean;
  configured: boolean;
  autoApproveReady: boolean;
}

export interface GatewayCreatePayload {
  type: 'subscription' | 'donation' | 'story_purchase';
  plan?: 'monthly' | 'yearly';
  amount?: number;
  provider: 'bkash' | 'nagad' | 'card' | 'bank';
  targetId?: string;
  txId?: string;
  couponCode?: string;
  cusName?: string;
  cusPhone?: string;
  returnBaseUrl?: string;
}

export interface GatewayCreateResult {
  ok: boolean;
  status?: number;
  txId?: string;
  amount?: number;
  originalAmount?: number;
  discountPercent?: number;
  couponPercent?: number;
  couponCode?: string;
  payment_url?: string;
  error?: string;
}

export interface GatewayVerifyResult {
  ok: boolean;
  status?: string;
  autoApproved?: boolean;
  alreadyVerified?: boolean;
  amount?: number;
  paymentMethod?: string;
  transactionId?: string;
  message?: string;
  error?: string;
}

function cleanWorkerBase(rawUrl: string | undefined): string | null {
  const trimmed = String(rawUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/health$/i, '');
  if (!trimmed || !isSafeHttpUrl(trimmed)) return null;
  return trimmed;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function checkGatewayWorkerHealth(workerUrl: string): Promise<GatewayHealthResult> {
  const base = cleanWorkerBase(workerUrl);
  if (!base) return { ok: false, configured: false, autoApproveReady: false };
  try {
    const res = await fetchWithTimeout(`${base}/health`, { method: 'GET' }, 5000);
    if (!res.ok) return { ok: false, configured: false, autoApproveReady: false };
    const data = (await res.json()) as Partial<GatewayHealthResult>;
    return {
      ok: Boolean(data.ok),
      configured: Boolean(data.configured),
      autoApproveReady: Boolean(data.autoApproveReady),
    };
  } catch {
    return { ok: false, configured: false, autoApproveReady: false };
  }
}

export async function createGatewayPayment(
  workerUrl: string | undefined,
  payload: GatewayCreatePayload
): Promise<GatewayCreateResult> {
  const base = cleanWorkerBase(workerUrl);
  if (!base) return { ok: false, error: 'Payment Worker URL সেট করা হয়নি।' };
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) return { ok: false, error: 'লগইন সেশন পাওয়া যায়নি।' };

  try {
    const res = await fetchWithTimeout(
      `${base}/create`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      },
      10000
    );
    const data = (await res.json().catch(() => ({}))) as GatewayCreateResult;
    if (!res.ok || !data.ok || !data.payment_url || !isSafeHttpUrl(data.payment_url)) {
      return { ok: false, status: res.status, error: data.error || 'পেমেন্ট লিংক তৈরি করা যায়নি।' };
    }
    return { ...data, status: res.status };
  } catch {
    return { ok: false, error: 'পেমেন্ট সার্ভারের সাথে সংযোগ পাওয়া যায়নি।' };
  }
}

export async function verifyGatewayPayment(
  workerUrl: string | undefined,
  transactionId: string,
  txId?: string
): Promise<GatewayVerifyResult> {
  const base = cleanWorkerBase(workerUrl);
  if (!base) return { ok: false, error: 'Payment Worker URL সেট করা হয়নি।' };
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) return { ok: false, error: 'লগইন সেশন পাওয়া যায়নি।' };

  try {
    const res = await fetchWithTimeout(
      `${base}/verify`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ transactionId, txId: txId || '' }),
      },
      10000
    );
    const data = (await res.json().catch(() => ({}))) as GatewayVerifyResult;
    return data;
  } catch {
    return { ok: false, error: 'অটো-ভেরিফাই সার্ভার অফলাইন আছে। ম্যানুয়ালি Approve করুন।' };
  }
}

export async function startFreeTrialViaWorker(
  workerUrl: string | undefined
): Promise<{ ok: boolean; expiry?: string; error?: string; status?: number }> {
  const base = cleanWorkerBase(workerUrl);
  if (!base) return { ok: false, error: 'Payment Worker URL সেট করা হয়নি।' };
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) return { ok: false, error: 'লগইন সেশন পাওয়া যায়নি।' };

  try {
    const res = await fetchWithTimeout(
      `${base}/start-trial`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({}),
      },
      10000
    );
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; expiry?: string; error?: string };
    return { ok: Boolean(res.ok && data.ok), expiry: data.expiry, error: data.error, status: res.status };
  } catch {
    return { ok: false, error: 'সার্ভারের সাথে সংযোগ পাওয়া যায়নি।' };
  }
}
