import React, { useEffect, useState } from 'react';
import { updateProfile } from 'firebase/auth';
import { BadgeCheck, ShieldCheck, Crown, LogOut } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  fetchPublicProfile,
  savePublicProfile,
  sendSupportMessage,
  submitReport,
  fetchMySupportMessages,
  createPaymentIntent,
  updateUserNameEverywhere,
} from '../../firebase/service';
import type { SupportMessage } from '../../types';
import { isStaffRole } from '../../utils/storyUtils';
import { friendlyFirebaseError } from '../../firebase/config';
import { Modal } from '../ui/Modal';

export const ProfileModal: React.FC = () => {
  const {
    profileModalOpen,
    closeProfileModal,
    user,
    profile,
    refreshProfile,
    refreshStories,
    navigate,
    openSupportModal,
    logout,
    notify,
  } = useApp();

  const [name, setName] = useState(profile?.name || '');
  const [bio, setBio] = useState('');
  const [website, setWebsite] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!profileModalOpen || !user) return;
    setName(profile?.name || '');
    fetchPublicProfile(user.uid).then((pub) => {
      if (pub) {
        setBio(pub.bio || '');
        setWebsite(pub.website || '');
      }
    }).catch(() => {});
  }, [profileModalOpen, profile?.name, user]);

  if (!profileModalOpen || !user || !profile) return null;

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

  return (
    <Modal title={profile.name} eyebrow={`${profile.role} Account`} onClose={closeProfileModal}>
      <div className="space-y-4">
        <div className="text-xs text-[var(--gg-muted)] space-y-1">
          <p className="flex items-center gap-1.5">
            <span>{profile.email}</span>
            {profile.verified && <BadgeCheck className="w-4 h-4 text-[var(--gg-info)]" />}
          </p>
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
            onClick={() => { closeProfileModal(); openSupportModal(); }}
            className="px-3.5 py-2 rounded-xl border border-[var(--gg-line)] text-sm font-semibold"
          >
            সাপোর্ট
          </button>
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
  const { donateTarget, closeDonateModal, user, profile, requireAuth, notify } = useApp();
  const [amount, setAmount] = useState('100');
  const [provider, setProvider] = useState<'bkash' | 'nagad' | 'card'>('bkash');

  if (!donateTarget) return null;

  const handleDonate = async () => {
    if (!requireAuth() || !user || !profile) return;
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt < 20) return notify('ন্যূনতম ২০ টাকা পরিমাণ দিন।', 'warning');
    try {
      const txId = await createPaymentIntent({
        userId: user.uid,
        userName: profile.name,
        type: 'donation',
        provider,
        amount: amt,
        currency: 'BDT',
        targetId: donateTarget.authorId,
      });
      notify(
        `সহায়তা অনুরোধ (${txId.slice(0, 8)}) সংরক্ষিত হয়েছে। পেমেন্ট গেটওয়ে সক্রিয় না থাকায় কোনো চার্জ নেওয়া হয়নি।`,
        'info'
      );
      closeDonateModal();
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  };

  return (
    <Modal title={`${donateTarget.authorName}-কে সহায়তা`} eyebrow="Writer Support" onClose={closeDonateModal} maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="text-xs text-[var(--gg-muted)] leading-relaxed">
          নিরাপত্তার জন্য এখানে কোনো PIN বা OTP নেওয়া হয় না। সার্ভার-ভেরিফায়েড পেমেন্ট গেটওয়ে যুক্ত হলে লেনদেন সম্পন্ন হবে।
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
        <button
          type="button"
          onClick={handleDonate}
          className="w-full py-2.5 rounded-xl bg-[var(--gg-gold)] text-white text-sm font-bold"
        >
          অনুরোধ তৈরি করুন
        </button>
      </div>
    </Modal>
  );
};
