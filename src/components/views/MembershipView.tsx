import React, { useState } from 'react';
import { ArrowUpRight, BadgeCheck, Check, Crown, CreditCard, Lock, ShieldCheck } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { createPaymentIntent, claimFreeTrialDirect } from '../../firebase/service';
import { createGatewayPayment, startFreeTrialViaWorker, verifyGatewayPayment } from '../../firebase/paymentApi';
import { friendlyFirebaseError } from '../../firebase/config';
import { hasPremiumBadge, hasVerificationBadge, isActivePremium, isSafeHttpUrl } from '../../utils/storyUtils';

const DEFAULT_SECUREPAY_MONTHLY_URL = 'https://securepaybd.xyz/product/HU9SDZELZAGYQKCY';

export const MembershipView: React.FC = () => {
  const { user, profile, settings, requireAuth, notify, refreshProfile } = useApp();
  const [provider, setProvider] = useState<'bkash' | 'nagad' | 'card' | 'bank'>('bkash');
  const [trxId, setTrxId] = useState('');
  const [trxPlan, setTrxPlan] = useState<'monthly' | 'yearly'>('monthly');
  const [submitting, setSubmitting] = useState(false);
  const [startingTrial, setStartingTrial] = useState(false);
  const premiumActive = isActivePremium(profile);

  const monthly = settings.premiumMonthlyPrice || 149;
  const yearly = settings.premiumYearlyPrice || 1490;

  const workerUrlRaw = (settings.paymentWorkerUrl || '').trim();
  const workerUrl = isSafeHttpUrl(workerUrlRaw) ? workerUrlRaw : '';
  const monthlyUrlRaw = (settings.paymentMonthlyUrl || DEFAULT_SECUREPAY_MONTHLY_URL).trim();
  const yearlyUrlRaw = (settings.paymentYearlyUrl || '').trim();
  const monthlyCheckoutUrl = isSafeHttpUrl(monthlyUrlRaw) ? monthlyUrlRaw : null;
  const yearlyCheckoutUrl = isSafeHttpUrl(yearlyUrlRaw) ? yearlyUrlRaw : null;

  const handlePayNow = async (plan: 'monthly' | 'yearly') => {
    if (!requireAuth() || !user || !profile) return;
    const amount = plan === 'monthly' ? monthly : yearly;
    const checkoutUrl = plan === 'monthly' ? monthlyCheckoutUrl : yearlyCheckoutUrl;

    setSubmitting(true);
    try {
      const txId = await createPaymentIntent({
        userId: user.uid,
        userName: profile.name,
        type: 'subscription',
        provider,
        amount,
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
          returnBaseUrl: `${window.location.origin}${window.location.pathname}`,
        });
        if (gwRes.ok && gwRes.payment_url) {
          window.location.assign(gwRes.payment_url);
          return;
        }
        // Fallback to static hosted link when Worker is offline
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
        // If Worker explicitly rejected (409 already used / active), show that message immediately
        if (res.status === 409) {
          notify(res.error || 'ফ্রি ট্রায়াল ইতিমধ্যে ব্যবহৃত হয়েছে।', 'warning');
          return;
        }
      }

      // Direct Firestore fallback (enforced strictly once by firestore.rules)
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
        amount: trxPlan === 'monthly' ? monthly : yearly,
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
            <p className="text-xs font-semibold text-[var(--gg-brand)] inline-flex items-center gap-1">
              <Crown className="w-3.5 h-3.5" /> Premium Monthly
            </p>
            <p className="text-3xl font-bold mt-2 tabular-nums">
              ৳{monthly} <span className="text-sm font-normal text-[var(--gg-muted)]">/ মাস</span>
            </p>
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
            {submitting ? 'পেমেন্ট পেইজে যাওয়া হচ্ছে…' : workerUrl || monthlyCheckoutUrl ? 'মাসিক পেমেন্ট করুন' : 'মাসিক অনুরোধ তৈরি করুন'}
            {(workerUrl || monthlyCheckoutUrl) && !submitting && <ArrowUpRight className="w-4 h-4" aria-hidden="true" />}
          </button>
        </div>

        <div className="rounded-2xl border border-[var(--gg-gold)] bg-[var(--gg-surface)] p-6 flex flex-col justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-[var(--gg-gold)]">Premium Yearly (সাশ্রয়ী)</p>
            <p className="text-3xl font-bold mt-2 tabular-nums">
              ৳{yearly} <span className="text-sm font-normal text-[var(--gg-muted)]">/ বছর</span>
            </p>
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
            {submitting ? 'পেমেন্ট পেইজে যাওয়া হচ্ছে…' : workerUrl || yearlyCheckoutUrl ? 'বার্ষিক পেমেন্ট করুন' : 'বার্ষিক অনুরোধ তৈরি করুন'}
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
          <option value="monthly">মাসিক (৳{monthly})</option>
          <option value="yearly">বার্ষিক (৳{yearly})</option>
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
