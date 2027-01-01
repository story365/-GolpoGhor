import React, { useEffect, useMemo, useRef, useState } from 'react';
import { updateProfile } from 'firebase/auth';
import { BadgeCheck, Camera, Crown, Loader2, Lock, LogOut, ShieldCheck, Tag, TicketPercent, Trash2, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  fetchPublicProfile,
  savePublicProfile,
  sendSupportMessage,
  submitReport,
  fetchMySupportMessages,
  createPaymentIntent,
  lookupSeriesCoupon,
  updateUserAvatarEverywhere,
  updateUserNameEverywhere,
  uploadImageAsset,
} from '../../firebase/service';
import { createGatewayPayment, verifyGatewayPayment } from '../../firebase/paymentApi';
import type { CouponCode, SupportMessage } from '../../types';
import { hasPremiumBadge, hasVerificationBadge, isSafeHttpUrl, isStaffRole } from '../../utils/storyUtils';
import {
  calculatePriceBreakdown,
  getBestSeriesDiscount,
  isValidCouponCode,
  normalizeCouponCode,
  validateCouponForSeries,
} from '../../utils/promoUtils';
import { friendlyFirebaseError } from '../../firebase/config';
import { Modal } from '../ui/Modal';
import { UserAvatar } from '../ui/UserAvatar';

