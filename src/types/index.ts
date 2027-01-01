export type UserRole = 'reader' | 'author' | 'writer' | 'support' | 'moderator' | 'admin' | 'super_admin';

export type StoryStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'published' | 'scheduled';

export type ThemeMode = 'light' | 'sepia' | 'dark';

export type ReaderWidth = 'narrow' | 'medium' | 'wide';

export type ReaderFontFamily = 'serif' | 'sans' | 'mono';

export type AppView =
  | 'home'
  | 'discover'
  | 'library'
  | 'community'
  | 'studio'
  | 'notifications'
  | 'membership'
  | 'admin'
  | 'reader'
  | 'series'
  | 'author'
  | 'about'
  | 'contact'
  | 'privacy'
  | 'terms';

export interface SocialLinks {
  website?: string;
  facebook?: string;
  instagram?: string;
  youtube?: string;
}

export interface SiteSocialLinks {
  facebook?: string;
  instagram?: string;
  youtube?: string;
  tiktok?: string;
  telegram?: string;
  whatsapp?: string;
  x?: string;
  website?: string;
}

export interface NotificationPrefs {
  newEpisodes: boolean;
  newStories: boolean;
  commentsAndReplies: boolean;
  follows: boolean;
  messages: boolean;
  payments: boolean;
  announcements: boolean;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  verified: boolean;
  banned: boolean;
  suspendedUntil?: string | null;
  bio?: string;
  avatarUrl?: string;
  coverUrl?: string;
  socialLinks?: SocialLinks;
  membershipTier?: 'free' | 'premium';
  membershipExpiry?: string | null;
  freeTrialUsed?: boolean;
  freeTrialStartedAt?: string | null;
  verificationStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  verificationNote?: string;
  notificationPrefs?: NotificationPrefs;
  preferredLang?: 'bn' | 'en' | 'hi' | 'ar' | 'es' | 'zh';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  bio?: string;
  avatarUrl?: string;
  coverUrl?: string;
  website?: string;
  facebook?: string;
  instagram?: string;
  youtube?: string;
  verified?: boolean;
  membershipTier?: 'free' | 'premium';
  membershipExpiry?: string | null;
  updatedAt?: unknown;
}

export interface Story {
  id: string;
  title: string;
  body: string;
  summary?: string;
  category: string;
  lang: string;
  topic?: string | null;
  tags?: string[];
  coverUrl?: string | null;
  seriesTitle?: string | null;
  seriesKey?: string | null;
  episodeNumber?: number | null;
  episodeTitle?: string | null;
  isFinalEpisode?: boolean;
  author: string;
  authorId: string;
  authorVerified?: boolean;
  status: StoryStatus;
  likes: number;
  reads: number;
  commentCount?: number;
  ratingSum?: number;
  ratingCount?: number;
  averageRating?: number;
  hiddenByAdmin: boolean;
  featured?: boolean;
  editorsChoice?: boolean;
  isPremium?: boolean;
  price?: number;
  previewText?: string;
  scheduledAt?: string | null;
  scheduledAtTs?: unknown;
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  savedAt?: number;
}

