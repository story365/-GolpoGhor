import type { CouponCode, DiscountOffer } from '../types';

export const MIN_PAYABLE_BDT = 10;
export const MAX_PROMO_PERCENT = 90;

export function normalizeCouponCode(raw: string | undefined | null): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

export function isValidCouponCode(raw: string | undefined | null): boolean {
  const code = normalizeCouponCode(raw);
  return code.length >= 3 && code.length <= 32 && /^[A-Z0-9_-]+$/.test(code);
}

export function sanitizePromoPercent(raw: number | string | undefined | null): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_PROMO_PERCENT, n));
}

export function normalizeDocKeyPart(raw: string | undefined | null): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

export function buildSubscriptionCouponId(rawCode: string): string {
  return `sub_${normalizeCouponCode(rawCode)}`;
}

export function buildSeriesCouponId(targetScopeKey: string, rawCode: string): string {
  const safeTarget = normalizeDocKeyPart(targetScopeKey) || 'story';
  return `ser_${safeTarget}_${normalizeCouponCode(rawCode)}`;
}

export function isPromoExpired(expiresAt: string | null | undefined, nowMs = Date.now()): boolean {
  const raw = String(expiresAt || '').trim();
  if (!raw) return false;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return false;
  return parsed <= nowMs;
}

export function isDiscountOfferActive(offer: DiscountOffer | null | undefined, nowMs = Date.now()): boolean {
  if (!offer || offer.active !== true) return false;
  if (sanitizePromoPercent(offer.discountPercent) < 1) return false;
  if (isPromoExpired(offer.expiresAt, nowMs)) return false;
  return true;
}

export function isCouponUsable(coupon: CouponCode | null | undefined, nowMs = Date.now()): boolean {
  if (!coupon || coupon.active !== true) return false;
  if (sanitizePromoPercent(coupon.discountPercent) < 1) return false;
  if (isPromoExpired(coupon.expiresAt, nowMs)) return false;
  const maxUses = Number(coupon.maxUses || 0);
  const usedCount = Math.max(0, Number(coupon.usedCount || 0));
  if (Number.isFinite(maxUses) && maxUses > 0 && usedCount >= maxUses) return false;
  return true;
}

export function getActiveSubscriptionDiscounts(
  offers: DiscountOffer[],
  nowMs = Date.now()
): DiscountOffer[] {
  return offers.filter((o) => o.scope === 'subscription' && isDiscountOfferActive(o, nowMs));
}

export function getBestSubscriptionDiscount(
  offers: DiscountOffer[],
  plan: 'monthly' | 'yearly',
  nowMs = Date.now()
): DiscountOffer | null {
  const matching = getActiveSubscriptionDiscounts(offers, nowMs).filter((o) => {
    const target = o.planTarget || 'all';
    return target === 'all' || target === plan;
  });
  if (!matching.length) return null;
  return matching.reduce((best, cur) =>
    sanitizePromoPercent(cur.discountPercent) > sanitizePromoPercent(best.discountPercent) ? cur : best
  );
}

export function getBestSeriesDiscount(
  offers: DiscountOffer[],
  target: { seriesKey?: string | null; storyId?: string | null },
  nowMs = Date.now()
): DiscountOffer | null {
  const sKey = String(target.seriesKey || '').trim();
  const stId = String(target.storyId || '').trim();
  const matching = offers.filter((o) => {
    if (o.scope !== 'series' || !isDiscountOfferActive(o, nowMs)) return false;
    if (sKey && o.seriesKey && o.seriesKey === sKey) return true;
    if (stId && o.storyId && o.storyId === stId) return true;
    return false;
  });
  if (!matching.length) return null;
  return matching.reduce((best, cur) =>
    sanitizePromoPercent(cur.discountPercent) > sanitizePromoPercent(best.discountPercent) ? cur : best
  );
}

export interface PriceBreakdown {
  originalAmount: number;
  discountPercent: number;
  discountAmount: number;
  discountId: string | null;
  discountTitle: string | null;
  couponCode: string | null;
  couponPercent: number;
  couponAmount: number;
  couponId: string | null;
  finalAmount: number;
  totalSaved: number;
}

