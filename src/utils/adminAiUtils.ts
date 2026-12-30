import type {
  AuditLog,
  ContentReport,
  PaymentTransaction,
  Story,
  SupportMessage,
  UserProfile,
  WithdrawalRequest,
} from '../types';

export interface LocalQualitySignals {
  wordCount: number;
  charCount: number;
  paragraphCount: number;
  duplicateLineRatio: number; // 0..1
  repeatedWordRatio: number; // 0..1
  estimatedScore: number; // 1..10
  warnings: string[];
}

export interface RiskAlertItem {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: 'payment' | 'user';
  title: string;
  detail: string;
  targetId: string;
}

export interface DailyMetricsPayload {
  totalUsers: number;
  writers: number;
  verifiedWriters: number;
  bannedUsers: number;
  totalStories: number;
  publishedStories: number;
  pendingStories: number;
  rejectedStories: number;
  hiddenStories: number;
  totalReads: number;
  pendingReports: number;
  totalReports: number;
  unreadSupport: number;
  totalSupport: number;
  verifiedRevenue: number;
  pendingTransactions: number;
  failedTransactions: number;
  pendingWithdrawals: number;
  recentAuditActions: string[];
}

export interface FeaturedCandidateItem {
  id: string;
  title: string;
  author: string;
  category: string;
  lang: string;
  summary: string;
  reads: number;
  likes: number;
  featured: boolean;
  isPremium: boolean;
}

