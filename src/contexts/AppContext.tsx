import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, friendlyFirebaseError } from '../firebase/config';
import {
  fetchActiveAds,
  fetchActiveDiscounts,
  fetchAppSettings,
  fetchBookmarkIds,
  fetchFollowingIds,
  fetchMyNotifications,
  fetchMyPurchasedTransactions,
  fetchPublishedStories,
  fetchUserProfile,
  likeStoryAtomic,
  promoteDueScheduledStoriesAdmin,
  subscribeActiveDiscounts,
  subscribeMyNotifications,
  subscribePublicProfiles,
  subscribePublishedStories,
  syncPublicProfileBadges,
  toggleBookmarkDoc,
  toggleFollowWriter,
} from '../firebase/service';
import type {
  AdPlacement,
  AppNotification,
  AppSettings,
  AppView,
  ConfirmOptions,
  DiscountOffer,
  PaymentTransaction,
  PublicProfile,
  ReadingProgress,
  Story,
  ThemeMode,
  ToastItem,
  UserProfile,
} from '../types';
import {
  getOfflineStoriesMap,
  getReadingHistory,
  removeStoryOffline,
  saveReadingProgress,
  saveStoryOffline,
} from '../utils/offlineCache';
import { applyServiceWorkerUpdate, registerServiceWorker } from '../utils/pwa';
import { audioReader } from '../utils/tts';
import { countUnreadNotifications, isStaffRole, isStoryPubliclyVisible } from '../utils/storyUtils';
import { buildSeriesShareUrl, buildStoryShareUrl } from '../utils/seo';
import {
  buildRouteUrl,
  createEmptyRoute,
  createHistoryState,
  isHistoryStateRecord,
  isSameRouteSnapshot,
  normalizeRoute,
  parseRouteFromSearch,
  type RouteSnapshot,
} from '../utils/navigationHistory';
import {
  getLanguageMeta,
  isSupportedLang,
  resolveInitialLang,
  t as translateKey,
  UI_LANG_STORAGE_KEY,
  type AppLang,
  type TranslationKey,
} from '../utils/i18n';

interface AppContextValue {
  // Auth & Profile
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;

  // Navigation
  view: AppView;
  activeStoryId: string | null;
  activeSeriesKey: string | null;
  activeAuthor: { id: string; name: string } | null;
  editingStoryId: string | null;
  activeDmPeer: { uid: string; name: string } | null;
  navigate: (view: AppView, opts?: { storyId?: string; seriesKey?: string; author?: { id: string; name: string }; editId?: string | null; dmPeer?: { uid: string; name: string } | null; replace?: boolean }) => void;
  goBack: (fallbackView?: AppView) => void;

  // Data
  stories: Story[];
  storiesLoading: boolean;
  storiesError: string | null;
  refreshStories: () => Promise<void>;
  latestNewStoryAlert: Story | null;
  dismissNewStoryAlert: () => void;
  settings: AppSettings;
  refreshSettings: () => Promise<void>;
  ads: AdPlacement[];
  refreshAds: () => Promise<void>;
  discounts: DiscountOffer[];
  refreshDiscounts: () => Promise<void>;
  bookmarks: Set<string>;
  following: Set<string>;
  history: Record<string, ReadingProgress>;
  notifications: AppNotification[];
  unreadNotifCount: number;
  refreshNotifications: () => Promise<void>;
  myPurchases: PaymentTransaction[];
  refreshMyPurchases: () => Promise<void>;
  publicProfiles: Record<string, PublicProfile>;
  favorites: Set<string>;
  toggleFavorite: (storyId: string) => void;
  blockedUsers: Set<string>;
  toggleBlockUser: (uid: string, name?: string) => void;

  // Actions
  handleLikeStory: (storyId: string) => Promise<void>;
  handleBookmarkStory: (story: Story) => Promise<void>;
  handleFollowWriter: (authorId: string, authorName?: string) => Promise<void>;
  handleShareStory: (storyId: string, title: string) => void;
  handleShareSeries: (seriesKey: string, title: string) => void;
  recordProgress: (progress: ReadingProgress) => void;

