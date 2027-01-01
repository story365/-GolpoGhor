import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSeriesCouponId,
  buildSubscriptionCouponId,
  calculatePriceBreakdown,
  getActiveSubscriptionDiscounts,
  getBestSeriesDiscount,
  getBestSubscriptionDiscount,
  getNextSlideIndex,
  isValidCouponCode,
  normalizeCouponCode,
  sanitizePromoPercent,
  validateCouponForSeries,
  validateCouponForSubscription,
} from './promoUtils.ts';
import type { CouponCode, DiscountOffer } from '../types/index.ts';

const NOW = Date.parse('2027-01-01T00:00:00.000Z');
const FUTURE = '2027-02-01T00:00:00.000Z';
const PAST = '2026-12-01T00:00:00.000Z';

test('normalizeCouponCode & isValidCouponCode', () => {
  assert.equal(normalizeCouponCode('  eid-2027! '), 'EID-2027');
  assert.equal(isValidCouponCode('ab'), false);
  assert.equal(isValidCouponCode('golpo20'), true);
  assert.equal(buildSubscriptionCouponId('eid 2027!'), 'sub_EID2027');
  assert.equal(buildSeriesCouponId('writer1__my series', 'save15'), 'ser_writer1_my_series_SAVE15');
});

test('sanitizePromoPercent clamps between 0 and 90', () => {
  assert.equal(sanitizePromoPercent(-10), 0);
  assert.equal(sanitizePromoPercent(25.4), 25);
  assert.equal(sanitizePromoPercent(120), 90);
  assert.equal(sanitizePromoPercent('abc'), 0);
});

test('getBestSubscriptionDiscount filters inactive, expired, and mismatched plan offers', () => {
  const offers: DiscountOffer[] = [
    { id: '1', scope: 'subscription', title: 'Expired', discountPercent: 50, planTarget: 'all', ownerId: 'admin', active: true, expiresAt: PAST },
    { id: '2', scope: 'subscription', title: 'Inactive', discountPercent: 60, planTarget: 'all', ownerId: 'admin', active: false },
    { id: '3', scope: 'subscription', title: 'All 15%', discountPercent: 15, planTarget: 'all', ownerId: 'admin', active: true, expiresAt: FUTURE },
    { id: '4', scope: 'subscription', title: 'Yearly 30%', discountPercent: 30, planTarget: 'yearly', ownerId: 'admin', active: true },
    { id: '5', scope: 'series', title: 'Series 40%', discountPercent: 40, seriesKey: 's1', ownerId: 'w1', active: true },
  ];
  assert.equal(getActiveSubscriptionDiscounts(offers, NOW).length, 2);
  assert.equal(getBestSubscriptionDiscount(offers, 'monthly', NOW)?.id, '3');
  assert.equal(getBestSubscriptionDiscount(offers, 'yearly', NOW)?.id, '4');
});

test('getBestSeriesDiscount matches seriesKey or storyId and ignores other series', () => {
  const offers: DiscountOffer[] = [
    { id: 'd1', scope: 'series', title: 'Launch', discountPercent: 25, seriesKey: 'w1__s1', ownerId: 'w1', active: true },
    { id: 'd2', scope: 'series', title: 'Standalone', discountPercent: 15, storyId: 'st2', ownerId: 'w1', active: true },
  ];
  assert.equal(getBestSeriesDiscount(offers, { seriesKey: 'w1__s1', storyId: 'ep1' }, NOW)?.id, 'd1');
  assert.equal(getBestSeriesDiscount(offers, { storyId: 'st2' }, NOW)?.id, 'd2');
  assert.equal(getBestSeriesDiscount(offers, { seriesKey: 'w2__other', storyId: 'st9' }, NOW), null);
});

test('calculatePriceBreakdown stacks discount and coupon with minimum ৳10 floor', () => {
  const discount: DiscountOffer = {
    id: 'd1',
    scope: 'subscription',
    title: 'ঈদ ছাড়',
    discountPercent: 20,
    planTarget: 'all',
    ownerId: 'admin',
    active: true,
  };
  const coupon: CouponCode = {
    id: 'sub_SAVE10',
    code: 'SAVE10',
    scope: 'subscription',
    discountPercent: 10,
    planTarget: 'all',
    ownerId: 'admin',
    active: true,
    usedCount: 0,
  };
  const res = calculatePriceBreakdown({ basePrice: 100, discount, coupon, nowMs: NOW });
  assert.equal(res.originalAmount, 100);
  assert.equal(res.discountAmount, 20);
  assert.equal(res.couponAmount, 8);
  assert.equal(res.finalAmount, 72);
  assert.equal(res.totalSaved, 28);

  const floored = calculatePriceBreakdown({
    basePrice: 15,
    discount: { ...discount, discountPercent: 90 },
    coupon: { ...coupon, discountPercent: 90 },
    nowMs: NOW,
  });
  assert.equal(floored.finalAmount, 10);
});

test('validateCouponForSubscription & validateCouponForSeries enforce expiry, uses, plan, and owner', () => {
  const subCoupon: CouponCode = {
    id: 'sub_YEAR20',
    code: 'YEAR20',
    scope: 'subscription',
    discountPercent: 20,
    planTarget: 'yearly',
    ownerId: 'admin',
    active: true,
    maxUses: 5,
    usedCount: 4,
    expiresAt: FUTURE,
  };
  assert.equal(validateCouponForSubscription(subCoupon, 'yearly', NOW).valid, true);
  assert.equal(validateCouponForSubscription(subCoupon, 'monthly', NOW).valid, false);
  assert.equal(validateCouponForSubscription({ ...subCoupon, usedCount: 5 }, 'yearly', NOW).valid, false);
  assert.equal(validateCouponForSubscription({ ...subCoupon, expiresAt: PAST }, 'yearly', NOW).valid, false);

  const serCoupon: CouponCode = {
    id: 'ser_s1_READ15',
    code: 'READ15',
    scope: 'series',
    discountPercent: 15,
    seriesKey: 'w1__s1',
    ownerId: 'w1',
    active: true,
    usedCount: 0,
  };
  assert.equal(validateCouponForSeries(serCoupon, { seriesKey: 'w1__s1', authorId: 'w1' }, NOW).valid, true);
  assert.equal(validateCouponForSeries(serCoupon, { seriesKey: 'w1__s1', authorId: 'w2' }, NOW).valid, false);
  assert.equal(validateCouponForSeries(serCoupon, { seriesKey: 'w1__other', authorId: 'w1' }, NOW).valid, false);
});

test('getNextSlideIndex wraps cleanly forward and backward', () => {
  assert.equal(getNextSlideIndex(0, 1, 1), 0);
  assert.equal(getNextSlideIndex(0, 3, 1), 1);
  assert.equal(getNextSlideIndex(2, 3, 1), 0);
  assert.equal(getNextSlideIndex(0, 3, -1), 2);
});
