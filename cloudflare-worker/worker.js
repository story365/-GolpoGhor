/**
 * GolpoGhor (গল্পঘর) — SecurePay BD Payment Proxy & Auto-Approve Worker
 * ----------------------------------------------------------------------
 * Zero external dependencies. Paste this entire file into a free
 * Cloudflare Worker ("Edit code") and click "Deploy".
 *
 * Required Secret in Cloudflare Worker (Settings -> Variables and Secrets):
 *   - SECUREPAY_API_KEY : Your newly regenerated SecurePay BD API Key
 *
 * Recommended Secret for FULL Automatic Approval in Firestore:
 *   - FIREBASE_SERVICE_ACCOUNT : Full JSON of your Firebase Service Account
 *     (Firebase Console -> Project Settings -> Service accounts -> Generate new private key)
 *
 * Optional Variables / Secrets:
 *   - FIREBASE_PROJECT_ID : Defaults to "golpoghor-95109"
 *   - ALLOWED_ORIGINS     : Comma-separated site URLs allowed to call this Worker
 *                           (e.g. "https://story365.github.io,https://golpoghor.com,http://localhost:3000")
 *   - WEBHOOK_SECRET      : Optional random string appended to webhook URL for extra verification
 */

const SECUREPAY_CREATE_URL = 'https://pay.securepaybd.xyz/api/create';
const SECUREPAY_VERIFY_URL = 'https://pay.securepaybd.xyz/api/verify';
const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DEFAULT_PROJECT_ID = 'golpoghor-95109';
const DEFAULT_ORIGINS = [
  'https://golpoghor.2bd.net',
  'https://story365.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];
const ALLOWED_PROVIDERS = new Set(['bkash', 'nagad', 'card', 'bank']);
const ALLOWED_CHECKOUT_HOSTS = new Set(['pay.securepaybd.xyz', 'securepaybd.xyz']);
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const DEFAULT_SITE_ORIGIN = 'https://golpoghor.2bd.net';
const DEFAULT_OG_IMAGE_URL = `${DEFAULT_SITE_ORIGIN}/og-image.jpg`;
const SOCIAL_BOT_RE =
  /facebookexternalhit|facebot|meta-externalagent|whatsapp|twitterbot|telegrambot|linkedinbot|discordbot|slackbot|googlebot|bingbot|pinterest|applebot|snapchat|vkshare|embedly|iframely|skypeuripreview|viber|line-poker/i;

let jwksCache = { keys: null, exp: 0 };
let saTokenCache = { token: null, exp: 0, clientEmail: '' };

function parseAllowedOrigins(env) {
  const raw = String(env.ALLOWED_ORIGINS || '').trim();
  if (!raw) return DEFAULT_ORIGINS;
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function corsHeadersFor(request, env) {
  const origin = (request.headers.get('Origin') || '').replace(/\/+$/, '');
  const allowed = parseAllowedOrigins(env);
  const matched = origin && allowed.includes(origin) ? origin : '';
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (matched) {
    headers['Access-Control-Allow-Origin'] = matched;
  }
  return { headers, originAllowed: !origin || Boolean(matched) };
}

function jsonResponse(body, status, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

function base64UrlToUint8Array(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function strToBase64Url(str) {
  return bytesToBase64Url(new TextEncoder().encode(str));
}

function constantTimeEqual(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a || ''));
  const bb = enc.encode(String(b || ''));
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function pemToArrayBuffer(pem) {
  const clean = pem
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(clean);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

async function getGoogleJwks() {
  const now = Math.floor(Date.now() / 1000);
  if (jwksCache.keys && jwksCache.exp > now) return jwksCache.keys;
  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) throw new Error('Could not fetch Google signing keys');
  const data = await res.json();
  jwksCache = { keys: data.keys || [], exp: now + 3600 };
  return jwksCache.keys;
}

async function verifyFirebaseIdToken(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const projectId = String(env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  const header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[1])));
  if (header.alg !== 'RS256' || !header.kid) return null;

  const now = Math.floor(Date.now() / 1000);
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (payload.aud !== projectId) return null;
  if (typeof payload.sub !== 'string' || !SAFE_ID_RE.test(payload.sub)) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= now) return null;
  if (typeof payload.iat !== 'number' || payload.iat > now + 60) return null;

  const keys = await getGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return null;

  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const sigOk = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlToUint8Array(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
  if (!sigOk) return null;

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    name: typeof payload.name === 'string' ? payload.name : '',
  };
}

function parseServiceAccount(env) {
  const raw = String(env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.client_email && parsed.private_key) return parsed;
    return null;
  } catch {
    return null;
  }
}

async function getServiceAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  if (saTokenCache.token && saTokenCache.clientEmail === sa.client_email && saTokenCache.exp > now + 60) {
    return saTokenCache.token;
  }
  const header = strToBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = strToBase64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
      aud: GOOGLE_TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })
  );
  const unsigned = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const jwt = `${unsigned}.${bytesToBase64Url(new Uint8Array(signature))}`;

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!tokenRes.ok) throw new Error('Failed to obtain Firestore service token');
  const tokenJson = await tokenRes.json();
  saTokenCache = {
    token: tokenJson.access_token,
    exp: now + Number(tokenJson.expires_in || 3600),
    clientEmail: sa.client_email,
  };
  return saTokenCache.token;
}

function firestoreBaseUrl(env, sa) {
  const projectId = String(env.FIREBASE_PROJECT_ID || (sa && sa.project_id) || DEFAULT_PROJECT_ID).trim();
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
}

function fromFirestoreValue(val) {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('mapValue' in val) return fromFirestoreFields(val.mapValue.fields || {});
  if ('arrayValue' in val) return (val.arrayValue.values || []).map(fromFirestoreValue);
  return null;
}

function fromFirestoreFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = fromFirestoreValue(v);
  return out;
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  return { stringValue: String(val) };
}

function toFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) fields[k] = toFirestoreValue(v);
  return fields;
}

async function fsGetDoc(env, sa, accessToken, docPath) {
  const res = await fetch(`${firestoreBaseUrl(env, sa)}/${docPath}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore read failed (${res.status})`);
  const data = await res.json();
  return fromFirestoreFields(data.fields || {});
}

async function fsPatchDoc(env, sa, accessToken, docPath, patch) {
  const keys = Object.keys(patch);
  const qs = keys.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const res = await fetch(`${firestoreBaseUrl(env, sa)}/${docPath}?${qs}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: toFirestoreFields(patch) }),
  });
  if (!res.ok) throw new Error(`Firestore patch failed (${res.status})`);
  return res.json();
}

async function fsCreateDoc(env, sa, accessToken, collectionPath, data, docId) {
  const url = docId
    ? `${firestoreBaseUrl(env, sa)}/${collectionPath}?documentId=${encodeURIComponent(docId)}`
    : `${firestoreBaseUrl(env, sa)}/${collectionPath}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: toFirestoreFields(data) }),
  });
  return res;
}

async function fsPatchWithTimestamp(env, sa, accessToken, docPath, patch, timestampFields) {
  await fsPatchDoc(env, sa, accessToken, docPath, patch);
  if (!timestampFields || timestampFields.length === 0) return;
  const projectId = String(env.FIREBASE_PROJECT_ID || (sa && sa.project_id) || DEFAULT_PROJECT_ID).trim();
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          transform: {
            document: `projects/${projectId}/databases/(default)/documents/${docPath}`,
            fieldTransforms: timestampFields.map((f) => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' })),
          },
        },
      ],
    }),
  });
  if (!res.ok) {
    // Non-fatal fallback; ISO updatedAt already applied above.
  }
}

async function syncPublicProfileBadges(env, sa, accessToken, uid, fallbackName, patch) {
  if (!uid || !SAFE_ID_RE.test(uid)) return;
  const nowIso = new Date().toISOString();
  try {
    const existing = await fsGetDoc(env, sa, accessToken, `publicProfiles/${uid}`);
    if (existing) {
      await fsPatchWithTimestamp(
        env,
        sa,
        accessToken,
        `publicProfiles/${uid}`,
        { ...patch, updatedAt: nowIso },
        ['updatedAt']
      );
    } else {
      await fsCreateDoc(
        env,
        sa,
        accessToken,
        'publicProfiles',
        {
          uid,
          displayName: String(fallbackName || 'Reader').slice(0, 80),
          ...patch,
          updatedAt: nowIso,
        },
        uid
      );
    }
  } catch {
    // Non-fatal: client also mirrors public badge state on login
  }
}

function validateReturnBaseUrl(rawUrl, env) {
  const fallback = parseAllowedOrigins(env)[0] || 'https://story365.github.io';
  if (!rawUrl) return fallback;
  try {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback;
    const allowed = parseAllowedOrigins(env);
    if (!allowed.includes(parsed.origin)) return fallback;
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '') || parsed.origin;
  } catch {
    return fallback;
  }
}

function isAllowedCheckoutUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl));
    return parsed.protocol === 'https:' && ALLOWED_CHECKOUT_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function callSecurePayVerify(env, transactionId) {
  const res = await fetch(SECUREPAY_VERIFY_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'API-KEY': env.SECUREPAY_API_KEY,
    },
    body: JSON.stringify({ transaction_id: transactionId }),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

function normalizeCouponCodeWorker(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

function normalizeDocKeyPartWorker(raw) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

function isPromoActiveWorker(docData, nowMs = Date.now()) {
  if (!docData || docData.active !== true) return false;
  const pct = Math.round(Number(docData.discountPercent || 0));
  if (!Number.isFinite(pct) || pct < 1 || pct > 90) return false;
  const expRaw = String(docData.expiresAt || '').trim();
  if (expRaw) {
    const expMs = Date.parse(expRaw);
    if (Number.isFinite(expMs) && expMs <= nowMs) return false;
  }
  return true;
}

async function resolveAuthoritativePromoPricing({ env, sa, accessToken, basePrice, type, plan, storyId, seriesKey, writerId, rawCouponCode }) {
  const nowMs = Date.now();
  const base = Math.max(0, Math.round(Number(basePrice) || 0));
  let bestDiscount = null;

  try {
    const activeDiscounts = await fsRunQuery(env, sa, accessToken, {
      from: [{ collectionId: 'discounts' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'active' },
          op: 'EQUAL',
          value: { booleanValue: true },
        },
      },
      limit: 50,
    });
    for (const row of activeDiscounts) {
      const d = row.data || {};
      if (!isPromoActiveWorker(d, nowMs)) continue;
      if (type === 'subscription') {
        if (d.scope !== 'subscription') continue;
        const target = d.planTarget || 'all';
        if (target !== 'all' && target !== plan) continue;
      } else if (type === 'story_purchase') {
        if (d.scope !== 'series') continue;
        const matchesSeries = Boolean(seriesKey && d.seriesKey && d.seriesKey === seriesKey);
        const matchesStory = Boolean(storyId && d.storyId && d.storyId === storyId);
        if (!matchesSeries && !matchesStory) continue;
      } else {
        continue;
      }
      if (!bestDiscount || Number(d.discountPercent) > Number(bestDiscount.discountPercent)) {
        bestDiscount = { id: row.id, ...d };
      }
    }
  } catch {
    // Non-fatal: continue with basePrice if discounts query fails
  }

  let matchedCoupon = null;
  const code = normalizeCouponCodeWorker(rawCouponCode);
  if (code) {
    if (code.length < 3) {
      return { ok: false, error: 'অবৈধ কুপন কোড।' };
    }
    const candidates =
      type === 'subscription'
        ? [`sub_${code}`]
        : [
            ...(seriesKey ? [`ser_${normalizeDocKeyPartWorker(seriesKey)}_${code}`] : []),
            ...(storyId ? [`ser_${normalizeDocKeyPartWorker(storyId)}_${code}`] : []),
          ];
    for (const docId of [...new Set(candidates)]) {
      const c = await fsGetDoc(env, sa, accessToken, `coupons/${docId}`).catch(() => null);
      if (c) {
        matchedCoupon = { id: docId, ...c };
        break;
      }
    }
    if (!matchedCoupon) {
      return { ok: false, error: `"${code}" কুপন কোডটি পাওয়া যায়নি।` };
    }
    if (!isPromoActiveWorker(matchedCoupon, nowMs)) {
      return { ok: false, error: 'এই কুপন কোডটি নিষ্ক্রিয় অথবা মেয়াদ শেষ হয়ে গেছে।' };
    }
    const maxUses = Number(matchedCoupon.maxUses || 0);
    const usedCount = Math.max(0, Number(matchedCoupon.usedCount || 0));
    if (maxUses > 0 && usedCount >= maxUses) {
      return { ok: false, error: 'এই কুপন কোডটির ব্যবহারের সীমা শেষ হয়ে গেছে।' };
    }
    if (type === 'subscription') {
      const target = matchedCoupon.planTarget || 'all';
      if (matchedCoupon.scope !== 'subscription' || (target !== 'all' && target !== plan)) {
        return { ok: false, error: 'এই কুপন কোডটি নির্বাচিত প্ল্যানের জন্য প্রযোজ্য নয়।' };
      }
    } else if (type === 'story_purchase') {
      const matchesSeries = Boolean(seriesKey && matchedCoupon.seriesKey && matchedCoupon.seriesKey === seriesKey);
      const matchesStory = Boolean(storyId && matchedCoupon.storyId && matchedCoupon.storyId === storyId);
      const matchesOwner = !writerId || !matchedCoupon.ownerId || matchedCoupon.ownerId === writerId;
      if (matchedCoupon.scope !== 'series' || (!matchesSeries && !matchesStory) || !matchesOwner) {
        return { ok: false, error: 'এই কুপন কোডটি এই সিরিজ/গল্পের জন্য প্রযোজ্য নয়।' };
      }
    }
  }

  const discountPercent = bestDiscount ? Math.max(0, Math.min(90, Math.round(Number(bestDiscount.discountPercent)))) : 0;
  const afterDiscount = base > 0 ? Math.max(10, Math.round(base * (1 - discountPercent / 100))) : 0;
  const couponPercent = matchedCoupon ? Math.max(0, Math.min(90, Math.round(Number(matchedCoupon.discountPercent)))) : 0;
  const finalAmount = afterDiscount > 0 ? Math.max(10, Math.round(afterDiscount * (1 - couponPercent / 100))) : 0;

  return {
    ok: true,
    originalAmount: base,
    discountPercent,
    discountId: bestDiscount ? bestDiscount.id : '',
    couponCode: matchedCoupon ? code : '',
    couponPercent,
    couponId: matchedCoupon ? matchedCoupon.id : '',
    finalAmount,
  };
}

async function finalizeApprovedTransaction({ env, sa, accessToken, txId, txDoc, securePayData }) {
  const trxId = String(securePayData.transaction_id || '').trim();
  const safeTrxId = trxId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const paidAmount = Number(securePayData.amount);
  const expectedAmount = Number(txDoc.amount);

  if (!safeTrxId || !Number.isFinite(paidAmount) || paidAmount + 0.01 < expectedAmount) {
    return { approved: false, reason: 'পরিশোধিত টাকার পরিমাণ মিলছে না।' };
  }

  if (txDoc.status === 'verified') {
    return { approved: true, alreadyVerified: true, paidAmount };
  }

  // Replay protection: ensure each SecurePay BD transaction_id can only approve ONE order
  const lockRes = await fsCreateDoc(
    env,
    sa,
    accessToken,
    'verifiedTransactions',
    {
      txId,
      userId: txDoc.userId,
      amount: paidAmount,
      paymentMethod: String(securePayData.payment_method || ''),
      verifiedAt: new Date().toISOString(),
    },
    safeTrxId
  );
  if (lockRes.status === 409) {
    const existingLock = await fsGetDoc(env, sa, accessToken, `verifiedTransactions/${safeTrxId}`);
    if (existingLock && existingLock.txId === txId) {
      return { approved: true, alreadyVerified: true, paidAmount };
    }
    return { approved: false, reason: 'এই Transaction ID ইতিমধ্যে অন্য পেমেন্টে ব্যবহৃত হয়েছে।' };
  }
  if (!lockRes.ok) {
    throw new Error(`Could not lock verified transaction (${lockRes.status})`);
  }

  const nowIso = new Date().toISOString();
  const paymentMethod = String(securePayData.payment_method || txDoc.provider || 'bkash').toLowerCase();
  const normalizedProvider = ALLOWED_PROVIDERS.has(paymentMethod) ? paymentMethod : txDoc.provider || 'bkash';

  await fsPatchWithTimestamp(
    env,
    sa,
    accessToken,
    `transactions/${txId}`,
    {
      status: 'verified',
      referenceId: trxId,
      provider: normalizedProvider,
      verifiedBy: 'securepaybd_auto',
      reviewedAt: nowIso,
    },
    ['reviewedAt']
  );

  if (txDoc.couponId && SAFE_ID_RE.test(String(txDoc.couponId))) {
    try {
      const couponDoc = await fsGetDoc(env, sa, accessToken, `coupons/${txDoc.couponId}`);
      if (couponDoc) {
        const nextUsed = Math.max(0, Number(couponDoc.usedCount || 0)) + 1;
        await fsPatchDoc(env, sa, accessToken, `coupons/${txDoc.couponId}`, { usedCount: nextUsed });
      }
    } catch {
      // Non-fatal best-effort usage counter
    }
  }

  if (txDoc.type === 'subscription' && txDoc.userId && SAFE_ID_RE.test(txDoc.userId)) {
    const days = txDoc.targetId === 'yearly' ? 365 : 30;
    const expiry = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    await fsPatchWithTimestamp(
      env,
      sa,
      accessToken,
      `users/${txDoc.userId}`,
      {
        membershipTier: 'premium',
        membershipExpiry: expiry,
        updatedAt: nowIso,
      },
      ['updatedAt']
    );
    await syncPublicProfileBadges(env, sa, accessToken, txDoc.userId, txDoc.userName || 'Reader', {
      membershipTier: 'premium',
      membershipExpiry: expiry,
    });
    await fsCreateDoc(env, sa, accessToken, 'notifications', {
      userId: txDoc.userId,
      type: 'subscription',
      title: 'প্রিমিয়াম সদস্যপদ সক্রিয় হয়েছে!',
      body: `আপনার ${txDoc.targetId === 'yearly' ? 'বার্ষিক' : 'মাসিক'} পেমেন্ট (৳${paidAmount}) স্বয়ংক্রিয়ভাবে যাচাই সম্পন্ন হয়েছে।`,
      linkView: 'membership',
      read: false,
      createdAt: nowIso,
    });
  } else if ((txDoc.type === 'donation' || txDoc.type === 'story_purchase') && (txDoc.writerId || txDoc.targetId)) {
    const recipientWriterId = txDoc.writerId || (txDoc.type === 'donation' ? txDoc.targetId : '');
    if (recipientWriterId && SAFE_ID_RE.test(recipientWriterId)) {
      await fsCreateDoc(env, sa, accessToken, 'notifications', {
        userId: recipientWriterId,
        type: 'payment',
        title: txDoc.type === 'donation' ? 'একজন পাঠক আপনাকে সহায়তা পাঠিয়েছেন!' : 'আপনার গল্প / সিরিজ বিক্রি হয়েছে!',
        body: `${txDoc.userName || 'একজন পাঠক'} আপনাকে ৳${paidAmount} পাঠিয়েছেন (TrxID: ${trxId})।`,
        linkView: 'studio',
        read: false,
        createdAt: nowIso,
      });
    }
    if (txDoc.userId && SAFE_ID_RE.test(txDoc.userId)) {
      const linkView = txDoc.type === 'story_purchase' ? (txDoc.seriesKey ? 'series' : 'reader') : 'home';
      const linkId = txDoc.type === 'story_purchase' ? String(txDoc.seriesKey || txDoc.targetId || '') : '';
      await fsCreateDoc(env, sa, accessToken, 'notifications', {
        userId: txDoc.userId,
        type: 'payment',
        title: txDoc.type === 'story_purchase' ? 'পেইড সিরিজ/গল্প আনলক হয়েছে!' : 'আপনার সহায়তা সম্পন্ন হয়েছে!',
        body:
          txDoc.type === 'story_purchase'
            ? `আপনার পেমেন্ট (৳${paidAmount}) স্বয়ংক্রিয়ভাবে যাচাই হয়েছে। এখন আপনি সম্পূর্ণ লেখা/সিরিজ পড়তে পারবেন।`
            : `আপনার ৳${paidAmount} সহায়তা সফলভাবে লেখকের ড্যাশবোর্ডে যুক্ত হয়েছে।`,
        linkView,
        ...(linkId ? { linkId } : {}),
        read: false,
        createdAt: nowIso,
      });
    }
  }

  return { approved: true, alreadyVerified: false, paidAmount, paymentMethod: normalizedProvider };
}

async function handleCreate(request, env, corsHeaders, workerOrigin) {
  if (!env.SECUREPAY_API_KEY) {
    return jsonResponse({ ok: false, error: 'SECUREPAY_API_KEY কনফিগার করা হয়নি।' }, 503, corsHeaders);
  }

  const authUser = await verifyFirebaseIdToken(request, env);
  if (!authUser) {
    return jsonResponse({ ok: false, error: 'অনুগ্রহ করে প্রথমে লগইন করুন।' }, 401, corsHeaders);
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return jsonResponse({ ok: false, error: 'অবৈধ অনুরোধ।' }, 400, corsHeaders);
  }

  const type = ['subscription', 'donation', 'story_purchase'].includes(body.type)
    ? body.type
    : 'subscription';
  const plan = body.plan === 'yearly' ? 'yearly' : 'monthly';
  const provider = ALLOWED_PROVIDERS.has(body.provider) ? body.provider : 'bkash';
  const targetId =
    typeof body.targetId === 'string' && SAFE_ID_RE.test(body.targetId) ? body.targetId : type === 'subscription' ? plan : '';
  const txIdInput =
    typeof body.txId === 'string' && SAFE_ID_RE.test(body.txId) ? body.txId : '';

  const sa = parseServiceAccount(env);
  let accessToken = null;
  if (sa) accessToken = await getServiceAccessToken(sa);

  // Authoritative server-side amount lookup (never trust client-supplied prices for plans/stories)
  let amount = 0;
  let writerId = type === 'donation' ? targetId : '';
  let seriesKey = '';
  if (type === 'subscription') {
    if (sa && accessToken) {
      const appSettings = await fsGetDoc(env, sa, accessToken, 'settings/app');
      amount =
        plan === 'yearly'
          ? Number(appSettings?.premiumYearlyPrice || 1490)
          : Number(appSettings?.premiumMonthlyPrice || 149);
    } else {
      amount = plan === 'yearly' ? 1490 : 149;
    }
  } else if (type === 'story_purchase') {
    if (!sa || !accessToken || !targetId) {
      return jsonResponse({ ok: false, error: 'গল্পের মূল্য যাচাইয়ের জন্য সার্ভিস অ্যাকাউন্ট প্রয়োজন।' }, 400, corsHeaders);
    }
    const storyDoc = await fsGetDoc(env, sa, accessToken, `stories/${targetId}`);
    if (!storyDoc || !storyDoc.isPremium || !(Number(storyDoc.price) > 0)) {
      return jsonResponse({ ok: false, error: 'এই গল্পের জন্য কোনো পেইড প্রাইস পাওয়া যায়নি।' }, 400, corsHeaders);
    }
    amount = Number(storyDoc.price);
    if (typeof storyDoc.authorId === 'string' && SAFE_ID_RE.test(storyDoc.authorId)) {
      writerId = storyDoc.authorId;
    }
    if (typeof storyDoc.seriesKey === 'string' && storyDoc.seriesKey.trim()) {
      seriesKey = storyDoc.seriesKey.trim().slice(0, 128);
    }
  } else {
    const rawAmt = Number(body.amount);
    if (!Number.isFinite(rawAmt) || rawAmt < 20 || rawAmt > 100000) {
      return jsonResponse({ ok: false, error: 'ডোনেশনের পরিমাণ ২০ থেকে ১,০০,০০০ টাকার মধ্যে হতে হবে।' }, 400, corsHeaders);
    }
    amount = Math.round(rawAmt);
  }

  let promoInfo = {
    originalAmount: amount,
    discountPercent: 0,
    discountId: '',
    couponCode: '',
    couponPercent: 0,
    couponId: '',
    finalAmount: amount,
  };
  if (sa && accessToken && (type === 'subscription' || type === 'story_purchase')) {
    const priced = await resolveAuthoritativePromoPricing({
      env,
      sa,
      accessToken,
      basePrice: amount,
      type,
      plan,
      storyId: targetId,
      seriesKey,
      writerId,
      rawCouponCode: body.couponCode,
    });
    if (!priced.ok) {
      return jsonResponse({ ok: false, error: priced.error }, 400, corsHeaders);
    }
    promoInfo = priced;
    amount = priced.finalAmount;
  }

  let txId = txIdInput;
  if (sa && accessToken) {
    const promoPatch = {
      originalAmount: promoInfo.originalAmount,
      ...(promoInfo.discountPercent > 0 ? { discountPercent: promoInfo.discountPercent } : {}),
      ...(promoInfo.discountId ? { discountId: promoInfo.discountId } : {}),
      ...(promoInfo.couponCode ? { couponCode: promoInfo.couponCode } : {}),
      ...(promoInfo.couponPercent > 0 ? { couponPercent: promoInfo.couponPercent } : {}),
      ...(promoInfo.couponId ? { couponId: promoInfo.couponId } : {}),
    };
    if (txId) {
      const existing = await fsGetDoc(env, sa, accessToken, `transactions/${txId}`);
      if (!existing || existing.userId !== authUser.uid || existing.status !== 'pending_gateway') {
        return jsonResponse({ ok: false, error: 'লেনদেন রেকর্ডটি পাওয়া যায়নি।' }, 403, corsHeaders);
      }
      const patch = { ...promoPatch };
      if (Number(existing.amount) !== amount) patch.amount = amount;
      if (writerId && existing.writerId !== writerId) patch.writerId = writerId;
      if (seriesKey && existing.seriesKey !== seriesKey) patch.seriesKey = seriesKey;
      if (Object.keys(patch).length > 0) {
        await fsPatchDoc(env, sa, accessToken, `transactions/${txId}`, patch);
      }
    } else {
      txId = `sp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      await fsCreateDoc(
        env,
        sa,
        accessToken,
        'transactions',
        {
          userId: authUser.uid,
          userName: String(body.cusName || authUser.name || 'Reader').slice(0, 80),
          type,
          provider,
          amount,
          ...promoPatch,
          currency: 'BDT',
          status: 'pending_gateway',
          targetId,
          ...(writerId ? { writerId } : {}),
          ...(seriesKey ? { seriesKey } : {}),
          createdAt: new Date().toISOString(),
        },
        txId
      );
    }
  } else if (!txId) {
    txId = `sp_${Date.now()}`;
  }

  const returnBase = validateReturnBaseUrl(body.returnBaseUrl, env);
  const returnView = type === 'subscription' ? 'membership' : 'home';
  const successUrl = `${returnBase}/?view=${returnView}&payStatus=success&txId=${encodeURIComponent(txId)}`;
  const cancelUrl = `${returnBase}/?view=${returnView}&payStatus=cancel&txId=${encodeURIComponent(txId)}`;
  const webhookParams = new URLSearchParams({ txId });
  if (env.WEBHOOK_SECRET) webhookParams.set('wh', String(env.WEBHOOK_SECRET));
  const webhookUrl = `${workerOrigin}/webhook?${webhookParams.toString()}`;

  const cusPhone = String(body.cusPhone || '01700000000').replace(/[^0-9+]/g, '').slice(0, 20) || '01700000000';
  const payload = {
    amount: String(amount),
    currency: 'BDT',
    success_url: successUrl,
    cancel_url: cancelUrl,
    cus_name: String(body.cusName || authUser.name || 'GolpoGhor Reader').slice(0, 80),
    cus_email: String(authUser.email || 'reader@golpoghor.app').slice(0, 120),
    cus_phone: cusPhone,
    metadata: { txId, uid: authUser.uid, type, targetId },
    webhook_url: webhookUrl,
  };

  const spRes = await fetch(SECUREPAY_CREATE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'API-KEY': env.SECUREPAY_API_KEY,
    },
    body: JSON.stringify(payload),
  });
  const spData = await spRes.json().catch(() => ({}));
  if (!spRes.ok || Number(spData.status) !== 1 || !isAllowedCheckoutUrl(spData.payment_url)) {
    return jsonResponse(
      { ok: false, error: spData.message || 'SecurePay BD পেমেন্ট লিংক তৈরি করা যায়নি।' },
      502,
      corsHeaders
    );
  }

  return jsonResponse(
    {
      ok: true,
      txId,
      amount,
      originalAmount: promoInfo.originalAmount,
      discountPercent: promoInfo.discountPercent,
      couponPercent: promoInfo.couponPercent,
      couponCode: promoInfo.couponCode,
      payment_url: spData.payment_url,
    },
    200,
    corsHeaders
  );
}

async function handleVerify(request, env, corsHeaders) {
  if (!env.SECUREPAY_API_KEY) {
    return jsonResponse({ ok: false, error: 'SECUREPAY_API_KEY কনফিগার করা হয়নি।' }, 503, corsHeaders);
  }

  const authUser = await verifyFirebaseIdToken(request, env);
  if (!authUser) {
    return jsonResponse({ ok: false, error: 'অনুগ্রহ করে প্রথমে লগইন করুন।' }, 401, corsHeaders);
  }

  const body = await request.json().catch(() => null);
  const transactionId = String(body?.transactionId || body?.transaction_id || '').trim().slice(0, 120);
  const txId = typeof body?.txId === 'string' && SAFE_ID_RE.test(body.txId) ? body.txId : '';
  if (!transactionId) {
    return jsonResponse({ ok: false, error: 'Transaction ID (TrxID) দিন।' }, 400, corsHeaders);
  }

  const { data: spData } = await callSecurePayVerify(env, transactionId);
  const status = String(spData?.status || '').toUpperCase();
  if (status !== 'COMPLETED') {
    return jsonResponse(
      {
        ok: false,
        status: status || 'PENDING',
        message: 'পেমেন্টটি এখনো SecurePay BD-তে সম্পন্ন হয়নি বা TrxID মিলছে না।',
      },
      200,
      corsHeaders
    );
  }

  const sa = parseServiceAccount(env);
  if (sa && txId) {
    const accessToken = await getServiceAccessToken(sa);
    const txDoc = await fsGetDoc(env, sa, accessToken, `transactions/${txId}`);
    if (!txDoc) {
      return jsonResponse({ ok: false, error: 'লেনদেন রেকর্ড পাওয়া যায়নি।' }, 404, corsHeaders);
    }

    // Verify caller owns the transaction OR is an admin/super_admin
    let allowed = txDoc.userId === authUser.uid;
    if (!allowed) {
      const callerProfile = await fsGetDoc(env, sa, accessToken, `users/${authUser.uid}`);
      allowed = callerProfile && (callerProfile.role === 'admin' || callerProfile.role === 'super_admin');
    }
    if (!allowed) {
      return jsonResponse({ ok: false, error: 'এই পেমেন্ট যাচাইয়ের অনুমতি আপনার নেই।' }, 403, corsHeaders);
    }

    const result = await finalizeApprovedTransaction({ env, sa, accessToken, txId, txDoc, securePayData: spData });
    if (!result.approved) {
      return jsonResponse({ ok: false, status: 'FAILED', message: result.reason }, 200, corsHeaders);
    }

    return jsonResponse(
      {
        ok: true,
        status: 'COMPLETED',
        autoApproved: true,
        alreadyVerified: Boolean(result.alreadyVerified),
        amount: result.paidAmount,
        paymentMethod: result.paymentMethod || spData.payment_method || '',
        transactionId: spData.transaction_id || transactionId,
      },
      200,
      corsHeaders
    );
  }

  return jsonResponse(
    {
      ok: true,
      status: 'COMPLETED',
      autoApproved: false,
      amount: Number(spData.amount || 0),
      paymentMethod: String(spData.payment_method || ''),
      transactionId: String(spData.transaction_id || transactionId),
    },
    200,
    corsHeaders
  );
}

async function handleWebhook(request, env, url) {
  if (env.WEBHOOK_SECRET) {
    const provided = url.searchParams.get('wh') || '';
    if (!constantTimeEqual(provided, env.WEBHOOK_SECRET)) {
      return new Response('Forbidden', { status: 403 });
    }
  }

  const body = await request.json().catch(() => ({}));
  const trxId = String(body.transaction_id || body.trx_id || '').trim().slice(0, 120);
  const txIdRaw = url.searchParams.get('txId') || body?.metadata?.txId || '';
  const txId = SAFE_ID_RE.test(String(txIdRaw)) ? String(txIdRaw) : '';
  if (!trxId || !txId || !env.SECUREPAY_API_KEY) {
    return new Response('Ignored', { status: 200 });
  }

  const sa = parseServiceAccount(env);
  if (!sa) {
    return new Response('No service account', { status: 200 });
  }

  // Always re-verify server-to-server with SecurePay BD before approving
  const { data: spData } = await callSecurePayVerify(env, trxId);
  if (String(spData?.status || '').toUpperCase() !== 'COMPLETED') {
    return new Response('Not completed', { status: 200 });
  }

  const accessToken = await getServiceAccessToken(sa);
  const txDoc = await fsGetDoc(env, sa, accessToken, `transactions/${txId}`);
  if (!txDoc) return new Response('Transaction not found', { status: 200 });

  await finalizeApprovedTransaction({ env, sa, accessToken, txId, txDoc, securePayData: spData });
  return new Response('OK', { status: 200 });
}

async function handleStartTrial(request, env, corsHeaders) {
  const authUser = await verifyFirebaseIdToken(request, env);
  if (!authUser) {
    return jsonResponse({ ok: false, error: 'অনুগ্রহ করে প্রথমে লগইন করুন।' }, 401, corsHeaders);
  }
  const sa = parseServiceAccount(env);
  if (!sa) {
    return jsonResponse({ ok: false, error: 'FIREBASE_SERVICE_ACCOUNT কনফিগার করা হয়নি।' }, 503, corsHeaders);
  }

  const accessToken = await getServiceAccessToken(sa);
  const userDoc = await fsGetDoc(env, sa, accessToken, `users/${authUser.uid}`);
  if (!userDoc) {
    return jsonResponse({ ok: false, error: 'ব্যবহারকারী প্রোফাইল পাওয়া যায়নি।' }, 404, corsHeaders);
  }
  if (userDoc.freeTrialUsed === true) {
    return jsonResponse({ ok: false, error: 'আপনি ইতিমধ্যে আপনার ৩ দিনের ফ্রি ট্রায়াল ব্যবহার করেছেন।' }, 409, corsHeaders);
  }
  const existingExpiry = userDoc.membershipExpiry ? Date.parse(String(userDoc.membershipExpiry)) : 0;
  if (userDoc.membershipTier === 'premium' && existingExpiry > Date.now()) {
    return jsonResponse({ ok: false, error: 'আপনার প্রিমিয়াম সদস্যপদ ইতিমধ্যে চালু আছে।' }, 409, corsHeaders);
  }

  const nowIso = new Date().toISOString();
  const expiryIso = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  await fsPatchWithTimestamp(
    env,
    sa,
    accessToken,
    `users/${authUser.uid}`,
    {
      membershipTier: 'premium',
      membershipExpiry: expiryIso,
      freeTrialUsed: true,
      freeTrialStartedAt: nowIso,
      updatedAt: nowIso,
    },
    ['updatedAt']
  );
  await syncPublicProfileBadges(
    env,
    sa,
    accessToken,
    authUser.uid,
    userDoc.name || authUser.name || 'Reader',
    {
      membershipTier: 'premium',
      membershipExpiry: expiryIso,
    }
  );

  await fsCreateDoc(env, sa, accessToken, 'notifications', {
    userId: authUser.uid,
    type: 'subscription',
    title: '৩ দিনের ফ্রি ট্রায়াল চালু হয়েছে!',
    body: 'অভিনন্দন! আগামী ৩ দিন আপনি বিজ্ঞাপনমুক্ত সাইট, প্রিমিয়াম ব্যাজ ও ভেরিফিকেশন ব্যাজ উপভোগ করতে পারবেন। (পেইড সিরিজ আলাদাভাবে কিনতে হবে।)',
    linkView: 'membership',
    read: false,
    createdAt: nowIso,
  });

  return jsonResponse({ ok: true, expiry: expiryIso }, 200, corsHeaders);
}

function escapeHtml(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeHttpUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function cleanShareText(raw, maxLen) {
  const cleaned = String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  const sliced = cleaned.slice(0, Math.max(1, maxLen - 1));
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace >= Math.floor(maxLen * 0.6) ? sliced.slice(0, lastSpace) : sliced).replace(/[.,;:।—–-]+$/g, '').trim()}…`;
}

function resolveSiteOrigin(env) {
  const raw = String(env.SITE_ORIGIN || '').trim().replace(/\/+$/, '');
  if (raw && isSafeHttpUrl(raw)) return raw;
  return DEFAULT_SITE_ORIGIN;
}

async function handleStoryShare(request, env, url) {
  const siteOrigin = resolveSiteOrigin(env);
  const pathMatch = url.pathname.match(/^\/s\/([^/]+)$/);
  const rawId = pathMatch ? decodeURIComponent(pathMatch[1]) : url.searchParams.get('story') || '';
  const storyId = rawId.trim();

  if (!SAFE_ID_RE.test(storyId)) {
    return Response.redirect(`${siteOrigin}/`, 302);
  }

  const targetUrl = `${siteOrigin}/?story=${encodeURIComponent(storyId)}`;
  const ua = request.headers.get('User-Agent') || '';
  const isCrawler = SOCIAL_BOT_RE.test(ua) || url.searchParams.get('preview') === '1';

  // Fast direct redirect for real human readers clicking shared links
  if (!isCrawler) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: targetUrl,
        'Cache-Control': 'public, max-age=60',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const projectId = String(env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  const publicDocUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/stories/${encodeURIComponent(storyId)}`;

  let title = 'GolpoGhor — গল্পঘর | বাংলা গল্প, উপন্যাস ও কবিতার পাঠাগার';
  let description = 'গল্পঘর (GolpoGhor)-এ বাংলা গল্প, উপন্যাস, ধারাবাহিক সিরিজ ও কবিতা পড়ুন এবং নিজের লেখা প্রকাশ করুন।';
  let imageUrl = DEFAULT_OG_IMAGE_URL;
  let authorName = 'GolpoGhor — গল্পঘর';
  let category = 'বাংলা গল্প';
  let isAccessibleForFree = true;
  let foundPublished = false;

  try {
    // Public unauthenticated read ensures Firestore security rules block drafts/hidden/private docs
    const fsRes = await fetch(publicDocUrl, {
      headers: { Accept: 'application/json' },
    });
    if (fsRes.ok) {
      const data = await fsRes.json();
      const story = fromFirestoreFields(data.fields || {});
      if (story.status === 'published' && story.hiddenByAdmin !== true) {
        foundPublished = true;
        const displayTitle =
          story.seriesTitle && story.episodeNumber
            ? `${story.seriesTitle} — পর্ব ${story.episodeNumber}${story.episodeTitle ? `: ${story.episodeTitle}` : ''}`
            : String(story.title || 'গল্প');
        authorName = cleanShareText(story.author || 'গল্পঘর লেখক', 80) || 'গল্পঘর লেখক';
        category = cleanShareText(story.category || 'বাংলা গল্প', 60) || 'বাংলা গল্প';
        isAccessibleForFree = !story.isPremium;
        title = cleanShareText(`${displayTitle} — ${authorName} | গল্পঘর`, 90);
        // Never leak locked full body of paid stories in link preview descriptions
        const rawSummary = story.isPremium
          ? story.summary || story.previewText || `${authorName}-এর পেইড গল্প «${displayTitle}» পড়ুন গল্পঘরে।`
          : story.summary || story.previewText || story.body || `${authorName}-এর ${category} গল্প «${displayTitle}» পড়ুন গল্পঘরে।`;
        description = cleanShareText(rawSummary, 160) || description;
        if (isSafeHttpUrl(story.coverUrl)) {
          imageUrl = String(story.coverUrl).trim();
        }
      }
    }
  } catch {
    // Safe fallback to default GolpoGhor brand metadata
  }

  const shareUrl = `${url.origin}/share?story=${encodeURIComponent(storyId)}`;
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': foundPublished ? 'Article' : 'WebSite',
    ...(foundPublished
      ? {
          headline: title,
          description,
          image: [imageUrl],
          url: targetUrl,
          articleSection: category,
          isAccessibleForFree,
          author: { '@type': 'Person', name: authorName },
          publisher: { '@type': 'Organization', name: 'GolpoGhor — গল্পঘর', url: `${siteOrigin}/` },
        }
      : {
          name: 'GolpoGhor — গল্পঘর',
          url: `${siteOrigin}/`,
          inLanguage: 'bn',
        }),
  }).replace(/</g, '\\u003c');

  const eTitle = escapeHtml(title);
  const eDesc = escapeHtml(description);
  const eImg = escapeHtml(imageUrl);
  const eTarget = escapeHtml(targetUrl);
  const eShare = escapeHtml(shareUrl);

  const html = `<!doctype html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${eTitle}</title>
  <meta name="description" content="${eDesc}" />
  <link rel="canonical" href="${eTarget}" />
  <meta property="og:type" content="${foundPublished ? 'article' : 'website'}" />
  <meta property="og:site_name" content="GolpoGhor — গল্পঘর" />
  <meta property="og:locale" content="bn_BD" />
  <meta property="og:url" content="${eShare}" />
  <meta property="og:title" content="${eTitle}" />
  <meta property="og:description" content="${eDesc}" />
  <meta property="og:image" content="${eImg}" />
  <meta property="og:image:alt" content="${eTitle}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${eTitle}" />
  <meta name="twitter:description" content="${eDesc}" />
  <meta name="twitter:image" content="${eImg}" />
  <meta http-equiv="refresh" content="0;url=${eTarget}" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#f7f4ec;color:#164b3b;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px;text-align:center}
    a{display:inline-block;margin-top:16px;padding:12px 22px;background:#164b3b;color:#fff;text-decoration:none;border-radius:12px;font-weight:600}
  </style>
</head>
<body>
  <main>
    <h1>${eTitle}</h1>
    <p>${eDesc}</p>
    <a href="${eTarget}">গল্পঘরে পড়ুন</a>
  </main>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https: http:; base-uri 'none';",
    },
  });
}

function getProjectId(env, sa) {
  return String(env.FIREBASE_PROJECT_ID || (sa && sa.project_id) || DEFAULT_PROJECT_ID).trim();
}

function resolveSafeSiteUrl(rawUrl, env) {
  const allowedOrigins = parseAllowedOrigins(env);
  const fallback = `${DEFAULT_SITE_ORIGIN}/?view=notifications`;
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/')) {
    return `${DEFAULT_SITE_ORIGIN}${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback;
    if (parsed.origin === DEFAULT_SITE_ORIGIN || allowedOrigins.includes(parsed.origin)) {
      return parsed.href;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

async function fsDeleteDoc(env, sa, accessToken, fullDocPath) {
  const clean = String(fullDocPath || '').replace(/^\/+/, '');
  if (!clean) return;
  const url = clean.startsWith('projects/')
    ? `https://firestore.googleapis.com/v1/${clean}`
    : `${firestoreBaseUrl(env, sa)}/${clean}`;
  await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => {});
}

async function fsRunQuery(env, sa, accessToken, structuredQuery) {
  const res = await fetch(`${firestoreBaseUrl(env, sa)}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) throw new Error(`Firestore runQuery failed (${res.status})`);
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r && r.document && r.document.name)
    .map((r) => ({
      name: r.document.name,
      id: r.document.name.split('/').pop(),
      data: fromFirestoreFields(r.document.fields || {}),
    }));
}

async function fsListUserFcmTokens(env, sa, accessToken, uid) {
  if (!uid || !SAFE_ID_RE.test(uid)) return [];
  const res = await fetch(`${firestoreBaseUrl(env, sa)}/users/${uid}/fcmTokens?pageSize=50`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return [];
  if (!res.ok) return [];
  const json = await res.json();
  return (json.documents || [])
    .map((d) => ({
      name: d.name,
      token: fromFirestoreValue(d.fields?.token),
    }))
    .filter((x) => typeof x.token === 'string' && x.token.length >= 20);
}

async function fsListAllFcmTokens(env, sa, accessToken, maxCount = 500) {
  const rows = await fsRunQuery(env, sa, accessToken, {
    from: [{ collectionId: 'fcmTokens', allDescendants: true }],
    limit: maxCount,
  });
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const tok = typeof r.data?.token === 'string' ? r.data.token.trim() : '';
    if (tok.length >= 20 && !seen.has(tok)) {
      seen.add(tok);
      out.push({ name: r.name, token: tok });
    }
  }
  return out;
}

function isPermanentFcmError(status, bodyText) {
  if (status === 404) return true;
  if (!bodyText) return false;
  return (
    bodyText.includes('UNREGISTERED') ||
    bodyText.includes('registration-token-not-registered') ||
    bodyText.includes('InvalidRegistration')
  );
}

async function sendFcmToTokens(env, sa, accessToken, tokenEntries, payload) {
  const projectId = getProjectId(env, sa);
  const fcmUrl = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
  const title = String(payload.title || 'গল্পঘর').slice(0, 140);
  const body = String(payload.body || 'নতুন আপডেট এসেছে।').slice(0, 500);
  const safeUrl = resolveSafeSiteUrl(payload.url, env);
  const tag = String(payload.tag || 'golpoghor-update').slice(0, 80);

  let sent = 0;
  let failed = 0;
  let cleaned = 0;
  const staleNames = [];

  const chunkSize = 10;
  for (let i = 0; i < tokenEntries.length; i += chunkSize) {
    const chunk = tokenEntries.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (entry) => {
        try {
          const res = await fetch(fcmUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: entry.token,
                notification: { title, body },
                data: { title, body, url: safeUrl, tag },
                webpush: {
                  headers: { Urgency: 'high' },
                  notification: {
                    title,
                    body,
                    icon: `${DEFAULT_SITE_ORIGIN}/pwa-192x192.png`,
                    badge: `${DEFAULT_SITE_ORIGIN}/pwa-192x192.png`,
                    tag,
                    renotify: true,
                  },
                  fcm_options: { link: safeUrl },
                },
              },
            }),
          });
          if (res.ok) {
            sent += 1;
          } else {
            failed += 1;
            const errText = await res.text().catch(() => '');
            if (isPermanentFcmError(res.status, errText) && entry.name) {
              staleNames.push(entry.name);
            }
          }
        } catch {
          failed += 1;
        }
      })
    );
  }

  for (const docName of staleNames) {
    await fsDeleteDoc(env, sa, accessToken, docName);
    cleaned += 1;
  }

  return { sent, failed, cleaned, totalTokens: tokenEntries.length };
}

async function handlePushSend(request, env, corsHeaders) {
  const sa = parseServiceAccount(env);
  if (!sa) {
    return jsonResponse(
      { ok: false, error: 'FIREBASE_SERVICE_ACCOUNT is not configured on Cloudflare Worker' },
      503,
      corsHeaders
    );
  }

  const caller = await verifyFirebaseIdToken(request, env);
  if (!caller || !caller.uid || !SAFE_ID_RE.test(caller.uid)) {
    return jsonResponse({ ok: false, error: 'Authentication required' }, 401, corsHeaders);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400, corsHeaders);
  }

  const mode = String(body?.mode || 'user').trim();
  const title = String(body?.title || '').trim().slice(0, 140);
  const msgBody = String(body?.body || '').trim().slice(0, 500);
  const rawUrl = String(body?.url || '/?view=notifications').trim();
  const tag = String(body?.tag || 'golpoghor-update').trim().slice(0, 80);

  if (!title || !msgBody) {
    return jsonResponse({ ok: false, error: 'title and body are required' }, 400, corsHeaders);
  }

  const accessToken = await getServiceAccessToken(sa);
  const callerProfile = await fsGetDoc(env, sa, accessToken, `users/${caller.uid}`);
  if (!callerProfile || callerProfile.banned === true) {
    return jsonResponse({ ok: false, error: 'Account not authorized' }, 403, corsHeaders);
  }

  const role = String(callerProfile.role || 'reader');
  const isAdmin = role === 'admin' || role === 'super_admin';
  const isStaff = isAdmin || role === 'moderator' || role === 'support';

  let tokenEntries = [];

  if (mode === 'broadcast') {
    if (!isAdmin) {
      return jsonResponse({ ok: false, error: 'Admin permission required' }, 403, corsHeaders);
    }
    tokenEntries = await fsListAllFcmTokens(env, sa, accessToken, 500);
  } else if (mode === 'users') {
    if (!isAdmin) {
      return jsonResponse({ ok: false, error: 'Admin permission required' }, 403, corsHeaders);
    }
    const rawIds = Array.isArray(body?.targetUserIds) ? body.targetUserIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || '').trim()).filter((x) => SAFE_ID_RE.test(x)))].slice(0, 100);
    if (ids.length === 0) {
      return jsonResponse({ ok: true, sent: 0, failed: 0, cleaned: 0, totalTokens: 0 }, 200, corsHeaders);
    }
    const perUser = await Promise.all(ids.map((id) => fsListUserFcmTokens(env, sa, accessToken, id)));
    const seen = new Set();
    for (const list of perUser) {
      for (const entry of list) {
        if (!seen.has(entry.token)) {
          seen.add(entry.token);
          tokenEntries.push(entry);
        }
      }
    }
  } else if (mode === 'user') {
    const targetUserId = String(body?.targetUserId || '').trim();
    if (!SAFE_ID_RE.test(targetUserId)) {
      return jsonResponse({ ok: false, error: 'Valid targetUserId is required' }, 400, corsHeaders);
    }
    const notifType = String(body?.type || '').trim();
    const isSelf = targetUserId === caller.uid;
    const isSocialTrigger =
      !isSelf && (notifType === 'comment' || notifType === 'follow' || notifType === 'message');
    if (!isSelf && !isStaff && !isSocialTrigger) {
      return jsonResponse({ ok: false, error: 'Not allowed to push to this user' }, 403, corsHeaders);
    }
    tokenEntries = await fsListUserFcmTokens(env, sa, accessToken, targetUserId);
    if (!isStaff && !isSelf) {
      const cappedBody = msgBody.slice(0, 300);
      if (tokenEntries.length === 0) {
        return jsonResponse({ ok: true, sent: 0, failed: 0, cleaned: 0, totalTokens: 0 }, 200, corsHeaders);
      }
      const stats = await sendFcmToTokens(env, sa, accessToken, tokenEntries, {
        title,
        body: cappedBody,
        url: rawUrl,
        tag,
      });
      return jsonResponse({ ok: true, ...stats }, 200, corsHeaders);
    }
  } else {
    return jsonResponse({ ok: false, error: 'Invalid push mode' }, 400, corsHeaders);
  }

  if (tokenEntries.length === 0) {
    return jsonResponse({ ok: true, sent: 0, failed: 0, cleaned: 0, totalTokens: 0 }, 200, corsHeaders);
  }

  const stats = await sendFcmToTokens(env, sa, accessToken, tokenEntries, {
    title,
    body: msgBody,
    url: rawUrl,
    tag,
  });

  return jsonResponse({ ok: true, ...stats }, 200, corsHeaders);
}

function parseScheduledMs(value) {
  if (!value) return 0;
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

async function publishDueScheduledStoriesCron(env) {
  const sa = parseServiceAccount(env);
  if (!sa) return { promoted: 0, skipped: 'no_service_account' };
  const accessToken = await getServiceAccessToken(sa);
  const rows = await fsRunQuery(env, sa, accessToken, {
    from: [{ collectionId: 'stories' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'status' },
        op: 'EQUAL',
        value: { stringValue: 'scheduled' },
      },
    },
    limit: 50,
  });

  const nowMs = Date.now();
  let promoted = 0;

  for (const row of rows) {
    const s = row.data || {};
    if (s.hiddenByAdmin === true) continue;
    const dueMs = parseScheduledMs(s.scheduledAtTs) || parseScheduledMs(s.scheduledAt);
    if (!dueMs || dueMs > nowMs) continue;

    await fsPatchWithTimestamp(
      env,
      sa,
      accessToken,
      `stories/${row.id}`,
      { status: 'published', scheduledAtTs: null, adminNote: 'Auto-published by Cloudflare Cron' },
      ['reviewedAt', 'updatedAt']
    );

    const storyTitle = String(s.title || 'নতুন গল্প');
    const authorName = String(s.author || 'গল্পঘর লেখক');
    const storyUrl = `/?story=${encodeURIComponent(row.id)}`;

    // Create in-app notification for author
    const authorTokenSet = new Set();
    if (s.authorId && SAFE_ID_RE.test(String(s.authorId))) {
      await fsCreateDoc(env, sa, accessToken, 'notifications', {
        userId: String(s.authorId),
        type: 'moderation',
        title: 'আপনার লেখা প্রকাশিত হয়েছে!',
        body: `"${storyTitle}" নির্ধারিত সময়ে স্বয়ংক্রিয়ভাবে প্রকাশিত হয়েছে।`,
        linkView: 'reader',
        linkId: row.id,
        read: false,
      }).catch(() => {});

      const authorTokens = await fsListUserFcmTokens(env, sa, accessToken, String(s.authorId)).catch(() => []);
      for (const t of authorTokens) authorTokenSet.add(t.token);
      if (authorTokens.length > 0) {
        await sendFcmToTokens(env, sa, accessToken, authorTokens, {
          title: 'আপনার লেখা প্রকাশিত হয়েছে!',
          body: `"${storyTitle}" এখন পাঠকদের জন্য লাইভ।`,
          url: storyUrl,
          tag: `story-pub-${row.id}`,
        }).catch(() => {});
      }
    }

    // Broadcast new story release to all other registered devices
    const allTokens = await fsListAllFcmTokens(env, sa, accessToken, 500).catch(() => []);
    const readerTokens = allTokens.filter((t) => !authorTokenSet.has(t.token));
    if (readerTokens.length > 0) {
      await sendFcmToTokens(env, sa, accessToken, readerTokens, {
        title: 'নতুন গল্প প্রকাশিত হয়েছে!',
        body: `${authorName}-এর "${storyTitle}" এখন পড়ুন গল্পঘরে।`,
        url: storyUrl,
        tag: `story-live-${row.id}`,
      }).catch(() => {});
    }

    promoted += 1;
  }

  return { promoted };
}

const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_DEFAULT_MODEL = 'gemini-helium';
const GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_IMAGE_DEFAULT_MODEL = 'gemini-3.1-flash-lite-image';
const CLOUDFLARE_IMAGE_DEFAULT_MODEL = '@cf/black-forest-labs/flux-1-schnell';

// Future AI features can be changed from 'free' to 'premium' here for server-side enforcement.
const AI_TASK_TIER = {
  proofread: 'free',
  suggest_titles: 'free',
  summarize_and_tags: 'free',
  plot_ideas: 'free',
  recap: 'free',
  recommend: 'free',
  chat: 'free',
  translate_story: 'free',
  generate_cover_poster: 'free',
  moderate_story: 'staff',
  admin_support_reply: 'staff',
  admin_report_triage: 'staff',
  admin_quality_score: 'staff',
  admin_rejection_feedback: 'staff',
  admin_daily_summary: 'admin',
  admin_broadcast_writer: 'admin',
  admin_featured_picker: 'admin',
  admin_story_seo: 'admin',
  admin_risk_analysis: 'admin',
  admin_ad_copy: 'admin',
};

const POSTER_STYLE_PROMPTS = {
  literary: 'atmospheric fine-art oil painting, warm expressive brushwork, deep emerald green and antique golden dusk lighting, evocative poetic mood',
  thriller: 'cinematic moody film still painting, dramatic chiaroscuro shadows, misty moonlit alley and lone silhouette, deep teal and warm amber rim light, suspenseful atmosphere',
  romance: 'soft dreamy watercolor painting, golden hour sunlight glow, drifting petals and serene atmosphere, gentle warm pastel tones, tender emotional mood',
  fantasy: 'luminous ethereal digital painting, enchanting glowing light beams, mystical dreamlike landscape, richly detailed painterly scenery, magical wonder',
  historical: 'vintage archival oil painting, rich textured canvas aesthetic, misty riverine twilight and timeless courtyard architecture, muted sepia emerald and warm gold tones',
  minimal: 'refined minimalist fine-art painting, single bold symbolic central motif, generous calm open background, harmonious rich color palette',
};

const CATEGORY_VISUAL_FALLBACKS = {
  romance: 'two distant silhouettes walking beneath glowing golden trees along a calm reflective lake at sunset with drifting flower petals',
  thriller: 'a solitary trench-coated silhouette standing beneath a flickering amber streetlamp in a rain-slicked misty alley at midnight',
  horror: 'an old abandoned lantern-lit mansion perched on a foggy hilltop under a crescent moon and swirling storm clouds',
  mystery: 'a vintage brass lantern glowing beside a dark misty cobblestone courtyard archway under moonlight',
  fantasy: 'a luminous floating stone archway surrounded by fireflies, glowing mist, and ancient moonlit trees',
  historical: 'a serene wooden boat gliding across a misty emerald river at golden dawn past weathered brick arches',
  poetry: 'a calm twilight window overlooking rain-kissed leaves, warm glowing candlelight, and a peaceful indigo sky',
  sci: 'a solitary traveler gazing at twin luminous moons across a serene crystalline horizon at dusk',
};

function sanitizeFluxPrompt(raw) {
  let cleaned = String(raw || '')
    // Strip any non-ASCII Unicode (e.g. Bengali/Devanagari/Arabic) so FLUX never paints gibberish script
    .replace(/[^\x20-\x7E]/g, ' ')
    // Remove negative/meta phrases that paradoxically cause FLUX to draw text or Hindi script
    .replace(/\b(?:no|without|avoid|forbid|never|zero)\s+(?:any\s+)?(?:text|texts|letters|lettering|words|wording|titles?|captions?|watermarks?|signatures?|borders?|frames?|typography|fonts?|logos?|writing|scripts?|mockups?|books?)\b/gi, ' ')
    .replace(/\b(?:book\s+covers?|cover\s+art(?:work)?|cover\s+illustration|posters?|novels?|magazines?|paperbacks?|editorial|typography|calligraphy|handwriting|captions?|headlines?|banners?|signboards?|signs?|newspapers?|scrolls?|watermarks?|signatures?|bengali|bangla|hindi|devanagari|sanskrit|urdu|arabic|english|south\s+asian|indian|letters?|lettering|words?|titles?|titled|inscribed|scripts?|fonts?|logos?|text|mockups?)\b/gi, ' ')
    .replace(/["'`]+/g, '')
    .replace(/\s+,/g, ',')
    .replace(/(?:,\s*){2,}/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,\s.;:-]+|[,\s.;:-]+$/g, '')
    .trim();
  if (cleaned.length > 1000) cleaned = cleaned.slice(0, 1000).trim();
  return cleaned;
}