  // Theme, Language & UI
  theme: ThemeMode;
  cycleTheme: () => void;
  setTheme: (t: ThemeMode) => void;
  uiLang: AppLang;
  uiDir: 'ltr' | 'rtl';
  setUiLang: (lang: AppLang) => void;
  tr: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  toasts: ToastItem[];
  notify: (message: string, type?: ToastItem['type']) => void;
  dismissToast: (id: string) => void;
  confirmState: (ConfirmOptions & { resolve: (result: string | boolean | null) => void }) | null;
  askConfirm: (opts: ConfirmOptions) => Promise<boolean>;
  askPrompt: (opts: ConfirmOptions) => Promise<string | null>;

  // Modals
  authModal: 'login' | 'signup' | null;
  openAuthModal: (mode?: 'login' | 'signup') => void;
  closeAuthModal: () => void;
  staffModalOpen: boolean;
  openStaffModal: () => void;
  closeStaffModal: () => void;
  profileModalOpen: boolean;
  openProfileModal: () => void;
  closeProfileModal: () => void;
  supportModalOpen: boolean;
  openSupportModal: () => void;
  closeSupportModal: () => void;
  reportTarget: { targetType: 'story' | 'comment' | 'post' | 'user'; targetId: string; storyId?: string; label?: string } | null;
  openReportModal: (target: AppContextValue['reportTarget']) => void;
  closeReportModal: () => void;
  donateTarget: { authorId: string; authorName: string } | null;
  openDonateModal: (target: AppContextValue['donateTarget']) => void;
  closeDonateModal: () => void;
  purchaseTarget: { story: Story; isSeries: boolean } | null;
  openPurchaseModal: (target: AppContextValue['purchaseTarget']) => void;
  closePurchaseModal: () => void;
  swUpdateReady: boolean;
  applyUpdate: () => void;
  requireAuth: () => boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

const FAVORITES_KEY = 'gg_favorites_v2';
const BLOCKED_KEY = 'gg_blocked_users_v2';

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [view, setView] = useState<AppView>('home');
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [activeSeriesKey, setActiveSeriesKey] = useState<string | null>(null);
  const [activeAuthor, setActiveAuthor] = useState<{ id: string; name: string } | null>(null);
  const [editingStoryId, setEditingStoryId] = useState<string | null>(null);
  const [activeDmPeer, setActiveDmPeer] = useState<{ uid: string; name: string } | null>(null);
  const currentRouteRef = useRef<RouteSnapshot>(createEmptyRoute('home'));
  const historyDepthRef = useRef<number>(0);
  const profileRoleRef = useRef<UserProfile['role'] | undefined>(undefined);
  profileRoleRef.current = profile?.role;

  const applyRouteState = useCallback((route: RouteSnapshot) => {
    const normalized = normalizeRoute(route);
    currentRouteRef.current = normalized;
    setView(normalized.view);
    setActiveStoryId(normalized.storyId);
    setActiveSeriesKey(normalized.seriesKey);
    setActiveAuthor(normalized.author);
    setEditingStoryId(normalized.editId);
    setActiveDmPeer(normalized.dmPeer);
  }, []);