export const ProfileModal: React.FC = () => {
  const {
    profileModalOpen,
    closeProfileModal,
    user,
    profile,
    settings,
    refreshProfile,
    refreshStories,
    navigate,
    logout,
    notify,
  } = useApp();

  const [name, setName] = useState(profile?.name || '');
  const [bio, setBio] = useState('');
  const [website, setWebsite] = useState('');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl || user?.photoURL || '');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!profileModalOpen || !user) return;
    setName(profile?.name || '');
    setAvatarUrl(profile?.avatarUrl || user.photoURL || '');
    fetchPublicProfile(user.uid).then((pub) => {
      if (pub) {
        setBio(pub.bio || '');
        setWebsite(pub.website || '');
        if (pub.avatarUrl) setAvatarUrl(pub.avatarUrl);
      }
    }).catch(() => {});
  }, [profileModalOpen, profile?.name, profile?.avatarUrl, user]);

  if (!profileModalOpen || !user || !profile) return null;

  const handleAvatarUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const uploadedUrl = await uploadImageAsset(
        `avatars/${user.uid}`,
        file,
        settings.paymentWorkerUrl
      );
      await updateProfile(user, { photoURL: uploadedUrl }).catch(() => {});
      await updateUserAvatarEverywhere(user.uid, name.trim() || profile.name, uploadedUrl);
      setAvatarUrl(uploadedUrl);
      await refreshProfile();
      notify('প্রোফাইল ছবি সফলভাবে আপডেট হয়েছে।', 'success');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setUploadingAvatar(true);
    try {
      await updateProfile(user, { photoURL: '' }).catch(() => {});
      await updateUserAvatarEverywhere(user.uid, name.trim() || profile.name, '');
      setAvatarUrl('');
      await refreshProfile();
      notify('প্রোফাইল ছবি সরানো হয়েছে।', 'info');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) return notify('সঠিক নাম লিখুন।', 'warning');
    setSaving(true);
    try {
      await updateProfile(user, { displayName: name.trim() });
      await updateUserNameEverywhere(user.uid, name.trim());
      await savePublicProfile({
        uid: user.uid,
        displayName: name.trim(),
        bio: bio.trim(),
        website: website.trim(),
        ...(avatarUrl ? { avatarUrl } : {}),
      });
      await refreshProfile();
      await refreshStories();
      notify('প্রোফাইল সফলভাবে আপডেট হয়েছে।', 'success');
      closeProfileModal();
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const showVerified = hasVerificationBadge(profile);
  const showPremium = hasPremiumBadge(profile);

  return (
    <Modal title={profile.name} eyebrow={`${profile.role} Account`} onClose={closeProfileModal}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-paper)]">
          <UserAvatar src={avatarUrl} name={name || profile.name} size="xl" />
          <div className="flex-1 min-w-[160px] space-y-2">
            <div>
              <p className="text-xs font-semibold text-[var(--gg-ink)]">প্রোফাইল ছবি</p>
              <p className="text-[11px] text-[var(--gg-muted)]">PNG, JPG বা WEBP (সর্বোচ্চ 2MB)</p>
            </div>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              disabled={uploadingAvatar}
              onChange={(e) => {
                void handleAvatarUpload(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => avatarInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold hover:bg-[var(--gg-brand-hover)] disabled:opacity-50"
              >
                {uploadingAvatar ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {uploadingAvatar ? 'আপলোড হচ্ছে…' : avatarUrl ? 'ছবি বদলান' : 'ছবি আপলোড'}
              </button>
              {avatarUrl && (
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => void handleRemoveAvatar()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-semibold disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> সরান
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="text-xs text-[var(--gg-muted)] space-y-1.5">
          <p className="flex flex-wrap items-center gap-1.5">
            <span>{profile.email}</span>
            {showVerified && (
              <BadgeCheck className="w-4 h-4 text-[var(--gg-info)]" aria-label="Verified badge" />
            )}
            {showPremium && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] text-[11px] font-bold">
                <Crown className="w-3 h-3" aria-hidden="true" /> প্রিমিয়াম
              </span>
            )}
          </p>
          {showPremium && profile.membershipExpiry && (
            <p className="text-[11px] text-[var(--gg-gold)]">
              প্রিমিয়াম মেয়াদ: {new Date(profile.membershipExpiry).toLocaleDateString('bn-BD')}
            </p>
          )}
          <p className="font-mono-num break-all">UID: {profile.uid}</p>
        </div>

        <label className="block">
          <span className="text-xs font-semibold block mb-1">প্রদর্শিত নাম</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold block mb-1">পরিচিতি (Bio)</span>
          <textarea
            rows={2}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="আপনার সম্পর্কে সংক্ষেপে লিখুন"
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold block mb-1">ওয়েবসাইট (ঐচ্ছিক)</span>
          <input
            type="url"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            placeholder="https://"
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
          />
        </label>

        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-50"
          >
            {saving ? 'সেভ হচ্ছে…' : 'প্রোফাইল সেভ'}
          </button>
          <button
            type="button"
            onClick={() => { closeProfileModal(); navigate('membership'); }}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[var(--gg-gold-soft)] text-[var(--gg-gold)] text-sm font-semibold"
          >
            <Crown className="w-4 h-4" /> প্রিমিয়াম
          </button>
          {isStaffRole(profile.role) && (
            <button
              type="button"
              onClick={() => { closeProfileModal(); navigate('admin'); }}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-sm font-semibold"
            >
              <ShieldCheck className="w-4 h-4" /> Admin Panel
            </button>
          )}
          <button
            type="button"
            onClick={() => logout()}
            className="ml-auto inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-sm font-semibold"
          >
            <LogOut className="w-4 h-4" /> লগআউট
          </button>
        </div>
      </div>
    </Modal>
  );
};

export const SupportModal: React.FC = () => {
  const { supportModalOpen, closeSupportModal, user, profile, requireAuth, notify } = useApp();
  const [msgs, setMsgs] = useState<SupportMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!supportModalOpen || !user) return;
    fetchMySupportMessages(user.uid).then(setMsgs).catch(() => {});
  }, [supportModalOpen, user]);

  if (!supportModalOpen) return null;

  const handleSend = async () => {
    if (!requireAuth() || !user || !profile) return;
    if (!text.trim()) return notify('মেসেজ লিখুন।', 'warning');
    setSending(true);
    try {
      await sendSupportMessage(profile, text.trim());
      setText('');
      setMsgs(await fetchMySupportMessages(user.uid));
      notify('আপনার মেসেজ অ্যাডমিনের কাছে পাঠানো হয়েছে।', 'success');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal title="অ্যাডমিনকে মেসেজ পাঠান" eyebrow="Support & Feedback" onClose={closeSupportModal}>
      <div className="space-y-4">
        {user ? (
          <div className="max-h-60 overflow-y-auto space-y-2.5">
            {msgs.map((m) => (
              <div key={m.id} className="p-3 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] text-sm space-y-1">
                <p><strong>আপনি:</strong> {m.message}</p>
                {m.reply ? (
                  <p className="text-[var(--gg-brand)]"><strong>অ্যাডমিন:</strong> {m.reply}</p>
                ) : (
                  <p className="text-xs text-[var(--gg-muted)]">উত্তরের অপেক্ষায়…</p>
                )}
              </div>
            ))}
            {msgs.length === 0 && (
              <p className="text-xs text-[var(--gg-muted)]">এখনো কোনো সাপোর্ট মেসেজ পাঠাননি।</p>
            )}
          </div>
        ) : (
          <p className="text-sm text-[var(--gg-muted)]">মেসেজ পাঠাতে প্রথমে লগইন করুন।</p>
        )}

        <textarea
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="আপনার প্রশ্ন, মতামত বা সমস্যা লিখুন…"
          className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
        />
        <button
          type="button"
          disabled={sending}
          onClick={handleSend}
          className="w-full py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-50"
        >
          {sending ? 'পাঠানো হচ্ছে…' : 'মেসেজ পাঠান'}
        </button>
      </div>
    </Modal>
  );
};

