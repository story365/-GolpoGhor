import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Edit3,
  Power,
  RefreshCw,
  Tag,
  TicketPercent,
  Trash2,
} from 'lucide-react';
import type { CouponCode, DiscountOffer, Story } from '../../types';
import {
  deleteCouponCode,
  deleteDiscountOffer,
  fetchMySeriesCoupons,
  fetchMySeriesDiscounts,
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

interface PaidTargetOption {
  value: string;
  kind: 'series' | 'story';
  seriesKey: string | null;
  storyId: string | null;
  title: string;
  price: number;
}

interface WriterPromosSectionProps {
  ownerId: string;
  seriesGroups: { key: string; title: string; episodes: Story[] }[];
  myStories: Story[];
  refreshDiscounts: () => Promise<void>;
  notify: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  askConfirm: (opts: {
    title: string;
    message: string;
    confirmText?: string;
    destructive?: boolean;
  }) => Promise<boolean>;
}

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

export const WriterPromosSection: React.FC<WriterPromosSectionProps> = ({
  ownerId,
  seriesGroups,
  myStories,
  refreshDiscounts,
  notify,
  askConfirm,
}) => {
  const paidTargets = useMemo<PaidTargetOption[]>(() => {
    const options: PaidTargetOption[] = [];
    for (const g of seriesGroups) {
      const paidEp = g.episodes.find((ep) => ep.isPremium);
      if (paidEp) {
        const price = g.episodes.find((ep) => Number(ep.price) > 0)?.price || 0;
        options.push({
          value: `series:${g.key}`,
          kind: 'series',
          seriesKey: g.key,
          storyId: null,
          title: g.title,
          price,
        });
      }
    }
    for (const s of myStories) {
      if (!s.seriesKey && s.isPremium) {
        options.push({
          value: `story:${s.id}`,
          kind: 'story',
          seriesKey: null,
          storyId: s.id,
          title: s.title,
          price: Number(s.price) || 0,
        });
      }
    }
    return options;
  }, [seriesGroups, myStories]);

  const [discounts, setDiscounts] = useState<DiscountOffer[]>([]);
  const [coupons, setCoupons] = useState<CouponCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Discount form state
  const [editDiscountId, setEditDiscountId] = useState<string | null>(null);
  const [dTarget, setDTarget] = useState('');
  const [dTitle, setDTitle] = useState('');
  const [dPercent, setDPercent] = useState('20');
  const [dExpires, setDExpires] = useState('');
  const [dActive, setDActive] = useState(true);

  // Coupon form state
  const [editCouponId, setEditCouponId] = useState<string | null>(null);
  const [cTarget, setCTarget] = useState('');
  const [cCode, setCCode] = useState('');
  const [cPercent, setCPercent] = useState('15');
  const [cMaxUses, setCMaxUses] = useState('');
  const [cExpires, setCExpires] = useState('');
  const [cActive, setCActive] = useState(true);

  useEffect(() => {
    if (paidTargets.length > 0) {
      setDTarget((prev) => (prev && paidTargets.some((t) => t.value === prev) ? prev : paidTargets[0].value));
      setCTarget((prev) => (prev && paidTargets.some((t) => t.value === prev) ? prev : paidTargets[0].value));
    }
  }, [paidTargets]);

  const loadPromos = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [dList, cList] = await Promise.all([
        fetchMySeriesDiscounts(ownerId),
        fetchMySeriesCoupons(ownerId),
      ]);
      setDiscounts(dList);
      setCoupons(cList);
    } catch (e) {
      setLoadError(friendlyFirebaseError(e));
    } finally {
      setLoading(false);
    }
  }, [ownerId]);

  useEffect(() => {
    void loadPromos();
  }, [loadPromos]);

  const resetDiscountForm = () => {
    setEditDiscountId(null);
    setDTitle('');
    setDPercent('20');
    setDExpires('');
    setDActive(true);
  };

  const resetCouponForm = () => {
    setEditCouponId(null);
    setCCode('');
    setCPercent('15');
    setCMaxUses('');
    setCExpires('');
    setCActive(true);
  };

  const resolveTarget = (val: string): PaidTargetOption | null =>
    paidTargets.find((t) => t.value === val) || null;

  const handleSaveDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = resolveTarget(dTarget);
    if (!target) {
      notify('প্রথমে একটি পেইড সিরিজ বা পেইড গল্প নির্বাচন করুন।', 'warning');
      return;
    }
    const pct = sanitizePromoPercent(dPercent);
    if (!dTitle.trim()) {
      notify('ছাড়ের শিরোনাম লিখুন (যেমন: প্রথম সপ্তাহের অফার)।', 'warning');
      return;
    }
    if (pct < 1) {
      notify('ছাড় ১% থেকে ৯০%-এর মধ্যে হতে হবে।', 'warning');
      return;
    }
    setBusyKey('save-discount');
    try {
      await saveDiscountOffer(
        {
          scope: 'series',
          title: dTitle.trim(),
          discountPercent: pct,
          seriesKey: target.seriesKey,
          storyId: target.storyId,
          seriesTitle: target.title,
          ownerId,
          active: dActive,
          expiresAt: fromDateTimeLocal(dExpires),
        },
        editDiscountId || undefined
      );
      notify(editDiscountId ? 'সিরিজ ছাড় আপডেট হয়েছে।' : 'সিরিজের জন্য ছাড় চালু হয়েছে।', 'success');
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
    const target = resolveTarget(cTarget);
    if (!target && !editCouponId) {
      notify('প্রথমে একটি পেইড সিরিজ বা পেইড গল্প নির্বাচন করুন।', 'warning');
      return;
    }
    const normalized = normalizeCouponCode(cCode);
    if (!isValidCouponCode(normalized)) {
      notify('কুপন কোড কমপক্ষে ৩ অক্ষরের ইংরেজি অক্ষর বা সংখ্যা হতে হবে (যেমন: READER20)।', 'warning');
      return;
    }
    const pct = sanitizePromoPercent(cPercent);
    if (pct < 1) {
      notify('কুপন ছাড় ১% থেকে ৯০%-এর মধ্যে হতে হবে।', 'warning');
      return;
    }
    setBusyKey('save-coupon');
    try {
      const existing = editCouponId ? coupons.find((c) => c.id === editCouponId) : null;
      await saveCouponCode(
        {
          code: existing ? existing.code : normalized,
          scope: 'series',
          discountPercent: pct,
          seriesKey: existing ? existing.seriesKey : target?.seriesKey || null,
          storyId: existing ? existing.storyId : target?.storyId || null,
          seriesTitle: existing ? existing.seriesTitle : target?.title || null,
          ownerId,
          active: cActive,
          maxUses: cMaxUses.trim() ? Number(cMaxUses) : null,
          expiresAt: fromDateTimeLocal(cExpires),
        },
        editCouponId || undefined
      );
      notify(editCouponId ? 'কুপন আপডেট হয়েছে।' : `"${normalized}" কুপন তৈরি হয়েছে।`, 'success');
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
      notify(offer.active ? 'অফার বন্ধ করা হয়েছে।' : 'অফার চালু করা হয়েছে।', 'success');
    } catch (err) {
      notify(friendlyFirebaseError(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteDiscount = async (offer: DiscountOffer) => {
    const ok = await askConfirm({
      title: 'অফার মুছে ফেলুন',
      message: `"${offer.title}" অফারটি মুছে ফেলতে চান?`,
      confirmText: 'মুছে ফেলুন',
      destructive: true,
    });
    if (!ok) return;
    setBusyKey(`dd-${offer.id}`);
    try {
      await deleteDiscountOffer(offer.id);
      setDiscounts((prev) => prev.filter((item) => item.id !== offer.id));
      await refreshDiscounts();
      notify('অফার মুছে ফেলা হয়েছে।', 'success');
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
      notify(coupon.active ? 'কুপন বন্ধ করা হয়েছে।' : 'কুপন চালু করা হয়েছে।', 'success');
    } catch (err) {
      notify(friendlyFirebaseError(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteCoupon = async (coupon: CouponCode) => {
    const ok = await askConfirm({
      title: 'কুপন মুছে ফেলুন',
      message: `"${coupon.code}" কুপনটি মুছে ফেলতে চান?`,
      confirmText: 'মুছে ফেলুন',
      destructive: true,
    });
    if (!ok) return;
    setBusyKey(`dc-${coupon.id}`);
    try {
      await deleteCouponCode(coupon.id);
      setCoupons((prev) => prev.filter((item) => item.id !== coupon.id));
      notify('কুপন মুছে ফেলা হয়েছে।', 'success');
    } catch (err) {
      notify(friendlyFirebaseError(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {loadError && (
        <div className="rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] px-4 py-3 text-xs text-[var(--gg-danger)] flex flex-wrap items-center justify-between gap-2">
          <span>ছাড় ও কুপন লোড করতে সমস্যা হয়েছে ({loadError})।</span>
          <button
            type="button"
            onClick={() => void loadPromos()}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[var(--gg-danger)] text-white font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" /> রিফ্রেশ
          </button>
        </div>
      )}

      {paidTargets.length === 0 && (
        <div className="rounded-2xl border border-[var(--gg-gold)]/40 bg-[var(--gg-gold-soft)] p-5 text-sm text-[var(--gg-ink)]">
          আপনার কোনো পেইড সিরিজ বা পেইড গল্প এখনও নেই। <strong>আমার লেখা</strong> ট্যাব থেকে যেকোনো সিরিজ পেইড করার পর এখানে পাঠকদের জন্য ছাড় ও কুপন কোড তৈরি করতে পারবেন।
        </div>
      )}

      {/* 1. Series Discount Offer */}
      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-5">
        <div>
          <h2 className="font-literary text-xl font-bold flex items-center gap-2">
            <Tag className="w-5 h-5 text-[var(--gg-gold)]" aria-hidden="true" />
            পেইড সিরিজে ছাড় (Discount)
          </h2>
          <p className="text-xs text-[var(--gg-muted)] mt-1">
            এখানে ছাড় সেট করলে পাঠকরা সরাসরি কম দামে আপনার পেইড সিরিজ/গল্প দেখতে ও কিনতে পারবেন (সর্বনিম্ন ৳১০ প্রদেয়)।
          </p>
        </div>

        <form onSubmit={handleSaveDiscount} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="space-y-1 sm:col-span-2">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">পেইড সিরিজ / গল্প নির্বাচন করুন *</span>
            <select
              value={dTarget}
              onChange={(e) => setDTarget(e.target.value)}
              disabled={paidTargets.length === 0}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm disabled:opacity-60"
            >
              {paidTargets.length === 0 && <option value="">কোনো পেইড সিরিজ নেই</option>}
              {paidTargets.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.kind === 'series' ? 'সিরিজ' : 'গল্প'}: {t.title} (৳{t.price})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">অফারের শিরোনাম *</span>
            <input
              type="text"
              value={dTitle}
              onChange={(e) => setDTitle(e.target.value)}
              placeholder="যেমন: পাঠকদের জন্য বিশেষ ছাড়"
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
              maxLength={120}
              required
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
          <label className="space-y-1 sm:col-span-2">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">মেয়াদ শেষের সময় (ঐচ্ছিক)</span>
            <input
              type="datetime-local"
              value={dExpires}
              onChange={(e) => setDExpires(e.target.value)}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
            />
          </label>
          <div className="flex items-end">
            <label className="inline-flex items-center gap-2 text-sm pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={dActive}
                onChange={(e) => setDActive(e.target.checked)}
                className="w-4 h-4 accent-[var(--gg-brand)]"
              />
              <span>চালু রাখুন</span>
            </label>
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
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
              disabled={paidTargets.length === 0 || busyKey === 'save-discount'}
              className="px-5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-60"
            >
              {busyKey === 'save-discount'
                ? 'সংরক্ষণ হচ্ছে...'
                : editDiscountId
                  ? 'ছাড় আপডেট করুন'
                  : 'ছাড় সেট করুন'}
            </button>
          </div>
        </form>

        <div className="divide-y divide-[var(--gg-line)] border-t border-[var(--gg-line)]">
          {loading ? (
            <p className="py-5 text-center text-sm text-[var(--gg-muted)]">লোড হচ্ছে...</p>
          ) : discounts.length === 0 ? (
            <p className="py-5 text-center text-sm text-[var(--gg-muted)]">কোনো সিরিজ ছাড় সেট করা হয়নি।</p>
          ) : (
            discounts.map((d) => {
              const live = isDiscountOfferActive(d);
              const expired = isPromoExpired(d.expiresAt);
              return (
                <div key={d.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] px-2.5 py-0.5 text-xs font-bold font-mono-num">
                        -{sanitizePromoPercent(d.discountPercent)}%
                      </span>
                      <span className="font-semibold text-sm truncate">{d.seriesTitle || d.title}</span>
                    </div>
                    <p className="text-xs text-[var(--gg-muted)]">
                      {d.title}
                      {d.expiresAt ? ` · মেয়াদ: ${new Date(d.expiresAt).toLocaleString('bn-BD')}` : ''}
                      {' · '}
                      <span className={live ? 'text-[var(--gg-brand)] font-semibold' : 'text-[var(--gg-danger)] font-semibold'}>
                        {expired ? 'মেয়াদোত্তীর্ণ' : d.active ? 'সক্রিয়' : 'বন্ধ'}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyKey === `td-${d.id}`}
                      onClick={() => void handleToggleDiscount(d)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                        d.active
                          ? 'border-[var(--gg-brand)]/40 text-[var(--gg-brand)] bg-[var(--gg-brand-soft)]'
                          : 'border-[var(--gg-line)] text-[var(--gg-muted)]'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {d.active ? 'বন্ধ' : 'চালু'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditDiscountId(d.id);
                        setDTarget(d.seriesKey ? `series:${d.seriesKey}` : d.storyId ? `story:${d.storyId}` : '');
                        setDTitle(d.title);
                        setDPercent(String(d.discountPercent));
                        setDExpires(toDateTimeLocal(d.expiresAt));
                        setDActive(d.active);
                      }}
                      className="p-1.5 rounded-lg border border-[var(--gg-line)] text-[var(--gg-ink-soft)]"
                      aria-label="সম্পাদনা"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `dd-${d.id}`}
                      onClick={() => void handleDeleteDiscount(d)}
                      className="p-1.5 rounded-lg border border-[var(--gg-danger)]/35 text-[var(--gg-danger)]"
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

      {/* 2. Series Coupon Codes */}
      <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-5">
        <div>
          <h2 className="font-literary text-xl font-bold flex items-center gap-2">
            <TicketPercent className="w-5 h-5 text-[var(--gg-brand)]" aria-hidden="true" />
            পেইড সিরিজের কুপন কোড
          </h2>
          <p className="text-xs text-[var(--gg-muted)] mt-1">
            আপনার নির্দিষ্ট পেইড সিরিজ বা গল্পের জন্য পাঠকদের কুপন কোড বানিয়ে দিন। তারা চেকআউটে কোড বসিয়ে ছাড় পাবেন।
          </p>
        </div>

        <form onSubmit={handleSaveCoupon} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="space-y-1 sm:col-span-2 lg:col-span-1">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">পেইড সিরিজ / গল্প *</span>
            <select
              value={cTarget}
              onChange={(e) => setCTarget(e.target.value)}
              disabled={Boolean(editCouponId) || paidTargets.length === 0}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm disabled:opacity-60"
            >
              {paidTargets.length === 0 && <option value="">কোনো পেইড সিরিজ নেই</option>}
              {paidTargets.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.title} (৳{t.price})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">কুপন কোড *</span>
            <input
              type="text"
              value={cCode}
              onChange={(e) => setCCode(normalizeCouponCode(e.target.value))}
              placeholder="যেমন: FAN20"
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
            <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">সর্বোচ্চ ব্যবহার (ফাঁকা = সীমাহীন)</span>
            <input
              type="number"
              min={1}
              value={cMaxUses}
              onChange={(e) => setCMaxUses(e.target.value)}
              placeholder="যেমন: 50"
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
          <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-3">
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
                disabled={paidTargets.length === 0 || busyKey === 'save-coupon'}
                className="px-5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-60"
              >
                {busyKey === 'save-coupon'
                  ? 'সংরক্ষণ হচ্ছে...'
                  : editCouponId
                    ? 'কুপন আপডেট করুন'
                    : 'কুপন তৈরি করুন'}
              </button>
            </div>
          </div>
        </form>

        <div className="divide-y divide-[var(--gg-line)] border-t border-[var(--gg-line)]">
          {loading ? (
            <p className="py-5 text-center text-sm text-[var(--gg-muted)]">লোড হচ্ছে...</p>
          ) : coupons.length === 0 ? (
            <p className="py-5 text-center text-sm text-[var(--gg-muted)]">কোনো কুপন কোড তৈরি করা হয়নি।</p>
          ) : (
            coupons.map((c) => {
              const usable = isCouponUsable(c);
              const expired = isPromoExpired(c.expiresAt);
              const limitReached = Boolean(c.maxUses && c.usedCount >= c.maxUses);
              return (
                <div key={c.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded-lg bg-[var(--gg-brand-soft)] border border-[var(--gg-brand)]/30 px-2.5 py-0.5 text-sm font-bold text-[var(--gg-brand)] font-mono-num">
                        {c.code}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(c.code);
                          notify(`"${c.code}" কপি হয়েছে।`, 'info');
                        }}
                        className="p-1 text-[var(--gg-muted)] hover:text-[var(--gg-brand)]"
                        aria-label="কুপন কপি করুন"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <span className="rounded-full bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] px-2 py-0.5 text-xs font-bold font-mono-num">
                        -{sanitizePromoPercent(c.discountPercent)}%
                      </span>
                      <span className="text-xs text-[var(--gg-muted)] font-mono-num">
                        ব্যবহার: {c.usedCount || 0}
                        {c.maxUses ? `/${c.maxUses}` : ''}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--gg-muted)]">
                      {c.seriesTitle || c.seriesKey || c.storyId}
                      {c.expiresAt ? ` · মেয়াদ: ${new Date(c.expiresAt).toLocaleString('bn-BD')}` : ''}
                      {' · '}
                      <span className={usable ? 'text-[var(--gg-brand)] font-semibold' : 'text-[var(--gg-danger)] font-semibold'}>
                        {expired ? 'মেয়াদোত্তীর্ণ' : limitReached ? 'সীমা শেষ' : c.active ? 'সক্রিয়' : 'বন্ধ'}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyKey === `tc-${c.id}`}
                      onClick={() => void handleToggleCoupon(c)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                        c.active
                          ? 'border-[var(--gg-brand)]/40 text-[var(--gg-brand)] bg-[var(--gg-brand-soft)]'
                          : 'border-[var(--gg-line)] text-[var(--gg-muted)]'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {c.active ? 'বন্ধ' : 'চালু'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditCouponId(c.id);
                        setCTarget(c.seriesKey ? `series:${c.seriesKey}` : c.storyId ? `story:${c.storyId}` : '');
                        setCCode(c.code);
                        setCPercent(String(c.discountPercent));
                        setCMaxUses(c.maxUses ? String(c.maxUses) : '');
                        setCExpires(toDateTimeLocal(c.expiresAt));
                        setCActive(c.active);
                      }}
                      className="p-1.5 rounded-lg border border-[var(--gg-line)] text-[var(--gg-ink-soft)]"
                      aria-label="সম্পাদনা"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `dc-${c.id}`}
                      onClick={() => void handleDeleteCoupon(c)}
                      className="p-1.5 rounded-lg border border-[var(--gg-danger)]/35 text-[var(--gg-danger)]"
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
    </div>
  );
};