export interface StoryComment {
  id: string;
  uid: string;
  name: string;
  text: string;
  parentId?: string | null;
  likes?: number;
  edited?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoryReview {
  id: string;
  uid: string;
  name: string;
  rating: number;
  text: string;
  createdAt?: unknown;
}

export interface ReadingProgress {
  storyId: string;
  seriesKey?: string | null;
  episodeNumber?: number | null;
  title: string;
  author: string;
  scrollPct: number;
  completed: boolean;
  lastReadAt: number;
}

export interface SupportMessage {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  message: string;
  reply: string;
  status: 'unread' | 'open' | 'replied' | 'closed';
  createdAt?: unknown;
  repliedAt?: unknown;
}

export interface CommunityPost {
  id: string;
  authorId: string;
  authorName: string;
  authorVerified?: boolean;
  type: 'discussion' | 'announcement' | 'update' | 'prompt';
  title?: string;
  body: string;
  storyId?: string | null;
  likes: number;
  replyCount: number;
  hidden?: boolean;
  createdAt?: unknown;
}

export interface CommunityReply {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt?: unknown;
}

export interface ReadingClub {
  id: string;
  name: string;
  description: string;
  challenge?: string;
  ownerId: string;
  ownerName: string;
  memberCount: number;
  announcement?: string;
  createdAt?: unknown;
}

export interface DirectThread {
  id: string;
  participants: string[];
  participantNames: Record<string, string>;
  lastMessage: string;
  lastSenderId: string;
  unreadBy?: Record<string, number>;
  updatedAt?: unknown;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt?: unknown;
}

export interface ContentReport {
  id: string;
  targetType: 'story' | 'comment' | 'post' | 'user';
  targetId: string;
  storyId?: string | null;
  reason: string;
  details: string;
  reporterId: string;
  reporterName: string;
  status: 'pending' | 'reviewed' | 'resolved' | 'dismissed';
  createdAt?: unknown;
}

export interface AppNotification {
  id: string;
  userId: string;
  type:
    | 'episode'
    | 'story'
    | 'verification'
    | 'moderation'
    | 'comment'
    | 'follow'
    | 'message'
    | 'payment'
    | 'subscription'
    | 'withdrawal'
    | 'announcement';
  title: string;
  body: string;
  linkView?: AppView;
  linkId?: string;
  senderId?: string;
  read: boolean;
  createdAt?: unknown;
}

export interface VerificationRequest {
  id: string;
  uid: string;
  name: string;
  email: string;
  statement: string;
  portfolioUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  createdAt?: unknown;
}

export interface PaymentTransaction {
  id: string;
  userId: string;
  userName?: string;
  type: 'subscription' | 'story_purchase' | 'donation' | 'promotion';
  provider: 'bkash' | 'nagad' | 'card' | 'bank';
  amount: number;
  currency: string;
  status: 'pending_gateway' | 'verified' | 'failed' | 'refunded';
  referenceId?: string;
  targetId?: string;
  writerId?: string;
  seriesKey?: string;
  originalAmount?: number;
  discountPercent?: number;
  discountId?: string;
  couponCode?: string;
  couponPercent?: number;
  couponId?: string;
  createdAt?: unknown;
}

export interface WithdrawalRequest {
  id: string;
  writerId: string;
  writerName: string;
  method: 'bkash' | 'nagad' | 'bank';
  accountMasked: string;
  amount: number;
  status: 'pending' | 'approved' | 'rejected' | 'paid';
  adminNote?: string;
  createdAt?: unknown;
}

export interface AdPlacement {
  id: string;
  title: string;
  placement:
    | 'home_banner'
    | 'story_top'
    | 'story_inline'
    | 'sidebar'
    | 'discover_banner'
    | 'community_banner'
    | 'series_banner'
    | 'daily_interstitial';
  targetUrl: string;
  imageUrl?: string;
  active: boolean;
  impressions: number;
  clicks: number;
  expiresAt?: string;
  createdAt?: unknown;
}

export interface DiscountOffer {
  id: string;
  scope: 'subscription' | 'series';
  title: string;
  badgeText?: string;
  discountPercent: number;
  planTarget?: 'all' | 'monthly' | 'yearly';
  seriesKey?: string | null;
  storyId?: string | null;
  seriesTitle?: string | null;
  ownerId: string;
  active: boolean;
  expiresAt?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CouponCode {
  id: string;
  code: string;
  scope: 'subscription' | 'series';
  discountPercent: number;
  planTarget?: 'all' | 'monthly' | 'yearly';
  seriesKey?: string | null;
  storyId?: string | null;
  seriesTitle?: string | null;
  ownerId: string;
  active: boolean;
  maxUses?: number | null;
  usedCount: number;
  expiresAt?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt?: unknown;
}

export interface AppSettings {
  logoUrl?: string;
  shareBaseUrl?: string;
  maintenanceMode?: boolean;
  topBannerActive?: boolean;
  topBannerText?: string;
  noticeActive?: boolean;
  noticeId?: string;
  noticeTitle?: string;
  noticeBody?: string;
  latestVersion?: string;
  updateNotes?: string;
  updateUrl?: string;
  featuredStoryIds?: string[];
  trendingSearchTerms?: string[];
  monetizationEnabled?: boolean;
  premiumMonthlyPrice?: number;
  premiumYearlyPrice?: number;
  socialLinks?: SiteSocialLinks;
  verificationCriteria?: string;
  contactEmail?: string;
  paymentMonthlyUrl?: string;
  paymentYearlyUrl?: string;
  paymentDonationUrl?: string;
  paymentWorkerUrl?: string;
  minWithdrawalAmount?: number;
  fcmVapidKey?: string;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  inputLabel?: string;
  inputPlaceholder?: string;
}