function normalizeToken(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeLocalQualitySignals(story: Pick<Story, 'title' | 'body' | 'summary'>): LocalQualitySignals {
  const body = String(story.body || '').trim();
  const charCount = body.length;
  const paragraphs = body
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const paragraphCount = paragraphs.length;

  const words = normalizeToken(body).split(' ').filter(Boolean);
  const wordCount = words.length;

  const lines = body
    .split(/\n+/)
    .map((l) => normalizeToken(l))
    .filter((l) => l.length >= 12);
  let duplicateLineCount = 0;
  const seenLines = new Set<string>();
  for (const line of lines) {
    if (seenLines.has(line)) duplicateLineCount += 1;
    else seenLines.add(line);
  }
  const duplicateLineRatio = lines.length > 0 ? duplicateLineCount / lines.length : 0;

  let maxWordFreq = 0;
  if (words.length >= 12) {
    const freq = new Map<string, number>();
    for (const w of words) {
      if (w.length < 3) continue;
      freq.set(w, (freq.get(w) || 0) + 1);
    }
    for (const count of freq.values()) {
      if (count > maxWordFreq) maxWordFreq = count;
    }
  }
  const repeatedWordRatio = wordCount > 0 ? maxWordFreq / wordCount : 0;

  const warnings: string[] = [];
  let score = 8;

  if (charCount < 120 || wordCount < 25) {
    score -= 4;
    warnings.push('লেখাটি খুবই ছোট বা অসম্পূর্ণ মনে হচ্ছে।');
  } else if (charCount < 350 || wordCount < 60) {
    score -= 2;
    warnings.push('গল্পের দৈর্ঘ্য বেশ কম—আরও বিস্তারিত হলে ভালো হয়।');
  } else if (wordCount >= 220 && paragraphCount >= 3) {
    score += 1;
  }

  if (duplicateLineRatio >= 0.35) {
    score -= 4;
    warnings.push('একাধিক লাইন বারবার কপি-পেস্ট করা হয়েছে।');
  } else if (duplicateLineRatio >= 0.15) {
    score -= 2;
    warnings.push('কিছু লাইন পুনরাবৃত্তি (duplicate) পাওয়া গেছে।');
  }

  if (repeatedWordRatio >= 0.25) {
    score -= 3;
    warnings.push('একই শব্দ অস্বাভাবিকভাবে বারবার ব্যবহৃত হয়েছে (স্প্যাম ঝুঁকি)।');
  }

  if (paragraphCount <= 1 && charCount >= 500) {
    score -= 1;
    warnings.push('কোনো অনুচ্ছেদ ভাগ (paragraph break) নেই—পড়তে অসুবিধা হতে পারে।');
  }

  if (!String(story.title || '').trim() || String(story.title || '').trim().length < 3) {
    score -= 1;
    warnings.push('শিরোনাম খুব ছোট বা অস্পষ্ট।');
  }

  if (String(story.summary || '').trim().length >= 30) {
    score += 1;
  }

  const estimatedScore = Math.max(1, Math.min(10, Math.round(score)));
  return {
    wordCount,
    charCount,
    paragraphCount,
    duplicateLineRatio: Number(duplicateLineRatio.toFixed(2)),
    repeatedWordRatio: Number(repeatedWordRatio.toFixed(2)),
    estimatedScore,
    warnings,
  };
}

export function detectPaymentAndUserRisks(input: {
  transactions: PaymentTransaction[];
  users: UserProfile[];
  stories: Story[];
  reports: ContentReport[];
}): RiskAlertItem[] {
  const alerts: RiskAlertItem[] = [];
  const { transactions, users, stories, reports } = input;

  // 1. Duplicate TrxID across different transactions
  const trxMap = new Map<string, PaymentTransaction[]>();
  for (const tx of transactions) {
    const trx = String(tx.referenceId || '').trim().toUpperCase();
    if (trx.length < 4) continue;
    const list = trxMap.get(trx) || [];
    list.push(tx);
    trxMap.set(trx, list);
  }
  for (const [trx, list] of trxMap.entries()) {
    if (list.length >= 2) {
      alerts.push({
        id: `dup_trx_${trx}`,
        severity: 'high',
        category: 'payment',
        title: `ডুপ্লিকেট TrxID পাওয়া গেছে (${trx})`,
        detail: `${list.length}টি আলাদা ট্রানজেকশনে একই TrxID ব্যবহৃত হয়েছে—ম্যানুয়ালভাবে যাচাই করুন।`,
        targetId: list[0].id,
      });
    }
  }

  // 2. Burst failed or pending transactions by same user
  const txByUser = new Map<string, { pending: number; failed: number; name: string }>();
  for (const tx of transactions) {
    if (!tx.userId) continue;
    const cur = txByUser.get(tx.userId) || { pending: 0, failed: 0, name: tx.userName || tx.userId.slice(0, 8) };
    if (tx.status === 'pending_gateway') cur.pending += 1;
    if (tx.status === 'failed') cur.failed += 1;
    txByUser.set(tx.userId, cur);
  }
  for (const [uid, stat] of txByUser.entries()) {
    if (stat.failed >= 2 || stat.pending >= 3) {
      alerts.push({
        id: `burst_tx_${uid}`,
        severity: stat.failed >= 3 || stat.pending >= 4 ? 'high' : 'medium',
        category: 'payment',
        title: `সন্দেহজনক পেমেন্ট প্রচেষ্টা: ${stat.name}`,
        detail: `${stat.pending}টি পেন্ডিং ও ${stat.failed}টি বাতিল ট্রানজেকশন রয়েছে।`,
        targetId: uid,
      });
    }
  }

  // 3. Suspicious amounts (zero/negative or unexpectedly tiny for paid plan)
  for (const tx of transactions) {
    if (tx.status === 'pending_gateway' && Number(tx.amount) <= 0) {
      alerts.push({
        id: `amt_tx_${tx.id}`,
        severity: 'high',
        category: 'payment',
        title: `অস্বাভাবিক পেমেন্ট পরিমাণ (${tx.userName || tx.id.slice(0, 8)})`,
        detail: `পেন্ডিং ট্রানজেকশনে পরিমাণ ৳${Number(tx.amount) || 0}—অনুমোদনের আগে যাচাই করুন।`,
        targetId: tx.id,
      });
    }
  }

  // 4. Users with repeated rejected/hidden stories
  const storyFlagsByUser = new Map<string, { rejected: number; hidden: number; name: string }>();
  for (const s of stories) {
    if (!s.authorId) continue;
    const cur = storyFlagsByUser.get(s.authorId) || {
      rejected: 0,
      hidden: 0,
      name: s.author || s.authorId.slice(0, 8),
    };
    if (s.status === 'rejected') cur.rejected += 1;
    if (s.hiddenByAdmin) cur.hidden += 1;
    storyFlagsByUser.set(s.authorId, cur);
  }
  for (const [uid, stat] of storyFlagsByUser.entries()) {
    if (stat.rejected >= 2 || stat.hidden >= 2) {
      alerts.push({
        id: `user_flags_${uid}`,
        severity: stat.rejected + stat.hidden >= 4 ? 'high' : 'medium',
        category: 'user',
        title: `একাধিক সমস্যাযুক্ত লেখা: ${stat.name}`,
        detail: `${stat.rejected}টি রিজেক্টেড ও ${stat.hidden}টি হাইড করা লেখা পাওয়া গেছে।`,
        targetId: uid,
      });
    }
  }

  // 5. Pending reports clustered on same target or reporter spam
  const reportsByTarget = new Map<string, number>();
  const reportsByReporter = new Map<string, number>();
  for (const r of reports) {
    if (r.status === 'pending') {
      reportsByTarget.set(r.targetId, (reportsByTarget.get(r.targetId) || 0) + 1);
    }
    if (r.reporterId) {
      reportsByReporter.set(r.reporterId, (reportsByReporter.get(r.reporterId) || 0) + 1);
    }
  }
  for (const [targetId, count] of reportsByTarget.entries()) {
    if (count >= 2) {
      alerts.push({
        id: `rep_cluster_${targetId}`,
        severity: count >= 3 ? 'high' : 'medium',
        category: 'user',
        title: `একই কনটেন্টে একাধিক রিপোর্ট (${count}টি)`,
        detail: `টার্গেট ID ${targetId.slice(0, 12)}… এ একাধিক পেন্ডিং রিপোর্ট জমা হয়েছে।`,
        targetId,
      });
    }
  }
  for (const [uid, count] of reportsByReporter.entries()) {
    if (count >= 5) {
      const found = users.find((u) => u.uid === uid);
      alerts.push({
        id: `rep_spam_${uid}`,
        severity: 'low',
        category: 'user',
        title: `অতিরিক্ত রিপোর্টকারী: ${found?.name || uid.slice(0, 8)}`,
        detail: `এই অ্যাকাউন্ট থেকে মোট ${count}টি রিপোর্ট জমা দেওয়া হয়েছে—রিপোর্টগুলোর সত্যতা যাচাই করুন।`,
        targetId: uid,
      });
    }
  }

  const order = { high: 0, medium: 1, low: 2 };
  return alerts.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 20);
}