export const ReportModal: React.FC = () => {
  const { reportTarget, closeReportModal, user, profile, requireAuth, notify } = useApp();
  const [reason, setReason] = useState('অনুপযুক্ত বিষয়বস্তু');
  const [details, setDetails] = useState('');

  if (!reportTarget) return null;

  const handleSubmit = async () => {
    if (!requireAuth() || !user || !profile) return;
    try {
      await submitReport({
        targetType: reportTarget.targetType,
        targetId: reportTarget.targetId,
        storyId: reportTarget.storyId || null,
        reason,
        details: details.trim(),
        reporterId: user.uid,
        reporterName: profile.name,
      });
      setDetails('');
      notify('রিপোর্ট জমা হয়েছে। মডারেশন টিম এটি পর্যালোচনা করবে।', 'success');
      closeReportModal();
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  return (
    <Modal title="কনটেন্ট রিপোর্ট করুন" eyebrow="Community Safety" onClose={closeReportModal} maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="text-sm text-[var(--gg-muted)]">বিষয়: {reportTarget.label || reportTarget.targetId}</p>
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
        >
          <option value="অনুপযুক্ত বিষয়বস্তু">অনুপযুক্ত বিষয়বস্তু</option>
          <option value="স্প্যাম বা বিজ্ঞাপন">স্প্যাম বা বিজ্ঞাপন</option>
          <option value="কপিরাইট লঙ্ঘন">কপিরাইট লঙ্ঘন</option>
          <option value="হয়রানি বা গালিগালাজ">হয়রানি বা গালিগালাজ</option>
        </select>
        <textarea
          rows={3}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="অতিরিক্ত তথ্য (ঐচ্ছিক)"
          className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
        />
        <button
          type="button"
          onClick={handleSubmit}
          className="w-full py-2.5 rounded-xl bg-[var(--gg-danger)] text-white text-sm font-semibold"
        >
          রিপোর্ট জমা দিন
        </button>
      </div>
    </Modal>
  );
};

export const DonateModal: React.FC = () => {
  const { donateTarget, closeDonateModal, user, profile, settings, requireAuth, notify } = useApp();
  const [amount, setAmount] = useState('100');
  const [provider, setProvider] = useState<'bkash' | 'nagad' | 'card'>('bkash');
  const [trxId, setTrxId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!donateTarget) return null;

  const workerUrlRaw = (settings.paymentWorkerUrl || '').trim();
  const workerUrl = isSafeHttpUrl(workerUrlRaw) ? workerUrlRaw : '';
  const donationUrlRaw = (settings.paymentDonationUrl || '').trim();
  const donationCheckoutUrl = isSafeHttpUrl(donationUrlRaw) ? donationUrlRaw : null;

  const handleDonate = async () => {
    if (!requireAuth() || !user || !profile) return;
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt < 20) return notify('ন্যূনতম ২০ টাকা পরিমাণ দিন।', 'warning');
    const cleanRef = trxId.trim().slice(0, 120);

    setSubmitting(true);
    try {
      const txId = await createPaymentIntent({
        userId: user.uid,
        userName: profile.name,
        type: 'donation',
        provider,
        amount: amt,
        currency: 'BDT',
        targetId: donateTarget.authorId,
        writerId: donateTarget.authorId,
        ...(cleanRef ? { referenceId: cleanRef } : {}),
      });

      if (cleanRef && workerUrl) {
        const verifyRes = await verifyGatewayPayment(workerUrl, cleanRef, txId);
        if (verifyRes.ok && verifyRes.autoApproved) {
          setTrxId('');
          notify(`ধন্যবাদ! আপনার ৳${amt} সহায়তা স্বয়ংক্রিয়ভাবে যাচাই হয়েছে এবং লেখকের ড্যাশবোর্ডে যুক্ত হয়েছে।`, 'success');
          closeDonateModal();
          return;
        }
      }

      if (!cleanRef && workerUrl) {
        const gwRes = await createGatewayPayment(workerUrl, {
          type: 'donation',
          amount: amt,
          provider,
          targetId: donateTarget.authorId,
          txId,
          cusName: profile.name,
          returnBaseUrl: `${window.location.origin}${window.location.pathname}`,
        });
        if (gwRes.ok && gwRes.payment_url) {
          closeDonateModal();
          window.location.assign(gwRes.payment_url);
          return;
        }
      }

      if (donationCheckoutUrl && !cleanRef) {
        closeDonateModal();
        window.location.assign(donationCheckoutUrl);
        return;
      }

      setTrxId('');
      notify(
        cleanRef
          ? `সহায়তা TrxID (${cleanRef}) জমা হয়েছে। অ্যাডমিন যাচাই করে লেখকের ড্যাশবোর্ডে যুক্ত করবেন।`
          : `সহায়তা অনুরোধ (${txId.slice(0, 8)}) সংরক্ষিত হয়েছে।`,
        'success'
      );
      closeDonateModal();
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title={`${donateTarget.authorName}-কে সহায়তা`} eyebrow="Writer Support" onClose={closeDonateModal} maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="text-xs text-[var(--gg-muted)] leading-relaxed">
          {workerUrl
            ? 'পরিমাণ নির্বাচন করে বাটনে ক্লিক করলে সঠিক মূল্যসহ সরাসরি SecurePay BD পেমেন্ট পেইজে নিয়ে যাবে। পেমেন্ট সম্পন্ন হলে লেখকের ড্যাশবোর্ডে স্বয়ংক্রিয়ভাবে যুক্ত হবে।'
            : donationCheckoutUrl
              ? 'পরিমাণ নির্বাচন করে বাটনে ক্লিক করলে সরাসরি SecurePay BD পেমেন্ট পেইজে নিয়ে যাবে। পেমেন্ট শেষে TrxID জমা দিন।'
              : 'নিরাপত্তার জন্য এখানে কোনো PIN বা OTP নেওয়া হয় না। অ্যাডমিন প্যানেলে পেমেন্ট গেটওয়ে যুক্ত করলে সরাসরি পেমেন্ট পেইজে চলে যাবে।'}
        </p>
        <div className="flex gap-2">
          {['50', '100', '250', '500'].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setAmount(preset)}
              className={`flex-1 py-2 rounded-xl text-sm font-semibold tabular-nums ${
                amount === preset ? 'bg-[var(--gg-brand)] text-white' : 'bg-[var(--gg-surface-alt)]'
              }`}
            >
              ৳{preset}
            </button>
          ))}
        </div>
        <select
          value={provider}
          onChange={(e) => setProvider(e.target.value as 'bkash' | 'nagad' | 'card')}
          className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
        >
          <option value="bkash">bKash</option>
          <option value="nagad">Nagad</option>
          <option value="card">Card</option>
        </select>
        <input
          type="text"
          value={trxId}
          onChange={(e) => setTrxId(e.target.value)}
          placeholder="পেমেন্ট করে থাকলে TrxID লিখুন (ঐচ্ছিক)"
          className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-xs"
        />
        <button
          type="button"
          disabled={submitting}
          onClick={handleDonate}
          className="w-full py-2.5 rounded-xl bg-[var(--gg-gold)] text-white text-sm font-bold disabled:opacity-50"
        >
          {submitting
            ? 'প্রসেস হচ্ছে…'
            : trxId.trim()
              ? 'TrxID জমা দিন'
              : workerUrl || donationCheckoutUrl
                ? `৳${amount} সহায়তা পেমেন্ট করুন`
                : 'অনুরোধ তৈরি করুন'}
        </button>
      </div>
    </Modal>
  );
};