function resolveCategoryVisualScene(category) {
  const raw = String(category || '').toLowerCase();
  if (raw.includes('প্রেম') || raw.includes('রোমান') || raw.includes('romance') || raw.includes('love')) {
    return CATEGORY_VISUAL_FALLBACKS.romance;
  }
  if (raw.includes('থ্রিল') || raw.includes('thriller') || raw.includes('crime') || raw.includes('গোয়েন্দা')) {
    return CATEGORY_VISUAL_FALLBACKS.thriller;
  }
  if (raw.includes('ভূ') || raw.includes('ভৌত') || raw.includes('হরো') || raw.includes('horror') || raw.includes('ghost')) {
    return CATEGORY_VISUAL_FALLBACKS.horror;
  }
  if (raw.includes('রহস্য') || raw.includes('mystery') || raw.includes('suspense')) {
    return CATEGORY_VISUAL_FALLBACKS.mystery;
  }
  if (raw.includes('ফ্যান্টাসি') || raw.includes('কল্প') || raw.includes('fantasy') || raw.includes('magic')) {
    return CATEGORY_VISUAL_FALLBACKS.fantasy;
  }
  if (raw.includes('ইতিহাস') || raw.includes('ঐতিহাসিক') || raw.includes('গ্রামীণ') || raw.includes('historical')) {
    return CATEGORY_VISUAL_FALLBACKS.historical;
  }
  if (raw.includes('কবিতা') || raw.includes('poem') || raw.includes('poetry')) {
    return CATEGORY_VISUAL_FALLBACKS.poetry;
  }
  if (raw.includes('বিজ্ঞান') || raw.includes('sci')) {
    return CATEGORY_VISUAL_FALLBACKS.sci;
  }
  return 'a quiet rain-washed courtyard with warm glowing golden lantern light, lush emerald foliage, and a deep twilight sky reflecting in still water';
}

