import React, { useState } from 'react';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth, friendlyFirebaseError } from '../../firebase/config';
import { fetchUserProfile } from '../../firebase/service';
import { useApp } from '../../contexts/AppContext';
import { isStaffRole } from '../../utils/storyUtils';
import { Modal } from '../ui/Modal';

export const StaffAuthModal: React.FC = () => {
  const { staffModalOpen, closeStaffModal, refreshProfile, navigate, notify } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!staffModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('ইমেইল এবং পাসওয়ার্ড পূরণ করুন।');
      return;
    }
    setSubmitting(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      const prof = await fetchUserProfile(cred.user.uid);
      if (!prof || !isStaffRole(prof.role)) {
        await signOut(auth);
        throw new Error('এই অ্যাকাউন্টে অ্যাডমিন বা স্টাফ অনুমতি নেই।');
      }
      await refreshProfile();
      closeStaffModal();
      notify('অ্যাডমিন প্যানেলে স্বাগতম।', 'success');
      navigate('admin');
    } catch (err) {
      setError(friendlyFirebaseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title="অ্যাডমিন ও স্টাফ সাইন-ইন" eyebrow="Protected Portal" onClose={closeStaffModal} maxWidth="max-w-md">
      {error && (
        <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-medium" role="alert">
          {error}
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="text-xs font-semibold block mb-1">ইমেইল</span>
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-xs font-semibold block mb-1">পাসওয়ার্ড</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
          />
        </label>
        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-bold disabled:opacity-50"
        >
          {submitting ? 'যাচাই হচ্ছে…' : 'সাইন-ইন করুন'}
        </button>
      </form>
    </Modal>
  );
};