export const PurchaseModal: React.FC = () => {
  const {
    purchaseTarget,
    closePurchaseModal,
    user,
    profile,
    settings,
    discounts,
    requireAuth,
    refreshMyPurchases,
    refreshNotifications,
    notify,
  } = useApp();
  const [provider, setProvider] = useState<'bkash' | 'nagad' | 'card'>('bkash');
  const [trxId, setTrxId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [couponInput, setCouponInput] = useState('');
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<CouponCode | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);

  const story = purchaseTarget?.story || null;
  const isSeries = Boolean(purchaseTarget?.isSeries);
  const targetStoryId = story?.id || '';

  useEffect(() => {
    setCouponInput('');
    setAppliedCoupon(null);
    setCouponError(null);
    setTrxId('');
  }, [targetStoryId]);

  const baseAmount = Math.max(0, Math.round(Number(story?.price) || 0));

  const seriesDiscount = useMemo(() => {
    if (!story) return null;
    return getBestSeriesDiscount(discounts, {
      seriesKey: story.seriesKey || null,
      storyId: story.id,
    });
  }, [discounts, story]);

  const pricing = useMemo(
    () =>
      calculatePriceBreakdown({
        basePrice: baseAmount,
        discount: seriesDiscount,
        coupon: appliedCoupon,
      }),
    [baseAmount, seriesDiscount, appliedCoupon]
  );

  if (!purchaseTarget || !story) return null;

  const titleLabel = isSeries ? story.seriesTitle || story.title : story.title;
  const workerUrlRaw = (settings.paymentWorkerUrl || '').trim();
  const workerUrl = isSafeHttpUrl(workerUrlRaw) ? workerUrlRaw : '';
  const fallbackCheckoutRaw = (settings.paymentMonthlyUrl || '').trim();
  const fallbackCheckoutUrl = isSafeHttpUrl(fallbackCheckoutRaw) ? fallbackCheckoutRaw : null;

  const handleApplyCoupon = async () => {
    const code = normalizeCouponCode(couponInput);
    setCouponError(null);
    if (!isValidCouponCode(code)) {
      setAppliedCoupon(null);
      setCouponError('সঠিক কুপন কোড লিখুন (কমপক্ষে ৩ অক্ষর)।');
      return;
    }
    setApplyingCoupon(true);
    try {
      const found = await lookupSeriesCoupon(code, {
        seriesKey: story.seriesKey || null,
        storyId: story.id,
      });
      if (!found) {
        setAppliedCoupon(null);
        setCouponError('এই সিরিজের জন্য কুপন কোডটি পাওয়া যায়নি।');
        return;
      }
      const check = validateCouponForSeries(found, {
        seriesKey: story.seriesKey || null,
        storyId: story.id,
        authorId: story.authorId,
      });
      if (!check.valid) {
        setAppliedCoupon(null);
        setCouponError(check.reason || 'কুপনটি ব্যবহারযোগ্য নয়।');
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

  const handlePurchase = async () => {
    if (!requireAuth() || !user || !profile) return;
    if (!pricing.finalAmount || pricing.finalAmount <= 0) {
      return notify('এই লেখাটির মূল্য নির্ধারিত হয়নি।', 'warning');
    }
    const cleanRef = trxId.trim().slice(0, 120);
    setSubmitting(true);
    try {
      const txId = await createPaymentIntent({
        userId: user.uid,
        userName: profile.name,
        type: 'story_purchase',
        provider,
        amount: pricing.finalAmount,
        originalAmount: pricing.originalAmount,
        ...(pricing.discountPercent > 0 ? { discountPercent: pricing.discountPercent } : {}),
        ...(pricing.discountId ? { discountId: pricing.discountId } : {}),
        ...(pricing.couponCode ? { couponCode: pricing.couponCode } : {}),
        ...(pricing.couponPercent > 0 ? { couponPercent: pricing.couponPercent } : {}),
        ...(pricing.couponId ? { couponId: pricing.couponId } : {}),
        currency: 'BDT',
        targetId: story.id,
        writerId: story.authorId,
        ...(story.seriesKey ? { seriesKey: story.seriesKey } : {}),
        ...(cleanRef ? { referenceId: cleanRef } : {}),
      });

      if (cleanRef && workerUrl) {
        const res = await verifyGatewayPayment(workerUrl, cleanRef, txId);
        if (res.ok && res.autoApproved) {
          setTrxId('');
          await Promise.all([refreshMyPurchases(), refreshNotifications()]);
          notify(`অভিনন্দন! "${titleLabel}" সফলভাবে আনলক হয়েছে।`, 'success');
          closePurchaseModal();
          return;
        }
      }

      if (!cleanRef && workerUrl) {
        const gwRes = await createGatewayPayment(workerUrl, {
          type: 'story_purchase',
          amount: pricing.finalAmount,
          provider,
          targetId: story.id,
          txId,
          cusName: profile.name,
          ...(pricing.couponCode ? { couponCode: pricing.couponCode } : {}),
          returnBaseUrl: `${window.location.origin}${window.location.pathname}`,
        });
        if (gwRes.ok && gwRes.payment_url) {
          closePurchaseModal();
          window.location.assign(gwRes.payment_url);
          return;
        }
        if (gwRes.status === 400 && gwRes.error) {
          notify(gwRes.error, 'warning');
          return;
        }
      }

      if (!cleanRef && fallbackCheckoutUrl) {
        closePurchaseModal();
        window.location.assign(fallbackCheckoutUrl);
        return;
      }

      setTrxId('');
      notify(
        cleanRef
          ? `পেমেন্ট TrxID (${cleanRef}) জমা হয়েছে। অ্যাডমিন যাচাই করলে লেখা/সিরিজ আনলক হবে।`
          : `ক্রয় অনুরোধ (${txId.slice(0, 8)}) সংরক্ষিত হয়েছে।`,
        'success'
      );
      closePurchaseModal();
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={isSeries ? 'পেইড সিরিজ কিনুন' : 'পেইড লেখা কিনুন'}
      eyebrow={`লেখক: ${story.author}`}
      onClose={closePurchaseModal}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-[var(--gg-gold)]/40 bg-[var(--gg-gold-soft)] p-3.5 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <p className="font-literary font-bold text-base text-[var(--gg-ink)] flex items-center gap-1.5 min-w-0">
              <Lock className="w-4 h-4 text-[var(--gg-gold)] shrink-0" aria-hidden="true" />
              <span className="truncate">{titleLabel}</span>
            </p>
            {pricing.discountPercent > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--gg-gold)] text-[#10261e] px-2 py-0.5 text-[10px] font-bold shrink-0">
                <Tag className="w-2.5 h-2.5" aria-hidden="true" />
                -{pricing.discountPercent}%
              </span>
            )}
          </div>
          <p className="text-sm font-bold text-[var(--gg-gold)] tabular-nums flex items-baseline gap-2 flex-wrap">
            <span>মূল্য: ৳{pricing.finalAmount}</span>
            {pricing.totalSaved > 0 && (
              <span className="text-xs text-[var(--gg-muted)] line-through font-normal">
                ৳{pricing.originalAmount}
              </span>
            )}
            {isSeries && <span className="text-xs font-medium text-[var(--gg-ink-soft)]">(সম্পূর্ণ সিরিজ)</span>}
          </p>
          {pricing.totalSaved > 0 && (
            <div className="pt-1.5 border-t border-[var(--gg-gold)]/25 text-xs space-y-0.5 tabular-nums">
              {pricing.discountPercent > 0 && (
                <div className="flex justify-between text-[var(--gg-ink-soft)]">
                  <span>{pricing.discountTitle || 'লেখকের ছাড়'} (-{pricing.discountPercent}%)</span>
                  <span>-৳{pricing.discountAmount}</span>
                </div>
              )}
              {pricing.couponCode && pricing.couponPercent > 0 && (
                <div className="flex justify-between text-[var(--gg-brand)] font-semibold">
                  <span>কুপন {pricing.couponCode} (-{pricing.couponPercent}%)</span>
                  <span>-৳{pricing.couponAmount}</span>
                </div>
              )}
            </div>
          )}
          <p className="text-xs text-[var(--gg-ink-soft)] leading-relaxed">
            প্রিমিয়াম সদস্যপদ থাকলেও পেইড সিরিজ ও পেইড গল্প আলাদাভাবে কিনতে হয়। একবার কিনলে স্থায়ীভাবে পড়তে পারবেন।
          </p>
        </div>

        {/* Series Coupon Input */}
        <div className="space-y-1.5">
          {appliedCoupon ? (
            <div className="flex items-center justify-between rounded-xl border border-[var(--gg-brand)]/40 bg-[var(--gg-brand-soft)] px-3.5 py-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--gg-brand)] font-mono-num">
                <TicketPercent className="w-4 h-4" aria-hidden="true" />
                {appliedCoupon.code} (-{appliedCoupon.discountPercent}% ছাড়)
              </span>
              <button
                type="button"
                onClick={() => {
                  setAppliedCoupon(null);
                  setCouponInput('');
                  setCouponError(null);
                }}
                aria-label="কুপন সরান"
                className="p-0.5 rounded-full hover:bg-black/10"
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
                placeholder="কুপন কোড (ঐচ্ছিক, যেমন: FAN20)"
                className="flex-1 min-w-0 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-xs font-mono-num uppercase"
                maxLength={32}
              />
              <button
                type="button"
                disabled={applyingCoupon || !couponInput.trim()}
                onClick={() => void handleApplyCoupon()}
                className="px-3.5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {applyingCoupon ? 'যাচাই…' : 'প্রয়োগ করুন'}
              </button>
            </div>
          )}
          {couponError && <p className="text-[11px] font-semibold text-[var(--gg-danger)]">{couponError}</p>}
        </div>

        <select
          aria-label="পেমেন্ট মাধ্যম"
          value={provider}
          onChange={(e) => setProvider(e.target.value as 'bkash' | 'nagad' | 'card')}
          className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
        >
          <option value="bkash">bKash</option>
          <option value="nagad">Nagad</option>
          <option value="card">Card</option>
        </select>

        <input
          type="text"
          value={trxId}
          onChange={(e) => setTrxId(e.target.value)}
          placeholder="ইতিমধ্যে পেমেন্ট করে থাকলে TrxID লিখুন (ঐচ্ছিক)"
          className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-xs"
        />

        <button
          type="button"
          disabled={submitting}
          onClick={handlePurchase}
          className="w-full py-2.5 rounded-xl bg-[var(--gg-gold)] text-[#112e25] text-sm font-bold hover:opacity-90 disabled:opacity-50"
        >
          {submitting
            ? 'প্রসেস হচ্ছে…'
            : trxId.trim()
              ? 'TrxID জমা দিন ও আনলক করুন'
              : `৳${pricing.finalAmount} দিয়ে কিনুন`}
        </button>
      </div>
    </Modal>
  );
};