export function buildAdminDailyMetrics(input: {
  users: UserProfile[];
  stories: Story[];
  reports: ContentReport[];
  supportMessages: SupportMessage[];
  transactions: PaymentTransaction[];
  withdrawals: WithdrawalRequest[];
  auditLogs: AuditLog[];
}): DailyMetricsPayload {
  const { users, stories, reports, supportMessages, transactions, withdrawals, auditLogs } = input;
  return {
    totalUsers: users.length,
    writers: users.filter((u) => ['author', 'writer'].includes(u.role)).length,
    verifiedWriters: users.filter((u) => Boolean(u.verified)).length,
    bannedUsers: users.filter((u) => Boolean(u.banned)).length,
    totalStories: stories.length,
    publishedStories: stories.filter((s) => s.status === 'published').length,
    pendingStories: stories.filter((s) => s.status === 'pending').length,
    rejectedStories: stories.filter((s) => s.status === 'rejected').length,
    hiddenStories: stories.filter((s) => Boolean(s.hiddenByAdmin)).length,
    totalReads: stories.reduce((sum, s) => sum + (Number(s.reads) || 0), 0),
    pendingReports: reports.filter((r) => r.status === 'pending').length,
    totalReports: reports.length,
    unreadSupport: supportMessages.filter((m) => m.status === 'unread').length,
    totalSupport: supportMessages.length,
    verifiedRevenue: transactions
      .filter((t) => t.status === 'verified')
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0),
    pendingTransactions: transactions.filter((t) => t.status === 'pending_gateway').length,
    failedTransactions: transactions.filter((t) => t.status === 'failed').length,
    pendingWithdrawals: withdrawals.filter((w) => w.status === 'pending').length,
    recentAuditActions: auditLogs
      .slice(0, 12)
      .map((l) => `${l.action} (${l.targetType}): ${String(l.details || '').slice(0, 80)}`),
  };
}

export function buildFeaturedCandidateCatalog(stories: Story[], maxItems = 25): FeaturedCandidateItem[] {
  return [...stories]
    .filter((s) => s.status === 'published' && !s.hiddenByAdmin)
    .sort((a, b) => (Number(b.reads) || 0) + (Number(b.likes) || 0) * 3 - ((Number(a.reads) || 0) + (Number(a.likes) || 0) * 3))
    .slice(0, maxItems)
    .map((s) => ({
      id: s.id,
      title: String(s.title || '').slice(0, 120),
      author: String(s.author || '').slice(0, 80),
      category: String(s.category || '').slice(0, 40),
      lang: String(s.lang || 'বাংলা').slice(0, 24),
      summary: String(s.summary || s.previewText || s.body || '').slice(0, 220),
      reads: Number(s.reads) || 0,
      likes: Number(s.likes) || 0,
      featured: Boolean(s.featured),
      isPremium: Boolean(s.isPremium),
    }));
}
