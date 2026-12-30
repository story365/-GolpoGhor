import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAdminDailyMetrics,
  buildFeaturedCandidateCatalog,
  computeLocalQualitySignals,
  detectPaymentAndUserRisks,
} from './adminAiUtils';
import type { ContentReport, PaymentTransaction, Story, SupportMessage, UserProfile, WithdrawalRequest, AuditLog } from '../types';

test('computeLocalQualitySignals flags duplicate copy-paste lines and short text', () => {
  const spamStory = {
    title: 'হ',
    summary: '',
    body: [
      'এই একই লাইন বারবার কপি পেস্ট করা হচ্ছে',
      'এই একই লাইন বারবার কপি পেস্ট করা হচ্ছে',
      'এই একই লাইন বারবার কপি পেস্ট করা হচ্ছে',
      'এই একই লাইন বারবার কপি পেস্ট করা হচ্ছে',
    ].join('\n'),
  };
  const res = computeLocalQualitySignals(spamStory);
  assert.ok(res.duplicateLineRatio > 0.5);
  assert.ok(res.estimatedScore <= 4);
  assert.ok(res.warnings.length >= 2);
});

test('computeLocalQualitySignals scores clean multi-paragraph story high', () => {
  const goodStory = {
    title: 'বৃষ্টিভেজা শহরের শেষ চিঠি',
    summary: 'ঢাকার পুরনো এক গলিতে পাওয়া একটি হারানো চিঠি ঘিরে শুরু হয় রহস্যময় যাত্রা।',
    body: Array.from(
      { length: 6 },
      (_, idx) =>
        `অনুচ্ছেদ ${idx + 1}: রাতের নির্জন শহরে বৃষ্টির ছাঁট এসে লাগছিল জানালার কাঁচে, আর পুরোনো টেবিলের ওপর পড়ে থাকা খামটির ভেতরের লেখাগুলো যেন সময়কে ফিরিয়ে নিচ্ছিল বহু বছর আগের এক স্মৃতিময় সন্ধ্যায় যেখানে প্রতিটি শব্দ ছিল অদ্ভুত রহস্যে ভরা।`
    ).join('\n\n'),
  };
  const res = computeLocalQualitySignals(goodStory);
  assert.equal(res.duplicateLineRatio, 0);
  assert.ok(res.estimatedScore >= 8);
});

test('detectPaymentAndUserRisks catches duplicate TrxID, burst failures, and flagged users', () => {
  const transactions = [
    { id: 't1', userId: 'u1', userName: 'Rahim', amount: 149, referenceId: 'TRX999', status: 'pending_gateway', type: 'subscription', provider: 'bkash', currency: 'BDT' },
    { id: 't2', userId: 'u2', userName: 'Karim', amount: 149, referenceId: 'trx999', status: 'pending_gateway', type: 'subscription', provider: 'bkash', currency: 'BDT' },
    { id: 't3', userId: 'u3', userName: 'Mina', amount: 149, referenceId: 'A1', status: 'failed', type: 'subscription', provider: 'bkash', currency: 'BDT' },
    { id: 't4', userId: 'u3', userName: 'Mina', amount: 149, referenceId: 'A2', status: 'failed', type: 'subscription', provider: 'bkash', currency: 'BDT' },
    { id: 't5', userId: 'u4', userName: 'Zero', amount: 0, referenceId: 'Z1', status: 'pending_gateway', type: 'subscription', provider: 'bkash', currency: 'BDT' },
  ] as PaymentTransaction[];

  const users = [{ uid: 'u1', name: 'Rahim', role: 'reader' }] as UserProfile[];
  const stories = [
    { id: 's1', authorId: 'u9', author: 'Spammer', status: 'rejected', hiddenByAdmin: false },
    { id: 's2', authorId: 'u9', author: 'Spammer', status: 'rejected', hiddenByAdmin: true },
  ] as Story[];
  const reports = [
    { id: 'r1', targetId: 's5', reporterId: 'u8', status: 'pending' },
    { id: 'r2', targetId: 's5', reporterId: 'u7', status: 'pending' },
  ] as ContentReport[];

  const alerts = detectPaymentAndUserRisks({ transactions, users, stories, reports });
  assert.ok(alerts.some((a) => a.id === 'dup_trx_TRX999' && a.severity === 'high'));
  assert.ok(alerts.some((a) => a.id === 'burst_tx_u3'));
  assert.ok(alerts.some((a) => a.id === 'amt_tx_t5' && a.severity === 'high'));
  assert.ok(alerts.some((a) => a.id === 'user_flags_u9'));
  assert.ok(alerts.some((a) => a.id === 'rep_cluster_s5'));
});

test('buildAdminDailyMetrics and buildFeaturedCandidateCatalog aggregate safely', () => {
  const users = [
    { uid: 'u1', role: 'author', verified: true, banned: false },
    { uid: 'u2', role: 'reader', verified: false, banned: true },
  ] as UserProfile[];
  const stories = [
    { id: 's1', title: 'Hidden', status: 'published', hiddenByAdmin: true, reads: 999, likes: 10 },
    { id: 's2', title: 'Popular', status: 'published', hiddenByAdmin: false, reads: 50, likes: 20 },
    { id: 's3', title: 'Pending', status: 'pending', hiddenByAdmin: false, reads: 0, likes: 0 },
  ] as Story[];
  const reports = [{ id: 'r1', status: 'pending' }] as ContentReport[];
  const supportMessages = [{ id: 'm1', status: 'unread' }] as SupportMessage[];
  const transactions = [
    { id: 't1', status: 'verified', amount: 149 },
    { id: 't2', status: 'pending_gateway', amount: 1490 },
  ] as PaymentTransaction[];
  const withdrawals = [{ id: 'w1', status: 'pending' }] as WithdrawalRequest[];
  const auditLogs = [{ id: 'a1', action: 'approve', targetType: 'story', details: 'Published s2' }] as AuditLog[];

  const metrics = buildAdminDailyMetrics({ users, stories, reports, supportMessages, transactions, withdrawals, auditLogs });
  assert.equal(metrics.totalUsers, 2);
  assert.equal(metrics.writers, 1);
  assert.equal(metrics.bannedUsers, 1);
  assert.equal(metrics.verifiedRevenue, 149);
  assert.equal(metrics.pendingWithdrawals, 1);
  assert.equal(metrics.recentAuditActions.length, 1);

  const candidates = buildFeaturedCandidateCatalog(stories);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].id, 's2');
});