function buildStoryPosterPrompt({ title, category, summary, bodyExcerpt, styleKey }) {
  const styleDesc = POSTER_STYLE_PROMPTS[styleKey] || POSTER_STYLE_PROMPTS.literary;
  const asciiOnlyContext = sanitizeFluxPrompt([title, summary, bodyExcerpt].filter(Boolean).join('. ').slice(0, 260));
  const scene = asciiOnlyContext.length >= 24 ? asciiOnlyContext : resolveCategoryVisualScene(category);

  return `${scene}. ${styleDesc}. Edge-to-edge full-bleed canvas painting, pure wordless visual scenery, calm open sky, cinematic lighting, rich painterly depth.`;
}

function extractInteractionImage(data) {
  if (data?.output_image?.data && typeof data.output_image.data === 'string') {
    return {
      data: data.output_image.data,
      mimeType: String(data.output_image.mime_type || 'image/png').toLowerCase().trim(),
    };
  }
  if (Array.isArray(data?.steps)) {
    for (const step of data.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block?.type === 'image' && typeof block.data === 'string' && block.data.trim()) {
            return {
              data: block.data,
              mimeType: String(block.mime_type || 'image/png').toLowerCase().trim(),
            };
          }
        }
      }
    }
  }
  return null;
}

function decodeBase64Prefix(b64, maxBytes = 16) {
  try {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const sliceLen = Math.ceil(maxBytes / 3) * 4;
    const prefix = clean.slice(0, sliceLen);
    if (!prefix) return null;
    const bin = atob(prefix);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function stripDataUriPrefix(raw) {
  return String(raw || '')
    .trim()
    .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '')
    .replace(/\s+/g, '');
}

function normalizeImageMime(rawMime) {
  const clean = String(rawMime || '').toLowerCase().trim();
  if (clean === 'image/jpg') return 'image/jpeg';
  return clean;
}

function detectImageMimeFromBytes(bytes) {
  if (!bytes || bytes.length < 12) return '';
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return '';
}

function hasCloudflareAiBinding(env) {
  return Boolean(env && env.AI && typeof env.AI.run === 'function');
}

async function buildPosterVisualPromptWithAi(env, { title, category, summary, bodyExcerpt, styleKey }) {
  const fallbackPrompt = buildStoryPosterPrompt({ title, category, summary, bodyExcerpt, styleKey });
  if (!String(env.GEMINI_API_KEY || '').trim()) {
    return fallbackPrompt;
  }

  const styleDesc = POSTER_STYLE_PROMPTS[styleKey] || POSTER_STYLE_PROMPTS.literary;
  const cleanTitle = String(title || '').trim().slice(0, 140);
  const cleanCat = String(category || 'literary fiction').trim().slice(0, 60);
  const cleanSummary = String(summary || '').trim().slice(0, 420);
  const cleanExcerpt = String(bodyExcerpt || '').trim().slice(0, 800);

  const aiRes = await callGeminiInteraction(env, {
    systemInstruction:
      'You are a fine-art landscape and scene painter. Read the story context (often Bengali) and describe ONE concrete, poetic, purely visual painting scene in English (45 to 85 words). Focus ONLY on physical objects, nature, weather, lighting, atmosphere, colors, and distant silhouettes matching the story mood and requested style. STRICTLY NEVER mention: book covers, posters, novels, titles, authors, text, letters, words, fonts, banners, signs, newspapers, paper, envelopes with writing, scripts, watermarks, borders, Bengali, Hindi, Devanagari, Indian, South Asian, or phrases like "no text". Write only the affirmative visual scene description as a single fluent paragraph with no quotes.',
    input: [
      cleanTitle ? `Title: ${cleanTitle}` : '',
      cleanCat ? `Category: ${cleanCat}` : '',
      cleanSummary ? `Synopsis: ${cleanSummary}` : '',
      cleanExcerpt ? `Opening excerpt: ${cleanExcerpt}` : '',
      `Visual mood and palette: ${styleDesc}`,
    ]
      .filter(Boolean)
      .join('\n'),
    thinkingLevel: 'minimal',
  }).catch(() => ({ ok: false, text: '' }));

  if (aiRes && aiRes.ok && typeof aiRes.text === 'string' && aiRes.text.trim().length >= 25) {
    const cleaned = sanitizeFluxPrompt(aiRes.text);
    if (cleaned.length >= 25) {
      return `${cleaned}. ${styleDesc}. Edge-to-edge full-bleed fine-art canvas painting, calm unobstructed sky, purely wordless natural scene, cinematic lighting.`;
    }
  }
  return fallbackPrompt;
}

async function callCloudflareWorkersAiPoster(env, { prompt }) {
  if (!hasCloudflareAiBinding(env)) {
    return {
      ok: false,
      status: 503,
      error: 'ফ্রি Cloudflare Workers AI (AI binding) এখনো যুক্ত হয়নি। নতুন worker.js Deploy করুন।',
    };
  }

  const model =
    String(env.CF_IMAGE_MODEL || CLOUDFLARE_IMAGE_DEFAULT_MODEL).trim() ||
    CLOUDFLARE_IMAGE_DEFAULT_MODEL;
  const isFluxSchnell = model.includes('flux-1-schnell');
  const inputPayload = isFluxSchnell
    ? {
        prompt: String(prompt || '').slice(0, 1800),
        steps: 6,
      }
    : {
        prompt: String(prompt || '').slice(0, 1800),
        num_steps: 4,
      };

  try {
    const result = await env.AI.run(model, inputPayload);
    let cleanB64 = '';
    if (result && typeof result === 'object' && typeof result.image === 'string' && result.image.trim()) {
      cleanB64 = stripDataUriPrefix(result.image);
    } else if (typeof result === 'string' && result.trim()) {
      cleanB64 = stripDataUriPrefix(result);
    } else if (result instanceof Uint8Array) {
      cleanB64 = uint8ToBase64(result);
    } else if (result instanceof ArrayBuffer) {
      cleanB64 = uint8ToBase64(new Uint8Array(result));
    } else if (result && typeof result.getReader === 'function') {
      const buf = await new Response(result).arrayBuffer();
      cleanB64 = uint8ToBase64(new Uint8Array(buf));
    }

    if (!cleanB64) {
      return {
        ok: false,
        status: 502,
        error: 'Cloudflare AI থেকে পোস্টার ছবি পাওয়া যায়নি। আবার চেষ্টা করুন।',
      };
    }
    return { ok: true, data: cleanB64, mimeType: 'image/jpeg', model, provider: 'cloudflare_free' };
  } catch (err) {
    const msg = String(err?.message || '').toLowerCase();
    if (msg.includes('neuron') || msg.includes('limit') || msg.includes('quota') || msg.includes('429')) {
      return {
        ok: false,
        status: 429,
        error: 'আজকের ফ্রি Cloudflare AI পোস্টার কোটা পূর্ণ হয়েছে (সকাল ৬টার দিকে রিসেট হয়)। পরে আবার চেষ্টা করুন।',
      };
    }
    return {
      ok: false,
      status: 502,
      error: 'Cloudflare AI দিয়ে পোস্টার তৈরি করা যায়নি। একটু পরে আবার চেষ্টা করুন।',
    };
  }
}

async function callGeminiImageInteraction(env, { prompt, aspectRatio = '2:3' }) {
  const apiKey = String(env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return { ok: false, status: 503, error: 'AI সেবা এখনো কনফিগার করা হয়নি (Cloudflare-এ GEMINI_API_KEY সেট করুন)।' };
  }

  const model = String(env.GEMINI_IMAGE_MODEL || GEMINI_IMAGE_DEFAULT_MODEL).trim() || GEMINI_IMAGE_DEFAULT_MODEL;
  const payload = {
    model,
    input: prompt,
    response_format: {
      type: 'image',
      aspect_ratio: aspectRatio,
    },
    store: false,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);
  try {
    const res = await fetch(GEMINI_INTERACTIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'User-Agent': 'aistudio-build',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      const img = extractInteractionImage(data);
      if (!img || !img.data) {
        return { ok: false, status: 502, error: 'AI থেকে পোস্টার ছবি তৈরি হয়নি। অন্য স্টাইল বা বিবরণ দিয়ে আবার চেষ্টা করুন।' };
      }
      return {
        ok: true,
        data: stripDataUriPrefix(img.data),
        mimeType: normalizeImageMime(img.mimeType),
        model,
        provider: 'gemini',
      };
    }
    const errBody = await res.json().catch(() => null);
    const errMsg = String(errBody?.error?.message || '');
    const errLower = errMsg.toLowerCase();
    if (res.status === 429) {
      return { ok: false, status: 429, error: formatGemini429Message(errMsg, model) };
    }
    if (res.status === 404) {
      return { ok: false, status: 404, error: `AI ইমেজ মডেলটি (${model}) এই API-তে পাওয়া যায়নি।` };
    }
    if (res.status === 403 || errLower.includes('api key') || errLower.includes('api_key')) {
      return { ok: false, status: res.status, error: 'GEMINI_API_KEY যাচাই করতে পারেনি। Cloudflare Secret চেক করুন।' };
    }
    if (res.status === 400) {
      return { ok: false, status: 400, error: 'এই গল্পের বিবরণ দিয়ে পোস্টার তৈরি করা যায়নি। সংক্ষেপে আবার চেষ্টা করুন।' };
    }
    return { ok: false, status: 502, error: `AI পোস্টার সেবা সাময়িকভাবে ব্যস্ত (${res.status})। একটু পরে আবার চেষ্টা করুন।` };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, status: 504, error: 'AI পোস্টার তৈরি হতে বেশি সময় নিচ্ছে। একটু পরে আবার চেষ্টা করুন।' };
    }
    return { ok: false, status: 502, error: 'AI ইমেজ সেবার সাথে সংযোগ করা যায়নি।' };
  } finally {
    clearTimeout(timer);
  }
}

