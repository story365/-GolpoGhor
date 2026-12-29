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

  let txId = txIdInput;
  if (sa && accessToken) {
    if (txId) {
      const existing = await fsGetDoc(env, sa, accessToken, `transactions/${txId}`);
      if (!existing || existing.userId !== authUser.uid || existing.status !== 'pending_gateway') {
        return jsonResponse({ ok: false, error: 'লেনদেন রেকর্ডটি পাওয়া যায়নি।' }, 403, corsHeaders);
      }
      const patch = {};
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { headers: corsHeaders, originAllowed } = corsHeadersFor(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      const hasSa = Boolean(parseServiceAccount(env));
      return jsonResponse(
        {
          ok: true,
          service: 'golpoghor-securepay-worker',
          configured: Boolean(env.SECUREPAY_API_KEY),
          autoApproveReady: Boolean(env.SECUREPAY_API_KEY && hasSa),
          pushReady: hasSa,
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
      return jsonResponse({ ok: false, error: 'Not found' }, 404, corsHeaders);
    } catch {
      return jsonResponse({ ok: false, error: 'Worker internal error' }, 500, corsHeaders);
    }
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(publishDueScheduledStoriesCron(env).catch(() => {}));
  },
};
