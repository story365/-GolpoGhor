import React, { useEffect, useState } from 'react';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, friendlyFirebaseError } from '../../firebase/config';
import { useApp } from '../../contexts/AppContext';
import { Modal } from '../ui/Modal';

export const AuthModal: React.FC = () => {
  const { authModal, closeAuthModal, notify, refreshProfile } = useApp();
  const [mode, setMode] = useState<'login' | 'signup'>(authModal || 'login');
  useEffect(() => {
    if (authModal) setMode(authModal);
  }, [authModal]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'reader' | 'author'>('reader');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!authModal) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('ইমেইল এবং পাসওয়ার্ড পূরণ করুন।');
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setError('আপনার নাম লিখুন।');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।');
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
        notify('সফলভাবে লগইন হয়েছে।', 'success');
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        const safeRole = role === 'author' ? 'author' : 'reader';
        await updateProfile(cred.user, { displayName: name.trim() });
        await setDoc(doc(db, 'users', cred.user.uid), {
          uid: cred.user.uid,
          name: name.trim().slice(0, 80),
          email: email.trim(),
          role: safeRole,
          verified: false,
          banned: false,
          createdAt: serverTimestamp(),
        });
        await refreshProfile();
        notify('অ্যাকাউন্ট তৈরি হয়েছে। স্বাগতম গল্পঘরে!', 'success');
      }
      closeAuthModal();
    } catch (err) {
      setError(friendlyFirebaseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title="গল্পঘরে স্বাগতম" eyebrow="GolpoGhor Account" onClose={closeAuthModal} maxWidth="max-w-md">
      <div className="flex gap-1 p-1 rounded-xl bg-[var(--gg-surface-alt)] mb-5">
        <button
          type="button"
          onClick={() => { setMode('login'); setError(null); }}
          className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${
            mode === 'login' ? 'bg-[var(--gg-surface)] text-[var(--gg-brand)] shadow-xs' : 'text-[var(--gg-muted)]'
          }`}
        >
          লগইন
        </button>
        <button
          type="button"
          onClick={() => { setMode('signup'); setError(null); }}
          className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${
            mode === 'signup' ? 'bg-[var(--gg-surface)] text-[var(--gg-brand)] shadow-xs' : 'text-[var(--gg-muted)]'
          }`}
        >
          রেজিস্ট্রেশন
        </button>
      </div>

      {error && (
        <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-medium" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === 'signup' && (
          <label className="block">
            <span className="text-xs font-semibold block mb-1">নাম</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="আপনার নাম"
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
            />
          </label>
        )}

        <label className="block">
          <span className="text-xs font-semibold block mb-1">ইমেইল</span>
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold block mb-1">পাসওয়ার্ড</span>
          <input
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
          />
        </label>

        {mode === 'signup' && (
          <label className="block">
            <span className="text-xs font-semibold block mb-1">অ্যাকাউন্টের ধরন</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'reader' | 'author')}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
            >
              <option value="reader">পাঠক (Reader)</option>
              <option value="author">লেখক (Writer)</option>
            </select>
          </label>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-bold hover:bg-[var(--gg-brand-hover)] disabled:opacity-50"
        >
          {submitting ? 'অপেক্ষা করুন…' : mode === 'login' ? 'লগইন করুন' : 'অ্যাকাউন্ট তৈরি করুন'}
        </button>
      </form>
    </Modal>
  );
};
