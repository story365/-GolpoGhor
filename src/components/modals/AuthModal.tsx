import React, { useEffect, useState } from 'react';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, friendlyFirebaseError } from '../../firebase/config';
import { useApp } from '../../contexts/AppContext';
import { Modal } from '../ui/Modal';
import { SUPPORTED_LANGS, type AppLang } from '../../utils/i18n';

export const AuthModal: React.FC = () => {
  const { authModal, closeAuthModal, notify, refreshProfile, tr, uiLang, setUiLang } = useApp();
  const [mode, setMode] = useState<'login' | 'signup'>(authModal || 'login');
  const [signupLang, setSignupLang] = useState<AppLang>(uiLang);
  useEffect(() => {
    if (authModal) {
      setMode(authModal);
      setSignupLang(uiLang);
    }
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
      setError(tr('authValidationEmailPass'));
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setError(tr('authValidationName'));
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError(tr('authValidationPassLen'));
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
        notify(tr('authLoginSuccess'), 'success');
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        const safeRole = role === 'author' ? 'author' : 'reader';
        await updateProfile(cred.user, { displayName: name.trim() });
        await setDoc(doc(db, 'users', cred.user.uid), {
          uid: cred.user.uid,
          name: name.trim().slice(0, 80),
          email: email.trim(),
          role: safeRole,
          preferredLang: signupLang,
          verified: false,
          banned: false,
          createdAt: serverTimestamp(),
        });
        setUiLang(signupLang);
        await refreshProfile();
        notify(tr('authSignupSuccess'), 'success');
      }
      closeAuthModal();
    } catch (err) {
      setError(friendlyFirebaseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title={tr('authTitle')} eyebrow="GolpoGhor Account" onClose={closeAuthModal} maxWidth="max-w-md">
      <div className="flex gap-1 p-1 rounded-xl bg-[var(--gg-surface-alt)] mb-5">
        <button
          type="button"
          onClick={() => { setMode('login'); setError(null); }}
          className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${
            mode === 'login' ? 'bg-[var(--gg-surface)] text-[var(--gg-brand)] shadow-xs' : 'text-[var(--gg-muted)]'
          }`}
        >
          {tr('authLoginTab')}
        </button>
        <button
          type="button"
          onClick={() => { setMode('signup'); setError(null); }}
          className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${
            mode === 'signup' ? 'bg-[var(--gg-surface)] text-[var(--gg-brand)] shadow-xs' : 'text-[var(--gg-muted)]'
          }`}
        >
          {tr('authSignupTab')}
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
            <span className="text-xs font-semibold block mb-1">{tr('authNameLabel')}</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tr('authNamePlaceholder')}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
            />
          </label>
        )}

        <label className="block">
          <span className="text-xs font-semibold block mb-1">{tr('authEmailLabel')}</span>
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
          <span className="text-xs font-semibold block mb-1">{tr('authPasswordLabel')}</span>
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-semibold block mb-1">{tr('authRoleLabel')}</span>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as 'reader' | 'author')}
                className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
              >
                <option value="reader">{tr('authRoleReader')}</option>
                <option value="author">{tr('authRoleWriter')}</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-semibold block mb-1">{tr('authLangLabel')}</span>
              <select
                aria-label={tr('authLangLabel')}
                value={signupLang}
                onChange={(e) => {
                  const next = e.target.value as AppLang;
                  setSignupLang(next);
                  setUiLang(next);
                }}
                className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
              >
                {SUPPORTED_LANGS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.nativeLabel} — {opt.englishLabel}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-bold hover:bg-[var(--gg-brand-hover)] disabled:opacity-50"
        >
          {submitting ? tr('authWaiting') : mode === 'login' ? tr('authSubmitLogin') : tr('authSubmitSignup')}
        </button>
      </form>
    </Modal>
  );
};
