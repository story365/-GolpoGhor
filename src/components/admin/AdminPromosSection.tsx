import React, { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  Edit3,
  Power,
  RefreshCw,
  Sparkles,
  Tag,
  TicketPercent,
  Trash2,
} from 'lucide-react';
import type { CouponCode, DiscountOffer, UserProfile } from '../../types';
import {
  deleteCouponCode,
  deleteDiscountOffer,
  fetchAllCouponsAdmin,
  fetchAllDiscountsAdmin,
  saveCouponCode,
  saveDiscountOffer,
  toggleCouponActive,
  toggleDiscountActive,
} from '../../firebase/service';
import {
  isCouponUsable,
  isDiscountOfferActive,
  isPromoExpired,
  isValidCouponCode,
  normalizeCouponCode,
  sanitizePromoPercent,
} from '../../utils/promoUtils';
import { friendlyFirebaseError } from '../../firebase/config';

interface AdminPromosSectionProps {
  profile: UserProfile;
  refreshDiscounts: () => Promise<void>;
  notify: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  askConfirm: (opts: {
    title: string;
    message: string;
    confirmText?: string;
    destructive?: boolean;
  }) => Promise<boolean>;
}

const PLAN_LABELS: Record<'all' | 'monthly' | 'yearly', string> = {
  all: 'সব প্ল্যান (মাসিক + বার্ষিক)',
  monthly: 'শুধু মাসিক প্ল্যান',
  yearly: 'শুধু বার্ষিক প্ল্যান',
};

function toDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDateTimeLocal(local: string): string | null {
  const trimmed = local.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

export const AdminPromosSection: React.FC<AdminPromosSectionProps> = ({
  profile,
  refreshDiscounts,
  notify,
  askConfirm,
}) => {
  const [discounts, setDiscounts] = useState<DiscountOffer[]>([]);
  const [coupons, setCoupons] = useState<CouponCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Discount card form state
  const [editDiscountId, setEditDiscountId] = useState<string | null>(null);
  const [dTitle, setDTitle] = useState('');
  const [dBadge, setDBadge] = useState('');
  const [dPercent, setDPercent] = useState('20');
  const [dPlan, setDPlan] = useState<'all' | 'monthly' | 'yearly'>('all');
  const [dExpires, setDExpires] = useState('');
  const [dActive, setDActive] = useState(true);

  // Coupon form state
  const [editCouponId, setEditCouponId] = useState<string | null>(null);
  const [cCode, setCCode] = useState('');
  const [cPercent, setCPercent] = useState('15');
  const [cPlan, setCPlan] = useState<'all' | 'monthly' | 'yearly'>('all');
  const [cMaxUses, setCMaxUses] = useState('');
  const [cExpires, setCExpires] = useState('');
  const [cActive, setCActive] = useState(true);

  const loadPromos = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [dList, cList] = await Promise.all([
        fetchAllDiscountsAdmin(),
        fetchAllCouponsAdmin(),
      ]);
      setDiscounts(dList);
      setCoupons(cList);
    } catch (e) {
      setLoadError(friendlyFirebaseError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPromos();
  }, [loadPromos]);

  const resetDiscountForm = () => {
    setEditDiscountId(null);
    setDTitle('');
    setDBadge('');
    setDPercent('20');
    setDPlan('all');
    setDExpires('');
    setDActive(true);
  };

  const resetCouponForm = () => {
    setEditCouponId(null);
    setCCode('');
    setCPercent('15');
    setCPlan('all');
    setCMaxUses('');
    setCExpires('');
    setCActive(true);
  };

  const handleSaveDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = sanitizePromoPercent(dPercent);
    if (!dTitle.trim()) {
      notify('ডিসকাউন্ট কার্ডের শিরোনাম লিখুন।', 'warning');
      return;
    }
    if (pct < 1) {
      notify('ডিসকাউন্ট ১% থেকে ৯০%-এর মধ্যে হতে হবে।', 'warning');
      return;
    }
    setBusyKey('save-discount');
    try {
      await saveDiscountOffer(
        {
          scope: 'subscription',
          title: dTitle.trim(),
          badgeText: dBadge.trim(),
          discountPercent: pct,
          planTarget: dPlan,
          ownerId: profile.uid,
          active: dActive,
          expiresAt: fromDateTimeLocal(dExpires),
        },
        editDiscountId || undefined
      );
      notify(editDiscountId ? 'ডিসকাউন্ট কার্ড আপডেট হয়েছে।' : 'নতুন ডিসকাউন্ট কার্ড তৈরি হয়েছে।', 'success');
      resetDiscountForm();
      await Promise.all([loadPromos(), refreshDiscounts()]);
    } catch (err) {
      notify(friendlyFirebaseError(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeCouponCode(cCode);
    if (!isValidCouponCode(normalized)) {
      notify('কুপন কোড কমপক্ষে ৩ অক্ষরের ইংরেজি অক্ষর বা সংখ্যা হতে হবে (যেমন: EID20)।', 'warning');
      return;
    }
    const pct = sanitizePromoPercent(cPercent);
    if (pct < 1) {
      notify('কুপন ছাড় ১% থেকে ৯০%-এর মধ্যে হতে হবে।', 'warning');
      return;
    }
    setBusyKey('save-coupon');
    try {
      const existingCoupon = editCouponId ? coupons.find((c) => c.id === editCouponId) : null;
      await saveCouponCode(
        {
          code: existingCoupon ? existingCoupon.code : normalized,
          scope: 'subscription',
          discountPercent: pct,
          planTarget: cPlan,
          ownerId: existingCoupon ? existingCoupon.ownerId : profile.uid,
          active: cActive,
          maxUses: cMaxUses.trim() ? Number(cMaxUses) : null,
          expiresAt: fromDateTimeLocal(cExpires),
        },
        editCouponId || undefined
      );
      notify(editCouponId ? 'কুপন কোড আপডেট হয়েছে।' : `"${normalized}" কুপন তৈরি হয়েছে।`, 'success');
      resetCouponForm();
      await loadPromos();
    } catch (err) {
      notify(friendlyFirebaseError(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleDiscount = async (offer: DiscountOffer) => {
    setBusyKey(`td-${offer.id}`);
    try {
      await toggleDiscountActive(offer.id, !offer.active);
      setDiscounts((prev) =>
        prev.map((item) => (item.id === offer.id ? { ...item, active: !offer.active } : item))
      );
      await refreshDiscounts();
      notify(offer.active ? 'অফারটি বন্ধ করা হয়েছে।' : 'অফারটি চালু করা হয়েছে।', 'success');
    } catch (err) {
      notify(friendlyFirebaseError(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteDiscount = async (offer: DiscountOffer) => {
    const ok = await askConfirm({
      title: 'ডিসকাউন্ট কার্ড মুছে ফেলুন',
      message: `"${offer.title}" অফারটি স্থায়ীভাবে মুছে ফেলতে চান?`,
      confirmText: 'মুছে ফেলুন',
      destructive: true,
    });
    if (!ok) return;
    setBusyKey(`dd-${offer.id}`);
    try {
      await deleteDiscountOffer(offer.id);
      setDiscounts((prev) => prev.filter((item) => item.id !== offer.id));
      await refreshDiscounts();
      notify('ডিসকাউন্ট কার্ড মুছে ফেলা হয়েছে।', 'success');
    } catch (err) {
      notify(friendlyFirebaseError(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleCoupon = async (coupon: CouponCode) => {
    setBusyKey(`tc-${coupon.id}`);
    try {
      await toggleCouponActive(coupon.id, !coupon.active);
      setCoupons((prev) =>
        prev.map((item) => (item.id === coupon.id ? { ...item, active: !coupon.active } : item))
      );
      notify(coupon.active ? 'কুপনটি নিষ্ক্রিয় করা হয়েছে।' : 'কুপনটি সক্রিয় করা হয়েছে।', 'success');
    } catch (err) {
      notify(friendlyFirebaseError(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteCoupon = async (coupon: CouponCode) => {
    const ok = await askConfirm({
      title: 'কুপন কোড মুছে ফেলুন',
      message: `"${coupon.code}" কুপন কোডটি স্থায়ীভাবে মুছে ফেলতে চান?`,
      confirmText: 'মুছে ফেলুন',
      destructive: true,
    });
    if (!ok) return;
    setBusyKey(`dc-${coupon.id}`);
    try {
      await deleteCouponCode(coupon.id);
      setCoupons((prev) => prev.filter((item) => item.id !== coupon.id));
      notify('কুপন কোড মুছে ফেলা হয়েছে।', 'success');
    } catch (err) {
      notify(friendlyFirebaseError(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const subDiscounts = discounts.filter((d) => d.scope === 'subscription');
  const seriesDiscounts = discounts.filter((d) => d.scope === 'series');
  const subCoupons = coupons.filter((c) => c.scope === 'subscription');
  const seriesCoupons = coupons.filter((c) => c.scope === 'series');

  const previewPct = sanitizePromoPercent(dPercent);

  return (
    <div className="space-y-6">
      {loadError && (
        <div className="rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] px-4 py-3 text-xs text-[var(--gg-danger)] flex flex-wrap items-center justify-between gap-2">
          <span>
            ছাড় ও কুপন ডেটা লোড করতে সমস্যা হয়েছে (<strong>{loadError}</strong>)। সর্বশেষ <strong>firestore.rules</strong> ডিপ্লয় আছে কি না যাচাই করুন।
          </span>
          <button
            type="button"
            onClick={() => void loadPromos()}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[var(--gg-danger)] text-white font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" /> পুনরায় চেষ্টা করুন
          </button>
        </div>
      )}

      {/* 1. Subscription Discount Cards Manager */}
      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-literary text-xl font-bold flex items-center gap-2">
              <Tag className="w-5 h-5 text-[var(--gg-gold)]" aria-hidden="true" />
              সাবস্ক্রিপশন ডিসকাউন্ট কার্ড (Header স্লাইডার)
            </h2>
            <p className="text-xs text-[var(--gg-muted)] mt-1">
              একাধিক সক্রিয় কার্ড তৈরি করলে সাইটের একদম উপরের হেডারে অ্যানিমেটেড স্লাইডার হিসেবে অটো পরিবর্তন হয়ে দেখাবে।
            </p>
          </div>
          <span className="text-xs font-semibold text-[var(--gg-muted)] tabular-nums">
            মোট {subDiscounts.length}টি কার্ড
          </span>
        </div>

        {/* Live Ticker Preview */}
        <div className="rounded-xl overflow-hidden border border-[#d5ab60]/40 bg-gradient-to-r from-[#0f3327] via-[#164b3b] to-[#123d30] text-[#f8f6ef] px-4 py-2 flex items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#d5ab60] text-[#10261e] px-2 py-0.5 text-[10px] font-bold">
            <Sparkles className="w-2.5 h-2.5" aria-hidden="true" />
            {dBadge.trim() || `-${previewPct || 0}% ছাড়`}
          </span>
          <span className="text-xs font-medium truncate">
            {dTitle.trim() || 'উদাহরণ: ঈদ স্পেশাল প্রিমিয়াম অফার'}
            <span className="text-[#e7cf96] font-semibold">
              {' '}· {dPlan === 'monthly' ? 'মাসিক প্ল্যানে' : dPlan === 'yearly' ? 'বার্ষিক প্ল্যানে' : 'সব প্ল্যানে'}
              {dBadge.trim() ? ` ${previewPct || 0}% ছাড়` : ''}
            </span>
          </span>
        </div>

        <form onSubmit={handleSaveDiscount} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="space-y-1 sm:col-span-2 lg:col-span-2">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">অফারের শিরোনাম *</span>
            <input
              type="text"
              value={dTitle}
              onChange={(e) => setDTitle(e.target.value)}
              placeholder="যেমন: নতুন বছর স্পেশাল সাবস্ক্রিপশন অফার"
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
              maxLength={120}
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">ছোট ব্যাজ টেক্সট (ঐচ্ছিক)</span>
            <input
              type="text"
              value={dBadge}
              onChange={(e) => setDBadge(e.target.value)}
              placeholder="যেমন: ঈদ অফার"
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
              maxLength={40}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">ছাড়ের পরিমাণ (%) *</span>
            <input
              type="number"
              min={1}
              max={90}
              value={dPercent}
              onChange={(e) => setDPercent(e.target.value)}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm font-mono-num"
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">কোন প্ল্যানে প্রযোজ্য</span>
            <select
              value={dPlan}
              onChange={(e) => setDPlan(e.target.value as 'all' | 'monthly' | 'yearly')}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
            >
              <option value="all">{PLAN_LABELS.all}</option>
              <option value="monthly">{PLAN_LABELS.monthly}</option>
              <option value="yearly">{PLAN_LABELS.yearly}</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">মেয়াদ শেষের সময় (ঐচ্ছিক)</span>
            <input
              type="datetime-local"
              value={dExpires}
              onChange={(e) => setDExpires(e.target.value)}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
            />
          </label>

          <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={dActive}
                onChange={(e) => setDActive(e.target.checked)}
                className="w-4 h-4 accent-[var(--gg-brand)]"
              />
              <span>তৈরির সাথে সাথে চালু রাখুন</span>
            </label>
            <div className="flex items-center gap-2">
              {editDiscountId && (
                <button
                  type="button"
                  onClick={resetDiscountForm}
                  className="px-4 py-2 rounded-xl border border-[var(--gg-line)] text-sm font-semibold"
                >
                  বাতিল
                </button>
              )}
              <button
                type="submit"
                disabled={busyKey === 'save-discount'}
                className="px-5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold hover:bg-[var(--gg-brand-hover)] disabled:opacity-60"
              >
                {busyKey === 'save-discount'
                  ? 'সংরক্ষণ হচ্ছে...'
                  : editDiscountId
                    ? 'কার্ড আপডেট করুন'
                    : 'ডিসকাউন্ট কার্ড তৈরি করুন'}
              </button>
            </div>
          </div>
        </form>

        <div className="divide-y divide-[var(--gg-line)] border-t border-[var(--gg-line)]">
          {loading ? (
            <p className="py-6 text-center text-sm text-[var(--gg-muted)]">লোড হচ্ছে...</p>
          ) : subDiscounts.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--gg-muted)]">
              এখনও কোনো সাবস্ক্রিপশন ডিসকাউন্ট কার্ড তৈরি করা হয়নি।
            </p>
          ) : (
            subDiscounts.map((offer) => {
              const live = isDiscountOfferActive(offer);
              const expired = isPromoExpired(offer.expiresAt);
              return (
                <div key={offer.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-full bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] px-2.5 py-0.5 text-xs font-bold font-mono-num">
                        -{sanitizePromoPercent(offer.discountPercent)}%
                      </span>
                      {offer.badgeText && (
                        <span className="rounded-full bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] px-2 py-0.5 text-[11px] font-semibold">
                          {offer.badgeText}
                        </span>
                      )}
                      <span className="font-semibold text-sm text-[var(--gg-ink)] break-words">
                        {offer.title}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--gg-muted)]">
                      {PLAN_LABELS[offer.planTarget || 'all']}
                      {offer.expiresAt
                        ? ` · মেয়াদ: ${new Date(offer.expiresAt).toLocaleString('bn-BD')}`
                        : ' · মেয়াদহীন'}
                      {' · '}
                      <span className={live ? 'text-[var(--gg-brand)] font-semibold' : 'text-[var(--gg-danger)] font-semibold'}>
                        {expired ? 'মেয়াদোত্তীর্ণ' : offer.active ? 'সক্রিয় (হেডারে দৃশ্যমান)' : 'বন্ধ'}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyKey === `td-${offer.id}`}
                      onClick={() => void handleToggleDiscount(offer)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                        offer.active
                          ? 'border-[var(--gg-brand)]/40 text-[var(--gg-brand)] bg-[var(--gg-brand-soft)]'
                          : 'border-[var(--gg-line)] text-[var(--gg-muted)]'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {offer.active ? 'বন্ধ করুন' : 'চালু করুন'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditDiscountId(offer.id);
                        setDTitle(offer.title);
                        setDBadge(offer.badgeText || '');
                        setDPercent(String(offer.discountPercent));
                        setDPlan(offer.planTarget || 'all');
                        setDExpires(toDateTimeLocal(offer.expiresAt));
                        setDActive(offer.active);
                      }}
                      className="p-1.5 rounded-lg border border-[var(--gg-line)] text-[var(--gg-ink-soft)] hover:text-[var(--gg-brand)]"
                      aria-label="সম্পাদনা"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `dd-${offer.id}`}
                      onClick={() => void handleDeleteDiscount(offer)}
                      className="p-1.5 rounded-lg border border-[var(--gg-danger)]/35 text-[var(--gg-danger)] hover:bg-[var(--gg-danger-soft)]"
                      aria-label="মুছে ফেলুন"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* 2. Subscription Coupon Codes Manager */}
      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-literary text-xl font-bold flex items-center gap-2">
              <TicketPercent className="w-5 h-5 text-[var(--gg-brand)]" aria-hidden="true" />
              সাবস্ক্রিপশন কুপন কোড
            </h2>
            <p className="text-xs text-[var(--gg-muted)] mt-1">
              পাঠকরা প্রিমিয়াম মেম্বারশিপ নেওয়ার সময় এই কুপন কোড প্রয়োগ করে অতিরিক্ত ছাড় পাবেন। ডিসকাউন্ট কার্ডের সাথে কুপন একসাথে কাজ করে (সর্বনিম্ন ৳১০ প্রদেয়)।
            </p>
          </div>
          <span className="text-xs font-semibold text-[var(--gg-muted)] tabular-nums">
            মোট {subCoupons.length}টি কুপন
          </span>
        </div>

        <form onSubmit={handleSaveCoupon} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">কুপন কোড *</span>
            <input
              type="text"
              value={cCode}
              onChange={(e) => setCCode(normalizeCouponCode(e.target.value))}
              placeholder="যেমন: EID20"
              disabled={Boolean(editCouponId)}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm font-mono-num uppercase disabled:opacity-60"
              maxLength={32}
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">ছাড়ের হার (%) *</span>
            <input
              type="number"
              min={1}
              max={90}
              value={cPercent}
              onChange={(e) => setCPercent(e.target.value)}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm font-mono-num"
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">কোন প্ল্যানে প্রযোজ্য</span>
            <select
              value={cPlan}
              onChange={(e) => setCPlan(e.target.value as 'all' | 'monthly' | 'yearly')}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
            >
              <option value="all">{PLAN_LABELS.all}</option>
              <option value="monthly">{PLAN_LABELS.monthly}</option>
              <option value="yearly">{PLAN_LABELS.yearly}</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">সর্বোচ্চ ব্যবহার সংখ্যা (ফাঁকা = সীমাহীন)</span>
            <input
              type="number"
              min={1}
              value={cMaxUses}
              onChange={(e) => setCMaxUses(e.target.value)}
              placeholder="যেমন: 100"
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm font-mono-num"
            />
          </label>
          <label className="space-y-1 sm:col-span-2 lg:col-span-2">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">মেয়াদ শেষের সময় (ঐচ্ছিক)</span>
            <input
              type="datetime-local"
              value={cExpires}
              onChange={(e) => setCExpires(e.target.value)}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
            />
          </label>

          <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={cActive}
                onChange={(e) => setCActive(e.target.checked)}
                className="w-4 h-4 accent-[var(--gg-brand)]"
              />
              <span>কুপনটি সক্রিয় রাখুন</span>
            </label>
            <div className="flex items-center gap-2">
              {editCouponId && (
                <button
                  type="button"
                  onClick={resetCouponForm}
                  className="px-4 py-2 rounded-xl border border-[var(--gg-line)] text-sm font-semibold"
                >
                  বাতিল
                </button>
              )}
              <button
                type="submit"
                disabled={busyKey === 'save-coupon'}
                className="px-5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold hover:bg-[var(--gg-brand-hover)] disabled:opacity-60"
              >
                {busyKey === 'save-coupon'
                  ? 'সংরক্ষণ হচ্ছে...'
                  : editCouponId
                    ? 'কুপন আপডেট করুন'
                    : 'কুপন কোড তৈরি করুন'}
              </button>
            </div>
          </div>
        </form>

        <div className="divide-y divide-[var(--gg-line)] border-t border-[var(--gg-line)]">
          {loading ? (
            <p className="py-6 text-center text-sm text-[var(--gg-muted)]">লোড হচ্ছে...</p>
          ) : subCoupons.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--gg-muted)]">
              এখনও কোনো সাবস্ক্রিপশন কুপন তৈরি করা হয়নি।
            </p>
          ) : (
            subCoupons.map((coupon) => {
              const usable = isCouponUsable(coupon);
              const expired = isPromoExpired(coupon.expiresAt);
              const limitReached = Boolean(coupon.maxUses && coupon.usedCount >= coupon.maxUses);
              return (
                <div key={coupon.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded-lg bg-[var(--gg-brand-soft)] border border-[var(--gg-brand)]/30 px-2.5 py-0.5 text-sm font-bold text-[var(--gg-brand)] font-mono-num">
                        {coupon.code}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(coupon.code);
                          notify(`"${coupon.code}" কপি হয়েছে।`, 'info');
                        }}
                        className="p-1 text-[var(--gg-muted)] hover:text-[var(--gg-brand)]"
                        aria-label="কুপন কপি করুন"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <span className="rounded-full bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] px-2 py-0.5 text-xs font-bold font-mono-num">
                        -{sanitizePromoPercent(coupon.discountPercent)}%
                      </span>
                      <span className="text-xs font-mono-num text-[var(--gg-muted)]">
                        ব্যবহার: {coupon.usedCount || 0}
                        {coupon.maxUses ? `/${coupon.maxUses}` : ' (সীমাহীন)'}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--gg-muted)]">
                      {PLAN_LABELS[coupon.planTarget || 'all']}
                      {coupon.expiresAt
                        ? ` · মেয়াদ: ${new Date(coupon.expiresAt).toLocaleString('bn-BD')}`
                        : ' · মেয়াদহীন'}
                      {' · '}
                      <span className={usable ? 'text-[var(--gg-brand)] font-semibold' : 'text-[var(--gg-danger)] font-semibold'}>
                        {expired ? 'মেয়াদোত্তীর্ণ' : limitReached ? 'সীমা শেষ' : coupon.active ? 'সক্রিয়' : 'বন্ধ'}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyKey === `tc-${coupon.id}`}
                      onClick={() => void handleToggleCoupon(coupon)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                        coupon.active
                          ? 'border-[var(--gg-brand)]/40 text-[var(--gg-brand)] bg-[var(--gg-brand-soft)]'
                          : 'border-[var(--gg-line)] text-[var(--gg-muted)]'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {coupon.active ? 'বন্ধ' : 'চালু'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditCouponId(coupon.id);
                        setCCode(coupon.code);
                        setCPercent(String(coupon.discountPercent));
                        setCPlan(coupon.planTarget || 'all');
                        setCMaxUses(coupon.maxUses ? String(coupon.maxUses) : '');
                        setCExpires(toDateTimeLocal(coupon.expiresAt));
                        setCActive(coupon.active);
                      }}
                      className="p-1.5 rounded-lg border border-[var(--gg-line)] text-[var(--gg-ink-soft)] hover:text-[var(--gg-brand)]"
                      aria-label="সম্পাদনা"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `dc-${coupon.id}`}
                      onClick={() => void handleDeleteCoupon(coupon)}
                      className="p-1.5 rounded-lg border border-[var(--gg-danger)]/35 text-[var(--gg-danger)] hover:bg-[var(--gg-danger-soft)]"
                      aria-label="মুছে ফেলুন"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* 3. Read-only overview of Writer Paid-Series Promos */}
      {(seriesDiscounts.length > 0 || seriesCoupons.length > 0) && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-4">
          <h3 className="font-literary text-lg font-bold">
            লেখকদের পেইড সিরিজ অফার ও কুপন ({seriesDiscounts.length} অফার · {seriesCoupons.length} কুপন)
          </h3>
          <div className="grid md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <p className="font-semibold text-[var(--gg-muted)]">সিরিজ ডিসকাউন্ট</p>
              {seriesDiscounts.map((d) => (
                <div key={d.id} className="rounded-xl border border-[var(--gg-line)] p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--gg-ink)] truncate">{d.seriesTitle || d.title}</p>
                    <p className="text-[var(--gg-muted)] truncate">{d.title} · -{d.discountPercent}% · {d.active ? 'সক্রিয়' : 'বন্ধ'}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteDiscount(d)}
                    className="p-1.5 rounded-lg text-[var(--gg-danger)] hover:bg-[var(--gg-danger-soft)] shrink-0"
                    aria-label="মুছে ফেলুন"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-[var(--gg-muted)]">সিরিজ কুপন</p>
              {seriesCoupons.map((c) => (
                <div key={c.id} className="rounded-xl border border-[var(--gg-line)] p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold font-mono-num text-[var(--gg-brand)]">{c.code} (-{c.discountPercent}%)</p>
                    <p className="text-[var(--gg-muted)] truncate">{c.seriesTitle || c.seriesKey || c.storyId} · ব্যবহার: {c.usedCount || 0}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCoupon(c)}
                    className="p-1.5 rounded-lg text-[var(--gg-danger)] hover:bg-[var(--gg-danger-soft)] shrink-0"
                    aria-label="মুছে ফেলুন"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