export function calculatePriceBreakdown(opts: {
  basePrice: number;
  discount?: DiscountOffer | null;
  coupon?: CouponCode | null;
  nowMs?: number;
}): PriceBreakdown {
  const nowMs = opts.nowMs ?? Date.now();
  const base = Math.max(0, Math.round(Number(opts.basePrice) || 0));

  const validDiscount = opts.discount && isDiscountOfferActive(opts.discount, nowMs) ? opts.discount : null;
  const discountPercent = validDiscount ? sanitizePromoPercent(validDiscount.discountPercent) : 0;
  const afterDiscountRaw = base * (1 - discountPercent / 100);
  const afterDiscount = base > 0 ? Math.max(MIN_PAYABLE_BDT, Math.round(afterDiscountRaw)) : 0;
  const discountAmount = Math.max(0, base - afterDiscount);

  const validCoupon = opts.coupon && isCouponUsable(opts.coupon, nowMs) ? opts.coupon : null;
  const couponPercent = validCoupon ? sanitizePromoPercent(validCoupon.discountPercent) : 0;
  const afterCouponRaw = afterDiscount * (1 - couponPercent / 100);
  const finalAmount =
    afterDiscount > 0 ? Math.max(MIN_PAYABLE_BDT, Math.round(afterCouponRaw)) : 0;
  const couponAmount = Math.max(0, afterDiscount - finalAmount);

  return {
    originalAmount: base,
    discountPercent,
    discountAmount,
    discountId: validDiscount ? validDiscount.id : null,
    discountTitle: validDiscount ? validDiscount.title : null,
    couponCode: validCoupon ? normalizeCouponCode(validCoupon.code) : null,
    couponPercent,
    couponAmount,
    couponId: validCoupon ? validCoupon.id : null,
    finalAmount,
    totalSaved: Math.max(0, base - finalAmount),
  };
}

export function validateCouponForSubscription(
  coupon: CouponCode | null | undefined,
  plan: 'monthly' | 'yearly',
  nowMs = Date.now()
): { valid: boolean; reason?: string } {
  if (!coupon) return { valid: false, reason: 'কুপন কোডটি পাওয়া যায়নি।' };
  if (coupon.scope !== 'subscription') return { valid: false, reason: 'এই কুপনটি সাবস্ক্রিপশনের জন্য প্রযোজ্য নয়।' };
  if (coupon.active !== true) return { valid: false, reason: 'এই কুপন কোডটি বর্তমানে নিষ্ক্রিয়।' };
  if (isPromoExpired(coupon.expiresAt, nowMs)) return { valid: false, reason: 'এই কুপন কোডটির মেয়াদ শেষ হয়ে গেছে।' };
  const maxUses = Number(coupon.maxUses || 0);
  if (maxUses > 0 && Number(coupon.usedCount || 0) >= maxUses) {
    return { valid: false, reason: 'এই কুপন কোডটির ব্যবহারের সীমা শেষ হয়ে গেছে।' };
  }
  const target = coupon.planTarget || 'all';
  if (target !== 'all' && target !== plan) {
    return {
      valid: false,
      reason: target === 'yearly' ? 'এই কুপনটি শুধু বার্ষিক প্ল্যানের জন্য।' : 'এই কুপনটি শুধু মাসিক প্ল্যানের জন্য।',
    };
  }
  return { valid: true };
}

export function validateCouponForSeries(
  coupon: CouponCode | null | undefined,
  target: { seriesKey?: string | null; storyId?: string | null; authorId?: string | null },
  nowMs = Date.now()
): { valid: boolean; reason?: string } {
  if (!coupon) return { valid: false, reason: 'কুপন কোডটি পাওয়া যায়নি।' };
  if (coupon.scope !== 'series') return { valid: false, reason: 'এই কুপনটি পেইড সিরিজের জন্য প্রযোজ্য নয়।' };
  if (coupon.active !== true) return { valid: false, reason: 'এই কুপন কোডটি বর্তমানে নিষ্ক্রিয়।' };
  if (isPromoExpired(coupon.expiresAt, nowMs)) return { valid: false, reason: 'এই কুপন কোডটির মেয়াদ শেষ হয়ে গেছে।' };
  const maxUses = Number(coupon.maxUses || 0);
  if (maxUses > 0 && Number(coupon.usedCount || 0) >= maxUses) {
    return { valid: false, reason: 'এই কুপন কোডটির ব্যবহারের সীমা শেষ হয়ে গেছে।' };
  }
  if (target.authorId && coupon.ownerId && coupon.ownerId !== target.authorId) {
    return { valid: false, reason: 'এই কুপনটি এই লেখকের সিরিজের জন্য নয়।' };
  }
  const matchesSeries = Boolean(target.seriesKey && coupon.seriesKey && coupon.seriesKey === target.seriesKey);
  const matchesStory = Boolean(target.storyId && coupon.storyId && coupon.storyId === target.storyId);
  if (!matchesSeries && !matchesStory) {
    return { valid: false, reason: 'এই কুপনটি এই সিরিজ/গল্পের জন্য প্রযোজ্য নয়।' };
  }
  return { valid: true };
}

export function getNextSlideIndex(current: number, length: number, step = 1): number {
  if (length <= 1) return 0;
  const mod = (current + step) % length;
  return mod < 0 ? mod + length : mod;
}
