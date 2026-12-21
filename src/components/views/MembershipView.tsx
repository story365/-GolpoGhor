import React, { useState } from 'react';
import { Check, Crown, ShieldAlert, CreditCard } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { createPaymentIntent } from '../../firebase/service';
import { friendlyFirebaseError } from '../../firebase/config';

export const MembershipView: React.FC = () => {
  const { user, profile, settings, requireAuth, notify } = useApp();
  const [provider, setProvider] = useState<'bkash' | 'nagad' | 'card' | 'bank'>('bkash');
  const [submitting, setSubmitting] = useState(false);

  const monthly = settings.premiumMonthlyPrice || 149;
  const yearly = settings.premiumYearlyPrice || 1490;

  const handleCheckoutRequest = async (plan: 'monthly' | 'yearly') => {
    if (!requireAuth() || !user || !profile) return;
    setSubmitting(true);
    try {
      const txId = await createPaymentIntent({
        userId: user.uid,
        userName: profile.name,
        type: 'subscription',
        provider,
        amount: plan === 'monthly' ? monthly : yearly,
        currency: 'BDT',
        targetId: plan,
      });
      notify(
        `পেমেন্ট অনুরোধ (${txId.slice(0, 8)}) সংরক্ষিত হয়েছে। মার্চেন্ট গেটওয়ে ও সার্ভার ভেরিফিকেশন কনফিগার না হওয়া পর্যন্ত কোনো চার্জ নেওয়া হবে না।`,
        'info'
      );
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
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
          বিজ্ঞাপনমুক্ত পাঠ, প্রিমিয়াম ধারাবাহিক গল্প এবং লেখকদের সরাসরি সহায়তা করার সুবিধা।
        </p>
      </div>

      {/* Honest Payment Architecture Notice */}
      <div className="rounded-2xl border border-[var(--gg-gold)]/40 bg-[var(--gg-gold-soft)] p-5 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-[var(--gg-gold)] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-sm leading-relaxed">
          <p className="font-bold text-[var(--gg-ink)]">পেমেন্ট গেটওয়ে আর্কিটেকচার প্রস্তুত — লাইভ মার্চেন্ট কনফিগারেশন প্রয়োজন</p>
          <p className="text-[var(--gg-ink-soft)] mt-1">
            নিরাপত্তার স্বার্থে কোনো PIN, OTP বা কার্ড তথ্য এখানে সংগ্রহ করা হয় না। bKash, Nagad বা কার্ড পেমেন্ট সার্ভার-সাইড Cloud Functions দিয়ে ভেরিফাই হওয়ার পরই প্রিমিয়াম অ্যাক্সেস সক্রিয় হবে।
          </p>
        </div>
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
            {profile?.membershipTier === 'premium' ? 'ফ্রি প্ল্যান' : 'বর্তমান প্ল্যান'}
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
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-brand)] shrink-0 mt-0.5" /> বিজ্ঞাপনমুক্ত পাঠের অভিজ্ঞতা</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-brand)] shrink-0 mt-0.5" /> প্রিমিয়াম গল্প ও পর্বে প্রবেশাধিকার</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-brand)] shrink-0 mt-0.5" /> প্রিমিয়াম মেম্বার ব্যাজ</li>
            </ul>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleCheckoutRequest('monthly')}
            className="w-full py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-50"
          >
            মাসিক অনুরোধ তৈরি করুন
          </button>
        </div>

        <div className="rounded-2xl border border-[var(--gg-gold)] bg-[var(--gg-surface)] p-6 flex flex-col justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-[var(--gg-gold)]">Premium Yearly (সাশ্রয়ী)</p>
            <p className="text-3xl font-bold mt-2 tabular-nums">
              ৳{yearly} <span className="text-sm font-normal text-[var(--gg-muted)]">/ বছর</span>
            </p>
            <ul className="mt-5 space-y-2.5 text-sm text-[var(--gg-ink-soft)]">
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-gold)] shrink-0 mt-0.5" /> মাসিকের সকল প্রিমিয়াম সুবিধা</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-gold)] shrink-0 mt-0.5" /> ২ মাস সমপরিমাণ সাশ্রয়</li>
              <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[var(--gg-gold)] shrink-0 mt-0.5" /> অগ্রাধিকার সাপোর্ট</li>
            </ul>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleCheckoutRequest('yearly')}
            className="w-full py-2.5 rounded-xl bg-[var(--gg-gold)] text-white text-sm font-semibold disabled:opacity-50"
          >
            বার্ষিক অনুরোধ তৈরি করুন
          </button>
        </div>
      </div>
    </div>
  );
};