const ALLOWED_TRANSLATE_LANGS = new Set([
  'English',
  'বাংলা',
  'हिन्दी',
  'العربية',
  'Español',
  '中文',
  'Français',
  '日本語',
]);

const aiRateBuckets = new Map();

function checkAiRateLimit(uid, isStaff) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const maxReqs = isStaff ? 60 : 20;
  const recent = (aiRateBuckets.get(uid) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxReqs) {
    aiRateBuckets.set(uid, recent);
    return false;
  }
  recent.push(now);
  aiRateBuckets.set(uid, recent);
  if (aiRateBuckets.size > 2000) {
    for (const [k, v] of aiRateBuckets.entries()) {
      if (!v.some((ts) => now - ts < windowMs)) aiRateBuckets.delete(k);
    }
  }
  return true;
}

function isUserPremiumActive(profile) {
  if (!profile || profile.membershipTier !== 'premium') return false;
  if (!profile.membershipExpiry) return true;
  const exp = Date.parse(String(profile.membershipExpiry));
  return Number.isFinite(exp) && exp > Date.now();
}

function extractInteractionText(data) {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  if (Array.isArray(data?.steps)) {
    const parts = [];
    for (const step of data.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text);
        }
      }
    }
    if (parts.length > 0) return parts.join('\n').trim();
  }
  return '';
}

function parseAiJson(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return fallback;
  }
}

function formatGemini429Message(errMsg, modelUsed) {
  const m = String(errMsg || '').toLowerCase();
  if (/limit:\s*0\b/.test(m) || m.includes('billing') || m.includes('free_tier_requests') && m.includes('0')) {
    return `এই Google API কী-তে ${modelUsed} মডেলের ফ্রি কোটা চালু নেই (limit: 0) বা বিলিং প্রয়োজন। Google AI Studio-তে API কী-এর কোটা চেক করুন।`;
  }
  if (m.includes('per day') || m.includes('perday') || m.includes('daily') || m.includes('rpd')) {
    return `আজকের Google Gemini (${modelUsed}) দৈনিক ফ্রি কোটা শেষ হয়েছে (বাংলাদেশ সময় দুপুর ২টার দিকে রিসেট হয়)। নতুন API কী বা বিলিং যুক্ত করুন।`;
  }
  if (m.includes('token') || m.includes('tpm')) {
    return 'একবারে অনেক বড় লেখা পাঠানো হয়েছে (Google প্রতি মিনিটের টোকেন সীমা পূর্ণ)। ১ মিনিট পর আবার চেষ্টা করুন।';
  }
  return 'Google AI সার্ভারে সাময়িকভাবে প্রতি মিনিটের লিমিট পূর্ণ হয়েছে। ১ মিনিট পর আবার চেষ্টা করুন।';
}

async function callGeminiInteraction(env, { input, systemInstruction, responseFormat, thinkingLevel = 'minimal' }) {
  const apiKey = String(env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return { ok: false, status: 503, error: 'AI সেবা এখনো কনফিগার করা হয়নি (Cloudflare-এ GEMINI_API_KEY সেট করুন)।' };
  }

  const primaryModel = String(env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL).trim() || GEMINI_DEFAULT_MODEL;
  const modelChain =
    primaryModel === GEMINI_FALLBACK_MODEL ? [primaryModel] : [primaryModel, GEMINI_FALLBACK_MODEL];

  let lastStatus = 500;
  let last429Msg = '';
  let last429Model = primaryModel;

  for (let mIdx = 0; mIdx < modelChain.length; mIdx += 1) {
    const model = modelChain[mIdx];
    const hasNextModel = mIdx < modelChain.length - 1;
    let includeThinkingConfig = Boolean(thinkingLevel);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const payload = {
        model,
        input,
        system_instruction: systemInstruction,
        store: false,
        ...(includeThinkingConfig ? { generation_config: { thinking_level: thinkingLevel } } : {}),
        ...(responseFormat ? { response_format: responseFormat } : {}),
      };

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 22000);
      try {
        const res = await fetch(GEMINI_INTERACTIONS_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
            'User-Agent': 'aistudio-build',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        lastStatus = res.status;
        if (res.ok) {
          const data = await res.json().catch(() => null);
          const text = extractInteractionText(data);
          if (!text) {
            return { ok: false, status: 502, error: 'AI থেকে খালি উত্তর এসেছে। আবার চেষ্টা করুন।' };
          }
          return { ok: true, text, model };
        }
        const errBody = await res.json().catch(() => null);
        const errMsg = String(errBody?.error?.message || '');
        const errLower = errMsg.toLowerCase();

        if (res.status === 429) {
          last429Msg = errMsg;
          last429Model = model;
          if (hasNextModel) {
            await new Promise((r) => setTimeout(r, 400));
            break; // Immediately try fallback model with its own quota pool
          }
          if (attempt === 0 && !errLower.includes('per day') && !/limit:\s*0\b/.test(errLower)) {
            await new Promise((r) => setTimeout(r, 800));
            continue;
          }
          return { ok: false, status: 429, error: formatGemini429Message(errMsg, model) };
        }
        if ((res.status === 503 || res.status === 404) && hasNextModel) {
          await new Promise((r) => setTimeout(r, 350));
          break; // Try fallback model
        }
        if (res.status === 503 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        if (
          res.status === 400 &&
          attempt === 0 &&
          includeThinkingConfig &&
          (errLower.includes('thinking') || errLower.includes('generation_config'))
        ) {
          includeThinkingConfig = false;
          continue;
        }
        if (res.status === 404) {
          return { ok: false, status: 404, error: `AI মডেলটি (${model}) এই API-তে পাওয়া যায়নি (404)।` };
        }
        if (res.status === 400 || res.status === 403) {
          if (res.status === 403 || errLower.includes('api key') || errLower.includes('api_key')) {
            return { ok: false, status: res.status, error: 'GEMINI_API_KEY যাচাই করতে পারেনি। Cloudflare Secret চেক করুন।' };
          }
          return { ok: false, status: res.status, error: 'AI অনুরোধ গ্রহণ করা যায়নি। আবার চেষ্টা করুন।' };
        }
        return { ok: false, status: 502, error: `AI সেবা সাময়িকভাবে ব্যস্ত (${res.status})। আবার চেষ্টা করুন।` };
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { ok: false, status: 504, error: 'AI উত্তর আসতে বেশি সময় নিচ্ছে। একটু পরে আবার চেষ্টা করুন।' };
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        return { ok: false, status: 502, error: 'AI সেবার সাথে সংযোগ করা যায়নি।' };
      } finally {
        clearTimeout(timer);
      }
    }
  }

  if (lastStatus === 429) {
    return { ok: false, status: 429, error: formatGemini429Message(last429Msg, last429Model) };
  }
  return { ok: false, status: lastStatus, error: 'AI সেবা সাময়িকভাবে ব্যস্ত।' };
}

function sanitizeCatalog(rawCatalog) {
  if (!Array.isArray(rawCatalog)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawCatalog.slice(0, 40)) {
    const id = String(item?.id || '').trim();
    if (!SAFE_ID_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      title: String(item?.title || '').trim().slice(0, 120),
      author: String(item?.author || '').trim().slice(0, 80),
      category: String(item?.category || '').trim().slice(0, 40),
      summary: String(item?.summary || '').trim().slice(0, 220),
      seriesTitle: String(item?.seriesTitle || '').trim().slice(0, 100),
      isPremium: Boolean(item?.isPremium),
    });
  }
  return out;
}

