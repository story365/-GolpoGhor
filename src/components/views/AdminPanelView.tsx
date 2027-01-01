import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  Users,
  BookOpen,
  CreditCard,
  Megaphone,
  Bell,
  Flag,
  MessageCircle,
  History,
  Settings,
  LogOut,
  BadgeCheck,
  Star,
  Download,
  Upload,
  Sparkles,
  TicketPercent,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  deleteAdPlacementAdmin,
  deleteStoryAdmin,
  deleteSupportMessageAdmin,
  deleteTransactionAdmin,
  fetchAllAdminData,
  grantUserSubscriptionAdmin,
  moderateStoryAdmin,
  promoteDueScheduledStoriesAdmin,
  replySupportMessageAdmin,
  resolveVerificationRequestAdmin,
  saveAdPlacementAdmin,
  saveAppSettings,
  sendBroadcastNotification,
  toggleUserBanAdmin,
  updateReportStatusAdmin,
  updateStoryFlagsAdmin,
  updateTransactionAdmin,
  updateUserRoleAdmin,
  updateWithdrawalAdmin,
  uploadImageAsset,
  verifyWriterAdmin,
} from '../../firebase/service';
import { checkGatewayWorkerHealth, verifyGatewayPayment } from '../../firebase/paymentApi';
import { sendPushViaWorker } from '../../firebase/pushApi';
import {
  callAiViaWorker,
  type AiFeaturedSuggestion,
  type AiModerationResult,
  type AiReportTriageResult,
} from '../../firebase/aiApi';
import {
  buildAdminDailyMetrics,
  buildFeaturedCandidateCatalog,
  computeLocalQualitySignals,
  detectPaymentAndUserRisks,
} from '../../utils/adminAiUtils';
import {
  AdminAdCopyAiHelper,
  AdminBroadcastAiWriter,
  AdminDailyBriefCard,
  AdminFeaturedAiModal,
  AdminQualityModal,
  AdminRejectFeedbackModal,
  AdminReportTriageModal,
  AdminRiskAlertsCard,
  AdminStorySeoModal,
  type AdminQualityModalData,
} from '../admin/AdminAiPanels';
import { AdminPromosSection } from '../admin/AdminPromosSection';
import type {
  AdPlacement,
  AuditLog,
  ContentReport,
  PaymentTransaction,
  SiteSocialLinks,
  Story,
  SupportMessage,
  UserProfile,
  UserRole,
  VerificationRequest,
  WithdrawalRequest,
} from '../../types';
import {
  AD_PLACEMENT_SPECS,
  canManageSupport,
  canModerateRole,
  formatScheduledDateTime,
  formatStoryDate,
  isFutureScheduledTime,
  isScheduledStoryDue,
  isAdminRole,
  isSafeHttpUrl,
  isStaffRole,
  isValidBannerAd,
  normalizeHttpUrl,
  sanitizeCsvCell,
} from '../../utils/storyUtils';
import { APP_VERSION, auth, friendlyFirebaseError } from '../../firebase/config';

type AdminTab =
  | 'overview'
  | 'pending'
  | 'stories'
  | 'users'
  | 'payments'
  | 'ads'
  | 'promos'
  | 'notify'
  | 'reports'
  | 'support'
  | 'audit'
  | 'settings';