  const [stories, setStories] = useState<Story[]>([]);
  const [storiesLoading, setStoriesLoading] = useState(true);
  const [storiesError, setStoriesError] = useState<string | null>(null);
  const [latestNewStoryAlert, setLatestNewStoryAlert] = useState<Story | null>(null);
  const knownStoryIdsRef = useRef<Set<string> | null>(null);
  const dismissNewStoryAlert = useCallback(() => setLatestNewStoryAlert(null), []);
  const [settings, setSettings] = useState<AppSettings>({});
  const [ads, setAds] = useState<AdPlacement[]>([]);
  const [discounts, setDiscounts] = useState<DiscountOffer[]>([]);
  const [bookmarks, setBookmarks] = useState<Set<string>>(new Set());
  const [following, setFollowing] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<Record<string, ReadingProgress>>(() => getReadingHistory());
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [myPurchases, setMyPurchases] = useState<PaymentTransaction[]>([]);
  const [publicProfiles, setPublicProfiles] = useState<Record<string, PublicProfile>>({});
  const lastSyncedBadgeKeyRef = useRef<string>('');
  const lastSyncedLangUidRef = useRef<string>('');

  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]')); } catch { return new Set(); }
  });
  const [blockedUsers, setBlockedUsers] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(BLOCKED_KEY) || '[]')); } catch { return new Set(); }
  });

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('gg_site_theme');
    return saved === 'dark' || saved === 'sepia' ? saved : 'light';
  });

  const [uiLang, setUiLangState] = useState<AppLang>(() => {
    try {
      return resolveInitialLang(localStorage.getItem(UI_LANG_STORAGE_KEY));
    } catch {
      return 'bn';
    }
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (r: string | boolean | null) => void }) | null>(null);
  const [authModal, setAuthModal] = useState<'login' | 'signup' | null>(null);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<AppContextValue['reportTarget']>(null);
  const [donateTarget, setDonateTarget] = useState<AppContextValue['donateTarget']>(null);
  const [purchaseTarget, setPurchaseTarget] = useState<AppContextValue['purchaseTarget']>(null);
  const [swUpdateReady, setSwUpdateReady] = useState(false);

  const notify = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const askConfirm = useCallback((opts: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setConfirmState({
        ...opts,
        inputLabel: undefined,
        resolve: (res) => {
          setConfirmState(null);
          resolve(res === true);
        },
      });
    });
  }, []);

  const askPrompt = useCallback((opts: ConfirmOptions): Promise<string | null> => {
    return new Promise((resolve) => {
      setConfirmState({
        ...opts,
        inputLabel: opts.inputLabel || 'লিখুন',
        resolve: (res) => {
          setConfirmState(null);
          resolve(typeof res === 'string' ? res : null);
        },
      });
    });
  }, []);

  const applyTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    localStorage.setItem('gg_site_theme', mode);
    const root = document.documentElement;
    root.classList.remove('dark', 'theme-sepia');
    if (mode === 'dark') root.classList.add('dark');
    if (mode === 'sepia') root.classList.add('theme-sepia');
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme, applyTheme]);

  const cycleTheme = useCallback(() => {
    applyTheme(theme === 'light' ? 'sepia' : theme === 'sepia' ? 'dark' : 'light');
  }, [theme, applyTheme]);

  const setUiLang = useCallback((nextLang: AppLang) => {
    setUiLangState(nextLang);
    try {
      localStorage.setItem(UI_LANG_STORAGE_KEY, nextLang);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const uiMeta = useMemo(() => getLanguageMeta(uiLang), [uiLang]);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = uiMeta.code;
    root.dir = uiMeta.dir;
  }, [uiMeta]);

  const tr = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translateKey(uiLang, key, vars),
    [uiLang]
  );

  // Sync saved account language once per signed-in uid so manual switching in-session stays intact
  useEffect(() => {
    if (!profile?.uid) {
      lastSyncedLangUidRef.current = '';
      return;
    }
    if (lastSyncedLangUidRef.current === profile.uid) return;
    lastSyncedLangUidRef.current = profile.uid;
    if (isSupportedLang(profile.preferredLang)) {
      setUiLang(profile.preferredLang);
    }
  }, [profile?.uid, profile?.preferredLang, setUiLang]);

  useEffect(() => {
    registerServiceWorker(() => setSwUpdateReady(true));
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const s = await fetchAppSettings();
      setSettings(s);
    } catch {
      // Keep default settings if offline
    }
  }, []);

  const refreshAds = useCallback(async () => {
    try {
      const list = await fetchActiveAds();
      setAds(list);
    } catch {
      // Keep existing ads if offline
    }
  }, []);

  const refreshDiscounts = useCallback(async () => {
    try {
      const list = await fetchActiveDiscounts();
      setDiscounts(list);
    } catch {
      // Keep existing discounts if offline
    }
  }, []);

  const refreshStories = useCallback(async () => {
    setStoriesLoading(true);
    setStoriesError(null);
    try {
      const list = await fetchPublishedStories();
      setStories(list);
      // Warm offline cache for already bookmarked or recent top stories
      const offMap = getOfflineStoriesMap();
      list.slice(0, 12).forEach((st) => {
        if (offMap[st.id]) saveStoryOffline(st);
      });
    } catch (e) {
      const cached = Object.values(getOfflineStoriesMap()).filter((s) =>
        isStoryPubliclyVisible(s)
      );
      if (cached.length > 0) {
        setStories(cached);
        setStoriesError(null);
      } else {
        setStoriesError(friendlyFirebaseError(e));
      }
    } finally {
      setStoriesLoading(false);
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!auth.currentUser) {
      setNotifications([]);
      return;
    }
    try {
      const list = await fetchMyNotifications(auth.currentUser.uid);
      setNotifications(list);
    } catch {
      // Ignore if V2 collection rules not yet deployed on remote project
    }
  }, []);

  const refreshMyPurchases = useCallback(async () => {
    if (!auth.currentUser) {
      setMyPurchases([]);
      return;
    }
    try {
      const list = await fetchMyPurchasedTransactions(auth.currentUser.uid);
      setMyPurchases(list);
    } catch {
      // Ignore if offline
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const u = auth.currentUser;
    if (!u) {
      setProfile(null);
      return;
    }
    try {
      const p = await fetchUserProfile(u.uid);
      if (p) {
        setProfile(p);
      } else {
        const fallback: UserProfile = {
          uid: u.uid,
          name: u.displayName || 'Reader',
          email: u.email || '',
          role: 'reader',
          verified: false,
          banned: false,
        };
        await setDoc(doc(db, 'users', u.uid), { ...fallback, createdAt: serverTimestamp() }, { merge: true });
        setProfile(fallback);
      }
    } catch {
      setProfile({
        uid: u.uid,
        name: u.displayName || 'Reader',
        email: u.email || '',
        role: 'reader',
        verified: false,
        banned: false,
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubNotifs: (() => void) | null = null;
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (!active) return;
      if (unsubNotifs) {
        unsubNotifs();
        unsubNotifs = null;
      }
      setUser(u);
      if (u) {
        await refreshProfile();
        try {
          const [bIds, fIds] = await Promise.all([fetchBookmarkIds(u.uid), fetchFollowingIds(u.uid)]);
          if (active) {
            setBookmarks(new Set(bIds));
            setFollowing(new Set(fIds));
          }
        } catch {
          // Ignore subcollection error if offline
        }
        await refreshMyPurchases();
        await refreshNotifications();
        if (active) {
          unsubNotifs = subscribeMyNotifications(
            u.uid,
            (list) => {
              if (active) setNotifications(list);
            },
            () => {
              // Non-fatal fallback; manual refresh still works
            }
          );
        }
      } else {
        setProfile(null);
        setBookmarks(new Set());
        setFollowing(new Set());
        setNotifications([]);
        setMyPurchases([]);
      }
      if (active) setAuthReady(true);
    });

    void refreshSettings();
    void refreshAds();

    const unsubStories = subscribePublishedStories(
      (list) => {
        if (!active) return;
        const prevIds = knownStoryIdsRef.current;
        const nextIds = new Set(list.map((s) => s.id));
        if (prevIds) {
          const added = list.filter((s) => !prevIds.has(s.id));
          if (added.length > 0) {
            const newest = added[0];
            setLatestNewStoryAlert(newest);
            const label = newest.seriesTitle && newest.episodeNumber
              ? `${newest.seriesTitle} — পর্ব ${newest.episodeNumber}`
              : newest.title;
            notify(`নতুন গল্প প্রকাশিত হয়েছে: "${label}" (${newest.author})`, 'info');
          }
        }
        knownStoryIdsRef.current = nextIds;
        setStories(list);
        setStoriesError(null);
        setStoriesLoading(false);
        const offMap = getOfflineStoriesMap();
        list.slice(0, 12).forEach((st) => {
          if (offMap[st.id]) saveStoryOffline(st);
        });
      },
      (e) => {
        if (!active) return;
        const cached = Object.values(getOfflineStoriesMap()).filter((s) =>
          isStoryPubliclyVisible(s)
        );
        if (cached.length > 0) {
          setStories(cached);
          setStoriesError(null);
        } else {
          setStoriesError(friendlyFirebaseError(e));
        }
        setStoriesLoading(false);
      }
    );

    const unsubPublicProfiles = subscribePublicProfiles(
      (map) => {
        if (active) setPublicProfiles(map);
      },
      () => {
        // Non-fatal fallback
      }
    );

    const unsubDiscounts = subscribeActiveDiscounts(
      (list) => {
        if (active) setDiscounts(list);
      },
      () => {
        // Non-fatal fallback if rules not yet published
      }
    );

    return () => {
      active = false;
      if (unsubNotifs) unsubNotifs();
      unsub();
      unsubStories();
      unsubPublicProfiles();
      unsubDiscounts();
    };
  }, [notify, refreshAds, refreshMyPurchases, refreshNotifications, refreshProfile, refreshSettings]);

  // Free Spark-plan auto-promoter: when an admin/moderator is active, permanently publish due scheduled stories
  useEffect(() => {
    if (!profile || !isStaffRole(profile.role)) return;
    let cancelled = false;
    const runPromote = async () => {
      if (cancelled) return;
      await promoteDueScheduledStoriesAdmin(profile);
    };
    void runPromote();
    const timer = window.setInterval(() => {
      void runPromote();
    }, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [profile?.uid, profile?.role]);

  // Keep own public badge mirror synced so other users immediately see active Premium & Verification badges
  useEffect(() => {
    if (!user || !profile) {
      lastSyncedBadgeKeyRef.current = '';
      return;
    }
    const desiredTier: 'free' | 'premium' =
      profile.membershipTier === 'premium' ? 'premium' : 'free';
    const desiredExpiry = profile.membershipExpiry ?? null;
    const desiredVerified = Boolean(profile.verified);
    const pub = publicProfiles[user.uid];
    const alreadySynced =
      pub &&
      (pub.membershipTier || 'free') === desiredTier &&
      (pub.membershipExpiry ?? null) === desiredExpiry &&
      Boolean(pub.verified) === desiredVerified;
    if (alreadySynced) return;
    if (!pub && desiredTier === 'free' && !desiredVerified) return;
    const syncKey = `${user.uid}|${desiredTier}|${desiredExpiry || ''}|${desiredVerified ? 1 : 0}`;
    if (lastSyncedBadgeKeyRef.current === syncKey) return;
    lastSyncedBadgeKeyRef.current = syncKey;
    void syncPublicProfileBadges(user.uid, profile.name || user.displayName || 'Reader', {
      membershipTier: desiredTier,
      membershipExpiry: desiredExpiry,
      verified: desiredVerified,
    }).catch(() => {
      // Non-fatal if rules not yet published
    });
  }, [user, profile, publicProfiles]);

  // Keep browser & installed PWA Back/Forward buttons synced with SPA views
  useEffect(() => {
    const pathname = window.location.pathname || '/';
    const existingState = window.history.state;

    if (isHistoryStateRecord(existingState)) {
      historyDepthRef.current = existingState.depth;
      applyRouteState(existingState.route);
    } else {
      const initialRoute = parseRouteFromSearch(window.location.search);
      const rawParams = new URLSearchParams(window.location.search);
      const paymentParams = new URLSearchParams();
      for (const key of ['payStatus', 'txId', 'transaction_id', 'trx_id', 'q'] as const) {
        const val = rawParams.get(key);
        if (val) paymentParams.set(key, val);
      }
      const appendPaymentParams = (baseUrl: string) => {
        const qs = paymentParams.toString();
        if (!qs) return baseUrl;
        return baseUrl.includes('?') ? `${baseUrl}&${qs}` : `${baseUrl}?${qs}`;
      };
      try {
        if (initialRoute.view === 'home') {
          historyDepthRef.current = 0;
          window.history.replaceState(
            createHistoryState(initialRoute, 0),
            '',
            appendPaymentParams(buildRouteUrl(initialRoute, pathname))
          );
        } else {
          // Seed Home as base entry so pressing Back from a shortcut/shared link returns Home first
          const homeRoute = createEmptyRoute('home');
          window.history.replaceState(
            createHistoryState(homeRoute, 0),
            '',
            buildRouteUrl(homeRoute, pathname)
          );
          historyDepthRef.current = 1;
          window.history.pushState(
            createHistoryState(initialRoute, 1),
            '',
            appendPaymentParams(buildRouteUrl(initialRoute, pathname))
          );
        }
      } catch {
        historyDepthRef.current = 0;
      }
      applyRouteState(initialRoute);
    }

    const handlePopState = (event: PopStateEvent) => {
      audioReader.stop();
      if (isHistoryStateRecord(event.state)) {
        const target = event.state.route;
        if (target.view === 'admin' && !isStaffRole(profileRoleRef.current)) {
          const homeRoute = createEmptyRoute('home');
          historyDepthRef.current = 0;
          try {
            window.history.replaceState(
              createHistoryState(homeRoute, 0),
              '',
              buildRouteUrl(homeRoute, window.location.pathname || '/')
            );
          } catch {
            // Ignore
          }
          applyRouteState(homeRoute);
        } else {
          historyDepthRef.current = event.state.depth;
          applyRouteState(target);
        }
      } else {
        const fallback = parseRouteFromSearch(window.location.search);
        historyDepthRef.current = 0;
        applyRouteState(fallback);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [applyRouteState]);

  const navigate: AppContextValue['navigate'] = useCallback((nextView, opts) => {
    audioReader.stop();
    if (nextView === 'admin' && !isStaffRole(profile?.role)) {
      setStaffModalOpen(true);
      return;
    }

    const prev = currentRouteRef.current;
    const stayOnSameView = prev.view === nextView;
    const nextRoute = normalizeRoute({
      view: nextView,
      storyId: opts?.storyId !== undefined ? opts.storyId : stayOnSameView ? prev.storyId : null,
      seriesKey: opts?.seriesKey !== undefined ? opts.seriesKey : stayOnSameView ? prev.seriesKey : null,
      author: opts?.author !== undefined ? opts.author : stayOnSameView ? prev.author : null,
      editId: opts?.editId !== undefined ? opts.editId : stayOnSameView ? prev.editId : null,
      dmPeer: opts?.dmPeer !== undefined ? opts.dmPeer : stayOnSameView ? prev.dmPeer : null,
    });

    const isSame = isSameRouteSnapshot(prev, nextRoute);
    applyRouteState(nextRoute);

    try {
      const pathname = window.location.pathname || '/';
      const url = buildRouteUrl(nextRoute, pathname);
      if (opts?.replace) {
        window.history.replaceState(
          createHistoryState(nextRoute, historyDepthRef.current),
          '',
          url
        );
      } else if (!isSame) {
        const nextDepth = historyDepthRef.current + 1;
        historyDepthRef.current = nextDepth;
        window.history.pushState(createHistoryState(nextRoute, nextDepth), '', url);
      }
    } catch {
      // Ignore restricted history API contexts
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [applyRouteState, profile?.role]);

  const goBack = useCallback((fallbackView: AppView = 'home') => {
    audioReader.stop();
    if (historyDepthRef.current > 0 && window.history.length > 1) {
      window.history.back();
      return;
    }
    const fallbackRoute = createEmptyRoute(fallbackView);
    historyDepthRef.current = 0;
    applyRouteState(fallbackRoute);
    try {
      window.history.replaceState(
        createHistoryState(fallbackRoute, 0),
        '',
        buildRouteUrl(fallbackRoute, window.location.pathname || '/')
      );
    } catch {
      // Ignore
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [applyRouteState]);

  const requireAuth = useCallback((): boolean => {
    if (!user) {
      setAuthModal('login');
      return false;
    }
    if (profile?.banned) {
      notify('আপনার অ্যাকাউন্ট সাময়িকভাবে স্থগিত করা হয়েছে।', 'error');
      return false;
    }
    return true;
  }, [user, profile?.banned, notify]);

  const logout = useCallback(async () => {
    audioReader.stop();
    await signOut(auth);
    setProfileModalOpen(false);
    const homeRoute = createEmptyRoute('home');
    historyDepthRef.current = 0;
    applyRouteState(homeRoute);
    try {
      window.history.replaceState(
        createHistoryState(homeRoute, 0),
        '',
        buildRouteUrl(homeRoute, window.location.pathname || '/')
      );
    } catch {
      // Ignore
    }
    notify('সফলভাবে লগআউট হয়েছেন।', 'info');
  }, [applyRouteState, notify]);

  const handleLikeStory = useCallback(async (storyId: string) => {
    if (!requireAuth() || !user) return;
    try {
      await likeStoryAtomic(storyId, user.uid);
      setStories((prev) =>
        prev.map((s) => (s.id === storyId ? { ...s, likes: (s.likes || 0) + 1 } : s))
      );
      notify('লাইক যোগ হয়েছে।', 'success');
    } catch (e) {
      notify(friendlyFirebaseError(e), 'warning');
    }
  }, [requireAuth, user, notify]);

  const handleBookmarkStory = useCallback(async (story: Story) => {
    if (!requireAuth() || !user) return;
    const saved = bookmarks.has(story.id);
    try {
      await toggleBookmarkDoc(user.uid, story.id, saved);
      setBookmarks((prev) => {
        const next = new Set(prev);
        if (saved) next.delete(story.id);
        else next.add(story.id);
        return next;
      });
      if (saved) {
        removeStoryOffline(story.id);
        notify('লাইব্রেরি থেকে সরানো হয়েছে।', 'info');
      } else {
        saveStoryOffline(story);
        notify('লাইব্রেরি ও অফলাইন রিডিং-এ সংরক্ষিত হয়েছে।', 'success');
      }
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  }, [requireAuth, user, bookmarks, notify]);

  const handleFollowWriter = useCallback(async (authorId: string, authorName?: string) => {
    if (!requireAuth() || !user) return;
    if (authorId === user.uid) {
      notify('নিজেকে ফলো করা যাবে না।', 'warning');
      return;
    }
    const isFol = following.has(authorId);
    try {
      await toggleFollowWriter(user.uid, authorId, isFol);
      setFollowing((prev) => {
        const next = new Set(prev);
        if (isFol) next.delete(authorId);
        else next.add(authorId);
        return next;
      });
      notify(
        isFol
          ? `${authorName || 'লেখককে'} আনফলো করা হয়েছে।`
          : `${authorName || 'লেখককে'} ফলো করছেন।`,
        'success'
      );
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    }
  }, [requireAuth, user, following, notify]);

  const handleShareStory = useCallback((storyId: string, title: string) => {
    const isPublicHttp =
      window.location.protocol.startsWith('http') &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1';
    const url = buildStoryShareUrl(storyId, {
      paymentWorkerUrl: settings.paymentWorkerUrl,
      shareBaseUrl: settings.shareBaseUrl,
      fallbackOrigin: isPublicHttp ? `${window.location.origin}${window.location.pathname}` : null,
    });
    const text = url ? `"${title}" পড়ুন গল্পঘর অ্যাপে:\n${url}` : `"${title}" পড়ুন গল্পঘর অ্যাপে!`;

    if (navigator.share) {
      navigator.share({ title, text, ...(url ? { url } : {}) }).catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard
        .writeText(url || text)
        .then(() => notify('গল্পের লিংক কপি হয়েছে।', 'success'))
        .catch(() => notify('লিংক কপি করা যায়নি।', 'warning'));
    }
  }, [settings.paymentWorkerUrl, settings.shareBaseUrl, notify]);

  const handleShareSeries = useCallback((seriesKey: string, title: string) => {
    const isPublicHttp =
      window.location.protocol.startsWith('http') &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1';
    const url = buildSeriesShareUrl(seriesKey, {
      shareBaseUrl: settings.shareBaseUrl,
      fallbackOrigin: isPublicHttp ? `${window.location.origin}${window.location.pathname}` : null,
    });
    const text = `"${title}" সিরিজের সব পর্ব পড়ুন গল্পঘরে:\n${url}`;

    if (navigator.share) {
      navigator.share({ title, text, url }).catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard
        .writeText(url)
        .then(() => notify('সিরিজের লিংক কপি হয়েছে।', 'success'))
        .catch(() => notify('লিংক কপি করা যায়নি।', 'warning'));
    }
  }, [settings.shareBaseUrl, notify]);

  const recordProgress = useCallback((progress: ReadingProgress) => {
    const updated = saveReadingProgress(progress);
    setHistory({ ...updated });
  }, []);

  const toggleFavorite = useCallback((storyId: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(storyId)) next.delete(storyId);
      else next.add(storyId);
      localStorage.setItem(FAVORITES_KEY, JSON.stringify([...next]));
      return next;
    });
  }, []);

  const toggleBlockUser = useCallback((uid: string, name?: string) => {
    setBlockedUsers((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) {
        next.delete(uid);
        notify(`${name || 'ব্যবহারকারী'} আনব্লক করা হয়েছে।`, 'info');
      } else {
        next.add(uid);
        notify(`${name || 'ব্যবহারকারী'} ব্লক করা হয়েছে।`, 'warning');
      }
      localStorage.setItem(BLOCKED_KEY, JSON.stringify([...next]));
      return next;
    });
  }, [notify]);

  const unreadNotifCount = useMemo(
    () => countUnreadNotifications(notifications),
    [notifications]
  );

  const value: AppContextValue = {
    user,
    profile,
    authReady,
    logout,
    refreshProfile,
    view,
    activeStoryId,
    activeSeriesKey,
    activeAuthor,
    editingStoryId,
    activeDmPeer,
    navigate,
    goBack,
    stories,
    storiesLoading,
    storiesError,
    refreshStories,
    latestNewStoryAlert,
    dismissNewStoryAlert,
    settings,
    refreshSettings,
    ads,
    refreshAds,
    discounts,
    refreshDiscounts,
    bookmarks,
    following,
    history,
    notifications,
    unreadNotifCount,
    refreshNotifications,
    myPurchases,
    refreshMyPurchases,
    publicProfiles,
    favorites,
    toggleFavorite,
    blockedUsers,
    toggleBlockUser,
    handleLikeStory,
    handleBookmarkStory,
    handleFollowWriter,
    handleShareStory,
    handleShareSeries,
    recordProgress,
    theme,
    cycleTheme,
    setTheme: applyTheme,
    uiLang,
    uiDir: uiMeta.dir,
    setUiLang,
    tr,
    toasts,
    notify,
    dismissToast,
    confirmState,
    askConfirm,
    askPrompt,
    authModal,
    openAuthModal: (mode = 'login') => setAuthModal(mode),
    closeAuthModal: () => setAuthModal(null),
    staffModalOpen,
    openStaffModal: () => setStaffModalOpen(true),
    closeStaffModal: () => setStaffModalOpen(false),
    profileModalOpen,
    openProfileModal: () => setProfileModalOpen(true),
    closeProfileModal: () => setProfileModalOpen(false),
    supportModalOpen,
    openSupportModal: () => setSupportModalOpen(true),
    closeSupportModal: () => setSupportModalOpen(false),
    reportTarget,
    openReportModal: (target) => setReportTarget(target),
    closeReportModal: () => setReportTarget(null),
    donateTarget,
    openDonateModal: (target) => setDonateTarget(target),
    closeDonateModal: () => setDonateTarget(null),
    purchaseTarget,
    openPurchaseModal: (target) => setPurchaseTarget(target),
    closePurchaseModal: () => setPurchaseTarget(null),
    swUpdateReady,
    applyUpdate: applyServiceWorkerUpdate,
    requireAuth,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