async function handleAi(request, env, corsHeaders) {
  if (!env.GEMINI_API_KEY && !hasCloudflareAiBinding(env)) {
    return jsonResponse(
      { ok: false, error: 'AI সেবা এখনো চালু হয়নি। Cloudflare Worker-এ GEMINI_API_KEY Secret বা AI binding যুক্ত করুন।' },
      503,
      corsHeaders
    );
  }

  const caller = await verifyFirebaseIdToken(request, env);
  if (!caller || !caller.uid || !SAFE_ID_RE.test(caller.uid)) {
    return jsonResponse({ ok: false, error: 'AI ব্যবহার করতে অনুগ্রহ করে লগইন করুন।' }, 401, corsHeaders);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'অবৈধ অনুরোধ।' }, 400, corsHeaders);
  }

  const task = String(body?.task || '').trim();
  const requiredTier = AI_TASK_TIER[task];
  if (!requiredTier) {
    return jsonResponse({ ok: false, error: 'অবৈধ AI ফিচার অনুরোধ।' }, 400, corsHeaders);
  }
  if (task !== 'generate_cover_poster' && !env.GEMINI_API_KEY) {
    return jsonResponse(
      { ok: false, error: 'AI সেবা এখনো চালু হয়নি। Cloudflare Worker-এ GEMINI_API_KEY Secret যুক্ত করুন।' },
      503,
      corsHeaders
    );
  }

  let callerProfile = null;
  const sa = parseServiceAccount(env);
  if (sa) {
    const accessToken = await getServiceAccessToken(sa);
    callerProfile = await fsGetDoc(env, sa, accessToken, `users/${caller.uid}`);
    if (!callerProfile || callerProfile.banned === true) {
      return jsonResponse({ ok: false, error: 'আপনার অ্যাকাউন্টটি এই সেবার জন্য অনুমোদিত নয়।' }, 403, corsHeaders);
    }
  }

  const role = String(callerProfile?.role || 'reader');
  const isAdmin = role === 'admin' || role === 'super_admin';
  const isStaff = isAdmin || role === 'moderator' || role === 'support';

  if (requiredTier === 'admin' && !isAdmin) {
    return jsonResponse({ ok: false, error: 'এই AI ফিচারটি শুধু অ্যাডমিনদের জন্য।' }, 403, corsHeaders);
  }
  if (requiredTier === 'staff' && !isStaff) {
    return jsonResponse({ ok: false, error: 'এই AI ফিচারটি শুধু অ্যাডমিন ও মডারেটরদের জন্য।' }, 403, corsHeaders);
  }
  if (requiredTier === 'premium' && !isStaff && !isUserPremiumActive(callerProfile)) {
    return jsonResponse({ ok: false, error: 'এই AI ফিচারটি শুধু প্রিমিয়াম সদস্যদের জন্য।' }, 403, corsHeaders);
  }

  if (task !== 'translate_story' && !checkAiRateLimit(caller.uid, isStaff)) {
    return jsonResponse(
      { ok: false, error: 'অল্প সময়ে অনেকবার AI ব্যবহার করেছেন। কয়েক মিনিট পর আবার চেষ্টা করুন।' },
      429,
      corsHeaders
    );
  }

  const storyTitle = String(body?.title || '').trim().slice(0, 200);
  const storyBody = String(body?.text || '').trim().slice(0, 14000);
  const category = String(body?.category || 'বাংলা গল্প').trim().slice(0, 60);
  const lang = String(body?.lang || 'বাংলা').trim().slice(0, 30);

  if (task === 'proofread') {
    if (storyBody.length < 15) {
      return jsonResponse({ ok: false, error: 'সংশোধনের জন্য অন্তত ১৫ অক্ষরের লেখা দিন।' }, 400, corsHeaders);
    }
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are a careful literary editor for GolpoGhor (গল্পঘর). Proofread spelling, punctuation, grammar, and natural flow strictly in the same language as the input (mostly Bengali). Keep the author voice, plot, paragraph breaks, and formatting intact. Return ONLY the corrected text with no commentary or quotes.',
      input: storyBody,
      thinkingLevel: 'low',
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    return jsonResponse({ ok: true, task, correctedText: aiRes.text }, 200, corsHeaders);
  }

  if (task === 'suggest_titles') {
    if (storyBody.length < 30 && storyTitle.length < 3) {
      return jsonResponse({ ok: false, error: 'শিরোনাম সাজেশনের জন্য গল্পের কিছুটা অংশ লিখুন।' }, 400, corsHeaders);
    }
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are a literary editor for GolpoGhor (গল্পঘর). Suggest exactly 5 evocative, reader-friendly story titles in the requested language. Avoid clickbait. Respond strictly as JSON.',
      input: `Language: ${lang}\nCategory: ${category}\nCurrent title: ${storyTitle || '(none)'}\nExcerpt:\n${storyBody.slice(0, 4000)}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            titles: { type: 'array', items: { type: 'string' } },
          },
          required: ['titles'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { titles: [] });
    const titles = Array.isArray(parsed?.titles)
      ? parsed.titles.map((t) => String(t || '').trim().slice(0, 120)).filter(Boolean).slice(0, 5)
      : [];
    return jsonResponse({ ok: true, task, titles }, 200, corsHeaders);
  }

  if (task === 'summarize_and_tags') {
    if (storyBody.length < 40) {
      return jsonResponse({ ok: false, error: 'সারাংশ ও ট্যাগ তৈরির জন্য গল্পের কিছুটা অংশ লিখুন।' }, 400, corsHeaders);
    }
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are a literary editor for GolpoGhor (গল্পঘর). Write an engaging spoiler-free 2-line blurb summary and 5 relevant discovery tags strictly in the input language. Respond strictly as JSON.',
      input: `Language: ${lang}\nCategory: ${category}\nTitle: ${storyTitle || '(none)'}\nStory:\n${storyBody.slice(0, 8000)}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['summary', 'tags'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { summary: '', tags: [] });
    const summary = String(parsed?.summary || '').trim().slice(0, 500);
    const tags = Array.isArray(parsed?.tags)
      ? parsed.tags.map((t) => String(t || '').replace(/,/g, '').trim().slice(0, 32)).filter(Boolean).slice(0, 6)
      : [];
    return jsonResponse({ ok: true, task, summary, tags }, 200, corsHeaders);
  }

  if (task === 'plot_ideas') {
    if (storyBody.length < 30 && storyTitle.length < 3) {
      return jsonResponse({ ok: false, error: 'আইডিয়ার জন্য গল্পের নাম বা কিছুটা লেখা দিন।' }, 400, corsHeaders);
    }
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are a creative Bengali story coach for GolpoGhor (গল্পঘর). Propose 3 imaginative, distinct directions for the next episode or twist, concise and practical, in the story language. Respond strictly as JSON.',
      input: `Language: ${lang}\nCategory: ${category}\nTitle: ${storyTitle || '(none)'}\nStory so far:\n${storyBody.slice(0, 8000)}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            ideas: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  heading: { type: 'string' },
                  detail: { type: 'string' },
                },
                required: ['heading', 'detail'],
              },
            },
          },
          required: ['ideas'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { ideas: [] });
    const ideas = Array.isArray(parsed?.ideas)
      ? parsed.ideas
          .map((it) => ({
            heading: String(it?.heading || '').trim().slice(0, 120),
            detail: String(it?.detail || '').trim().slice(0, 420),
          }))
          .filter((it) => it.heading && it.detail)
          .slice(0, 4)
      : [];
    return jsonResponse({ ok: true, task, ideas }, 200, corsHeaders);
  }

  if (task === 'recap') {
    if (storyBody.length < 40) {
      return jsonResponse({ ok: false, error: 'রিক্যাপ তৈরির জন্য পর্যাপ্ত লেখা পাওয়া যায়নি।' }, 400, corsHeaders);
    }
    const isPrevEp = Boolean(body?.isPreviousEpisode);
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction: isPrevEp
        ? 'You help readers of GolpoGhor (গল্পঘর) recall the previous episode before starting the next one. Write 3 to 4 crisp bullet points in Bengali summarizing the key events and cliffhanger clearly. Keep it spoiler-free beyond the supplied episode.'
        : 'You help readers of GolpoGhor (গল্পঘর). Write 3 to 4 crisp bullet points in Bengali summarizing the main essence of this story without spoiling the very last twist if it is fiction.',
      input: `Title: ${storyTitle}\nText:\n${storyBody.slice(0, 12000)}`,
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    return jsonResponse({ ok: true, task, recap: aiRes.text }, 200, corsHeaders);
  }

  if (task === 'recommend') {
    const mood = String(body?.mood || '').trim().slice(0, 400);
    if (mood.length < 2) {
      return jsonResponse({ ok: false, error: 'আপনার পছন্দ বা মুড লিখুন।' }, 400, corsHeaders);
    }
    const catalog = sanitizeCatalog(body?.catalog);
    if (catalog.length === 0) {
      return jsonResponse({ ok: true, task, message: 'বর্তমানে কোনো প্রকাশিত গল্প পাওয়া যায়নি।', picks: [] }, 200, corsHeaders);
    }
    const allowedIds = new Set(catalog.map((c) => c.id));
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are the friendly story curator for GolpoGhor (গল্পঘর). Recommend up to 4 stories strictly from the provided catalog JSON matching the reader mood. NEVER invent IDs or titles outside the catalog. Write reasons and message in warm, natural Bengali.',
      input: `Reader mood: ${mood}\nCatalog:\n${JSON.stringify(catalog)}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            message: { type: 'string' },
            picks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  storyId: { type: 'string' },
                  reason: { type: 'string' },
                },
                required: ['storyId', 'reason'],
              },
            },
          },
          required: ['message', 'picks'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { message: '', picks: [] });
    const picks = Array.isArray(parsed?.picks)
      ? parsed.picks
          .filter((p) => p && allowedIds.has(String(p.storyId || '').trim()))
          .map((p) => ({
            storyId: String(p.storyId).trim(),
            reason: String(p.reason || '').trim().slice(0, 220),
          }))
          .slice(0, 4)
      : [];
    return jsonResponse(
      { ok: true, task, message: String(parsed?.message || '').trim().slice(0, 320), picks },
      200,
      corsHeaders
    );
  }

  if (task === 'chat') {
    const prompt = String(body?.prompt || '').trim().slice(0, 600);
    if (!prompt) {
      return jsonResponse({ ok: false, error: 'একটি প্রশ্ন লিখুন।' }, 400, corsHeaders);
    }
    const catalog = sanitizeCatalog(body?.catalog).slice(0, 20);
    const history = Array.isArray(body?.history) ? body.history.slice(-6) : [];
    const transcript = history
      .map((h) => {
        const who = h?.role === 'assistant' ? 'সহায়ক' : 'ব্যবহারকারী';
        return `${who}: ${String(h?.text || '').trim().slice(0, 400)}`;
      })
      .filter(Boolean)
      .join('\n');

    const catalogText = catalog.length
      ? catalog.map((c) => `- ${c.title} (${c.category}, লেখক: ${c.author})`).join('\n')
      : '(কোনো গল্প তালিকা নেই)';

    const uiLangMap = {
      bn: 'Bengali',
      en: 'English',
      hi: 'Hindi',
      ar: 'Arabic',
      es: 'Spanish',
      zh: 'Simplified Chinese',
    };
    const replyLang = uiLangMap[lang.toLowerCase()] || '';
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction: `You are the concise, friendly assistant for GolpoGhor (গল্পঘর — a multilingual story publishing, reading, writer studio, and community platform at golpoghor.2bd.net). Help with site navigation, writing tips, and recommending ONLY stories listed in the provided catalog. Never claim access to private user records or payment keys. ${replyLang ? `Reply naturally in ${replyLang} (unless the user explicitly asks in another language).` : 'Reply in the same language as the user message.'} Keep answers concise (2–5 short lines).`,
      input: `Published stories available right now:\n${catalogText}\n\n${transcript ? `Recent conversation:\n${transcript}\n\n` : ''}User: ${prompt}`,
      thinkingLevel: 'minimal',
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    return jsonResponse({ ok: true, task, reply: aiRes.text }, 200, corsHeaders);
  }

  if (task === 'moderate_story') {
    if (storyBody.length < 5 && storyTitle.length < 2) {
      return jsonResponse({ ok: false, error: 'রিভিউ করার মতো লেখা পাওয়া যায়নি।' }, 400, corsHeaders);
    }
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are a careful content moderation assistant for GolpoGhor (গল্পঘর), a Bengali literary platform. Assess the submitted story for spam, hate speech, explicit abuse, illegal content, scams, or obvious gibberish/copy-paste junk. Do not penalize normal dramatic fiction, romance, horror, or thriller themes unless clearly abusive/illegal. Respond strictly as JSON in Bengali.',
      input: `Title: ${storyTitle}\nCategory: ${category}\nLanguage: ${lang}\nBody:\n${storyBody.slice(0, 10000)}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            riskLevel: { type: 'string', enum: ['safe', 'caution', 'high'] },
            verdictLabel: { type: 'string' },
            summary: { type: 'string' },
            flags: { type: 'array', items: { type: 'string' } },
          },
          required: ['riskLevel', 'verdictLabel', 'summary', 'flags'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, {
      riskLevel: 'caution',
      verdictLabel: 'পর্যালোচনা প্রয়োজন',
      summary: 'AI থেকে পূর্ণাঙ্গ বিশ্লেষণ পাওয়া যায়নি।',
      flags: [],
    });
    const riskLevel = ['safe', 'caution', 'high'].includes(parsed?.riskLevel) ? parsed.riskLevel : 'caution';
    return jsonResponse(
      {
        ok: true,
        task,
        riskLevel,
        verdictLabel: String(parsed?.verdictLabel || 'পর্যালোচনা প্রয়োজন').trim().slice(0, 60),
        summary: String(parsed?.summary || '').trim().slice(0, 400),
        flags: Array.isArray(parsed?.flags)
          ? parsed.flags.map((f) => String(f || '').trim().slice(0, 140)).filter(Boolean).slice(0, 6)
          : [],
      },
      200,
      corsHeaders
    );
  }

  if (task === 'translate_story') {
    const targetLang = String(body?.targetLang || 'English').trim();
    if (!ALLOWED_TRANSLATE_LANGS.has(targetLang)) {
      return jsonResponse({ ok: false, error: 'অসমর্থিত অনুবাদ ভাষা।' }, 400, corsHeaders);
    }
    const rawTranslateBody = String(body?.text || '').trim();
    if (rawTranslateBody.length < 10) {
      return jsonResponse({ ok: false, error: 'অনুবাদের জন্য পর্যাপ্ত লেখা পাওয়া যায়নি।' }, 400, corsHeaders);
    }
    const sourceSummary = String(body?.summary || '').trim().slice(0, 1200);
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction: `You are a gifted literary translator for GolpoGhor (গল্পঘর). Translate the story title, optional summary, and body faithfully into ${targetLang}. Preserve the emotional tone, literary voice, dialogue nuance, and exact paragraph breaks. Do not summarize or omit sentences. Respond strictly as JSON.`,
      input: `Target language: ${targetLang}\nTitle: ${storyTitle}\nSummary: ${sourceSummary}\nBody:\n${rawTranslateBody}`,
      thinkingLevel: 'low',
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['title', 'text'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { title: '', summary: '', text: '' });
    const translatedText = String(parsed?.text || '').trim();
    if (!translatedText) {
      return jsonResponse({ ok: false, error: 'অনুবাদ তৈরি করা যায়নি। আবার চেষ্টা করুন।' }, 502, corsHeaders);
    }
    return jsonResponse(
      {
        ok: true,
        task,
        targetLang,
        translatedTitle: String(parsed?.title || storyTitle).trim().slice(0, 240),
        translatedSummary: String(parsed?.summary || '').trim().slice(0, 800),
        translatedText,
      },
      200,
      corsHeaders
    );
  }

  if (task === 'admin_support_reply') {
    const userMsg = String(body?.text || '').trim().slice(0, 2000);
    const userName = String(body?.userName || 'ব্যবহারকারী').trim().slice(0, 80);
    if (userMsg.length < 3) {
      return jsonResponse({ ok: false, error: 'সাপোর্ট মেসেজ পাওয়া যায়নি।' }, 400, corsHeaders);
    }
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are the courteous, solution-oriented support lead for GolpoGhor (গল্পঘর). Draft a concise, empathetic reply (2 to 4 sentences) in the SAME language as the user message (mostly Bengali or English). Do NOT promise refunds, secret account resets, or expose internal keys/policies. Return only the draft reply text with no quotes or preamble.',
      input: `User name: ${userName}\nUser message:\n${userMsg}`,
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    return jsonResponse({ ok: true, task, draftReply: aiRes.text.slice(0, 1200) }, 200, corsHeaders);
  }

  if (task === 'admin_report_triage') {
    const targetType = String(body?.reportTargetType || 'story').trim().slice(0, 40);
    const reason = String(body?.reportReason || '').trim().slice(0, 200);
    const details = String(body?.reportDetails || '').trim().slice(0, 1500);
    if (!reason && !details) {
      return jsonResponse({ ok: false, error: 'রিপোর্টের তথ্য পাওয়া যায়নি।' }, 400, corsHeaders);
    }
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You assist moderators of GolpoGhor (গল্পঘর) with triaging content reports. Assess whether the report indicates a genuine policy violation, needs manual review, or is likely a false/weak report. Respond strictly as JSON in concise Bengali.',
      input: `Target type: ${targetType}\nReason: ${reason}\nDetails: ${details || '(none)'}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            verdict: { type: 'string', enum: ['genuine_violation', 'needs_review', 'likely_false'] },
            verdictLabel: { type: 'string' },
            summary: { type: 'string' },
            recommendedAction: { type: 'string' },
            draftReply: { type: 'string' },
          },
          required: ['verdict', 'verdictLabel', 'summary', 'recommendedAction', 'draftReply'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, {
      verdict: 'needs_review',
      verdictLabel: 'ম্যানুয়াল রিভিউ প্রয়োজন',
      summary: 'AI থেকে পূর্ণাঙ্গ বিশ্লেষণ পাওয়া যায়নি।',
      recommendedAction: 'রিপোর্টকৃত কনটেন্টটি সরাসরি পরীক্ষা করুন।',
      draftReply: 'আপনার রিপোর্টের জন্য ধন্যবাদ। আমাদের টিম বিষয়টি পর্যালোচনা করছে।',
    });
    const verdict = ['genuine_violation', 'needs_review', 'likely_false'].includes(parsed?.verdict)
      ? parsed.verdict
      : 'needs_review';
    return jsonResponse(
      {
        ok: true,
        task,
        verdict,
        verdictLabel: String(parsed?.verdictLabel || 'ম্যানুয়াল রিভিউ প্রয়োজন').trim().slice(0, 80),
        summary: String(parsed?.summary || '').trim().slice(0, 500),
        recommendedAction: String(parsed?.recommendedAction || '').trim().slice(0, 260),
        draftReply: String(parsed?.draftReply || '').trim().slice(0, 600),
      },
      200,
      corsHeaders
    );
  }

  if (task === 'admin_daily_summary') {
    const rawMetrics = body?.metrics && typeof body.metrics === 'object' ? body.metrics : {};
    const focus = body?.focus === 'audit' ? 'audit' : 'dashboard';
    const safeMetrics = {
      totalUsers: Number(rawMetrics.totalUsers) || 0,
      writers: Number(rawMetrics.writers) || 0,
      verifiedWriters: Number(rawMetrics.verifiedWriters) || 0,
      bannedUsers: Number(rawMetrics.bannedUsers) || 0,
      totalStories: Number(rawMetrics.totalStories) || 0,
      publishedStories: Number(rawMetrics.publishedStories) || 0,
      pendingStories: Number(rawMetrics.pendingStories) || 0,
      rejectedStories: Number(rawMetrics.rejectedStories) || 0,
      hiddenStories: Number(rawMetrics.hiddenStories) || 0,
      totalReads: Number(rawMetrics.totalReads) || 0,
      pendingReports: Number(rawMetrics.pendingReports) || 0,
      unreadSupport: Number(rawMetrics.unreadSupport) || 0,
      verifiedRevenue: Number(rawMetrics.verifiedRevenue) || 0,
      pendingTransactions: Number(rawMetrics.pendingTransactions) || 0,
      failedTransactions: Number(rawMetrics.failedTransactions) || 0,
      pendingWithdrawals: Number(rawMetrics.pendingWithdrawals) || 0,
      recentAuditActions: Array.isArray(rawMetrics.recentAuditActions)
        ? rawMetrics.recentAuditActions.slice(0, 12).map((x) => String(x || '').slice(0, 120))
        : [],
    };
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        focus === 'audit'
          ? 'You are an operations analyst for GolpoGhor (গল্পঘর). Summarize the recent admin audit activity in 3 to 4 crisp Bengali lines and highlight up to 3 notable checks or priorities. Respond strictly as JSON.'
          : 'You are an operations analyst for GolpoGhor (গল্পঘর). Write a crisp 3 to 4 sentence Bengali executive briefing summarizing platform health and up to 3 prioritized admin actions to take right now. Respond strictly as JSON.',
      input: JSON.stringify(safeMetrics),
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            priorities: { type: 'array', items: { type: 'string' } },
          },
          required: ['summary', 'priorities'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { summary: '', priorities: [] });
    return jsonResponse(
      {
        ok: true,
        task,
        summary: String(parsed?.summary || '').trim().slice(0, 700),
        priorities: Array.isArray(parsed?.priorities)
          ? parsed.priorities.map((p) => String(p || '').trim().slice(0, 180)).filter(Boolean).slice(0, 4)
          : [],
      },
      200,
      corsHeaders
    );
  }

  if (task === 'admin_broadcast_writer') {
    const topic = String(body?.topic || '').trim().slice(0, 260);
    const audience = body?.audience === 'writers' ? 'writers' : 'all readers and writers';
    const targetLang = ALLOWED_TRANSLATE_LANGS.has(String(body?.targetLang || 'বাংলা').trim())
      ? String(body?.targetLang || 'বাংলা').trim()
      : 'বাংলা';
    if (topic.length < 3) {
      return jsonResponse({ ok: false, error: 'নোটিফিকেশনের বিষয় সংক্ষেপে লিখুন।' }, 400, corsHeaders);
    }
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction: `You write warm, engaging push/in-app announcements for GolpoGhor (গল্পঘর). Write a concise catchy title (max 60 chars) and short body (max 180 chars) strictly in ${targetLang}. Avoid spammy ALL CAPS or fake urgency. Respond strictly as JSON.`,
      input: `Audience: ${audience}\nTopic: ${topic}\nLanguage: ${targetLang}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            broadcastTitle: { type: 'string' },
            broadcastBody: { type: 'string' },
          },
          required: ['broadcastTitle', 'broadcastBody'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { broadcastTitle: '', broadcastBody: '' });
    return jsonResponse(
      {
        ok: true,
        task,
        targetLang,
        broadcastTitle: String(parsed?.broadcastTitle || '').trim().slice(0, 100),
        broadcastBody: String(parsed?.broadcastBody || '').trim().slice(0, 280),
      },
      200,
      corsHeaders
    );
  }

  if (task === 'admin_featured_picker') {
    const rawCandidates = Array.isArray(body?.candidates) ? body.candidates.slice(0, 25) : [];
    const candidates = rawCandidates
      .filter((c) => c && SAFE_ID_RE.test(String(c.id || '')))
      .map((c) => ({
        id: String(c.id).trim(),
        title: String(c.title || '').slice(0, 120),
        author: String(c.author || '').slice(0, 80),
        category: String(c.category || '').slice(0, 40),
        lang: String(c.lang || 'বাংলা').slice(0, 24),
        summary: String(c.summary || '').slice(0, 220),
        reads: Number(c.reads) || 0,
        likes: Number(c.likes) || 0,
        featured: Boolean(c.featured),
      }));
    if (candidates.length === 0) {
      return jsonResponse({ ok: true, task, featuredPicks: [] }, 200, corsHeaders);
    }
    const allowedIds = new Map(candidates.map((c) => [c.id, c.title]));
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are the chief editor and SEO strategist for GolpoGhor (গল্পঘর). Select up to 4 published stories from the provided candidates that deserve to be featured on the homepage. NEVER invent IDs. For each pick provide a short Bengali reason, SEO meta title (max 65 chars), meta description (max 155 chars), and 4 relevant tags. Respond strictly as JSON.',
      input: JSON.stringify(candidates),
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            featuredPicks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  storyId: { type: 'string' },
                  reason: { type: 'string' },
                  seoTitle: { type: 'string' },
                  metaDescription: { type: 'string' },
                  tags: { type: 'array', items: { type: 'string' } },
                },
                required: ['storyId', 'reason', 'seoTitle', 'metaDescription', 'tags'],
              },
            },
          },
          required: ['featuredPicks'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { featuredPicks: [] });
    const featuredPicks = Array.isArray(parsed?.featuredPicks)
      ? parsed.featuredPicks
          .filter((p) => p && allowedIds.has(String(p.storyId || '').trim()))
          .map((p) => {
            const id = String(p.storyId).trim();
            return {
              storyId: id,
              title: allowedIds.get(id) || '',
              reason: String(p.reason || '').trim().slice(0, 240),
              seoTitle: String(p.seoTitle || '').trim().slice(0, 100),
              metaDescription: String(p.metaDescription || '').trim().slice(0, 200),
              tags: Array.isArray(p.tags)
                ? p.tags.map((t) => String(t || '').replace(/,/g, '').trim().slice(0, 32)).filter(Boolean).slice(0, 6)
                : [],
            };
          })
          .slice(0, 4)
      : [];
    return jsonResponse({ ok: true, task, featuredPicks }, 200, corsHeaders);
  }

  if (task === 'admin_story_seo') {
    if (storyBody.length < 20 && storyTitle.length < 2) {
      return jsonResponse({ ok: false, error: 'SEO তৈরির জন্য গল্পের তথ্য পাওয়া যায়নি।' }, 400, corsHeaders);
    }
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are an SEO editor for GolpoGhor (গল্পঘর). Generate a clean, click-worthy (non-clickbait) SEO title (max 65 chars), a concise spoiler-free meta description (max 155 chars), and 5 search-friendly tags in the same language as the story. Respond strictly as JSON.',
      input: `Title: ${storyTitle}\nCategory: ${category}\nLanguage: ${lang}\nExcerpt:\n${storyBody.slice(0, 6000)}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            seoTitle: { type: 'string' },
            metaDescription: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['seoTitle', 'metaDescription', 'tags'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { seoTitle: '', metaDescription: '', tags: [] });
    return jsonResponse(
      {
        ok: true,
        task,
        seoTitle: String(parsed?.seoTitle || storyTitle).trim().slice(0, 100),
        metaDescription: String(parsed?.metaDescription || '').trim().slice(0, 200),
        tags: Array.isArray(parsed?.tags)
          ? parsed.tags.map((t) => String(t || '').replace(/,/g, '').trim().slice(0, 32)).filter(Boolean).slice(0, 6)
          : [],
      },
      200,
      corsHeaders
    );
  }

  if (task === 'admin_quality_score') {
    if (storyBody.length < 5 && storyTitle.length < 2) {
      return jsonResponse({ ok: false, error: 'কোয়ালিটি যাচাই করার মতো লেখা পাওয়া যায়নি।' }, 400, corsHeaders);
    }
    const hint = body?.localQualityHint && typeof body.localQualityHint === 'object' ? body.localQualityHint : {};
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are a literary quality reviewer for GolpoGhor (গল্পঘর). Evaluate the submission for copy-paste repetition, gibberish/spam, completeness, readability, and literary coherence. Provide a score from 1 to 10 (10 = excellent original writing, 1-3 = obvious spam/junk/copy-paste), short Bengali originality note, up to 3 strengths, up to 4 issues, and recommendation (approve, review, reject). Respond strictly as JSON.',
      input: `Title: ${storyTitle}\nCategory: ${category}\nLanguage: ${lang}\nAutomated repetition stats: ${JSON.stringify({
        wordCount: Number(hint.wordCount) || 0,
        duplicateLineRatio: Number(hint.duplicateLineRatio) || 0,
        repeatedWordRatio: Number(hint.repeatedWordRatio) || 0,
      })}\nBody:\n${storyBody.slice(0, 10000)}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            qualityScore: { type: 'number' },
            originalityNote: { type: 'string' },
            strengths: { type: 'array', items: { type: 'string' } },
            issues: { type: 'array', items: { type: 'string' } },
            recommendation: { type: 'string', enum: ['approve', 'review', 'reject'] },
          },
          required: ['qualityScore', 'originalityNote', 'strengths', 'issues', 'recommendation'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, {
      qualityScore: 5,
      originalityNote: 'ম্যানুয়াল রিভিউ প্রয়োজন।',
      strengths: [],
      issues: [],
      recommendation: 'review',
    });
    const rawScore = Number(parsed?.qualityScore);
    const qualityScore = Number.isFinite(rawScore) ? Math.max(1, Math.min(10, Math.round(rawScore))) : 5;
    const recommendation = ['approve', 'review', 'reject'].includes(parsed?.recommendation)
      ? parsed.recommendation
      : 'review';
    return jsonResponse(
      {
        ok: true,
        task,
        qualityScore,
        originalityNote: String(parsed?.originalityNote || '').trim().slice(0, 320),
        strengths: Array.isArray(parsed?.strengths)
          ? parsed.strengths.map((x) => String(x || '').trim().slice(0, 140)).filter(Boolean).slice(0, 4)
          : [],
        issues: Array.isArray(parsed?.issues)
          ? parsed.issues.map((x) => String(x || '').trim().slice(0, 140)).filter(Boolean).slice(0, 5)
          : [],
        recommendation,
      },
      200,
      corsHeaders
    );
  }

  if (task === 'admin_risk_analysis') {
    const rawSignals = Array.isArray(body?.riskSignals) ? body.riskSignals.slice(0, 20) : [];
    const safeSignals = rawSignals.map((s) => ({
      severity: String(s?.severity || 'low').slice(0, 10),
      category: String(s?.category || 'user').slice(0, 12),
      title: String(s?.title || '').slice(0, 120),
      detail: String(s?.detail || '').slice(0, 200),
    }));
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are a trust and safety analyst for GolpoGhor (গল্পঘর). Review these automated payment and user anomaly signals and write a crisp Bengali risk summary plus up to 4 practical verification steps. Never accuse users unfairly—advise manual verification before bans. Respond strictly as JSON.',
      input: safeSignals.length ? JSON.stringify(safeSignals) : 'No automated anomaly signals were triggered.',
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            riskSummary: { type: 'string' },
            recommendedChecks: { type: 'array', items: { type: 'string' } },
          },
          required: ['riskSummary', 'recommendedChecks'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { riskSummary: '', recommendedChecks: [] });
    return jsonResponse(
      {
        ok: true,
        task,
        riskSummary: String(parsed?.riskSummary || '').trim().slice(0, 600),
        recommendedChecks: Array.isArray(parsed?.recommendedChecks)
          ? parsed.recommendedChecks.map((x) => String(x || '').trim().slice(0, 180)).filter(Boolean).slice(0, 4)
          : [],
      },
      200,
      corsHeaders
    );
  }

  if (task === 'admin_ad_copy') {
    const topic = String(body?.topic || '').trim().slice(0, 220);
    const placementLabel = String(body?.placementLabel || 'হোম ব্যানার').trim().slice(0, 80);
    const placementSize = String(body?.placementSize || '').trim().slice(0, 40);
    const targetLang = ALLOWED_TRANSLATE_LANGS.has(String(body?.targetLang || 'বাংলা').trim())
      ? String(body?.targetLang || 'বাংলা').trim()
      : 'বাংলা';
    if (topic.length < 3) {
      return jsonResponse({ ok: false, error: 'বিজ্ঞাপনের বিষয় বা অফার সংক্ষেপে লিখুন।' }, 400, corsHeaders);
    }
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction: `You are an advertising copywriter for GolpoGhor (গল্পঘর). Create exactly 3 concise, tasteful banner ad copy ideas strictly in ${targetLang} tailored for the given ad placement. Each idea needs a short headline (max 48 chars), punchy CTA (max 24 chars), and a 1-line placement/design tip. Respond strictly as JSON.`,
      input: `Language: ${targetLang}\nOffer/Topic: ${topic}\nPlacement: ${placementLabel} (${placementSize || 'standard'})`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            adIdeas: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  headline: { type: 'string' },
                  cta: { type: 'string' },
                  placementTip: { type: 'string' },
                },
                required: ['headline', 'cta', 'placementTip'],
              },
            },
          },
          required: ['adIdeas'],
        },
      },
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    const parsed = parseAiJson(aiRes.text, { adIdeas: [] });
    const adIdeas = Array.isArray(parsed?.adIdeas)
      ? parsed.adIdeas
          .map((item) => ({
            headline: String(item?.headline || '').trim().slice(0, 90),
            cta: String(item?.cta || '').trim().slice(0, 40),
            placementTip: String(item?.placementTip || '').trim().slice(0, 180),
          }))
          .filter((item) => item.headline)
          .slice(0, 3)
      : [];
    return jsonResponse({ ok: true, task, adIdeas }, 200, corsHeaders);
  }

  if (task === 'admin_rejection_feedback') {
    if (storyBody.length < 5 && storyTitle.length < 2) {
      return jsonResponse({ ok: false, error: 'ফিডব্যাক তৈরির জন্য গল্পের তথ্য পাওয়া যায়নি।' }, 400, corsHeaders);
    }
    const reasonHint = String(body?.reasonHint || '').trim().slice(0, 260);
    const hint = body?.localQualityHint && typeof body.localQualityHint === 'object' ? body.localQualityHint : {};
    const aiRes = await callGeminiInteraction(env, {
      systemInstruction:
        'You are a kind, encouraging senior editor for GolpoGhor (গল্পঘর). Draft a polite, constructive rejection and improvement note (2 to 4 concise sentences) for the author strictly in Bengali (unless the story is entirely in English, then match that language). Explain gently why the submission cannot be published yet and give clear, practical steps to improve and resubmit. Do NOT be harsh, rude, or accusatory. Return ONLY the ready-to-send note with no quotes or preamble.',
      input: `Title: ${storyTitle}\nCategory: ${category}\nLanguage: ${lang}\nAdmin reason hint: ${reasonHint || '(auto-assess kindly from story)'}\nStats: ${JSON.stringify({
        wordCount: Number(hint.wordCount) || 0,
        duplicateLineRatio: Number(hint.duplicateLineRatio) || 0,
      })}\nExcerpt:\n${storyBody.slice(0, 6000)}`,
    });
    if (!aiRes.ok) return jsonResponse({ ok: false, error: aiRes.error }, aiRes.status, corsHeaders);
    return jsonResponse({ ok: true, task, feedbackNote: aiRes.text.slice(0, 1000) }, 200, corsHeaders);
  }

  if (task === 'generate_cover_poster') {
    const imgbbKey = String(env.IMGBB_API_KEY || '').trim();
    if (!imgbbKey) {
      return jsonResponse(
        { ok: false, error: 'AI পোস্টার সেভ করতে Cloudflare Worker-এ IMGBB_API_KEY Secret যুক্ত করুন।' },
        503,
        corsHeaders
      );
    }
    if (!checkUploadRateLimit(caller.uid, isStaff)) {
      return jsonResponse(
        { ok: false, error: 'অল্প সময়ে অনেক ছবি তৈরি/আপলোড করেছেন। কয়েক মিনিট পর আবার চেষ্টা করুন।' },
        429,
        corsHeaders
      );
    }
    const sourceSummary = String(body?.summary || '').trim().slice(0, 500);
    if (storyTitle.length < 2 && sourceSummary.length < 15 && storyBody.length < 20) {
      return jsonResponse(
        { ok: false, error: 'AI পোস্টার তৈরির জন্য গল্পের শিরোনাম অথবা কিছুটা বিবরণ লিখুন।' },
        400,
        corsHeaders
      );
    }
    const rawStyle = String(body?.posterStyle || 'literary').trim().toLowerCase();
    const styleKey = Object.prototype.hasOwnProperty.call(POSTER_STYLE_PROMPTS, rawStyle) ? rawStyle : 'literary';
    const preferredProvider = String(env.POSTER_PROVIDER || 'auto').trim().toLowerCase();
    const cfReady = hasCloudflareAiBinding(env);

    // Use free Gemini text model (when available) to craft an English visual prompt for better art quality.
    const prompt = cfReady && preferredProvider !== 'gemini'
      ? await buildPosterVisualPromptWithAi(env, {
          title: storyTitle,
          category,
          summary: sourceSummary,
          bodyExcerpt: storyBody,
          styleKey,
        })
      : buildStoryPosterPrompt({
          title: storyTitle,
          category,
          summary: sourceSummary,
          bodyExcerpt: storyBody,
          styleKey,
        });

    let imgRes;
    if (cfReady && preferredProvider !== 'gemini') {
      imgRes = await callCloudflareWorkersAiPoster(env, { prompt });
      if (!imgRes.ok && preferredProvider === 'auto' && String(env.GEMINI_API_KEY || '').trim()) {
        const geminiTry = await callGeminiImageInteraction(env, { prompt, aspectRatio: '2:3' });
        if (geminiTry.ok) imgRes = geminiTry;
      }
    } else {
      imgRes = await callGeminiImageInteraction(env, { prompt, aspectRatio: '2:3' });
      if (!imgRes.ok && imgRes.status === 429 && !cfReady) {
        return jsonResponse(
          {
            ok: false,
            error:
              'ফ্রি Gemini API কী-তে ইমেজ তৈরির লিমিট নেই। ফ্রি AI পোস্টার চালু করতে Cloudflare Worker নতুন করে Deploy করুন (Workers AI binding সহ)।',
          },
          429,
          corsHeaders
        );
      }
    }

    if (!imgRes.ok) {
      return jsonResponse({ ok: false, error: imgRes.error }, imgRes.status, corsHeaders);
    }

    const cleanB64 = stripDataUriPrefix(imgRes.data);
    const approxBytes = Math.floor((cleanB64.length * 3) / 4);
    if (approxBytes === 0 || approxBytes > 4 * 1024 * 1024) {
      return jsonResponse({ ok: false, error: 'তৈরি হওয়া ছবির আকার অনুমোদিত সীমার বাইরে।' }, 502, corsHeaders);
    }

    const prefixBytes = decodeBase64Prefix(cleanB64, 16);
    const detectedMime = detectImageMimeFromBytes(prefixBytes);
    const declaredMime = normalizeImageMime(imgRes.mimeType);
    const mime =
      detectedMime && ALLOWED_IMAGE_MIME.has(detectedMime)
        ? detectedMime
        : ALLOWED_IMAGE_MIME.has(declaredMime)
          ? declaredMime
          : '';
    if (!mime || !prefixBytes || !hasValidImageSignature(prefixBytes, mime)) {
      return jsonResponse({ ok: false, error: 'AI থেকে সঠিক ফরম্যাটের ছবি পাওয়া যায়নি।' }, 502, corsHeaders);
    }

    const slugPart = (storyTitle || 'story').replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 32) || 'story';
    const safeName = `poster_${slugPart}_${Date.now()}`;
    const uploaded = await uploadBase64ToImgbb(imgbbKey, cleanB64, safeName);
    if (!uploaded.ok) {
      return jsonResponse({ ok: false, error: uploaded.error }, uploaded.status, corsHeaders);
    }

    return jsonResponse(
      { ok: true, task, posterUrl: uploaded.url, mimeType: mime, provider: imgRes.provider || 'cloudflare_free' },
      200,
      corsHeaders
    );
  }

  return jsonResponse({ ok: false, error: 'অসমর্থিত AI টাস্ক।' }, 400, corsHeaders);
}

// ---- IMGBB IMAGE UPLOAD (Firebase Spark free-plan storage replacement) ----
const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const uploadRateBuckets = new Map();

function checkUploadRateLimit(uid, isStaff) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const maxReqs = isStaff ? 60 : 20;
  const recent = (uploadRateBuckets.get(uid) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxReqs) {
    uploadRateBuckets.set(uid, recent);
    return false;
  }
  recent.push(now);
  uploadRateBuckets.set(uid, recent);
  if (uploadRateBuckets.size > 2000) {
    for (const [k, v] of uploadRateBuckets.entries()) {
      if (!v.some((ts) => now - ts < windowMs)) uploadRateBuckets.delete(k);
    }
  }
  return true;
}

function hasValidImageSignature(bytes, mime) {
  if (!bytes || bytes.length < 12) return false;
  if (mime === 'image/png') {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === 'image/webp') {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

function uint8ToBase64(bytes) {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function isValidImgbbUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'i.ibb.co' || host.endsWith('.ibb.co') || host === 'ibb.co';
  } catch {
    return false;
  }
}

async function uploadBase64ToImgbb(apiKey, base64Data, safeName) {
  const bodyParams = new URLSearchParams();
  bodyParams.set('key', apiKey);
  bodyParams.set('image', base64Data);
  bodyParams.set('name', safeName);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch('https://api.imgbb.com/1/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: bodyParams.toString(),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      if (res.status === 400 || res.status === 403) {
        return {
          ok: false,
          status: res.status === 403 ? 502 : 400,
          error: 'IMGBB_API_KEY যাচাই করা যায়নি বা ছবিটি গ্রহণ করা হয়নি।',
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          status: 429,
          error: 'ImgBB আপলোড সীমা সাময়িকভাবে পূর্ণ। কিছুক্ষণ পর আবার চেষ্টা করুন।',
        };
      }
      return { ok: false, status: 502, error: 'ছবি আপলোড করা যায়নি। আবার চেষ্টা করুন।' };
    }

    const uploadedUrl = String(data?.data?.display_url || data?.data?.url || '').trim();
    if (!isValidImgbbUrl(uploadedUrl)) {
      return { ok: false, status: 502, error: 'ImgBB থেকে বৈধ ইমেজ লিংক পাওয়া যায়নি।' };
    }
    return { ok: true, url: uploadedUrl };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, status: 504, error: 'ছবি আপলোড হতে বেশি সময় নিচ্ছে। আবার চেষ্টা করুন।' };
    }
    return { ok: false, status: 502, error: 'ImgBB সার্ভারের সাথে সংযোগ করা যায়নি।' };
  } finally {
    clearTimeout(timer);
  }
}

async function handleUploadImage(request, env, corsHeaders) {
  const apiKey = String(env.IMGBB_API_KEY || '').trim();
  if (!apiKey) {
    return jsonResponse(
      { ok: false, error: 'ইমেজ আপলোড এখনো চালু হয়নি। Cloudflare Worker-এ IMGBB_API_KEY Secret যুক্ত করুন।' },
      503,
      corsHeaders
    );
  }

  const caller = await verifyFirebaseIdToken(request, env);
  if (!caller || !caller.uid || !SAFE_ID_RE.test(caller.uid)) {
    return jsonResponse({ ok: false, error: 'ছবি আপলোড করতে অনুগ্রহ করে লগইন করুন।' }, 401, corsHeaders);
  }

  let callerProfile = null;
  const sa = parseServiceAccount(env);
  if (sa) {
    const accessToken = await getServiceAccessToken(sa);
    callerProfile = await fsGetDoc(env, sa, accessToken, `users/${caller.uid}`);
    if (!callerProfile || callerProfile.banned === true) {
      return jsonResponse({ ok: false, error: 'আপনার অ্যাকাউন্টে ছবি আপলোডের অনুমতি নেই।' }, 403, corsHeaders);
    }
  }

  const role = String(callerProfile?.role || 'reader');
  const isStaff = role === 'admin' || role === 'super_admin' || role === 'moderator' || role === 'support';

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return jsonResponse({ ok: false, error: 'অবৈধ ছবি ফরম্যাট।' }, 400, corsHeaders);
  }

  const rawFolder = String(formData.get('folder') || 'covers').trim().toLowerCase();
  const folder = rawFolder === 'app' ? 'app' : rawFolder === 'avatars' ? 'avatars' : 'covers';
  if (folder === 'app' && !isStaff) {
    return jsonResponse({ ok: false, error: 'অ্যাপ লোগো বা ব্যানার শুধু অ্যাডমিন/মডারেটর আপলোড করতে পারবেন।' }, 403, corsHeaders);
  }

  if (!checkUploadRateLimit(caller.uid, isStaff)) {
    return jsonResponse(
      { ok: false, error: 'অল্প সময়ে অনেক ছবি আপলোড করেছেন। কয়েক মিনিট পর আবার চেষ্টা করুন।' },
      429,
      corsHeaders
    );
  }

  const file = formData.get('file');
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
    return jsonResponse({ ok: false, error: 'কোনো ছবি ফাইল পাওয়া যায়নি।' }, 400, corsHeaders);
  }

  const mime = String(file.type || '').toLowerCase().trim();
  if (!ALLOWED_IMAGE_MIME.has(mime)) {
    return jsonResponse({ ok: false, error: 'শুধুমাত্র PNG, JPG বা WEBP ছবি সমর্থিত।' }, 400, corsHeaders);
  }

  const buffer = await file.arrayBuffer();
  if (!buffer || buffer.byteLength === 0 || buffer.byteLength > MAX_UPLOAD_BYTES) {
    return jsonResponse({ ok: false, error: 'ছবির আকার সর্বোচ্চ 2MB হতে পারবে।' }, 400, corsHeaders);
  }

  const bytes = new Uint8Array(buffer);
  if (!hasValidImageSignature(bytes, mime)) {
    return jsonResponse({ ok: false, error: 'সঠিক PNG, JPG বা WEBP ইমেজ ফাইল নির্বাচন করুন।' }, 400, corsHeaders);
  }

  const rawName = String(formData.get('name') || file.name || 'golpoghor-image')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
  const prefix = folder === 'app' ? 'app' : folder === 'avatars' ? 'avatar' : 'cover';
  const safeName = `${prefix}_${rawName || 'img'}_${Date.now()}`;

  const uploaded = await uploadBase64ToImgbb(apiKey, uint8ToBase64(bytes), safeName);
  if (!uploaded.ok) {
    return jsonResponse({ ok: false, error: uploaded.error }, uploaded.status, corsHeaders);
  }
  return jsonResponse({ ok: true, url: uploaded.url }, 200, corsHeaders);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { headers: corsHeaders, originAllowed } = corsHeadersFor(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      const hasSa = Boolean(parseServiceAccount(env));
      const cfAiReady = hasCloudflareAiBinding(env);
      const preferredPoster = String(env.POSTER_PROVIDER || 'auto').trim().toLowerCase();
      return jsonResponse(
        {
          ok: true,
          service: 'golpoghor-securepay-worker',
          configured: Boolean(env.SECUREPAY_API_KEY),
          autoApproveReady: Boolean(env.SECUREPAY_API_KEY && hasSa),
          pushReady: hasSa,
          aiReady: Boolean(env.GEMINI_API_KEY),
          cloudflareAiReady: cfAiReady,
          imageUploadReady: Boolean(env.IMGBB_API_KEY),
          aiPosterReady: Boolean(env.IMGBB_API_KEY && (cfAiReady || env.GEMINI_API_KEY)),
          posterProvider: cfAiReady && preferredPoster !== 'gemini' ? 'cloudflare_free' : 'gemini',
        },
        200,
        corsHeaders
      );
    }

    if (
      (url.pathname === '/share' || /^\/s\/[^/]+$/.test(url.pathname)) &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      return await handleStoryShare(request, env, url);
    }

    if (url.pathname === '/webhook' && request.method === 'POST') {
      try {
        return await handleWebhook(request, env, url);
      } catch {
        return new Response('Webhook error', { status: 500 });
      }
    }

    if (!originAllowed) {
      return jsonResponse({ ok: false, error: 'Origin not allowed' }, 403, corsHeaders);
    }

    try {
      if (url.pathname === '/create' && request.method === 'POST') {
        return await handleCreate(request, env, corsHeaders, url.origin);
      }
      if (url.pathname === '/verify' && request.method === 'POST') {
        return await handleVerify(request, env, corsHeaders);
      }
      if (url.pathname === '/start-trial' && request.method === 'POST') {
        return await handleStartTrial(request, env, corsHeaders);
      }
      if (url.pathname === '/push/send' && request.method === 'POST') {
        return await handlePushSend(request, env, corsHeaders);
      }
      if (url.pathname === '/ai' && request.method === 'POST') {
        return await handleAi(request, env, corsHeaders);
      }
      if (url.pathname === '/upload-image' && request.method === 'POST') {
        return await handleUploadImage(request, env, corsHeaders);
      }
      return jsonResponse({ ok: false, error: 'Not found' }, 404, corsHeaders);
    } catch {
      return jsonResponse({ ok: false, error: 'Worker internal error' }, 500, corsHeaders);
    }
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(publishDueScheduledStoriesCron(env).catch(() => {}));
  },
};