export const AdminPanelView: React.FC = () => {
  const { profile, settings, refreshSettings, refreshAds, refreshDiscounts, logout, notify, askConfirm, askPrompt } = useApp();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [stories, setStories] = useState<Story[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [supportMsgs, setSupportMsgs] = useState<SupportMessage[]>([]);
  const [reports, setReports] = useState<ContentReport[]>([]);
  const [verRequests, setVerRequests] = useState<VerificationRequest[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [ads, setAds] = useState<AdPlacement[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  // Search filters
  const [storySearch, setStorySearch] = useState('');
  const [userSearch, setUserSearch] = useState('');

  // Support reply drafts
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Ad creation state
  const [adTitle, setAdTitle] = useState('');
  const [adPlacement, setAdPlacement] = useState<AdPlacement['placement']>('home_banner');
  const [adUrl, setAdUrl] = useState('');
  const [adImageUrl, setAdImageUrl] = useState('');

  // Broadcast & Notices state
  const [noticeTitle, setNoticeTitle] = useState(settings.noticeTitle || '');
  const [noticeBody, setNoticeBody] = useState(settings.noticeBody || '');
  const [noticeActive, setNoticeActive] = useState(!!settings.noticeActive);
  const [bannerText, setBannerText] = useState(settings.topBannerText || '');
  const [bannerActive, setBannerActive] = useState(!!settings.topBannerActive);
  const [latestVer, setLatestVer] = useState(settings.latestVersion || APP_VERSION);
  const [updateNotes, setUpdateNotes] = useState(settings.updateNotes || '');
  const [updateUrl, setUpdateUrl] = useState(settings.updateUrl || '');
  const [shareBase, setShareBase] = useState(settings.shareBaseUrl || '');
  const [maintMode, setMaintMode] = useState(!!settings.maintenanceMode);
  const [socialLinks, setSocialLinks] = useState<SiteSocialLinks>(settings.socialLinks || {});
  const [contactEmail, setContactEmail] = useState(settings.contactEmail || '');
  const [payMonthlyUrl, setPayMonthlyUrl] = useState(settings.paymentMonthlyUrl || '');
  const [payYearlyUrl, setPayYearlyUrl] = useState(settings.paymentYearlyUrl || '');
  const [payDonationUrl, setPayDonationUrl] = useState(settings.paymentDonationUrl || '');
  const [payWorkerUrl, setPayWorkerUrl] = useState(settings.paymentWorkerUrl || '');
  const [fcmVapidKey, setFcmVapidKey] = useState(settings.fcmVapidKey || '');
  const [workerHealth, setWorkerHealth] = useState<{ ok: boolean; configured: boolean; autoApproveReady: boolean } | null>(null);
  const [aiModBusyId, setAiModBusyId] = useState<string | null>(null);
  const [aiModResult, setAiModResult] = useState<(AiModerationResult & { storyTitle: string }) | null>(null);
  const [aiQualityBusyId, setAiQualityBusyId] = useState<string | null>(null);
  const [aiQualityData, setAiQualityData] = useState<AdminQualityModalData | null>(null);
  const [aiFeaturedBusy, setAiFeaturedBusy] = useState(false);
  const [aiFeaturedPicks, setAiFeaturedPicks] = useState<AiFeaturedSuggestion[] | null>(null);
  const [aiSeoBusyId, setAiSeoBusyId] = useState<string | null>(null);
  const [aiSeoData, setAiSeoData] = useState<{
    storyId: string;
    storyTitle: string;
    seoTitle: string;
    metaDescription: string;
    tags: string[];
  } | null>(null);
  const [aiReportBusyId, setAiReportBusyId] = useState<string | null>(null);
  const [aiReportData, setAiReportData] = useState<{ reason: string; result: AiReportTriageResult } | null>(null);
  const [aiSupportBusyId, setAiSupportBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Story | null>(null);
  const [monthlyPriceInput, setMonthlyPriceInput] = useState(String(settings.premiumMonthlyPrice || 149));
  const [yearlyPriceInput, setYearlyPriceInput] = useState(String(settings.premiumYearlyPrice || 1490));
  const [minWithdrawInput, setMinWithdrawInput] = useState(String(settings.minWithdrawalAmount || 500));
  const [txSearch, setTxSearch] = useState('');
  const [txFilter, setTxFilter] = useState<'all' | 'with_trx'>('all');
  const [grantUserId, setGrantUserId] = useState('');
  const [grantPlan, setGrantPlan] = useState<'monthly' | 'yearly' | 'free'>('monthly');
  const [verCriteria, setVerCriteria] = useState(settings.verificationCriteria || '');
  const [bcTitle, setBcTitle] = useState('');
  const [bcBody, setBcBody] = useState('');
  const [bcAudience, setBcAudience] = useState<'all' | 'writers'>('all');

  useEffect(() => {
    setNoticeTitle(settings.noticeTitle || '');
    setNoticeBody(settings.noticeBody || '');
    setNoticeActive(!!settings.noticeActive);
    setBannerText(settings.topBannerText || '');
    setBannerActive(!!settings.topBannerActive);
    setLatestVer(settings.latestVersion || APP_VERSION);
    setUpdateNotes(settings.updateNotes || '');
    setUpdateUrl(settings.updateUrl || '');
    setShareBase(settings.shareBaseUrl || '');
    setMaintMode(!!settings.maintenanceMode);
    setSocialLinks(settings.socialLinks || {});
    setContactEmail(settings.contactEmail || '');
    setPayMonthlyUrl(settings.paymentMonthlyUrl || '');
    setPayYearlyUrl(settings.paymentYearlyUrl || '');
    setPayDonationUrl(settings.paymentDonationUrl || '');
    setPayWorkerUrl(settings.paymentWorkerUrl || '');
    setFcmVapidKey(settings.fcmVapidKey || '');
    setMonthlyPriceInput(String(settings.premiumMonthlyPrice || 149));
    setYearlyPriceInput(String(settings.premiumYearlyPrice || 1490));
    setMinWithdrawInput(String(settings.minWithdrawalAmount || 500));
    setVerCriteria(settings.verificationCriteria || '');
  }, [settings]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const data = await fetchAllAdminData();
      setStories(data.stories);
      setUsers(data.users);
      setSupportMsgs(data.supportMessages);
      setReports(data.reports);
      setVerRequests(data.verificationRequests);
      setWithdrawals(data.withdrawals);
      setTransactions(data.transactions);
      setAds(data.ads);
      setAuditLogs(data.auditLogs);
      setLoadErrors(data.errors || {});
    } catch (e) {
      notify(friendlyFirebaseError(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (auth.currentUser && isStaffRole(profile?.role) && profile) {
      void (async () => {
        const promoted = await promoteDueScheduledStoriesAdmin(profile);
        if (promoted > 0) {
          notify(`${promoted}টি সিডিউল করা গল্প সময় হয়ে যাওয়ায় স্বয়ংক্রিয়ভাবে প্রকাশিত হয়েছে।`, 'success');
        }
        await loadAll();
      })();
      const timer = window.setInterval(async () => {
        const promoted = await promoteDueScheduledStoriesAdmin(profile);
        if (promoted > 0) {
          notify(`${promoted}টি সিডিউল করা গল্প সময় হয়ে যাওয়ায় স্বয়ংক্রিয়ভাবে প্রকাশিত হয়েছে।`, 'success');
          void loadAll();
        }
      }, 60_000);
      return () => window.clearInterval(timer);
    }
  }, [profile?.role, profile?.uid]);

  const authorStoryStats = useMemo(() => {
    const map = new Map<
      string,
      {
        authorId: string;
        name: string;
        total: number;
        published: number;
        pending: number;
        draft: number;
        rejected: number;
        reads: number;
        likes: number;
        verified: boolean;
      }
    >();
    for (const s of stories) {
      const key = s.authorId || `name:${s.author || 'unknown'}`;
      const cur = map.get(key) || {
        authorId: s.authorId || '',
        name: s.author || 'অজানা লেখক',
        total: 0,
        published: 0,
        pending: 0,
        draft: 0,
        rejected: 0,
        reads: 0,
        likes: 0,
        verified: !!s.authorVerified,
      };
      cur.total += 1;
      if (s.status === 'published') cur.published += 1;
      else if (s.status === 'pending') cur.pending += 1;
      else if (s.status === 'draft') cur.draft += 1;
      else if (s.status === 'rejected') cur.rejected += 1;
      cur.reads += Number(s.reads) || 0;
      cur.likes += Number(s.likes) || 0;
      if (s.authorVerified) cur.verified = true;
      if (!cur.name && s.author) cur.name = s.author;
      map.set(key, cur);
    }
    return map;
  }, [stories]);

  const sortedAuthorStats = useMemo(
    () => Array.from(authorStoryStats.values()).sort((a, b) => b.total - a.total || b.reads - a.reads),
    [authorStoryStats]
  );

  const kpis = useMemo(() => {
    const published = stories.filter((s) => s.status === 'published').length;
    const pending = stories.filter((s) => s.status === 'pending').length;
    const writers = users.filter((u) => ['author', 'writer'].includes(u.role)).length;
    const verifiedWriters = users.filter((u) => u.verified).length;
    const totalReads = stories.reduce((a, b) => a + (b.reads || 0), 0);
    const verifiedRevenue = transactions
      .filter((t) => t.status === 'verified')
      .reduce((a, b) => a + (b.amount || 0), 0);
    return { published, pending, writers, verifiedWriters, totalReads, verifiedRevenue };
  }, [stories, users, transactions]);

  const dailyMetrics = useMemo(
    () =>
      buildAdminDailyMetrics({
        users,
        stories,
        reports,
        supportMessages: supportMsgs,
        transactions,
        withdrawals,
        auditLogs,
      }),
    [users, stories, reports, supportMsgs, transactions, withdrawals, auditLogs]
  );

  const riskAlerts = useMemo(
    () => detectPaymentAndUserRisks({ transactions, users, stories, reports }),
    [transactions, users, stories, reports]
  );
  const paymentRiskAlerts = useMemo(() => riskAlerts.filter((a) => a.category === 'payment'), [riskAlerts]);
  const userRiskAlerts = useMemo(() => riskAlerts.filter((a) => a.category === 'user'), [riskAlerts]);

  if (!profile || !isStaffRole(profile.role)) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-8">
        <ShieldCheck className="w-10 h-10 mx-auto text-[var(--gg-danger)] mb-3" />
        <h1 className="font-literary text-2xl font-bold mb-2">প্রবেশাধিকার সংরক্ষিত</h1>
        <p className="text-sm text-[var(--gg-muted)]">
          এই প্যানেলটি শুধুমাত্র অনুমোদিত অ্যাডমিন, মডারেটর ও সাপোর্ট টিমের জন্য।
        </p>
      </div>
    );
  }

  const isFullAdmin = isAdminRole(profile.role);
  const canMod = canModerateRole(profile.role);
  const canSup = canManageSupport(profile.role);

  const exportAuditCsv = () => {
    const header = ['Time', 'Actor', 'Role', 'Action', 'TargetType', 'TargetId', 'Details'].join(',');
    const rows = auditLogs.map((l) =>
      [formatStoryDate(l.createdAt, 'en'), l.actorName, l.actorRole, l.action, l.targetType, l.targetId, l.details]
        .map(sanitizeCsvCell)
        .join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `golpoghor-audit-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredStories = stories.filter((s) => {
    if (tab === 'pending' && s.status !== 'pending') return false;
    const q = storySearch.trim().toLowerCase();
    if (!q) return true;
    return [s.title, s.author, s.authorId, s.category].some((v) =>
      String(v || '').toLowerCase().includes(q)
    );
  });

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return [u.uid, u.name, u.email, u.role].some((v) =>
      String(v || '').toLowerCase().includes(q)
    );
  });

  const tabs: { id: AdminTab; label: string; show: boolean; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'ড্যাশবোর্ড', show: true, icon: ShieldCheck },
    { id: 'pending', label: `কিউ (${kpis.pending})`, show: canMod, icon: BookOpen },
    { id: 'stories', label: 'সব লেখা', show: canMod, icon: BookOpen },
    { id: 'users', label: 'ব্যবহারকারী', show: isFullAdmin, icon: Users },
    { id: 'payments', label: 'পেমেন্ট', show: isFullAdmin, icon: CreditCard },
    { id: 'ads', label: 'বিজ্ঞাপন', show: isFullAdmin, icon: Megaphone },
    { id: 'promos', label: 'ছাড় ও কুপন', show: isFullAdmin, icon: TicketPercent },
    { id: 'notify', label: 'নোটিশ ও আপডেট', show: isFullAdmin, icon: Bell },
    { id: 'reports', label: `রিপোর্ট (${reports.filter((r) => r.status === 'pending').length})`, show: canMod, icon: Flag },
    { id: 'support', label: `সাপোর্ট (${supportMsgs.filter((m) => m.status === 'unread').length})`, show: canSup, icon: MessageCircle },
    { id: 'audit', label: 'অডিট লগ', show: isFullAdmin, icon: History },
    { id: 'settings', label: 'সেটিংস', show: isFullAdmin, icon: Settings },
  ];

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--gg-gold)] mb-1">
            Admin Panel 2.0 · Role: {profile.role}
          </p>
          <h1 className="font-literary text-3xl font-bold">প্ল্যাটফর্ম কন্ট্রোল সেন্টার</h1>
        </div>
        <button
          type="button"
          onClick={() => logout()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-sm font-semibold"
        >
          <LogOut className="w-4 h-4" /> লগআউট
        </button>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {tabs.filter((t) => t.show).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                tab === t.id
                  ? 'bg-[var(--gg-brand)] text-white'
                  : 'bg-[var(--gg-brand-soft)] text-[var(--gg-ink-soft)]'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {loading && (
        <div className="p-8 rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] text-center text-sm text-[var(--gg-muted)]">
          ডেটা লোড হচ্ছে…
        </div>
      )}

      {!loading && tab === 'overview' && (
        <div className="space-y-6">
          {Object.keys(loadErrors).length > 0 && (
            <div className="rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] px-4 py-3 text-xs text-[var(--gg-danger)] flex flex-wrap items-center justify-between gap-2">
              <span>
                কিছু ডেটা লোড করতে অনুমতি সমস্যা হয়েছে:{' '}
                <strong>{Object.entries(loadErrors).map(([k, v]) => `${k} (${v})`).join(', ')}</strong>।
                Firebase প্রজেক্টে সর্বশেষ <strong>firestore.rules</strong> ডিপ্লয় করুন এবং আপনার অ্যাকাউন্টের <code>role</code> <strong>admin</strong> আছে কি না যাচাই করুন।
              </span>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="px-3 py-1 rounded-lg bg-[var(--gg-danger)] text-white font-semibold shrink-0"
              >
                পুনরায় চেষ্টা করুন
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
            <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5">
              <p className="text-xs text-[var(--gg-muted)]">মোট ব্যবহারকারী</p>
              <p className="text-3xl font-bold text-[var(--gg-brand)] mt-1">{users.length}</p>
              <p className="text-xs text-[var(--gg-muted)] mt-1">
                {users.length > 0 ? kpis.writers : sortedAuthorStats.length} লেখক · {kpis.verifiedWriters} ভেরিফায়েড
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5">
              <p className="text-xs text-[var(--gg-muted)]">মোট লেখা</p>
              <p className="text-3xl font-bold mt-1">{stories.length}</p>
              <p className="text-xs text-[var(--gg-muted)] mt-1">{kpis.published} প্রকাশিত · {kpis.pending} অপেক্ষমাণ</p>
            </div>
            <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5">
              <p className="text-xs text-[var(--gg-muted)]">মোট পাঠ</p>
              <p className="text-3xl font-bold mt-1">{kpis.totalReads}</p>
            </div>
            <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5">
              <p className="text-xs text-[var(--gg-muted)]">ভেরিফায়েড রেভিনিউ</p>
              <p className="text-3xl font-bold text-[var(--gg-gold)] mt-1">৳{kpis.verifiedRevenue}</p>
              <p className="text-xs text-[var(--gg-muted)] mt-1">{transactions.length} মোট ট্রানজেকশন</p>
            </div>
          </div>

          {isFullAdmin && (
            <AdminDailyBriefCard
              workerUrl={settings.paymentWorkerUrl}
              focus="dashboard"
              metrics={dailyMetrics as unknown as Record<string, unknown>}
              onNotify={notify}
            />
          )}

          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-literary text-xl font-bold">লেখকভিত্তিক গল্পের পরিসংখ্যান ({sortedAuthorStats.length})</h2>
              {isFullAdmin && (
                <button
                  type="button"
                  onClick={() => setTab('users')}
                  className="text-xs font-semibold text-[var(--gg-brand)] hover:underline"
                >
                  সব ব্যবহারকারী দেখুন
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left tabular-nums">
                <thead className="border-b border-[var(--gg-line)] text-xs text-[var(--gg-muted)]">
                  <tr>
                    <th className="py-2 pr-4">লেখক</th>
                    <th className="py-2 pr-4">মোট গল্প / পর্ব</th>
                    <th className="py-2 pr-4">বিস্তারিত</th>
                    <th className="py-2 pr-4">পাঠ / লাইক</th>
                    <th className="py-2">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--gg-line)]">
                  {sortedAuthorStats.map((a) => (
                    <tr key={a.authorId || a.name}>
                      <td className="py-2.5 pr-4">
                        <p className="font-semibold flex items-center gap-1">
                          {a.name}
                          {a.verified && <BadgeCheck className="w-4 h-4 text-[var(--gg-info)]" />}
                        </p>
                        {a.authorId && (
                          <p className="text-[11px] font-mono-num text-[var(--gg-muted)]">{a.authorId.slice(0, 14)}…</p>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 font-bold text-[var(--gg-brand)]">{a.total}</td>
                      <td className="py-2.5 pr-4 text-xs text-[var(--gg-muted)]">
                        {a.published} প্রকাশিত
                        {a.pending > 0 ? ` · ${a.pending} অপেক্ষমাণ` : ''}
                        {a.draft > 0 ? ` · ${a.draft} ড্রাফট` : ''}
                        {a.rejected > 0 ? ` · ${a.rejected} রিজেক্ট` : ''}
                      </td>
                      <td className="py-2.5 pr-4 text-xs">{a.reads} / {a.likes}</td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setStorySearch(a.authorId || a.name);
                            setTab('stories');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold"
                        >
                          গল্প দেখুন
                        </button>
                      </td>
                    </tr>
                  ))}
                  {sortedAuthorStats.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-[var(--gg-muted)]">কোনো গল্প পাওয়া যায়নি।</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {isFullAdmin && verRequests.some((v) => v.status === 'pending') && (
            <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-literary text-xl font-bold">
                  ভেরিফিকেশন আবেদন ({verRequests.filter((v) => v.status === 'pending').length})
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('settings')}
                  className="text-xs font-semibold text-[var(--gg-brand)] hover:underline"
                >
                  ভেরিফিকেশন শর্তাবলি পরিবর্তন করুন
                </button>
              </div>
              <div className="divide-y divide-[var(--gg-line)]">
                {verRequests
                  .filter((v) => v.status === 'pending')
                  .map((v) => (
                    <div key={v.id} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <p className="font-bold text-sm">
                          {v.name} <span className="font-normal text-xs text-[var(--gg-muted)]">({v.email})</span>
                        </p>
                        <p className="text-xs text-[var(--gg-ink-soft)] leading-relaxed whitespace-pre-line">
                          {v.statement}
                        </p>
                        {v.portfolioUrl && isSafeHttpUrl(v.portfolioUrl) && (
                          <a
                            href={v.portfolioUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-block text-xs font-semibold text-[var(--gg-brand)] hover:underline break-all"
                          >
                            {v.portfolioUrl}
                          </a>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyKey === `ver_${v.uid}`}
                          onClick={async () => {
                            setBusyKey(`ver_${v.uid}`);
                            try {
                              await resolveVerificationRequestAdmin(v.uid, 'approved', '', profile);
                              setVerRequests((prev) => prev.filter((item) => item.uid !== v.uid));
                              notify(`${v.name} ভেরিফায়েড হয়েছেন।`, 'success');
                              void loadAll();
                            } catch (err) {
                              notify(friendlyFirebaseError(err), 'error');
                            } finally {
                              setBusyKey(null);
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold disabled:opacity-60"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `ver_${v.uid}`}
                          onClick={async () => {
                            const note = await askPrompt({
                              title: 'ভেরিফিকেশন রিজেক্ট করার কারণ',
                              message: `"${v.name}"-এর আবেদন কেন রিজেক্ট করছেন তা লিখুন। এই নোটটি লেখক তার ড্যাশবোর্ডে দেখতে পাবেন।`,
                              confirmText: 'Reject করুন',
                              destructive: true,
                              inputLabel: 'রিজেক্ট করার নোট / কারণ',
                              inputPlaceholder: 'যেমন: ন্যূনতম ৫টি মৌলিক গল্প প্রকাশিত থাকতে হবে…',
                            });
                            if (note === null) return;
                            if (!note.trim()) {
                              return notify('রিজেক্ট করার কারণ (নোট) লিখুন।', 'warning');
                            }
                            setBusyKey(`ver_${v.uid}`);
                            try {
                              await resolveVerificationRequestAdmin(v.uid, 'rejected', note.trim(), profile);
                              setVerRequests((prev) => prev.filter((item) => item.uid !== v.uid));
                              notify(`${v.name}-এর আবেদন রিজেক্ট করা হয়েছে।`, 'info');
                              void loadAll();
                            } catch (err) {
                              notify(friendlyFirebaseError(err), 'error');
                            } finally {
                              setBusyKey(null);
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-semibold disabled:opacity-60"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </section>
          )}
        </div>
      )}

      {!loading && (tab === 'pending' || tab === 'stories') && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-literary text-xl font-bold">
              {tab === 'pending' ? 'অনুমোদনের অপেক্ষায় থাকা লেখা' : 'সকল লেখা ও পর্ব নিয়ন্ত্রণ'}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {isFullAdmin && tab === 'stories' && (
                <button
                  type="button"
                  disabled={aiFeaturedBusy}
                  onClick={async () => {
                    const candidates = buildFeaturedCandidateCatalog(stories);
                    if (candidates.length === 0) {
                      notify('সাজেশনের জন্য কোনো প্রকাশিত গল্প পাওয়া যায়নি।', 'warning');
                      return;
                    }
                    setAiFeaturedBusy(true);
                    try {
                      const res = await callAiViaWorker(settings.paymentWorkerUrl, {
                        task: 'admin_featured_picker',
                        candidates: candidates as unknown as Array<Record<string, unknown>>,
                      });
                      if (!res.ok) {
                        notify(res.error || 'AI ফিচার্ড সাজেশন আনা যায়নি।', 'error');
                        return;
                      }
                      setAiFeaturedPicks(res.featuredPicks || []);
                    } finally {
                      setAiFeaturedBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold whitespace-nowrap disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  {aiFeaturedBusy ? 'বাছাই হচ্ছে…' : 'AI ফিচার্ড সাজেশন'}
                </button>
              )}
              <input
                type="search"
                value={storySearch}
                onChange={(e) => setStorySearch(e.target.value)}
                placeholder="শিরোনাম, লেখক বা UID খুঁজুন…"
                className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm sm:w-64"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[var(--gg-line)] text-xs text-[var(--gg-muted)]">
                <tr>
                  <th className="py-2.5 pr-4">শিরোনাম</th>
                  <th className="py-2.5 pr-4">লেখক</th>
                  <th className="py-2.5 pr-4">স্ট্যাটাস</th>
                  <th className="py-2.5 pr-4">পাঠ/লাইক</th>
                  <th className="py-2.5">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gg-line)] tabular-nums">
                {filteredStories.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 pr-4">
                      <p className="font-semibold">{s.title}</p>
                      <p className="text-xs text-[var(--gg-muted)]">{s.category} · {s.lang}</p>
                    </td>
                    <td className="py-3 pr-4">
                      <p>{s.author}</p>
                      <p className="text-[11px] font-mono-num text-[var(--gg-muted)]">{s.authorId.slice(0, 12)}…</p>
                    </td>
                    <td className="py-3 pr-4">
                      <p>
                        {s.status}
                        {s.hiddenByAdmin && ' (Hidden)'}
                        {s.featured && ' · Featured'}
                      </p>
                      {s.scheduledAt && s.status !== 'published' && (
                        <p className="text-[11px] text-[var(--gg-brand)] mt-0.5 whitespace-nowrap">
                          সিডিউল: {formatScheduledDateTime(s.scheduledAt)}
                        </p>
                      )}
                      {isScheduledStoryDue(s) && (
                        <p className="text-[11px] text-[var(--gg-gold)] font-semibold mt-0.5 whitespace-nowrap">
                          সময় পার হয়েছে — প্রকাশযোগ্য
                        </p>
                      )}
                      {(() => {
                        const q = computeLocalQualitySignals(s);
                        if (q.duplicateLineRatio >= 0.25) {
                          return (
                            <p className="text-[11px] text-[var(--gg-danger)] font-semibold mt-0.5 whitespace-nowrap">
                              সম্ভাব্য কপি-পেস্ট ({Math.round(q.duplicateLineRatio * 100)}%)
                            </p>
                          );
                        }
                        return null;
                      })()}
                    </td>
                    <td className="py-3 pr-4">{s.reads || 0} / {s.likes || 0}</td>
                    <td className="py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={aiQualityBusyId === s.id}
                          onClick={async () => {
                            const localSignals = computeLocalQualitySignals(s);
                            setAiQualityBusyId(s.id);
                            try {
                              const res = await callAiViaWorker(settings.paymentWorkerUrl, {
                                task: 'admin_quality_score',
                                title: s.title,
                                text: s.body,
                                category: s.category,
                                lang: s.lang,
                                localQualityHint: {
                                  wordCount: localSignals.wordCount,
                                  duplicateLineRatio: localSignals.duplicateLineRatio,
                                  repeatedWordRatio: localSignals.repeatedWordRatio,
                                },
                              });
                              if (!res.ok) {
                                notify(res.error || 'AI কোয়ালিটি স্কোর বের করা যায়নি।', 'error');
                                return;
                              }
                              setAiQualityData({
                                storyTitle: s.title,
                                qualityScore: res.qualityScore ?? localSignals.estimatedScore,
                                originalityNote: res.originalityNote || '',
                                strengths: res.strengths || [],
                                issues: res.issues || [],
                                recommendation: res.recommendation || 'review',
                                localSignals,
                              });
                            } finally {
                              setAiQualityBusyId(null);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg border border-[var(--gg-line)] bg-[var(--gg-paper)] text-[var(--gg-ink)] text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                        >
                          {aiQualityBusyId === s.id ? 'স্কোর…' : 'AI স্কোর'}
                        </button>
                        {s.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={aiModBusyId === s.id}
                              onClick={async () => {
                                setAiModBusyId(s.id);
                                try {
                                  const res = await callAiViaWorker(settings.paymentWorkerUrl, {
                                    task: 'moderate_story',
                                    title: s.title,
                                    text: s.body,
                                    category: s.category,
                                    lang: s.lang,
                                  });
                                  if (!res.ok) {
                                    notify(res.error || 'AI চেক করা যায়নি।', 'error');
                                    return;
                                  }
                                  setAiModResult({
                                    storyTitle: s.title,
                                    riskLevel: res.riskLevel || 'caution',
                                    verdictLabel: res.verdictLabel || 'পর্যালোচনা প্রয়োজন',
                                    summary: res.summary || '',
                                    flags: res.flags || [],
                                  });
                                } finally {
                                  setAiModBusyId(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg border border-[var(--gg-line)] bg-[var(--gg-paper)] text-[var(--gg-ink)] text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                            >
                              {aiModBusyId === s.id ? 'চেক হচ্ছে…' : 'AI চেক'}
                            </button>
                            {isFutureScheduledTime(s.scheduledAt) && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await moderateStoryAdmin(s.id, 'scheduled', '', profile);
                                  notify(`গল্পটি ${formatScheduledDateTime(s.scheduledAt)} সময়ে প্রকাশের জন্য সিডিউল হয়েছে।`, 'success');
                                  void loadAll();
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold whitespace-nowrap"
                              >
                                Schedule Approve
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                await moderateStoryAdmin(s.id, 'published', '', profile);
                                if (s.authorId) {
                                  void sendPushViaWorker(settings.paymentWorkerUrl, {
                                    mode: 'user',
                                    targetUserId: s.authorId,
                                    type: 'moderation',
                                    title: 'আপনার লেখা প্রকাশিত হয়েছে!',
                                    body: `"${s.title}" এখন পাঠকদের জন্য প্রকাশিত হয়েছে।`,
                                    url: `/?story=${encodeURIComponent(s.id)}`,
                                    tag: `story-pub-${s.id}`,
                                  });
                                }
                                notify('গল্পটি প্রকাশিত হয়েছে।', 'success');
                                void loadAll();
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold whitespace-nowrap"
                            >
                              {isFutureScheduledTime(s.scheduledAt) ? 'Publish Now' : 'Approve'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectTarget(s)}
                              className="px-2.5 py-1 rounded-lg bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-semibold"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {s.status === 'scheduled' && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                await moderateStoryAdmin(s.id, 'published', '', profile);
                                if (s.authorId) {
                                  void sendPushViaWorker(settings.paymentWorkerUrl, {
                                    mode: 'user',
                                    targetUserId: s.authorId,
                                    type: 'moderation',
                                    title: 'আপনার লেখা প্রকাশিত হয়েছে!',
                                    body: `"${s.title}" এখন পাঠকদের জন্য প্রকাশিত হয়েছে।`,
                                    url: `/?story=${encodeURIComponent(s.id)}`,
                                    tag: `story-pub-${s.id}`,
                                  });
                                }
                                notify('সিডিউল করা গল্পটি এখন প্রকাশিত হয়েছে।', 'success');
                                void loadAll();
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold whitespace-nowrap"
                            >
                              Publish Now
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await moderateStoryAdmin(s.id, 'pending', '', profile);
                                notify('গল্পটি Pending তালিকায় ফেরানো হয়েছে।', 'info');
                                void loadAll();
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[var(--gg-surface-alt)] text-xs font-semibold whitespace-nowrap"
                            >
                              Unschedule
                            </button>
                          </>
                        )}
                        {s.status === 'published' && (
                          <>
                            {isFullAdmin && (
                              <button
                                type="button"
                                disabled={aiSeoBusyId === s.id}
                                onClick={async () => {
                                  setAiSeoBusyId(s.id);
                                  try {
                                    const res = await callAiViaWorker(settings.paymentWorkerUrl, {
                                      task: 'admin_story_seo',
                                      title: s.title,
                                      text: s.body,
                                      category: s.category,
                                      lang: s.lang,
                                    });
                                    if (!res.ok) {
                                      notify(res.error || 'AI SEO তৈরি করা যায়নি।', 'error');
                                      return;
                                    }
                                    setAiSeoData({
                                      storyId: s.id,
                                      storyTitle: s.title,
                                      seoTitle: res.seoTitle || s.title,
                                      metaDescription: res.metaDescription || '',
                                      tags: res.tags || [],
                                    });
                                  } finally {
                                    setAiSeoBusyId(null);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                              >
                                {aiSeoBusyId === s.id ? 'SEO…' : 'AI SEO'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                await updateStoryFlagsAdmin(s.id, { featured: !s.featured }, profile);
                                void loadAll();
                              }}
                              className="p-1.5 rounded-lg bg-[var(--gg-gold-soft)] text-[var(--gg-gold)]"
                              title="Toggle Featured"
                              aria-label="Toggle Featured"
                            >
                              <Star className="w-3.5 h-3.5" fill={s.featured ? 'currentColor' : 'none'} />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await updateStoryFlagsAdmin(s.id, { hiddenByAdmin: !s.hiddenByAdmin }, profile);
                                void loadAll();
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[var(--gg-surface-alt)] text-xs font-semibold"
                            >
                              {s.hiddenByAdmin ? 'Unhide' : 'Hide'}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await askConfirm({
                              title: 'স্থায়ীভাবে মুছে ফেলবেন?',
                              message: `"${s.title}" মুছে ফেললে আর ফিরিয়ে আনা যাবে না।`,
                              confirmText: 'Delete',
                              destructive: true,
                            });
                            if (!ok) return;
                            await deleteStoryAdmin(s.id, profile);
                            void loadAll();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-semibold"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredStories.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[var(--gg-muted)]">কোনো রেকর্ড নেই।</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!loading && tab === 'users' && isFullAdmin && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-literary text-xl font-bold">ব্যবহারকারী ও রোল ব্যবস্থাপনা ({users.length})</h2>
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="UID, নাম বা ইমেইল খুঁজুন…"
              className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm sm:w-72"
            />
          </div>

          {loadErrors.users && (
            <div className="rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] px-4 py-3 text-xs text-[var(--gg-danger)] flex flex-wrap items-center justify-between gap-2">
              <span>
                ব্যবহারকারী তালিকা লোড করতে সমস্যা হয়েছে (<strong>{loadErrors.users}</strong>)। সর্বশেষ <strong>firestore.rules</strong> ডিপ্লয় করুন এবং আপনার অ্যাকাউন্টের <code>role</code> <strong>admin</strong> আছে কি না যাচাই করুন।
              </span>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="px-3 py-1 rounded-lg bg-[var(--gg-danger)] text-white font-semibold shrink-0"
              >
                পুনরায় চেষ্টা করুন
              </button>
            </div>
          )}

          <AdminRiskAlertsCard
            workerUrl={settings.paymentWorkerUrl}
            alerts={userRiskAlerts}
            scopeLabel="ব্যবহারকারী ও রিপোর্ট"
            onNotify={notify}
          />

          {users.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left tabular-nums">
                <thead className="border-b border-[var(--gg-line)] text-xs text-[var(--gg-muted)]">
                  <tr>
                    <th className="py-2.5 pr-4">নাম ও ID</th>
                    <th className="py-2.5 pr-4">ইমেইল</th>
                    <th className="py-2.5 pr-4">গল্প / পর্ব</th>
                    <th className="py-2.5 pr-4">Role</th>
                    <th className="py-2.5 pr-4">অবস্থা</th>
                    <th className="py-2.5">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--gg-line)]">
                  {filteredUsers.map((u) => {
                    const stat = authorStoryStats.get(u.uid);
                    return (
                      <tr key={u.uid}>
                        <td className="py-3 pr-4">
                          <p className="font-semibold flex items-center gap-1">
                            {u.name}
                            {u.verified && <BadgeCheck className="w-4 h-4 text-[var(--gg-info)]" />}
                          </p>
                          <p className="text-[11px] font-mono-num text-[var(--gg-muted)]">{u.uid}</p>
                        </td>
                        <td className="py-3 pr-4 text-xs">{u.email}</td>
                        <td className="py-3 pr-4 text-xs">
                          {stat ? (
                            <div className="space-y-0.5">
                              <p className="font-bold text-[var(--gg-brand)]">{stat.total}টি লেখা</p>
                              <p className="text-[11px] text-[var(--gg-muted)]">
                                {stat.published} প্রকাশিত
                                {stat.pending > 0 ? ` · ${stat.pending} অপেক্ষমাণ` : ''}
                                {stat.draft > 0 ? ` · ${stat.draft} ড্রাফট` : ''}
                              </p>
                              <p className="text-[11px] text-[var(--gg-muted)]">{stat.reads} পাঠ · {stat.likes} লাইক</p>
                            </div>
                          ) : (
                            <span className="text-[var(--gg-muted)]">০টি</span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <select
                            value={u.role}
                            disabled={busyKey === `role_${u.uid}`}
                            aria-label={`Change role for ${u.name}`}
                            onChange={async (e) => {
                              setBusyKey(`role_${u.uid}`);
                              try {
                                await updateUserRoleAdmin(u.uid, e.target.value as UserRole, profile);
                                notify(`${u.name}-এর রোল আপডেট হয়েছে।`, 'success');
                                void loadAll();
                              } catch (err) {
                                notify(friendlyFirebaseError(err), 'error');
                              } finally {
                                setBusyKey(null);
                              }
                            }}
                            className="rounded-lg border border-[var(--gg-line)] bg-[var(--gg-paper)] px-2 py-1 text-xs disabled:opacity-60"
                          >
                            {(['reader', 'author', 'writer', 'support', 'moderator', 'admin', 'super_admin'] as const).map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 pr-4 text-xs">
                          {u.banned ? <span className="text-[var(--gg-danger)] font-bold">Banned</span> : 'Active'}
                        </td>
                        <td className="py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {stat && stat.total > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStorySearch(u.uid);
                                  setTab('stories');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[var(--gg-surface-alt)] text-xs font-semibold"
                              >
                                গল্প দেখুন
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyKey === `verify_${u.uid}`}
                              onClick={async () => {
                                setBusyKey(`verify_${u.uid}`);
                                try {
                                  await verifyWriterAdmin(u.uid, !u.verified, profile);
                                  void loadAll();
                                } catch (err) {
                                  notify(friendlyFirebaseError(err), 'error');
                                } finally {
                                  setBusyKey(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold disabled:opacity-60"
                            >
                              {u.verified ? 'Unverify' : 'Verify'}
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `ban_${u.uid}`}
                              onClick={async () => {
                                setBusyKey(`ban_${u.uid}`);
                                try {
                                  await toggleUserBanAdmin(u.uid, !u.banned, profile);
                                  void loadAll();
                                } catch (err) {
                                  notify(friendlyFirebaseError(err), 'error');
                                } finally {
                                  setBusyKey(null);
                                }
                              }}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold disabled:opacity-60 ${
                                u.banned ? 'bg-[var(--gg-surface-alt)]' : 'bg-[var(--gg-danger-soft)] text-[var(--gg-danger)]'
                              }`}
                            >
                              {u.banned ? 'Unban' : 'Ban'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-xs text-[var(--gg-muted)]">খোঁজের সাথে মেলে এমন কোনো ব্যবহারকারী নেই।</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {users.length === 0 && sortedAuthorStats.length > 0 && (
            <div className="space-y-2 pt-2">
              <p className="text-xs font-semibold text-[var(--gg-muted)]">
                গল্প থেকে প্রাপ্ত লেখক তালিকা (ব্যবহারকারী ডেটা না আসা পর্যন্ত)
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left tabular-nums">
                  <thead className="border-b border-[var(--gg-line)] text-xs text-[var(--gg-muted)]">
                    <tr>
                      <th className="py-2 pr-4">লেখক ও ID</th>
                      <th className="py-2 pr-4">মোট গল্প / পর্ব</th>
                      <th className="py-2 pr-4">বিস্তারিত</th>
                      <th className="py-2 pr-4">পাঠ / লাইক</th>
                      <th className="py-2">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--gg-line)]">
                    {sortedAuthorStats
                      .filter((a) => {
                        const q = userSearch.trim().toLowerCase();
                        if (!q) return true;
                        return [a.authorId, a.name].some((v) => String(v || '').toLowerCase().includes(q));
                      })
                      .map((a) => (
                        <tr key={a.authorId || a.name}>
                          <td className="py-2.5 pr-4">
                            <p className="font-semibold flex items-center gap-1">
                              {a.name}
                              {a.verified && <BadgeCheck className="w-4 h-4 text-[var(--gg-info)]" />}
                            </p>
                            {a.authorId && (
                              <p className="text-[11px] font-mono-num text-[var(--gg-muted)]">{a.authorId}</p>
                            )}
                          </td>
                          <td className="py-2.5 pr-4 font-bold text-[var(--gg-brand)]">{a.total}</td>
                          <td className="py-2.5 pr-4 text-xs text-[var(--gg-muted)]">
                            {a.published} প্রকাশিত
                            {a.pending > 0 ? ` · ${a.pending} অপেক্ষমাণ` : ''}
                            {a.draft > 0 ? ` · ${a.draft} ড্রাফট` : ''}
                          </td>
                          <td className="py-2.5 pr-4 text-xs">{a.reads} / {a.likes}</td>
                          <td className="py-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setStorySearch(a.authorId || a.name);
                                setTab('stories');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold"
                            >
                              গল্প দেখুন
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {users.length === 0 && sortedAuthorStats.length === 0 && !loadErrors.users && (
            <p className="py-8 text-center text-sm text-[var(--gg-muted)]">কোনো ব্যবহারকারী পাওয়া যায়নি।</p>
          )}
        </section>
      )}

      {!loading && tab === 'payments' && isFullAdmin && (
        <div className="space-y-6">
          {(loadErrors.transactions || loadErrors.withdrawals) && (
            <div className="rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] px-4 py-3 text-xs text-[var(--gg-danger)] flex flex-wrap items-center justify-between gap-2">
              <span>
                পেমেন্ট ডেটা লোড করতে সমস্যা হয়েছে (
                <strong>
                  {[loadErrors.transactions && `transactions: ${loadErrors.transactions}`, loadErrors.withdrawals && `withdrawals: ${loadErrors.withdrawals}`].filter(Boolean).join(', ')}
                </strong>
                )। সর্বশেষ <strong>firestore.rules</strong> ডিপ্লয় আছে কি না যাচাই করুন।
              </span>
              <button type="button" onClick={() => void loadAll()} className="px-3 py-1 rounded-lg bg-[var(--gg-danger)] text-white font-semibold shrink-0">
                পুনরায় চেষ্টা করুন
              </button>
            </div>
          )}
          <AdminRiskAlertsCard
            workerUrl={settings.paymentWorkerUrl}
            alerts={paymentRiskAlerts}
            scopeLabel="পেমেন্ট ও TrxID"
            onNotify={notify}
          />

          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
            <div>
              <h2 className="font-literary text-xl font-bold">সাবস্ক্রিপশন যোগ বা পরিবর্তন করুন</h2>
              <p className="text-xs text-[var(--gg-muted)] mt-0.5">
                যেকোনো ব্যবহারকারীকে ম্যানুয়ালি মাসিক বা বার্ষিক প্রিমিয়াম চালু করতে কিংবা ফ্রি-তে নামিয়ে আনতে পারবেন।
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <select
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                className="flex-1 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
              >
                <option value="">ব্যবহারকারী নির্বাচন করুন…</option>
                {users.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.name} ({u.email}) {u.membershipTier === 'premium' ? '· Premium' : ''}
                  </option>
                ))}
              </select>
              <select
                value={grantPlan}
                onChange={(e) => setGrantPlan(e.target.value as 'monthly' | 'yearly' | 'free')}
                className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
              >
                <option value="monthly">মাসিক প্রিমিয়াম (৩০ দিন)</option>
                <option value="yearly">বার্ষিক প্রিমিয়াম (৩৬৫ দিন)</option>
                <option value="free">ফ্রি (প্রিমিয়াম বন্ধ করুন)</option>
              </select>
              <button
                type="button"
                disabled={!grantUserId || busyKey === 'grant_sub'}
                onClick={async () => {
                  const target = users.find((u) => u.uid === grantUserId);
                  if (!target) return;
                  setBusyKey('grant_sub');
                  try {
                    await grantUserSubscriptionAdmin(target, grantPlan, profile);
                    setGrantUserId('');
                    await loadAll();
                    notify(
                      grantPlan === 'free'
                        ? `${target.name}-এর প্রিমিয়াম বন্ধ করা হয়েছে।`
                        : `${target.name}-কে ${grantPlan === 'yearly' ? 'বার্ষিক' : 'মাসিক'} প্রিমিয়াম দেওয়া হয়েছে।`,
                      'success'
                    );
                  } catch (err) {
                    notify(friendlyFirebaseError(err), 'error');
                  } finally {
                    setBusyKey(null);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-50 shrink-0"
              >
                {busyKey === 'grant_sub' ? 'আপডেট হচ্ছে…' : 'সাবস্ক্রিপশন সেভ'}
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-literary text-xl font-bold">ট্রানজেকশন ও TrxID যাচাই ({transactions.length})</h2>
                <p className="text-xs text-[var(--gg-muted)] mt-0.5">
                  ম্যানুয়াল Approve চালু আছে। SecurePay BD অটো-অ্যাপ্রুভ করতে আলাদা ব্যাকএন্ড (যেমন Cloudflare Worker) যুক্ত করতে হয়; সেটি অফলাইন থাকলে এখান থেকে ম্যানুয়ালি Approve করুন।
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="inline-flex rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setTxFilter('all')}
                    className={`px-2.5 py-1 rounded-lg font-semibold ${txFilter === 'all' ? 'bg-[var(--gg-brand)] text-white' : 'text-[var(--gg-muted)]'}`}
                  >
                    সব ({transactions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxFilter('with_trx')}
                    className={`px-2.5 py-1 rounded-lg font-semibold ${txFilter === 'with_trx' ? 'bg-[var(--gg-brand)] text-white' : 'text-[var(--gg-muted)]'}`}
                  >
                    TrxID জমা ({transactions.filter((t) => !!t.referenceId?.trim()).length})
                  </button>
                </div>
                <input
                  type="search"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="TrxID বা নাম খুঁজুন…"
                  className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-xs flex-1 sm:w-52"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left tabular-nums">
                <thead className="border-b border-[var(--gg-line)] text-xs text-[var(--gg-muted)]">
                  <tr>
                    <th className="py-2 pr-4">ব্যবহারকারী</th>
                    <th className="py-2 pr-4">ধরন / মাধ্যম</th>
                    <th className="py-2 pr-4">পরিমাণ</th>
                    <th className="py-2 pr-4">Transaction ID (TrxID)</th>
                    <th className="py-2 pr-4">স্ট্যাটাস</th>
                    <th className="py-2 text-right">পদক্ষেপ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--gg-line)]">
                  {[...transactions]
                    .sort((a, b) => {
                      const getMs = (v: unknown) => {
                        if (!v) return 0;
                        if (typeof v === 'string') return Date.parse(v) || 0;
                        if (typeof v === 'number') return v;
                        if (typeof v === 'object' && 'seconds' in (v as Record<string, unknown>)) {
                          return Number((v as { seconds: number }).seconds) * 1000;
                        }
                        return 0;
                      };
                      return getMs(b.createdAt) - getMs(a.createdAt);
                    })
                    .filter((tx) => {
                      if (txFilter === 'with_trx' && !tx.referenceId?.trim()) return false;
                      const q = txSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        (tx.referenceId || '').toLowerCase().includes(q) ||
                        (tx.userName || '').toLowerCase().includes(q) ||
                        tx.id.toLowerCase().includes(q)
                      );
                    })
                    .map((tx) => {
                      const recipientWriter =
                        tx.type === 'donation'
                          ? users.find((u) => u.uid === (tx.writerId || tx.targetId))?.name ||
                            authorStoryStats.get(tx.writerId || tx.targetId || '')?.name ||
                            tx.targetId
                          : tx.targetId;
                      return (
                    <tr key={tx.id}>
                      <td className="py-2.5 pr-4">{tx.userName || tx.userId}</td>
                      <td className="py-2.5 pr-4 text-xs">
                        {tx.type} · {tx.provider}
                        {recipientWriter ? (
                          <span className="block text-[11px] text-[var(--gg-muted)]">
                            {tx.type === 'donation' ? `প্রাপক লেখক: ${recipientWriter}` : `প্ল্যান/লক্ষ্য: ${recipientWriter}`}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-4">৳{tx.amount}</td>
                      <td className="py-2.5 pr-4 text-xs font-mono-num">
                        {tx.referenceId?.trim() ? (
                          <div>
                            <p className="font-bold text-[var(--gg-ink)] select-all">{tx.referenceId.trim()}</p>
                            <p className="text-[10px] text-[var(--gg-muted)]">Order: {tx.id.slice(0, 8)}</p>
                          </div>
                        ) : (
                          <div>
                            <p className="text-[var(--gg-muted)]">TrxID জমা হয়নি</p>
                            <p className="text-[10px] text-[var(--gg-muted)]">Order: {tx.id.slice(0, 8)}</p>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 text-xs">{tx.status}</td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {tx.status === 'pending_gateway' ? (
                          <div className="inline-flex gap-1.5">
                            {settings.paymentWorkerUrl && tx.referenceId && (
                              <button
                                type="button"
                                disabled={busyKey === `tx_${tx.id}`}
                                onClick={async () => {
                                  setBusyKey(`tx_${tx.id}`);
                                  try {
                                    const res = await verifyGatewayPayment(settings.paymentWorkerUrl, tx.referenceId || '', tx.id);
                                    if (res.ok && res.autoApproved) {
                                      await loadAll();
                                      notify('SecurePay BD থেকে স্বয়ংক্রিয়ভাবে যাচাই ও অনুমোদন সম্পন্ন হয়েছে।', 'success');
                                    } else if (res.ok) {
                                      await updateTransactionAdmin(tx, 'verified', profile);
                                      await loadAll();
                                      notify('SecurePay BD যাচাই সফল! পেমেন্ট অনুমোদন করা হয়েছে।', 'success');
                                    } else {
                                      notify(res.message || res.error || 'অটো-যাচাই হয়নি। ম্যানুয়ালি Approve/Reject করুন।', 'warning');
                                    }
                                  } catch (err) {
                                    notify(friendlyFirebaseError(err), 'error');
                                  } finally {
                                    setBusyKey(null);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[var(--gg-info)]/15 text-[var(--gg-info)] text-xs font-semibold disabled:opacity-50"
                              >
                                Verify
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyKey === `tx_${tx.id}`}
                              onClick={async () => {
                                setBusyKey(`tx_${tx.id}`);
                                try {
                                  await updateTransactionAdmin(tx, 'verified', profile);
                                  await loadAll();
                                  notify(
                                    tx.type === 'subscription'
                                      ? 'পেমেন্ট যাচাই সম্পন্ন এবং প্রিমিয়াম সদস্যপদ চালু হয়েছে।'
                                      : 'পেমেন্ট যাচাই সম্পন্ন হয়েছে।',
                                    'success'
                                  );
                                } catch (err) {
                                  notify(friendlyFirebaseError(err), 'error');
                                } finally {
                                  setBusyKey(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `tx_${tx.id}`}
                              onClick={async () => {
                                setBusyKey(`tx_${tx.id}`);
                                try {
                                  await updateTransactionAdmin(tx, 'failed', profile);
                                  await loadAll();
                                  notify('পেমেন্ট অনুরোধ বাতিল করা হয়েছে।', 'info');
                                } catch (err) {
                                  notify(friendlyFirebaseError(err), 'error');
                                } finally {
                                  setBusyKey(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-semibold disabled:opacity-50"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `tx_${tx.id}`}
                              onClick={async () => {
                                const ok = await askConfirm({
                                  title: 'এই রেকর্ডটি মুছে ফেলবেন?',
                                  message: 'ডুপ্লিকেট বা বাতিল পেমেন্ট ক্লিক রেকর্ডটি স্থায়ীভাবে মুছে যাবে।',
                                  confirmText: 'Delete',
                                  destructive: true,
                                });
                                if (!ok) return;
                                setBusyKey(`tx_${tx.id}`);
                                try {
                                  await deleteTransactionAdmin(tx.id, profile);
                                  await loadAll();
                                  notify('রেকর্ডটি মুছে ফেলা হয়েছে।', 'info');
                                } catch (err) {
                                  notify(friendlyFirebaseError(err), 'error');
                                } finally {
                                  setBusyKey(null);
                                }
                              }}
                              className="px-2 py-1 rounded-lg border border-[var(--gg-line)] text-[var(--gg-muted)] text-xs hover:text-[var(--gg-danger)] disabled:opacity-50"
                            >
                              মুছুন
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--gg-muted)]">—</span>
                        )}
                      </td>
                    </tr>
                      );
                    })}
                  {transactions.length === 0 && (
                    <tr><td colSpan={6} className="py-6 text-center text-[var(--gg-muted)]">কোনো ট্রানজেকশন নেই।</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
            <h2 className="font-literary text-xl font-bold">উইথড্র আবেদন ({withdrawals.length})</h2>
            <div className="divide-y divide-[var(--gg-line)]">
              {withdrawals.map((w) => (
                <div key={w.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm">{w.writerName} — ৳{w.amount}</p>
                    <p className="text-xs text-[var(--gg-muted)]">{w.method} · {w.accountMasked} · {w.status}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await updateWithdrawalAdmin(w.id, 'approved', 'Approved by admin', profile);
                        void loadAll();
                      }}
                      className="px-3 py-1 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await updateWithdrawalAdmin(w.id, 'rejected', 'Rejected by admin', profile);
                        void loadAll();
                      }}
                      className="px-3 py-1 rounded-lg bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-semibold"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
              {withdrawals.length === 0 && (
                <p className="py-6 text-center text-sm text-[var(--gg-muted)]">কোনো উইথড্র আবেদন নেই।</p>
              )}
            </div>
          </section>
        </div>
      )}

      {!loading && tab === 'promos' && isFullAdmin && (
        <AdminPromosSection
          profile={profile}
          refreshDiscounts={refreshDiscounts}
          notify={notify}
          askConfirm={askConfirm}
        />
      )}

      {!loading && tab === 'ads' && isFullAdmin && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-literary text-xl font-bold">বিজ্ঞাপন ব্যবস্থাপনা</h2>
            <span className="text-xs text-[var(--gg-muted)]">মোট {ads.length}টি বিজ্ঞাপন</span>
          </div>

          {loadErrors.ads && (
            <div className="rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] px-4 py-3 text-xs text-[var(--gg-danger)] flex flex-wrap items-center justify-between gap-2">
              <span>
                বিজ্ঞাপন ডেটা লোড করতে সমস্যা হয়েছে (<strong>{loadErrors.ads}</strong>)। আপনার Firebase প্রজেক্টে সর্বশেষ <strong>firestore.rules</strong> ডিপ্লয় করুন এবং <code>users/{profile.uid}</code> ডকুমেন্টে <code>role: &quot;admin&quot;</code> ও <code>banned: false</code> আছে কি না যাচাই করুন।
              </span>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="px-3 py-1 rounded-lg bg-[var(--gg-danger)] text-white font-semibold shrink-0"
              >
                পুনরায় চেষ্টা করুন
              </button>
            </div>
          )}

          {/* Recommended image size guide */}
          <div className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-paper)]/70 p-4 space-y-2.5">
            <p className="text-sm font-semibold text-[var(--gg-ink)]">বিজ্ঞাপনের ছবির সঠিক সাইজ নির্দেশিকা</p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {Object.values(AD_PLACEMENT_SPECS).map((spec) => (
                <button
                  key={spec.key}
                  type="button"
                  onClick={() => setAdPlacement(spec.key)}
                  className={`text-left rounded-xl border p-3 transition-colors ${
                    adPlacement === spec.key
                      ? 'border-[var(--gg-brand)] bg-[var(--gg-brand-soft)]/70'
                      : 'border-[var(--gg-line)] bg-[var(--gg-surface)] hover:border-[var(--gg-brand)]/50'
                  }`}
                >
                  <p className="text-xs font-semibold text-[var(--gg-ink)]">{spec.label}</p>
                  <p className="text-sm font-bold text-[var(--gg-brand)] mt-1 font-mono-num">
                    {spec.recommendedSize}
                  </p>
                  <p className="text-[11px] text-[var(--gg-muted)] mt-0.5">
                    অনুপাত {spec.ratio} · {spec.formats} · {spec.maxFileSize}
                  </p>
                  <p className="text-[11px] text-[var(--gg-ink-soft)] mt-1 leading-snug">
                    {spec.locationLabel}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={adTitle}
                onChange={(e) => setAdTitle(e.target.value)}
                placeholder="বিজ্ঞাপনের শিরোনাম *"
                className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
              />
              <select
                value={adPlacement}
                onChange={(e) => setAdPlacement(e.target.value as AdPlacement['placement'])}
                className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
              >
                {Object.values(AD_PLACEMENT_SPECS).map((spec) => (
                  <option key={spec.key} value={spec.key}>
                    {spec.label} ({spec.recommendedSize})
                  </option>
                ))}
              </select>
              <input
                type="url"
                value={adUrl}
                onChange={(e) => setAdUrl(e.target.value)}
                placeholder="টার্গেট লিংক (যেমন: https://example.com) *"
                className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
              />
              <div className="flex gap-2">
                <input
                  type="url"
                  value={adImageUrl}
                  onChange={(e) => setAdImageUrl(e.target.value)}
                  placeholder="ব্যানার ছবির লিংক (ঐচ্ছিক https://...)"
                  className="flex-1 min-w-0 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
                />
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface)] text-xs font-semibold text-[var(--gg-ink-soft)] hover:border-[var(--gg-brand)] hover:text-[var(--gg-brand)] cursor-pointer shrink-0 whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  {busyKey === 'ad_img_upload' ? 'আপলোড…' : 'ছবি দিন'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={busyKey === 'ad_img_upload'}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      if (file.size > 2 * 1024 * 1024) {
                        return notify('ছবির আকার সর্বোচ্চ ২ মেগাবাইট হতে পারবে।', 'warning');
                      }
                      setBusyKey('ad_img_upload');
                      try {
                        const url = await uploadImageAsset('app', file, settings.paymentWorkerUrl);
                        setAdImageUrl(url);
                        notify('ব্যানার ছবি আপলোড হয়েছে। এবার "নতুন বিজ্ঞাপন যোগ করুন" বাটনে চাপ দিন।', 'success');
                      } catch (err) {
                        notify(friendlyFirebaseError(err), 'error');
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                  />
                </label>
              </div>
            </div>
            <p className="text-xs text-[var(--gg-muted)]">
              নির্বাচিত প্লেসমেন্টের প্রস্তাবিত সাইজ:{' '}
              <strong className="text-[var(--gg-ink-soft)]">
                {AD_PLACEMENT_SPECS[adPlacement].recommendedSize} ({AD_PLACEMENT_SPECS[adPlacement].ratio})
              </strong>{' '}
              · {AD_PLACEMENT_SPECS[adPlacement].formats} · {AD_PLACEMENT_SPECS[adPlacement].maxFileSize}
            </p>
            <AdminAdCopyAiHelper
              workerUrl={settings.paymentWorkerUrl}
              placementLabel={AD_PLACEMENT_SPECS[adPlacement].label}
              placementSize={AD_PLACEMENT_SPECS[adPlacement].recommendedSize}
              onUseHeadline={(headline) => {
                setAdTitle(headline);
                notify('AI শিরোনাম ফর্মে বসানো হয়েছে।', 'success');
              }}
              onNotify={notify}
            />
            <button
              type="button"
              disabled={busyKey === 'ad_add' || busyKey === 'ad_img_upload'}
              onClick={async () => {
                const titleClean = adTitle.trim();
                const normalizedUrl = normalizeHttpUrl(adUrl);
                const normalizedImg = normalizeHttpUrl(adImageUrl);
                if (!titleClean || !normalizedUrl) {
                  return notify('শিরোনাম ও সঠিক লিংক দিন।', 'warning');
                }
                if (!isSafeHttpUrl(normalizedUrl)) {
                  return notify('সঠিক http:// বা https:// লিংক দিন।', 'warning');
                }
                if (normalizedImg && !isSafeHttpUrl(normalizedImg)) {
                  return notify('ছবির লিংকটি সঠিক http:// বা https:// URL হতে হবে।', 'warning');
                }
                setBusyKey('ad_add');
                try {
                  await saveAdPlacementAdmin({
                    title: titleClean,
                    placement: adPlacement,
                    targetUrl: normalizedUrl,
                    ...(normalizedImg ? { imageUrl: normalizedImg } : {}),
                    active: true,
                  });
                  setAdTitle('');
                  setAdUrl('');
                  setAdImageUrl('');
                  await Promise.all([loadAll(), refreshAds()]);
                  notify('বিজ্ঞাপন যুক্ত ও চালু হয়েছে।', 'success');
                } catch (err) {
                  notify(friendlyFirebaseError(err), 'error');
                } finally {
                  setBusyKey(null);
                }
              }}
              className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-60"
            >
              {busyKey === 'ad_add' ? 'যোগ করা হচ্ছে…' : 'নতুন বিজ্ঞাপন যোগ করুন'}
            </button>
          </div>

          <div className="divide-y divide-[var(--gg-line)] pt-2">
            {ads.map((a) => {
              const isBanner = isValidBannerAd(a as { targetUrl?: unknown; adType?: unknown });
              const spec = AD_PLACEMENT_SPECS[a.placement];
              return (
                <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {isBanner && a.imageUrl && isSafeHttpUrl(a.imageUrl) && (
                      <img
                        src={a.imageUrl}
                        alt={a.title}
                        referrerPolicy="no-referrer"
                        className="w-16 h-10 object-cover rounded-lg border border-[var(--gg-line)] shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">{a.title}</p>
                      <p className="text-xs text-[var(--gg-muted)] truncate">
                        {spec ? spec.label : a.placement}
                        {isBanner
                          ? ` · ${a.active ? 'চালু (Active)' : 'বন্ধ (Paused)'} · ${a.targetUrl}`
                          : ' · পুরোনো স্ক্রিপ্ট বিজ্ঞাপন (নিষ্ক্রিয় — মুছে ফেলতে পারেন)'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {isBanner && (
                      <button
                        type="button"
                        disabled={busyKey === `ad_toggle_${a.id}`}
                        onClick={async () => {
                          setBusyKey(`ad_toggle_${a.id}`);
                          try {
                            await saveAdPlacementAdmin({ active: !a.active }, a.id);
                            await Promise.all([loadAll(), refreshAds()]);
                            notify(a.active ? 'বিজ্ঞাপনটি সাময়িকভাবে বন্ধ করা হয়েছে।' : 'বিজ্ঞাপনটি আবার চালু হয়েছে।', 'info');
                          } catch (err) {
                            notify(friendlyFirebaseError(err), 'error');
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="px-3 py-1 rounded-lg bg-[var(--gg-brand-soft)] text-[var(--gg-brand)] text-xs font-semibold disabled:opacity-60"
                      >
                        {a.active ? 'বন্ধ করুন' : 'চালু করুন'}
                      </button>
                    )}
                  <button
                    type="button"
                    disabled={busyKey === `ad_del_${a.id}`}
                    onClick={async () => {
                      const ok = await askConfirm({
                        title: 'বিজ্ঞাপনটি মুছবেন?',
                        message: `"${a.title}" স্থায়ীভাবে মুছে যাবে।`,
                        confirmText: 'Delete',
                        destructive: true,
                      });
                      if (!ok) return;
                      setBusyKey(`ad_del_${a.id}`);
                      try {
                        await deleteAdPlacementAdmin(a.id);
                        await Promise.all([loadAll(), refreshAds()]);
                        notify('বিজ্ঞাপনটি মুছে ফেলা হয়েছে।', 'info');
                      } catch (err) {
                        notify(friendlyFirebaseError(err), 'error');
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    className="px-3 py-1 rounded-lg bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-semibold disabled:opacity-60"
                  >
                    Delete
                  </button>
                </div>
              </div>
              );
            })}
            {ads.length === 0 && !loadErrors.ads && (
              <p className="py-6 text-center text-sm text-[var(--gg-muted)]">এখনো কোনো বিজ্ঞাপন যোগ করা হয়নি।</p>
            )}
          </div>
        </section>
      )}

      {!loading && tab === 'notify' && isFullAdmin && (
        <div className="space-y-6 max-w-3xl">
          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3">
            <h2 className="font-literary text-xl font-bold">ব্যবহারকারীদের ইন-অ্যাপ নোটিফিকেশন পাঠান</h2>
            <select
              value={bcAudience}
              onChange={(e) => setBcAudience(e.target.value as 'all' | 'writers')}
              className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm"
            >
              <option value="all">সকল ব্যবহারকারী ({users.length})</option>
              <option value="writers">শুধুমাত্র লেখক ({kpis.writers})</option>
            </select>
            <AdminBroadcastAiWriter
              workerUrl={settings.paymentWorkerUrl}
              audience={bcAudience}
              onApply={(title, body) => {
                setBcTitle(title);
                setBcBody(body);
              }}
              onNotify={notify}
            />
            <input
              type="text"
              value={bcTitle}
              onChange={(e) => setBcTitle(e.target.value)}
              placeholder="নোটিফিকেশনের শিরোনাম"
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
            />
            <textarea
              rows={2}
              value={bcBody}
              onChange={(e) => setBcBody(e.target.value)}
              placeholder="বিস্তারিত বার্তা…"
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
            />
            <button
              type="button"
              disabled={busyKey === 'broadcast'}
              onClick={async () => {
                if (!bcTitle.trim() || !bcBody.trim()) return notify('শিরোনাম ও বার্তা লিখুন।', 'warning');
                const recipients = users
                  .filter((u) => bcAudience === 'all' || ['author', 'writer'].includes(u.role))
                  .map((u) => u.uid);
                if (recipients.length === 0) {
                  return notify('নির্বাচিত তালিকায় কোনো ব্যবহারকারী পাওয়া যায়নি।', 'warning');
                }
                setBusyKey('broadcast');
                try {
                  const titleText = bcTitle.trim();
                  const bodyText = bcBody.trim();
                  await sendBroadcastNotification(recipients, {
                    type: 'announcement',
                    title: titleText,
                    body: bodyText,
                  });
                  const pushRes = await sendPushViaWorker(
                    settings.paymentWorkerUrl,
                    bcAudience === 'all'
                      ? {
                          mode: 'broadcast',
                          title: titleText,
                          body: bodyText,
                          url: '/?view=notifications',
                          tag: 'gg-broadcast',
                        }
                      : {
                          mode: 'users',
                          targetUserIds: recipients,
                          title: titleText,
                          body: bodyText,
                          url: '/?view=notifications',
                          tag: 'gg-writers',
                        }
                  );
                  setBcTitle('');
                  setBcBody('');
                  notify(
                    pushRes.ok && (pushRes.sent || 0) > 0
                      ? `${recipients.length} জন ব্যবহারকারীর কাছে নোটিফিকেশন ও ${pushRes.sent}টি ডিভাইসে পুশ পাঠানো হয়েছে।`
                      : `${recipients.length} জন ব্যবহারকারীর কাছে নোটিফিকেশন পাঠানো হয়েছে।`,
                    'success'
                  );
                } catch (err) {
                  notify(friendlyFirebaseError(err), 'error');
                } finally {
                  setBusyKey(null);
                }
              }}
              className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-60"
            >
              {busyKey === 'broadcast' ? 'পাঠানো হচ্ছে…' : 'পাঠান'}
            </button>
          </section>

          <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-4">
            <h2 className="font-literary text-xl font-bold">হোমপেজ ব্যানার, পপআপ নোটিশ ও অ্যাপ আপডেট</h2>

            <div className="space-y-2 pb-4 border-b border-[var(--gg-line)]">
              <p className="text-sm font-semibold">১. হোমপেজ ঘোষণা ব্যানার</p>
              <input
                type="text"
                value={bannerText}
                onChange={(e) => setBannerText(e.target.value)}
                placeholder="হোমপেজের উপরের ঘোষণা বার্তা"
                className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
              />
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={bannerActive} onChange={(e) => setBannerActive(e.target.checked)} className="w-4 h-4 accent-[var(--gg-brand)]" />
                হোমপেজ ব্যানার চালু রাখুন
              </label>
            </div>

            <div className="space-y-2 pb-4 border-b border-[var(--gg-line)]">
              <p className="text-sm font-semibold">২. পপআপ নোটিশ (সব ইউজারকে একবার দেখাবে)</p>
              <input
                type="text"
                value={noticeTitle}
                onChange={(e) => setNoticeTitle(e.target.value)}
                placeholder="নোটিশের শিরোনাম"
                className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
              />
              <textarea
                rows={3}
                value={noticeBody}
                onChange={(e) => setNoticeBody(e.target.value)}
                placeholder="নোটিশের বিস্তারিত বার্তা…"
                className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
              />
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={noticeActive} onChange={(e) => setNoticeActive(e.target.checked)} className="w-4 h-4 accent-[var(--gg-brand)]" />
                পপআপ নোটিশ চালু রাখুন
              </label>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-semibold">৩. অ্যাপ ভার্সন ও আপডেট বার্তা (বর্তমান: v{APP_VERSION})</p>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={latestVer}
                  onChange={(e) => setLatestVer(e.target.value)}
                  placeholder="Latest version (e.g. 2.0.1)"
                  className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
                />
                <input
                  type="url"
                  value={updateUrl}
                  onChange={(e) => setUpdateUrl(e.target.value)}
                  placeholder="আপডেট লিংক (ঐচ্ছিক https://...)"
                  className="rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
                />
              </div>
              <textarea
                rows={2}
                value={updateNotes}
                onChange={(e) => setUpdateNotes(e.target.value)}
                placeholder="নতুন ভার্সনে কী কী আপডেট এসেছে…"
                className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
              />
            </div>

            <button
              type="button"
              disabled={busyKey === 'save_notice'}
              onClick={async () => {
                const normalizedUpdateUrl = normalizeHttpUrl(updateUrl);
                if (normalizedUpdateUrl && !isSafeHttpUrl(normalizedUpdateUrl)) {
                  return notify('আপডেট লিংকটি সঠিক http:// বা https:// URL হতে হবে।', 'warning');
                }
                const noticeChanged =
                  noticeTitle.trim() !== (settings.noticeTitle || '').trim() ||
                  noticeBody.trim() !== (settings.noticeBody || '').trim() ||
                  (noticeActive && !settings.noticeActive);

                setBusyKey('save_notice');
                try {
                  await saveAppSettings(
                    {
                      topBannerText: bannerText.trim(),
                      topBannerActive: bannerActive,
                      latestVersion: latestVer.trim() || APP_VERSION,
                      updateNotes: updateNotes.trim(),
                      updateUrl: normalizedUpdateUrl,
                      noticeTitle: noticeTitle.trim(),
                      noticeBody: noticeBody.trim(),
                      noticeActive,
                      noticeId: noticeChanged ? `notice_${Date.now()}` : settings.noticeId || `notice_${Date.now()}`,
                    },
                    profile.uid
                  );
                  await refreshSettings();
                  notify('নোটিশ, ব্যানার ও আপডেট সেটিংস সংরক্ষিত হয়েছে।', 'success');
                } catch (err) {
                  notify(friendlyFirebaseError(err), 'error');
                } finally {
                  setBusyKey(null);
                }
              }}
              className="px-5 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-60"
            >
              {busyKey === 'save_notice' ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ করুন'}
            </button>
          </section>
        </div>
      )}

      {!loading && tab === 'reports' && canMod && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 divide-y divide-[var(--gg-line)]">
          {loadErrors.reports && (
            <div className="mb-3 rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] px-4 py-3 text-xs text-[var(--gg-danger)] flex flex-wrap items-center justify-between gap-2">
              <span>রিপোর্ট লোড করতে সমস্যা হয়েছে (<strong>{loadErrors.reports}</strong>)।</span>
              <button type="button" onClick={() => void loadAll()} className="px-3 py-1 rounded-lg bg-[var(--gg-danger)] text-white font-semibold shrink-0">পুনরায় চেষ্টা করুন</button>
            </div>
          )}
          {reports.map((r) => (
            <div key={r.id} className="py-3.5 flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-sm">
                  {r.targetType} · {r.reason} <span className="text-[var(--gg-muted)]">({r.status})</span>
                </p>
                <p className="text-xs text-[var(--gg-ink-soft)] mt-0.5">{r.details}</p>
                <p className="text-xs text-[var(--gg-muted)]">রিপোর্টার: {r.reporterName}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={aiReportBusyId === r.id}
                  onClick={async () => {
                    setAiReportBusyId(r.id);
                    try {
                      const res = await callAiViaWorker(settings.paymentWorkerUrl, {
                        task: 'admin_report_triage',
                        reportTargetType: r.targetType,
                        reportReason: r.reason,
                        reportDetails: r.details,
                      });
                      if (!res.ok) {
                        notify(res.error || 'AI রিপোর্ট বিশ্লেষণ করা যায়নি।', 'error');
                        return;
                      }
                      setAiReportData({
                        reason: `${r.targetType} · ${r.reason}`,
                        result: {
                          verdict: res.verdict || 'needs_review',
                          verdictLabel: res.verdictLabel || 'ম্যানুয়াল রিভিউ প্রয়োজন',
                          summary: res.summary || '',
                          recommendedAction: res.recommendedAction || '',
                          draftReply: res.draftReply || '',
                        },
                      });
                    } finally {
                      setAiReportBusyId(null);
                    }
                  }}
                  className="px-3 py-1 rounded-lg border border-[var(--gg-line)] bg-[var(--gg-paper)] text-xs font-semibold disabled:opacity-50"
                >
                  {aiReportBusyId === r.id ? 'বিশ্লেষণ…' : 'AI বিশ্লেষণ'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await updateReportStatusAdmin(r.id, 'resolved', profile);
                    void loadAll();
                  }}
                  className="px-3 py-1 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold"
                >
                  Resolve
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await updateReportStatusAdmin(r.id, 'dismissed', profile);
                    void loadAll();
                  }}
                  className="px-3 py-1 rounded-lg bg-[var(--gg-surface-alt)] text-xs font-semibold"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
          {reports.length === 0 && (
            <p className="py-8 text-center text-sm text-[var(--gg-muted)]">কোনো রিপোর্ট নেই।</p>
          )}
        </section>
      )}

      {!loading && tab === 'support' && canSup && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-4">
          {loadErrors.supportMessages && (
            <div className="rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] px-4 py-3 text-xs text-[var(--gg-danger)] flex flex-wrap items-center justify-between gap-2">
              <span>সাপোর্ট মেসেজ লোড করতে সমস্যা হয়েছে (<strong>{loadErrors.supportMessages}</strong>)।</span>
              <button type="button" onClick={() => void loadAll()} className="px-3 py-1 rounded-lg bg-[var(--gg-danger)] text-white font-semibold shrink-0">পুনরায় চেষ্টা করুন</button>
            </div>
          )}
          {supportMsgs.map((m) => (
            <div key={m.id} className="p-4 rounded-xl border border-[var(--gg-line)] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-sm">{m.userName}</span>
                <span className="text-[var(--gg-muted)]">{m.userEmail}</span>
              </div>
              <p className="text-sm">{m.message}</p>
              <input
                type="text"
                value={replyDrafts[m.id] ?? m.reply ?? ''}
                onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))}
                placeholder="উত্তর লিখুন…"
                className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={aiSupportBusyId === m.id}
                  onClick={async () => {
                    setAiSupportBusyId(m.id);
                    try {
                      const res = await callAiViaWorker(settings.paymentWorkerUrl, {
                        task: 'admin_support_reply',
                        userName: m.userName,
                        text: m.message,
                      });
                      if (!res.ok) {
                        notify(res.error || 'AI ড্রাফট তৈরি করা যায়নি।', 'error');
                        return;
                      }
                      if (res.draftReply) {
                        setReplyDrafts((prev) => ({ ...prev, [m.id]: res.draftReply || '' }));
                        notify('AI রিপ্লাই ড্রাফট বক্সে বসানো হয়েছে—চাইলে এডিট করে পাঠান।', 'success');
                      }
                    } finally {
                      setAiSupportBusyId(null);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--gg-line)] bg-[var(--gg-paper)] text-xs font-semibold disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--gg-brand)]" aria-hidden="true" />
                  {aiSupportBusyId === m.id ? 'লিখছে…' : 'AI ড্রাফট'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const txt = (replyDrafts[m.id] ?? m.reply ?? '').trim();
                    if (!txt) return notify('রিপ্লাই লিখুন।', 'warning');
                    await replySupportMessageAdmin(m.id, txt);
                    notify('রিপ্লাই পাঠানো হয়েছে।', 'success');
                    void loadAll();
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-brand)] text-white text-xs font-semibold"
                >
                  রিপ্লাই পাঠান
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteSupportMessageAdmin(m.id);
                    void loadAll();
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--gg-danger-soft)] text-[var(--gg-danger)] text-xs font-semibold"
                >
                  মুছুন
                </button>
              </div>
            </div>
          ))}
          {supportMsgs.length === 0 && (
            <p className="py-8 text-center text-sm text-[var(--gg-muted)]">কোনো সাপোর্ট মেসেজ নেই।</p>
          )}
        </section>
      )}

      {!loading && tab === 'audit' && isFullAdmin && (
        <section className="rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-4">
          {loadErrors.auditLogs && (
            <div className="rounded-xl border border-[var(--gg-danger)]/40 bg-[var(--gg-danger-soft)] px-4 py-3 text-xs text-[var(--gg-danger)] flex flex-wrap items-center justify-between gap-2">
              <span>অডিট লগ লোড করতে সমস্যা হয়েছে (<strong>{loadErrors.auditLogs}</strong>)।</span>
              <button type="button" onClick={() => void loadAll()} className="px-3 py-1 rounded-lg bg-[var(--gg-danger)] text-white font-semibold shrink-0">পুনরায় চেষ্টা করুন</button>
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-literary text-xl font-bold">অ্যাডমিন অ্যাক্টিভিটি লগ</h2>
            <button
              type="button"
              onClick={exportAuditCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[var(--gg-line)] text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" /> CSV এক্সপোর্ট
            </button>
          </div>
          <AdminDailyBriefCard
            workerUrl={settings.paymentWorkerUrl}
            focus="audit"
            metrics={dailyMetrics as unknown as Record<string, unknown>}
            onNotify={notify}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-[var(--gg-line)] text-[var(--gg-muted)]">
                <tr>
                  <th className="py-2 pr-4">Actor</th>
                  <th className="py-2 pr-4">Action</th>
                  <th className="py-2 pr-4">Target</th>
                  <th className="py-2">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gg-line)]">
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pr-4 font-medium">{l.actorName} ({l.actorRole})</td>
                    <td className="py-2 pr-4 font-mono-num">{l.action}</td>
                    <td className="py-2 pr-4">{l.targetType}:{l.targetId.slice(0, 8)}</td>
                    <td className="py-2">{l.details}</td>
                  </tr>
                ))}
                {auditLogs.length === 0 && (
                  <tr><td colSpan={4} className="py-6 text-center text-[var(--gg-muted)]">কোনো লগ নেই।</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!loading && tab === 'settings' && isFullAdmin && (
        <section className="max-w-2xl rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-6 space-y-5">
          <div>
            <h2 className="font-literary text-xl font-bold mb-1">অ্যাপ লোগো আপলোড</h2>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const url = await uploadImageAsset('app', file, settings.paymentWorkerUrl);
                  await saveAppSettings({ logoUrl: url }, profile.uid);
                  await refreshSettings();
                  notify('লোগো আপডেট হয়েছে।', 'success');
                } catch (err) {
                  notify(friendlyFirebaseError(err), 'error');
                }
              }}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3 py-2 text-sm mt-2"
            />
          </div>

          <label className="block">
            <span className="text-sm font-semibold block mb-1">গল্প শেয়ার বেস URL</span>
            <input
              type="url"
              value={shareBase}
              onChange={(e) => setShareBase(e.target.value)}
              placeholder="https://your-domain.web.app"
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
            />
          </label>

          <div className="pt-4 border-t border-[var(--gg-line)] space-y-3">
            <div>
              <h2 className="font-literary text-xl font-bold">সোশ্যাল মিডিয়া লিংক (Footer)</h2>
              <p className="text-xs text-[var(--gg-muted)] mt-0.5">
                এখানে দেওয়া লিংকগুলো ফুটারে প্রিমিয়াম প্ল্যান বাটনের ওপরে আইকন হিসেবে দেখাবে। ফাঁকা রাখলে সেই আইকনটি লুকানো থাকবে।
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              {(
                [
                  { key: 'facebook', label: 'Facebook', placeholder: 'https://facebook.com/golpoghor' },
                  { key: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/golpoghor' },
                  { key: 'youtube', label: 'YouTube', placeholder: 'https://youtube.com/@golpoghor' },
                  { key: 'tiktok', label: 'TikTok', placeholder: 'https://tiktok.com/@golpoghor' },
                  { key: 'telegram', label: 'Telegram', placeholder: 'https://t.me/golpoghor' },
                  { key: 'whatsapp', label: 'WhatsApp', placeholder: 'https://wa.me/8801XXXXXXXXX' },
                  { key: 'x', label: 'X (Twitter)', placeholder: 'https://x.com/golpoghor' },
                  { key: 'website', label: 'Website', placeholder: 'https://golpoghor.com' },
                ] as { key: keyof SiteSocialLinks; label: string; placeholder: string }[]
              ).map((item) => (
                <label key={item.key} className="block">
                  <span className="text-xs font-semibold text-[var(--gg-ink-soft)] block mb-1">{item.label}</span>
                  <input
                    type="url"
                    value={socialLinks[item.key] || ''}
                    onChange={(e) =>
                      setSocialLinks((prev) => ({ ...prev, [item.key]: e.target.value }))
                    }
                    placeholder={item.placeholder}
                    className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--gg-line)] space-y-2">
            <div>
              <h2 className="font-literary text-xl font-bold">যোগাযোগের ইমেইল (Contact ও Privacy পেইজের জন্য)</h2>
              <p className="text-xs text-[var(--gg-muted)] mt-0.5">
                ঐচ্ছিক। এখানে ইমেইল দিলে সেটি যোগাযোগ ও গোপনীয়তা নীতি পেইজে প্রদর্শিত হবে। AdSense রিভিউয়ের জন্য একটি সক্রিয় ইমেইল থাকা ভালো।
              </p>
            </div>
            <input
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="contact@example.com"
              className="w-full max-w-md rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="pt-4 border-t border-[var(--gg-line)] space-y-3">
            <div>
              <h2 className="font-literary text-xl font-bold">সাবস্ক্রিপশন মূল্য ও SecurePay BD পেমেন্ট লিংক</h2>
              <p className="text-xs text-[var(--gg-muted)] mt-0.5">
                মাসিক/বার্ষিক প্রিমিয়াম মূল্য নির্ধারণ করুন এবং SecurePay BD ড্যাশবোর্ড থেকে তৈরি করা পেমেন্ট লিংকগুলো বসান। এখানে কোনো API Key রাখবেন না।
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">মাসিক প্রিমিয়াম মূল্য (৳)</span>
                <input
                  type="number"
                  min="1"
                  value={monthlyPriceInput}
                  onChange={(e) => setMonthlyPriceInput(e.target.value)}
                  placeholder="149"
                  className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">বার্ষিক প্রিমিয়াম মূল্য (৳)</span>
                <input
                  type="number"
                  min="1"
                  value={yearlyPriceInput}
                  onChange={(e) => setYearlyPriceInput(e.target.value)}
                  placeholder="1490"
                  className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">মাসিক প্রিমিয়াম পেমেন্ট লিংক</span>
                <input
                  type="url"
                  value={payMonthlyUrl}
                  onChange={(e) => setPayMonthlyUrl(e.target.value)}
                  placeholder="https://securepaybd.xyz/product/HU9SDZELZAGYQKCY"
                  className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">বার্ষিক প্রিমিয়াম পেমেন্ট লিংক</span>
                <input
                  type="url"
                  value={payYearlyUrl}
                  onChange={(e) => setPayYearlyUrl(e.target.value)}
                  placeholder="https://securepaybd.xyz/product/..."
                  className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
                />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">ডোনেশন / সাপোর্ট পেমেন্ট লিংক (বিকল্প)</span>
                <input
                  type="url"
                  value={payDonationUrl}
                  onChange={(e) => setPayDonationUrl(e.target.value)}
                  placeholder="https://securepaybd.xyz/product/..."
                  className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
                />
              </label>
              <div className="sm:col-span-2 space-y-1.5 pt-2 border-t border-[var(--gg-line)]/60">
                <span className="text-xs font-semibold text-[var(--gg-ink-soft)] block">
                  Cloudflare Worker URL (SecurePay BD অটো-অ্যাপ্রুভ ও ডাইনামিক প্রাইস)
                </span>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={payWorkerUrl}
                    onChange={(e) => {
                      setPayWorkerUrl(e.target.value);
                      setWorkerHealth(null);
                    }}
                    placeholder="https://golpoghor-pay.yourname.workers.dev"
                    className="flex-1 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm"
                  />
                  <button
                    type="button"
                    disabled={!payWorkerUrl.trim() || busyKey === 'check_worker'}
                    onClick={async () => {
                      const norm = normalizeHttpUrl(payWorkerUrl.trim());
                      if (!isSafeHttpUrl(norm)) {
                        return notify('সঠিক http:// বা https:// Worker URL দিন।', 'warning');
                      }
                      setBusyKey('check_worker');
                      try {
                        const res = await checkGatewayWorkerHealth(norm);
                        setWorkerHealth(res);
                        if (!res.ok) {
                          notify('Worker-এ সংযোগ পাওয়া যায়নি। URL ও Deploy স্ট্যাটাস যাচাই করুন।', 'warning');
                        } else if (res.autoApproveReady) {
                          notify('Worker চালু আছে এবং পূর্ণ অটো-অ্যাপ্রুভ প্রস্তুত!', 'success');
                        } else if (res.configured) {
                          notify('Worker ও SECUREPAY_API_KEY চালু আছে (পূর্ণ অটো-অ্যাপ্রুভের জন্য FIREBASE_SERVICE_ACCOUNT যুক্ত করুন)।', 'info');
                        } else {
                          notify('Worker চালু আছে, তবে SECUREPAY_API_KEY সেট করা হয়নি।', 'warning');
                        }
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    className="px-4 py-2 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-surface-alt)] text-xs font-semibold shrink-0 disabled:opacity-50"
                  >
                    {busyKey === 'check_worker' ? 'চেক হচ্ছে…' : 'কানেকশন চেক'}
                  </button>
                </div>
                {workerHealth && (
                  <p className={`text-xs ${workerHealth.ok ? 'text-[var(--gg-brand)]' : 'text-[var(--gg-danger)]'}`}>
                    {!workerHealth.ok
                      ? 'সংযোগ ব্যর্থ — Worker অফলাইন বা URL ভুল।'
                      : workerHealth.autoApproveReady
                        ? 'সক্রিয় — অটো-অ্যাপ্রুভ ও ডাইনামিক প্রাইস চালু।'
                        : workerHealth.configured
                          ? 'আংশিক সক্রিয় — ডাইনামিক পেমেন্ট চালু; অটো-অ্যাপ্রুভের জন্য FIREBASE_SERVICE_ACCOUNT যোগ করুন।'
                          : 'Worker চালু, কিন্তু SECUREPAY_API_KEY Secret সেট করা হয়নি।'}
                  </p>
                )}
              </div>
              <label className="block space-y-1 sm:col-span-2 pt-2 border-t border-[var(--gg-line)]/60">
                <span className="text-xs font-semibold text-[var(--gg-ink-soft)]">লেখকের ন্যূনতম উইথড্র পরিমাণ (৳ · সর্বনিম্ন ১০০)</span>
                <input
                  type="number"
                  min="100"
                  value={minWithdrawInput}
                  onChange={(e) => setMinWithdrawInput(e.target.value)}
                  placeholder="500"
                  className="w-full sm:w-64 rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2 text-sm tabular-nums"
                />
              </label>
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--gg-line)] space-y-2">
            <div>
              <h2 className="font-literary text-xl font-bold">রাইটার ভেরিফিকেশন শর্তাবলি (Criteria Note)</h2>
              <p className="text-xs text-[var(--gg-muted)] mt-0.5">
                কী কী শর্ত পূরণ করলে বা কখন লেখকরা ভেরিফিকেশন ব্যাজের জন্য আবেদন করতে পারবেন তা লিখুন। এটি রাইটার ড্যাশবোর্ডে সবাই দেখতে পাবে।
              </p>
            </div>
            <textarea
              rows={5}
              value={verCriteria}
              onChange={(e) => setVerCriteria(e.target.value)}
              placeholder={'যেমন:\n• ন্যূনতম ৫টি মৌলিক গল্প বা পর্ব প্রকাশিত থাকতে হবে।\n• প্রোফাইলে আসল নাম ও পরিচিতি থাকতে হবে।\n• কোনো কপিরাইট লঙ্ঘন বা কমিউনিটি রিপোর্ট থাকা যাবে না।'}
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm leading-relaxed"
            />
          </div>

          <div className="pt-4 border-t border-[var(--gg-line)] space-y-2">
            <div>
              <h2 className="font-literary text-xl font-bold">ব্যাকগ্রাউন্ড পুশ নোটিফিকেশন (FCM Web Push)</h2>
              <p className="text-xs text-[var(--gg-muted)] mt-0.5">
                Firebase Console → Project Settings → Cloud Messaging → Web Push certificates থেকে পাওয়া শুধু Public VAPID Key এখানে বসান। কোনো private key বা service account JSON এখানে দেবেন না।
              </p>
            </div>
            <input
              type="text"
              value={fcmVapidKey}
              onChange={(e) => setFcmVapidKey(e.target.value)}
              placeholder="B... (Firebase Web Push Public VAPID Key)"
              className="w-full rounded-xl border border-[var(--gg-line)] bg-[var(--gg-paper)] px-3.5 py-2.5 text-sm font-mono-num"
            />
          </div>

          <label className="flex items-center gap-2.5 text-sm font-semibold cursor-pointer">
            <input type="checkbox" checked={maintMode} onChange={(e) => setMaintMode(e.target.checked)} className="w-4 h-4 accent-[var(--gg-brand)]" />
            মেইনটেন্যান্স মোড সক্রিয় রাখুন
          </label>

          <button
            type="button"
            disabled={busyKey === 'save_settings'}
            onClick={async () => {
              const cleanedSocials: SiteSocialLinks = {};
              const socialKeys: (keyof SiteSocialLinks)[] = [
                'facebook',
                'instagram',
                'youtube',
                'tiktok',
                'telegram',
                'whatsapp',
                'x',
                'website',
              ];
              for (const k of socialKeys) {
                const raw = (socialLinks[k] || '').trim();
                if (!raw) continue;
                const norm = normalizeHttpUrl(raw);
                if (!isSafeHttpUrl(norm)) {
                  return notify(`${k} লিংকটি সঠিক http:// বা https:// URL হতে হবে।`, 'warning');
                }
                cleanedSocials[k] = norm;
              }
              const normShareBase = shareBase.trim() ? normalizeHttpUrl(shareBase) : '';
              if (normShareBase && !isSafeHttpUrl(normShareBase)) {
                return notify('শেয়ার বেস URL সঠিক http:// বা https:// হতে হবে।', 'warning');
              }
              const cleanedContactEmail = contactEmail.trim();
              if (cleanedContactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedContactEmail)) {
                return notify('সঠিক যোগাযোগের ইমেইল ঠিকানা দিন।', 'warning');
              }
              const normPayMonthly = payMonthlyUrl.trim() ? normalizeHttpUrl(payMonthlyUrl) : '';
              const normPayYearly = payYearlyUrl.trim() ? normalizeHttpUrl(payYearlyUrl) : '';
              const normPayDonation = payDonationUrl.trim() ? normalizeHttpUrl(payDonationUrl) : '';
              const normPayWorker = payWorkerUrl.trim() ? normalizeHttpUrl(payWorkerUrl).replace(/\/+$/, '') : '';
              if (
                (normPayMonthly && !isSafeHttpUrl(normPayMonthly)) ||
                (normPayYearly && !isSafeHttpUrl(normPayYearly)) ||
                (normPayDonation && !isSafeHttpUrl(normPayDonation)) ||
                (normPayWorker && !isSafeHttpUrl(normPayWorker))
              ) {
                return notify('পেমেন্ট লিংকগুলো সঠিক http:// বা https:// URL হতে হবে।', 'warning');
              }

              const parsedMonthly = Number(monthlyPriceInput);
              const parsedYearly = Number(yearlyPriceInput);
              const parsedMinWithdraw = Number(minWithdrawInput);
              if (!Number.isFinite(parsedMonthly) || parsedMonthly < 1 || !Number.isFinite(parsedYearly) || parsedYearly < 1) {
                return notify('মাসিক ও বার্ষিক প্রিমিয়াম মূল্য সঠিক সংখ্যা (৳১ বা বেশি) দিন।', 'warning');
              }
              if (!Number.isFinite(parsedMinWithdraw) || parsedMinWithdraw < 100) {
                return notify('ন্যূনতম উইথড্র পরিমাণ অবশ্যই ১০০ টাকা বা বেশি হতে হবে।', 'warning');
              }

              setBusyKey('save_settings');
              try {
                await saveAppSettings(
                  {
                    shareBaseUrl: normShareBase,
                    maintenanceMode: maintMode,
                    socialLinks: cleanedSocials,
                    contactEmail: cleanedContactEmail,
                    premiumMonthlyPrice: Math.round(parsedMonthly),
                    premiumYearlyPrice: Math.round(parsedYearly),
                    minWithdrawalAmount: Math.round(parsedMinWithdraw),
                    paymentMonthlyUrl: normPayMonthly,
                    paymentYearlyUrl: normPayYearly,
                    paymentDonationUrl: normPayDonation,
                    paymentWorkerUrl: normPayWorker,
                    fcmVapidKey: fcmVapidKey.trim(),
                    verificationCriteria: verCriteria.trim(),
                  },
                  profile.uid
                );
                await refreshSettings();
                notify('অ্যাপ সেটিংস, সাবস্ক্রিপশন মূল্য, পেমেন্ট লিংক, যোগাযোগের ইমেইল ও সোশ্যাল মিডিয়া লিংক সংরক্ষিত হয়েছে।', 'success');
              } catch (err) {
                notify(friendlyFirebaseError(err), 'error');
              } finally {
                setBusyKey(null);
              }
            }}
            className="px-5 py-2.5 rounded-xl bg-[var(--gg-brand)] text-white text-sm font-semibold disabled:opacity-60"
          >
            {busyKey === 'save_settings' ? 'সেভ হচ্ছে…' : 'সেটিংস সেভ করুন'}
          </button>
        </section>
      )}

      {aiModResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="AI মডারেশন বিশ্লেষণ"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-5 space-y-3 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--gg-muted)]">AI মডারেশন সহায়তা</p>
                <h3 className="font-literary text-lg font-bold truncate">{aiModResult.storyTitle}</h3>
              </div>
              <button
                type="button"
                onClick={() => setAiModResult(null)}
                className="text-xs text-[var(--gg-muted)] hover:text-[var(--gg-ink)] shrink-0"
              >
                বন্ধ
              </button>
            </div>
            <p
              className={`text-xs font-bold ${
                aiModResult.riskLevel === 'high'
                  ? 'text-[var(--gg-danger)]'
                  : aiModResult.riskLevel === 'safe'
                    ? 'text-[var(--gg-brand)]'
                    : 'text-[var(--gg-gold)]'
              }`}
            >
              ফলাফল: {aiModResult.verdictLabel}
            </p>
            {aiModResult.summary && (
              <p className="text-sm text-[var(--gg-ink-soft)] leading-relaxed">{aiModResult.summary}</p>
            )}
            {aiModResult.flags.length > 0 && (
              <ul className="space-y-1 text-xs text-[var(--gg-ink-soft)] list-disc pl-5">
                {aiModResult.flags.map((flag, i) => (
                  <li key={i}>{flag}</li>
                ))}
              </ul>
            )}
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setAiModResult(null)}
                className="px-4 py-2 rounded-xl bg-[var(--gg-brand)] text-white text-xs font-semibold"
              >
                বুঝেছি
              </button>
            </div>
          </div>
        </div>
      )}

      {aiFeaturedPicks && (
        <AdminFeaturedAiModal
          picks={aiFeaturedPicks}
          onClose={() => setAiFeaturedPicks(null)}
          onNotify={notify}
          onFeatureStory={async (storyId, tags) => {
            await updateStoryFlagsAdmin(storyId, { featured: true, ...(tags.length ? { tags } : {}) }, profile);
            notify('গল্পটি Featured করা হয়েছে এবং ট্যাগ সংরক্ষিত হয়েছে।', 'success');
            void loadAll();
          }}
        />
      )}

      {aiSeoData && (
        <AdminStorySeoModal
          storyId={aiSeoData.storyId}
          storyTitle={aiSeoData.storyTitle}
          seoTitle={aiSeoData.seoTitle}
          metaDescription={aiSeoData.metaDescription}
          tags={aiSeoData.tags}
          onClose={() => setAiSeoData(null)}
          onNotify={notify}
          onApplyTags={async (storyId, tags, summary) => {
            await updateStoryFlagsAdmin(
              storyId,
              { ...(tags.length ? { tags } : {}), ...(summary ? { summary } : {}) },
              profile
            );
            notify('SEO ট্যাগ ও সারাংশ সংরক্ষিত হয়েছে।', 'success');
            void loadAll();
          }}
        />
      )}

      {aiQualityData && (
        <AdminQualityModal data={aiQualityData} onClose={() => setAiQualityData(null)} />
      )}

      {aiReportData && (
        <AdminReportTriageModal
          reason={aiReportData.reason}
          result={aiReportData.result}
          onClose={() => setAiReportData(null)}
          onNotify={notify}
        />
      )}

      {rejectTarget && (
        <AdminRejectFeedbackModal
          workerUrl={settings.paymentWorkerUrl}
          story={{
            id: rejectTarget.id,
            title: rejectTarget.title,
            body: rejectTarget.body,
            category: rejectTarget.category,
            lang: rejectTarget.lang,
            authorId: rejectTarget.authorId,
          }}
          localQualityHint={(() => {
            const q = computeLocalQualitySignals(rejectTarget);
            return { wordCount: q.wordCount, duplicateLineRatio: q.duplicateLineRatio };
          })()}
          onClose={() => setRejectTarget(null)}
          onNotify={notify}
          onConfirmReject={async (note) => {
            const target = rejectTarget;
            await moderateStoryAdmin(target.id, 'rejected', note, profile);
            if (target.authorId) {
              void sendPushViaWorker(settings.paymentWorkerUrl, {
                mode: 'user',
                targetUserId: target.authorId,
                type: 'moderation',
                title: 'আপনার লেখাটি রিজেক্ট করা হয়েছে',
                body: `"${target.title}" প্রকাশিত হয়নি।${note ? ` কারণ: ${note}` : ''}`,
                url: '/?view=studio',
                tag: `story-rej-${target.id}`,
              });
            }
            notify('গল্পটি রিজেক্ট করা হয়েছে ও নোট পাঠানো হয়েছে।', 'info');
            void loadAll();
          }}
        />
      )}
    </div>
  );
};
