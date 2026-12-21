import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

initializeApp();
const db = getFirestore();

/**
 * 1) Payment Gateway Webhook Verification Architecture (bKash / Nagad / SSLCommerz Cards)
 *
 * CRITICAL SECURITY NOTES:
 * - Store merchant secrets strictly in Firebase Secret Manager (defineSecret) or process.env.
 * - NEVER trust frontend payment success callbacks.
 * - Always verify provider signature / transaction query API before marking a transaction `verified`.
 * - Use idempotency (txSnap.data().status === 'verified') to prevent double crediting.
 */
export const verifyPaymentCallback = onRequest({ cors: false }, async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || '';
  if (!webhookSecret) {
    res.status(503).json({
      error: 'Payment gateway credentials are not yet configured on the server.',
    });
    return;
  }

  // Verify provider HMAC signature before reading payload
  const signature = req.header('x-provider-signature') || '';
  if (!signature || signature !== webhookSecret) {
    // Replace with provider-specific HMAC / RSA verification for bKash, Nagad, or SSLCommerz
    res.status(401).json({ error: 'Invalid provider signature' });
    return;
  }

  const { transactionId, providerRef, status } = req.body || {};
  if (!transactionId || typeof transactionId !== 'string') {
    res.status(400).json({ error: 'Missing transactionId' });
    return;
  }

  const txRef = db.collection('transactions').doc(transactionId);

  try {
    await db.runTransaction(async (t) => {
      const snap = await t.get(txRef);
      if (!snap.exists) {
        throw new Error('NOT_FOUND');
      }
      const tx = snap.data()!;
      if (tx.status === 'verified') {
        // Idempotent no-op: already processed
        return;
      }

      if (status !== 'SUCCESS') {
        t.update(txRef, {
          status: 'failed',
          referenceId: providerRef || '',
          verifiedAt: FieldValue.serverTimestamp(),
        });
        return;
      }

      t.update(txRef, {
        status: 'verified',
        referenceId: providerRef || '',
        verifiedAt: FieldValue.serverTimestamp(),
      });

      if (tx.type === 'subscription') {
        const days = tx.targetId === 'yearly' ? 365 : 30;
        const expiry = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
        t.update(db.collection('users').doc(tx.userId), {
          membershipTier: 'premium',
          membershipExpiry: expiry,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      t.set(db.collection('notifications').doc(), {
        userId: tx.userId,
        type: 'payment',
        title: 'পেমেন্ট সফল হয়েছে',
        body: `আপনার ${tx.amount} ${tx.currency || 'BDT'} পেমেন্ট যাচাই ও সম্পন্ন হয়েছে।`,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    res.status(200).json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Server error';
    res.status(msg === 'NOT_FOUND' ? 404 : 500).json({ error: msg });
  }
});

/**
 * 2) Aggregate Story Average Rating when Reviews Change
 */
export const onReviewWritten = onDocumentWritten('stories/{storyId}/reviews/{userId}', async (event) => {
  const { storyId } = event.params;
  const reviewsSnap = await db.collection('stories').doc(storyId).collection('reviews').get();
  if (reviewsSnap.empty) {
    await db.collection('stories').doc(storyId).update({
      ratingCount: 0,
      ratingSum: 0,
      averageRating: 0,
    });
    return;
  }

  let sum = 0;
  reviewsSnap.forEach((doc) => {
    sum += Number(doc.data().rating || 0);
  });
  const count = reviewsSnap.size;
  const avg = Math.round((sum / count) * 10) / 10;

  await db.collection('stories').doc(storyId).update({
    ratingCount: count,
    ratingSum: sum,
    averageRating: avg,
  });
});

/**
 * 3) Scheduled Story Publisher (runs every 15 minutes)
 * Promotes `approved` / `scheduled` stories whose `scheduledAt` timestamp has passed.
 */
export const publishScheduledStories = onSchedule('every 15 minutes', async () => {
  const nowIso = new Date().toISOString();
  const snap = await db
    .collection('stories')
    .where('status', '==', 'scheduled')
    .where('scheduledAt', '<=', nowIso)
    .limit(50)
    .get();

  if (snap.empty) return;

  const batch = db.batch();
  snap.forEach((d) => {
    batch.update(d.ref, {
      status: 'published',
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  await batch.commit();
});
