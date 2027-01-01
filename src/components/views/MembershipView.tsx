import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BadgeCheck,
  Check,
  CreditCard,
  Crown,
  Lock,
  ShieldCheck,
  Tag,
  TicketPercent,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  claimFreeTrialDirect,
  createPaymentIntent,
  lookupSubscriptionCoupon,
} from '../../firebase/service';
import {
  createGatewayPayment,
  startFreeTrialViaWorker,
  verifyGatewayPayment,
} from '../../firebase/paymentApi';
import { friendlyFirebaseError } from '../../firebase/config';
import {
  hasPremiumBadge,
  hasVerificationBadge,
  isActivePremium,
  isSafeHttpUrl,
} from '../../utils/storyUtils';
import {
  calculatePriceBreakdown,
  getBestSubscriptionDiscount,
  isValidCouponCode,
  normalizeCouponCode,
  validateCouponForSubscription,
} from '../../utils/promoUtils';
import type { CouponCode } from '../../types';

const DEFAULT_SECUREPAY_MONTHLY_URL = 'https://securepaybd.xyz/product/HU9SDZELZAGYQKCY';

export const MembershipView: React.FC = () => {
  const { user, profile, settings, discounts, requireAuth, notify, refreshProfile } = useApp();
  const [provider, setProvider] = useState<'bkash' | 'nagad' | 'card' | 'bank'>('bkash');
  const [trxId, setTrxId] = useState('');
  const [trxPlan, setTrxPlan] = useState<'monthly' | 'yearly'>('monthly');
  const [submitting, setSubmitting] = useState(false);
  const [startingTrial, setStartingTrial] = useState(false);

  // Coupon state
  const [couponInput, setCouponInput] = useState('');
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<CouponCode | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);

  const premiumActive = isActivePremium(profile);

  const monthly = settings.premiumMonthlyPrice || 149;
  const yearly = settings.premiumYearlyPrice || 1490;

  const monthlyDiscount = useMemo(
    () => getBestSubscriptionDiscount(discounts, 'monthly'),
    [discounts]
  );
  const yearlyDiscount = useMemo(
    () => getBestSubscriptionDiscount(discounts, 'yearly'),
    [discounts]
  );

  const monthlyCoupon =
    appliedCoupon && validateCouponForSubscription(appliedCoupon, 'monthly').valid
      ? appliedCoupon
      : null;
  const yearlyCoupon =
    appliedCoupon && validateCouponForSubscription(appliedCoupon, 'yearly').valid
      ? appliedCoupon
      : null;

  const monthlyPricing = useMemo(
    () =>
      calculatePriceBreakdown({
        basePrice: monthly,
        discount: monthlyDiscount,
        coupon: monthlyCoupon,
      }),
    [monthly, monthlyDiscount, monthlyCoupon]
  );
  const yearlyPricing = useMemo(
    () =>
      calculatePriceBreakdown({
        basePrice: yearly,
        discount: yearlyDiscount,
        coupon: yearlyCoupon,
      }),
    [yearly, yearlyDiscount, yearlyCoupon]
  );

  const trxPricing = trxPlan === 'monthly' ? monthlyPricing : yearlyPricing;

  const workerUrlRaw = (settings.paymentWorkerUrl || '').trim();
  const workerUrl = isSafeHttpUrl(workerUrlRaw) ? workerUrlRaw : '';
  const monthlyUrlRaw = (settings.paymentMonthlyUrl || DEFAULT_SECUREPAY_MONTHLY_URL).trim();
  const yearlyUrlRaw = (settings.paymentYearlyUrl || '').trim();
  const monthlyCheckoutUrl = isSafeHttpUrl(monthlyUrlRaw) ? monthlyUrlRaw : null;
  const yearlyCheckoutUrl = isSafeHttpUrl(yearlyUrlRaw) ? yearlyUrlRaw : null;

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeCouponCode(couponInput);
    setCouponError(null);
    if (!isValidCouponCode(code)) {
      setAppliedCoupon(null);
      setCouponError('সঠিক কুপন কোড লিখুন (কমপক্ষে ৩ অক্ষর)।');
      return;
    }
    setApplyingCoupon(true);
    try {
      const found = await lookupSubscriptionCoupon(code);
      if (!found) {
        setAppliedCoupon(null);
        setCouponError('কুপন কোডটি পাওয়া যায়নি।');
        return;
      }
      const monthlyCheck = validateCouponForSubscription(found, 'monthly');
      const yearlyCheck = validateCouponForSubscription(found, 'yearly');
      if (!monthlyCheck.valid && !yearlyCheck.valid) {
        setAppliedCoupon(null);
        setCouponError(monthlyCheck.reason || yearlyCheck.reason || 'কুপনটি ব্যবহারযোগ্য নয়।');
        return;
      }
      setAppliedCoupon(found);
      setCouponInput(code);
      notify(`"${code}" কুপন প্রয়োগ হয়েছে (-${found.discountPercent}% ছাড়)!`, 'success');
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(friendlyFirebaseError(err));
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
  };

  const handlePayNow = async (plan: 'monthly' | 'yearly') => {
    if (!requireAuth() || !user || !profile) return;
    const pricing = plan === 'monthly' ? monthlyPricing : yearlyPricing;
    const checkoutUrl = plan === 'monthly' ? monthlyCheckoutUrl : yearlyCheckoutUrl;

    setSubmitting(true);
    try {
      const txId = await createPaymentIntent({
        userId: user.uid,
        userName: profile.name,
        type: 'subscription',
        provider,
        amount: pricing.finalAmount,
        originalAmount: pricing.originalAmount,
        ...(pricing.discountPercent > 0 ? { discountPercent: pricing.discountPercent } : {}),
        ...(pricing.discountId ? { discountId: pricing.discountId } : {}),
        ...(pricing.couponCode ? { couponCode: pricing.couponCode } : {}),
        ...(pricing.couponPercent > 0 ? { couponPercent: pricing.couponPercent } : {}),
        ...(pricing.couponId ? { couponId: pricing.couponId } : {}),
        currency: 'BDT',
        targetId: plan,
      });

      if (workerUrl) {
        const gwRes = await createGatewayPayment(workerUrl, {
          type: 'subscription',
          plan,
          provider,
          targetId: plan,
          txId,
          cusName: profile.name,
          ...(pricing.couponCode ? { couponCode: pricing.couponCode } : {}),
          returnBaseUrl: `${window.location.origin}${window.location.pathname}`,
        });
        if (gwRes.ok && gwRes.payment_url) {
          window.location.assign(gwRes.payment_url);
          return;
        }
        if (gwRes.status === 400 && gwRes.error) {
          notify(gwRes.error, 'warning');
          return;
        }
        if (checkoutUrl) {
          notify('অটো-পেমেন্ট সার্ভার এখন অফলাইন, বিকল্প পেমেন্ট পেইজে নিয়ে যাওয়া হচ্ছে…', 'info');
          window.location.assign(checkoutUrl);
          return;
        }
        notify(gwRes.error || 'অটো-পেমেন্ট সার্ভার অফলাইন। ম্যানুয়ালি TrxID জমা দিন।', 'warning');
        return;
      }

      if (checkoutUrl) {
        window.location.assign(checkoutUrl);
        return;
      }

      notify(
        `পেমেন্ট অনুরোধ (${txId.slice(0, 8)}) সংরক্ষিত হয়েছে। অ্যাডমিন যাচাই করে প্রিমিয়াম চালু করবেন।`,
        'success'
      );
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartFreeTrial = async () => {
    if (!requireAuth() || !user || !profile) return;
    if (profile.freeTrialUsed) {
      return notify('আপনি ইতিমধ্যে আপনার ৩ দিনের ফ্রি ট্রায়াল ব্যবহার করেছেন।', 'warning');
    }
    if (premiumActive) {
      return notify('আপনার প্রিমিয়াম সদস্যপদ ইতিমধ্যে চালু আছে।', 'info');
    }
    setStartingTrial(true);
    let workerStatus: number | undefined;
    try {
      if (workerUrl) {
        const res = await startFreeTrialViaWorker(workerUrl);
        workerStatus = res.status;
        if (res.ok) {
          await refreshProfile();
          notify('অভিনন্দন! আপনার ৩ দিনের ফ্রি ট্রায়াল চালু হয়েছে।', 'success');
          return;
        }
        if (res.status === 409) {
          notify(res.error || 'ফ্রি ট্রায়াল ইতিমধ্যে ব্যবহৃত হয়েছে।', 'warning');
          return;
        }
      }

      await claimFreeTrialDirect(user.uid, profile?.name || user.displayName || 'Reader');
      await refreshProfile();
      notify('অভিনন্দন! আপনার ৩ দিনের ফ্রি ট্রায়াল চালু হয়েছে।', 'success');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        notify(
          workerStatus === 404
            ? 'ফ্রি ট্রায়াল চালু করতে অ্যাডমিনকে নতুন Cloudflare Worker (worker.js) অথবা Firebase-এ সর্বশেষ firestore.rules ডিপ্লয় করতে হবে।'
            : 'ফ্রি ট্রায়াল চালুর অনুমতি পাওয়া যায়নি। Firebase-এ সর্বশেষ firestore.rules ডিপ্লয় করুন অথবা Worker আপডেট করুন।',
          'error'
        );
      } else {
        notify(friendlyFirebaseError(err), 'error');
      }
    } finally {
      setStartingTrial(false);
    }
  };

  const handleSubmitTrx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireAuth() || !user || !profile) return;
    const cleanRef = trxId.trim().slice(0, 120);
    if (!cleanRef) {
      return notify('পেমেন্ট করার পর পাওয়া Transaction ID (TrxID) লিখুন।', 'warning');
    }
    setSubmitting(true);
    try {
      const txId = await createPaymentIntent({
        userId: user.uid,
        userName: profile.name,
        type: 'subscription',
        provider,
        amount: trxPricing.finalAmount,
        originalAmount: trxPricing.originalAmount,
        ...(trxPricing.discountPercent > 0 ? { discountPercent: trxPricing.discountPercent } : {}),
        ...(trxPricing.discountId ? { discountId: trxPricing.discountId } : {}),
        ...(trxPricing.couponCode ? { couponCode: trxPricing.couponCode } : {}),
        ...(trxPricing.couponPercent > 0 ? { couponPercent: trxPricing.couponPercent } : {}),
        ...(trxPricing.couponId ? { couponId: trxPricing.couponId } : {}),
        currency: 'BDT',
        targetId: trxPlan,
        referenceId: cleanRef,
      });

      if (workerUrl) {
        const res = await verifyGatewayPayment(workerUrl, cleanRef, txId);
        if (res.ok && res.autoApproved) {
          setTrxId('');
          await refreshProfile();
          notify('পেমেন্ট স্বয়ংক্রিয়ভাবে যাচাই সম্পন্ন হয়েছে! আপনার প্রিমিয়াম সদস্যপদ চালু হয়েছে।', 'success');
          return;
        }
      }

      setTrxId('');
      notify('আপনার TrxID জমা হয়েছে। অটো-যাচাই সম্পন্ন না হলে অ্যাডমিন ম্যানুয়ালি যাচাই করে প্রিমিয়াম চালু করবেন।', 'success');
    } catch (err) {
      notify(friendlyFirebaseError(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const renderBreakdown = (pricing: typeof monthlyPricing) => {
    if (pricing.totalSaved <= 0) return null;
    return (
      <div className="mt-3 rounded-xl border border-[var(--gg-brand)]/25 bg-[var(--gg-brand-soft)] p-3 text-xs space-y-1">
        <div className="flex justify-between text-[var(--gg-ink-soft)] tabular-nums">
          <span>মূল মূল্য</span>
          <span>৳{pricing.originalAmount}</span>
        </div>
        {pricing.discountPercent > 0 && (
          <div className="flex justify-between text-[var(--gg-gold)] font-semibold tabular-nums">
            <span className="truncate pr-2">{pricing.discountTitle || 'অফার ছাড়'} (-{pricing.discountPercent}%)</span>
            <span>-৳{pricing.discountAmount}</span>
          </div>
        )}
        {pricing.couponCode && pricing.couponPercent > 0 && (
          <div className="flex justify-between text-[var(--gg-brand)] font-semibold tabular-nums">
            <span>কুপন {pricing.couponCode} (-{pricing.couponPercent}%)</span>
            <span>-৳{pricing.couponAmount}</span>
          </div>
        )}
        <div className="pt-1 border-t border-[var(--gg-line)] flex justify-between font-bold text-[var(--gg-ink)] tabular-nums">
          <span>সর্বমোট প্রদেয়</span>
          <span>৳{pricing.finalAmount}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-12">
      <div className="text-center max-w-2xl mx-auto">
        <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">Commercial & Monetization</p>
        <h1 className="font-literary text-3xl md:text-4xl font-bold">গল্পঘর প্রিমিয়াম সদস্যপদ</h1>
        <p className="text-sm text-[var(--gg-muted)] mt-2 leading-relaxed">
          সম্পূর্ণ বিজ্ঞাপনমুক্ত সাইট, প্রিমিয়াম ব্যাজ, ভেরিফিকেশন ব্যাজ এবং ভবিষ্যতে লেভেল সিস্টেম চালু হলে লেভেল-আপ সুবিধা।
        </p>
      </div>

      {/* Paid Series Exclusion Notice */}
      <div className="rounded-2xl border border-[var(--gg-gold)]/45 bg-[var(--gg-gold-soft)] p-4 flex items-start gap-3">
        <Lock className="w-5 h-5 text-[var(--gg-gold)] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed">
          <strong className="text-[var(--gg-ink)]">গুরুত্বপূর্ণ তথ্য:</strong> প্রিমিয়াম সদস্যপদের মাধ্যমে{' '}
          <strong>পেইড সিরিজ বা পেইড গল্প পড়া যাবে না</strong>। পেইড সিরিজ পড়তে হলে আলাদাভাবে সেই সিরিজ কিনতে হবে।
        </p>
      </div>

      {/* SecurePay BD Checkout Notice */}
      <div className="rounded-2xl border border-[var(--gg-brand)]/35 bg-[var(--gg-brand-soft)] p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[var(--gg-brand)] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed">
          {workerUrl ? (
            <>
              <strong className="text-[var(--gg-ink)]">স্বয়ংক্রিয় পেমেন্ট চালু আছে:</strong> পছন্দের প্ল্যানে ক্লিক করলে সঠিক মূল্যসহ{' '}
              <strong>SecurePay BD</strong> পেমেন্ট পেইজে নিয়ে যাবে এবং পেমেন্ট শেষে প্রিমিয়াম স্বয়ংক্রিয়ভাবে চালু হবে।
            </>
          ) : (
            <>
              <strong className="text-[var(--gg-ink)]">সহজ পেমেন্ট:</strong> পছন্দের প্ল্যানে ক্লিক করলেই সরাসরি{' '}
              <strong>SecurePay BD</strong> পেমেন্ট পেইজে নিয়ে যাওয়া হবে। পেমেন্ট শেষ হলে নিচের ফর্মে TrxID জমা দিন—অ্যাডমিন যাচাই করলেই প্রিমিয়াম চালু হয়ে যাবে।
            </>
          )}
        </p>
      </div>

      {/* Payment Method Selector */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {(
          [
            { id: 'bkash', label: 'bKash' },
            { id: 'nagad', label: 'Nagad' },
            { id: 'card', label: 'Debit / Credit Card' },
            { id: 'bank', label: 'Bank Transfer' },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setProvider(m.id)}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
              provider === m.id
                ? 'bg-[var(--gg-brand)] text-white'
                : 'border border-[var(--gg-line)] bg-[var(--gg-surface)] text-[var(--gg-ink-soft)]'
            }`}
          >
            <CreditCard className="w-4 h-4" /> {m.label}
          </button>
        ))}
      </div>

      {/* Coupon Code Bar */}
      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-4 sm:p-5">
        <form onSubmit={handleApplyCoupon} className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2 sm:mr-auto min-w-0">
            <TicketPercent className="w-5 h-5 text-[var(--gg-brand)] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--gg-ink)]">কুপন কোড আছে?</p>
              <p className="text-xs text-[var(--gg-muted)]">কুপন প্রয়োগ করলে সাবস্ক্রিপশনে অতিরিক্ত ছাড় পাবেন।</p>
            </div>
          </div>
          {appliedCoupon ? (
            <div className="flex items-center justify-between sm:justify-start gap-2 rounded-xl border border-[var(--gg-brand)]/40 bg-[var(--gg-brand-soft)] px-3.5 py-2">
              <span className="text-xs font-bold text-[var(--gg-brand)] font-mono-num">
                {appliedCoupon.code} (-{appliedCoupon.discountPercent}%)
              </span>
              <span className="text-[11px] text-[var(--gg-ink-soft)]">
                {appliedCoupon.planTarget === 'yearly'
                  ? 'শুধু বার্ষিক'
                  : appliedCoupon.planTarget === 'monthly'
                    ? 'শুধু মাসিক'
                    : 'সব প্ল্যানে'}
              </span>
              <button
                type="button"
                onClick={handleRemoveCoupon}
                aria-label="কুপন সরান"
                className="p-0.5 rounded-full hover:bg-black/10 text-[var(--gg-ink-soft)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => {
                  setCouponInput(normalizeCouponCode(e.target.value));
                  if (couponError) setCouponError(null);
                }}
                placeholder="যেমন: EID20"
                className="flex-1 min-w-0 sm:flex-none sm:w-44 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-xs font-mono-num uppercase"
                maxLength={32}
              />
              <button
                type="submit"
                disabled={applyingCoupon || !couponInput.trim()}
                className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold hover:bg-[var(--gg-brand-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {applyingCoupon ? 'যাচাই হচ্ছে…' : 'প্রয়োগ করুন'}
              </button>
            </div>
          )}
        </form>
        {couponError && (
          <p className="mt-2 text-xs font-semibold text-[var(--gg-danger)]">{couponError}</p>
        )}
      </section>

      {/* 3-Day Free Trial Banner (1 time per user) */}
      <div className="rounded-2xl border border-[var(--gg-gold)]/45 bg-[var(--gg-gold-soft)] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-bold text-[var(--gg-ink)] inline-flex items-center gap-1.5">
            <Crown className="w-4 h-4 text-[var(--gg-gold)]" aria-hidden="true" />
            ৩ দিনের ফ্রি ট্রায়াল (প্রতি ইউজার ১ বার)
          </p>
          <p className="text-xs text-[var(--gg-ink-soft)] leading-relaxed">
            {premiumActive
              ? `আপনার প্রিমিয়াম সদস্যপদ ইতিমধ্যে চালু আছে${profile?.membershipExpiry ? ` (মেয়াদ: ${new Date(profile.membershipExpiry).toLocaleDateString('bn-BD')})` : ''}।`
              : profile?.freeTrialUsed
                ? 'আপনি ইতিমধ্যে আপনার ১ বারের ফ্রি ট্রায়াল ব্যবহার করেছেন।'
                : 'পেমেন্ট ছাড়াই ৩ দিন বিজ্ঞাপনমুক্ত সাইট, প্রিমিয়াম ব্যাজ ও ভেরিফিকেশন ব্যাজ উপভোগ করুন। (পেইড সিরিজ এতে অন্তর্ভুক্ত নয়।)'}
          </p>
          {(hasPremiumBadge(profile) || hasVerificationBadge(profile)) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {hasPremiumBadge(profile) && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--gg-surface)] border border-[var(--gg-gold)]/40 text-[var(--gg-gold)] text-[11px] font-bold">
                  <Crown className="w-3 h-3" aria-hidden="true" /> প্রিমিয়াম ব্যাজ সক্রিয়
                </span>
              )}
              {hasVerificationBadge(profile) && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--gg-surface)] border border-[var(--gg-info)]/40 text-[var(--gg-info)] text-[11px] font-bold">
                  <BadgeCheck className="w-3.5 h-3.5" aria-hidden="true" /> ভেরিফিকেশন ব্যাজ সক্রিয়
                </span>
              )}
            </div>
          )}
        </div>
        {premiumActive ? (
          <span className="px-4 py-2 rounded-xl bg-[var(--gg-brand)]/15 text-[var(--gg-brand)] text-xs font-bold shrink-0 text-center">
            প্রিমিয়াম সক্রিয়
          </span>
        ) : profile?.freeTrialUsed ? (
          <span className="px-4 py-2 rounded-xl bg-[var(--gg-surface)] border border-[var(--gg-line)] text-[var(--gg-muted)] text-xs font-semibold shrink-0 text-center">
            ট্রায়াল ব্যবহৃত
          </span>
        ) : (
          <button
            type="button"
            disabled={startingTrial}
            onClick={handleStartFreeTrial}
            className="px-5 py-2.5 rounded-xl bg-[var(--gg-gold)] text-white text-sm font-semibold hover:opacity-90 disabled:opacity-50 shrink-0"
          >
            {startingTrial ? 'চালু হচ্ছে…' : '৩ দিনের ফ্রি ট্রায়াল শুরু করুন'}
          </button>
        )}
      </div>

      {/* Plans Grid */}
      <div className="grid md:grid-cols-3 gap-5">
        <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-6 flex flex-col justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-[var(--gg-muted)]">Free Reader</p>
            <p className="text-3xl font-bold mt-2 tabular-nums">৳0</p>
            <ul className="mt-5 space-y-2.5 text-sm text-[var(--gg-ink-soft)]">
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-brand)] shrink-0 mt-0.5" /> সকল ফ্রি গল্প ও সিরিজ পাঠ</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-brand)] shrink-0 mt-0.5" /> অফলাইন বুকমার্ক ও অডিও রিডার</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-brand)] shrink-0 mt-0.5" /> কমিউনিটি ও রিডিং ক্লাব</li>
            </ul>
          </div>
          <p className="text-xs font-semibold text-[var(--gg-muted)] text-center py-2.5 rounded-xl bg-[var(--gg-surface-alt)]">
            {premiumActive ? 'ফ্রি প্ল্যান' : 'বর্তমান প্ল্যান'}
          </p>
        </div>

        <div className="rounded-2xl border-2 border-[var(--gg-brand)] bg-[var(--gg-surface)] p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--gg-brand)] inline-flex items-center gap-1">
                <Crown className="w-3.5 h-3.5" /> Premium Monthly
              </p>
              {monthlyPricing.discountPercent > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--gg-gold)] text-[#10261e] px-2 py-0.5 text-[10px] font-bold">
                  <Tag className="w-2.5 h-2.5" aria-hidden="true" />
                  -{monthlyPricing.discountPercent}% ছাড়
                </span>
              )}
            </div>
            <div className="mt-2 flex items-baseline gap-2 flex-wrap">
              <p className="text-3xl font-bold tabular-nums">
                ৳{monthlyPricing.finalAmount}
              </p>
              {monthlyPricing.totalSaved > 0 && (
                <span className="text-base text-[var(--gg-muted)] line-through tabular-nums">
                  ৳{monthlyPricing.originalAmount}
                </span>
              )}
              <span className="text-sm font-normal text-[var(--gg-muted)]">/ মাস</span>
            </div>
            {renderBreakdown(monthlyPricing)}
            <ul className="mt-5 space-y-2.5 text-sm text-[var(--gg-ink-soft)]">
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-brand)] shrink-0 mt-0.5" /> সম্পূর্ণ বিজ্ঞাপনমুক্ত (Ads free) সাইট</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-brand)] shrink-0 mt-0.5" /> প্রিমিয়াম ব্যাজ (Premium Badge)</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-brand)] shrink-0 mt-0.5" /> ভেরিফিকেশন ব্যাজ (Verification Badge)</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-brand)] shrink-0 mt-0.5" /> ভবিষ্যতে লেভেল সিস্টেম আসলে লেভেল-আপ সুবিধা</li>
            </ul>
            <p className="mt-4 text-xs text-[var(--gg-muted)]">
              * পেইড সিরিজ পড়তে হলে আলাদাভাবে কিনতে হবে।
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handlePayNow('monthly')}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold hover:opacity-90 disabled:opacity-50"
          >
            {submitting
              ? 'পেমেন্ট পেইজে যাওয়া হচ্ছে…'
              : workerUrl || monthlyCheckoutUrl
                ? `৳${monthlyPricing.finalAmount} মাসিক পেমেন্ট করুন`
                : 'মাসিক অনুরোধ তৈরি করুন'}
            {(workerUrl || monthlyCheckoutUrl) && !submitting && <ArrowUpRight className="w-4 h-4" aria-hidden="true" />}
          </button>
        </div>

        <div className="rounded-2xl border border-[var(--gg-gold)] bg-[var(--gg-surface)] p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--gg-gold)]">Premium Yearly (সাশ্রয়ী)</p>
              {yearlyPricing.discountPercent > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--gg-gold)] text-[#10261e] px-2 py-0.5 text-[10px] font-bold">
                  <Tag className="w-2.5 h-2.5" aria-hidden="true" />
                  -{yearlyPricing.discountPercent}% ছাড়
                </span>
              )}
            </div>
            <div className="mt-2 flex items-baseline gap-2 flex-wrap">
              <p className="text-3xl font-bold tabular-nums">
                ৳{yearlyPricing.finalAmount}
              </p>
              {yearlyPricing.totalSaved > 0 && (
                <span className="text-base text-[var(--gg-muted)] line-through tabular-nums">
                  ৳{yearlyPricing.originalAmount}
                </span>
              )}
              <span className="text-sm font-normal text-[var(--gg-muted)]">/ বছর</span>
            </div>
            {renderBreakdown(yearlyPricing)}
            <ul className="mt-5 space-y-2.5 text-sm text-[var(--gg-ink-soft)]">
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-gold)] shrink-0 mt-0.5" /> মাসিকের সকল সুবিধা (Ads free, প্রিমিয়াম ও ভেরিফিকেশন ব্যাজ)</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-gold)] shrink-0 mt-0.5" /> ভবিষ্যতে লেভেল সিস্টেম আসলে লেভেল-আপ সুবিধা</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-gold)] shrink-0 mt-0.5" /> ২ মাস সমপরিমাণ সাশ্রয় ও অগ্রাধিকার সাপোর্ট</li>
            </ul>
            <p className="mt-4 text-xs text-[var(--gg-muted)]">
              * পেইড সিরিজ পড়তে হলে আলাদাভাবে কিনতে হবে।
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handlePayNow('yearly')}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[var(--gg-gold)] text-white text-sm font-semibold hover:opacity-90 disabled:opacity-50"
          >
            {submitting
              ? 'পেমেন্ট পেইজে যাওয়া হচ্ছে…'
              : workerUrl || yearlyCheckoutUrl
                ? `৳${yearlyPricing.finalAmount} বার্ষিক পেমেন্ট করুন`
                : 'বার্ষিক অনুরোধ তৈরি করুন'}
            {(workerUrl || yearlyCheckoutUrl) && !submitting && <ArrowUpRight className="w-4 h-4" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Already paid TrxID submission */}
      <form
        onSubmit={handleSubmitTrx}
        className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
      >
        <div className="sm:mr-auto min-w-0">
          <p className="text-sm font-bold text-[var(--gg-ink)]">ইতিমধ্যে পেমেন্ট করে ফেলেছেন?</p>
          <p className="text-xs text-[var(--gg-muted)]">দ্রুত যাচাইয়ের জন্য আপনার TrxID এখানে জমা দিন।</p>
        </div>
        <select
          aria-label="প্ল্যান নির্বাচন করুন"
          value={trxPlan}
          onChange={(e) => setTrxPlan(e.target.value as 'monthly' | 'yearly')}
          className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-xs"
        >
          <option value="monthly">মাসিক (৳{monthlyPricing.finalAmount})</option>
          <option value="yearly">বার্ষিক (৳{yearlyPricing.finalAmount})</option>
        </select>
        <input
          type="text"
          value={trxId}
          onChange={(e) => setTrxId(e.target.value)}
          placeholder="Transaction ID (TrxID)"
          className="sm:w-48 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-xs"
        />
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 shrink-0"
        >
          TrxID জমা দিন
        </button>
      </form>
    </div>
  );
};
