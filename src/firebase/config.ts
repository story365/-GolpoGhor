import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

// Preserved GolpoGhor Firebase project configuration (golpoghor-95109)
export const firebaseConfig = {
  apiKey: 'AIzaSyBeqc-VgR3rdzlUXdpIfvCLP1Z6s-5sZF0',
  authDomain: 'golpoghor-95109.firebaseapp.com',
  projectId: 'golpoghor-95109',
  storageBucket: 'golpoghor-95109.firebasestorage.app',
  messagingSenderId: '818586925500',
  appId: '1:818586925500:web:6d6d12689e6f071e1a13b9',
  measurementId: 'G-MC6TPRKCEG',
};

export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp);
export const storage = getStorage(firebaseApp);

if (typeof window !== 'undefined') {
  isSupported()
    .then((ok) => {
      if (ok) getAnalytics(firebaseApp);
    })
    .catch(() => {});
}

export const APP_VERSION = '2.0.0';
export const DEFAULT_LOGO_PATH = '/logo.png';

export function friendlyFirebaseError(error: unknown): string {
  const err = error as { code?: string; message?: string } | null;
  const code = err?.code || '';
  const map: Record<string, string> = {
    'auth/email-already-in-use': 'এই ইমেইলে ইতিমধ্যে অ্যাকাউন্ট রয়েছে। (Email already registered.)',
    'auth/invalid-email': 'সঠিক ইমেইল ঠিকানা লিখুন। (Enter a valid email.)',
    'auth/weak-password': 'পাসওয়ার্ড অন্তত ৬ অক্ষরের দিন। (Password must be at least 6 characters.)',
    'auth/invalid-credential': 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়। (Invalid email or password.)',
    'auth/too-many-requests': 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
    'auth/network-request-failed': 'নেটওয়ার্ক সংযোগ পাওয়া যাচ্ছে না।',
    'permission-denied': 'এই কাজের অনুমতি আপনার নেই। (Permission denied.)',
    'storage/unauthorized': 'ফাইল আপলোডের অনুমতি নেই। (Upload not authorized.)',
    'unavailable': 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন। ক্যাশ করা ডেটা দেখানো হচ্ছে।',
  };
  return map[code] || err?.message || 'কাজটি সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।';
}
