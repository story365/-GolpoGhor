import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './config';
import { resolvePushWorkerBase, sendPushViaWorker } from './pushApi';
import {
  buildSeriesCouponId,
  buildSubscriptionCouponId,
  isValidCouponCode,
  normalizeCouponCode,
  sanitizePromoPercent,
} from '../utils/promoUtils';
import type {
  AdPlacement,
  AppNotification,
  AppSettings,
  AuditLog,
  CommunityPost,
  CommunityReply,
  ContentReport,
  CouponCode,
  DirectMessage,
  DirectThread,
  DiscountOffer,
  PaymentTransaction,
  PublicProfile,
  ReadingClub,
  Story,
  StoryComment,
  StoryReview,
  StoryStatus,
  SupportMessage,
  UserProfile,
  UserRole,
  VerificationRequest,
  WithdrawalRequest,
} from '../types';
import {
  buildDirectThreadId,
  filterEpisodesForSeries,
  getTimestampSeconds,
  getTransactionSortMs,
  isEarnedWriterTransaction,
  isSafeHttpUrl,
  isScheduledStoryDue,
  isStoryPubliclyVisible,
  isValidBannerAd,
  isVerifiedStoryPurchase,
  mergePublicStories,
  parseScheduledTimestampMs,
  sortNotificationsNewestFirst,
} from '../utils/storyUtils';
import { resolveUploadFolder } from '../utils/posterUtils';

// ---- SETTINGS ----
export async function fetchAppSettings(): Promise<AppSettings> {
  const snap = await getDoc(doc(db, 'settings', 'app'));
  return snap.exists() ? (snap.data() as AppSettings) : {};
}

export async function saveAppSettings(patch: Partial<AppSettings>, actorId: string): Promise<void> {
  await setDoc(
    doc(db, 'settings', 'app'),
    { ...patch, updatedAt: serverTimestamp(), updatedBy: actorId },
    { merge: true }
  );
}

// ---- PROFILES ----
export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? ({ uid, ...snap.data() } as UserProfile) : null;
}

export async function fetchPublicProfile(uid: string): Promise<PublicProfile | null> {
  const snap = await getDoc(doc(db, 'publicProfiles', uid));
  return snap.exists() ? ({ uid, ...snap.data() } as PublicProfile) : null;
}

export function subscribePublicProfiles(
  onData: (profiles: Record<string, PublicProfile>) => void,
  onError?: (err: unknown) => void,
  maxCount = 300
): () => void {
  const q = query(collection(db, 'publicProfiles'), limit(maxCount));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, PublicProfile> = {};
      snap.docs.forEach((d) => {
        map[d.id] = { uid: d.id, ...d.data() } as PublicProfile;
      });
      onData(map);
    },
    (err) => onError?.(err)
  );
}

export async function syncPublicProfileBadges(
  uid: string,
  fallbackName: string,
  patch: {
    membershipTier?: 'free' | 'premium';
    membershipExpiry?: string | null;
    verified?: boolean;
  }
): Promise<void> {
  const refDoc = doc(db, 'publicProfiles', uid);
  const existing = await getDoc(refDoc);
  const displayName = (
    (existing.exists() ? String(existing.data()?.displayName || '') : '') ||
    fallbackName ||
    'Reader'
  ).slice(0, 80);
  await setDoc(
    refDoc,
    {
      uid,
      displayName,
      ...patch,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function savePublicProfile(profile: PublicProfile): Promise<void> {
  const payload: Record<string, unknown> = {
    uid: profile.uid,
    displayName: profile.displayName.slice(0, 80),
    bio: (profile.bio || '').slice(0, 1000),
    website: profile.website || '',
    facebook: profile.facebook || '',
    instagram: profile.instagram || '',
    youtube: profile.youtube || '',
    updatedAt: serverTimestamp(),
  };
  if (profile.avatarUrl !== undefined) {
    payload.avatarUrl = profile.avatarUrl;
  }
  await setDoc(doc(db, 'publicProfiles', profile.uid), payload, { merge: true });
}

export async function updateUserAvatarEverywhere(
  uid: string,
  fallbackName: string,
  avatarUrl: string
): Promise<void> {
  const cleanUrl = avatarUrl.trim();
  if (cleanUrl && !isSafeHttpUrl(cleanUrl)) {
    throw new Error('অবৈধ প্রোফাইল ছবির লিংক।');
  }
  const pubRef = doc(db, 'publicProfiles', uid);
  const existingPub = await getDoc(pubRef);
  const displayName = (
    (existingPub.exists() ? String(existingPub.data()?.displayName || '') : '') ||
    fallbackName ||
    'Reader'
  ).slice(0, 80);

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'users', uid),
    { avatarUrl: cleanUrl, updatedAt: serverTimestamp() },
    { merge: true }
  );
  batch.set(
    pubRef,
    {
      uid,
      displayName,
      avatarUrl: cleanUrl,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await batch.commit();
}

export async function updateUserNameEverywhere(uid: string, newName: string): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), { name: newName, updatedAt: serverTimestamp() }, { merge: true });
  const storiesSnap = await getDocs(query(collection(db, 'stories'), where('authorId', '==', uid), limit(100)));
  storiesSnap.docs.forEach((d) => {
    batch.update(doc(db, 'stories', d.id), { author: newName });
  });
  await batch.commit();
}

// ---- STORIES ----
export async function fetchPublishedStories(maxCount = 300): Promise<Story[]> {
  const pubQuery = query(
    collection(db, 'stories'),
    where('status', '==', 'published'),
    limit(maxCount)
  );
  const dueScheduledQuery = query(
    collection(db, 'stories'),
    where('status', '==', 'scheduled'),
    where('hiddenByAdmin', '==', false),
    where('scheduledAtTs', '<=', Timestamp.fromMillis(Date.now() - 5000)),
    limit(50)
  );
  const [pubSnap, schedRes] = await Promise.all([
    getDocs(pubQuery),
    getDocs(dueScheduledQuery).catch(() => null),
  ]);
  const published = pubSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Story));
  const scheduled = schedRes
    ? schedRes.docs.map((d) => ({ id: d.id, ...d.data() } as Story))
    : [];
  return mergePublicStories(published, scheduled);
}

export function subscribePublishedStories(
  onData: (stories: Story[]) => void,
  onError: (err: unknown) => void,
  maxCount = 300
): () => void {
  let latestPublished: Story[] = [];
  let latestDueScheduled: Story[] = [];
  let unsubScheduled: (() => void) | null = null;
  let stopped = false;

  const emit = () => {
    if (stopped) return;
    onData(mergePublicStories(latestPublished, latestDueScheduled));
  };

  const pubQuery = query(
    collection(db, 'stories'),
    where('status', '==', 'published'),
    limit(maxCount)
  );
  const unsubPub = onSnapshot(
    pubQuery,
    (snap) => {
      latestPublished = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Story));
      emit();
    },
    (err) => onError(err)
  );

  const attachScheduledWatcher = () => {
    if (stopped) return;
    if (unsubScheduled) {
      unsubScheduled();
      unsubScheduled = null;
    }
    const dueQuery = query(
      collection(db, 'stories'),
      where('status', '==', 'scheduled'),
      where('hiddenByAdmin', '==', false),
      where('scheduledAtTs', '<=', Timestamp.fromMillis(Date.now() - 5000)),
      limit(50)
    );
    unsubScheduled = onSnapshot(
      dueQuery,
      (snap) => {
        latestDueScheduled = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Story));
        emit();
      },
      () => {
        // Non-fatal fallback: keep published stories working even before updated rules deploy
      }
    );
  };

  attachScheduledWatcher();
  // Re-bind the scheduled cutoff every 60s so newly due scheduled posts appear right on time
  const timer = window.setInterval(attachScheduledWatcher, 60_000);

  return () => {
    stopped = true;
    window.clearInterval(timer);
    unsubPub();
    if (unsubScheduled) unsubScheduled();
  };
}

export async function fetchMyStories(uid: string): Promise<Story[]> {
  const q = query(collection(db, 'stories'), where('authorId', '==', uid), limit(150));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Story));
}

export async function fetchStoryById(id: string): Promise<Story | null> {
  const snap = await getDoc(doc(db, 'stories', id));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as Story) : null;
}

export async function incrementStoryRead(id: string): Promise<void> {
  await updateDoc(doc(db, 'stories', id), { reads: increment(1) });
}

export async function likeStoryAtomic(storyId: string, uid: string): Promise<void> {
  const storyRef = doc(db, 'stories', storyId);
  const likeRef = doc(db, 'stories', storyId, 'likes', uid);
  await runTransaction(db, async (tx) => {
    const storySnap = await tx.get(storyRef);
    const likeSnap = await tx.get(likeRef);
    if (!storySnap.exists()) throw new Error('গল্পটি পাওয়া যায়নি।');
    if (likeSnap.exists()) throw new Error('আপনি ইতিমধ্যে Like দিয়েছেন।');
    const data = storySnap.data() as Story;
    if (!isStoryPubliclyVisible(data)) {
      throw new Error('এই গল্পে Like দেওয়া যাচ্ছে না।');
    }
    tx.set(likeRef, { uid, createdAt: serverTimestamp() });
    tx.update(storyRef, { likes: (Number(data.likes) || 0) + 1 });
  });
}

export async function saveStoryDoc(
  data: Omit<Story, 'id' | 'likes' | 'reads' | 'hiddenByAdmin' | 'createdAt' | 'updatedAt'>,
  existingId?: string | null
): Promise<string> {
  const pricing = {
    isPremium: !!data.isPremium,
    price: data.isPremium ? Math.max(0, Math.min(50000, Number(data.price) || 0)) : 0,
  };
  const cleanTags = Array.isArray(data.tags)
    ? data.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 15)
    : [];
  const cleanCoverUrl =
    typeof data.coverUrl === 'string' && data.coverUrl.trim() ? data.coverUrl.trim() : null;
  const cleanScheduledAt =
    typeof data.scheduledAt === 'string' && data.scheduledAt.trim() ? data.scheduledAt.trim() : null;
  const cleanIsFinalEpisode = !!(data.seriesKey && data.isFinalEpisode);

  if (existingId) {
    await updateDoc(doc(db, 'stories', existingId), {
      title: data.title,
      body: data.body,
      summary: data.summary || '',
      category: data.category,
      lang: data.lang,
      topic: data.topic || null,
      tags: cleanTags,
      coverUrl: cleanCoverUrl,
      seriesTitle: data.seriesTitle || null,
      seriesKey: data.seriesKey || null,
      episodeNumber: data.episodeNumber ?? null,
      episodeTitle: data.episodeTitle || null,
      isFinalEpisode: cleanIsFinalEpisode,
      author: data.author,
      status: data.status,
      scheduledAt: cleanScheduledAt,
      scheduledAtTs: null,
      ...pricing,
      updatedAt: serverTimestamp(),
    });
    return existingId;
  }
  const refDoc = await addDoc(collection(db, 'stories'), {
    title: data.title,
    body: data.body,
    summary: data.summary || '',
    category: data.category,
    lang: data.lang,
    topic: data.topic || null,
    tags: cleanTags,
    coverUrl: cleanCoverUrl,
    seriesTitle: data.seriesTitle || null,
    seriesKey: data.seriesKey || null,
    episodeNumber: data.episodeNumber ?? null,
    episodeTitle: data.episodeTitle || null,
    isFinalEpisode: cleanIsFinalEpisode,
    author: data.author,
    authorId: data.authorId,
    authorVerified: !!data.authorVerified,
    status: data.status,
    scheduledAt: cleanScheduledAt,
    scheduledAtTs: null,
    ...pricing,
    likes: 0,
    reads: 0,
    hiddenByAdmin: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return refDoc.id;
}

export async function updateSeriesPricing(
  authorId: string,
  seriesKey: string,
  isPremium: boolean,
  price: number
): Promise<number> {
  const safePrice = isPremium ? Math.max(0, Math.min(50000, Math.round(Number(price) || 0))) : 0;
  const qSnap = await getDocs(
    query(collection(db, 'stories'), where('authorId', '==', authorId), limit(200))
  );
  if (qSnap.empty) return 0;
  const authorStories = qSnap.docs.map(
    (d) => ({ id: d.id, ...(d.data() as Omit<Story, 'id'>) } as Story)
  );
  const matching = filterEpisodesForSeries(authorStories, seriesKey);
  if (!matching.length) return 0;
  const batch = writeBatch(db);
  matching.forEach((s) => {
    batch.update(doc(db, 'stories', s.id), {
      isPremium,
      price: safePrice,
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
  return matching.length;
}

// ---- BOOKMARKS & FOLLOWING ----
export async function fetchBookmarkIds(uid: string): Promise<string[]> {
  const snap = await getDocs(collection(db, 'users', uid, 'bookmarks'));
  return snap.docs.map((d) => d.id);
}

export async function toggleBookmarkDoc(uid: string, storyId: string, currentlySaved: boolean): Promise<void> {
  const refDoc = doc(db, 'users', uid, 'bookmarks', storyId);
  if (currentlySaved) {
    await deleteDoc(refDoc);
  } else {
    await setDoc(refDoc, { storyId, createdAt: serverTimestamp() });
  }
}

export async function fetchFollowingIds(uid: string): Promise<string[]> {
  const snap = await getDocs(collection(db, 'users', uid, 'following'));
  return snap.docs.map((d) => d.id);
}

export async function fetchFollowerCount(authorId: string): Promise<number> {
  try {
    const snap = await getDocs(collection(db, 'users', authorId, 'followers'));
    return snap.size;
  } catch {
    return 0;
  }
}

export async function toggleFollowWriter(uid: string, targetUid: string, isFollowing: boolean): Promise<void> {
  if (uid === targetUid) return;
  const followingRef = doc(db, 'users', uid, 'following', targetUid);
  const followerRef = doc(db, 'users', targetUid, 'followers', uid);
  if (isFollowing) {
    await Promise.all([deleteDoc(followingRef), deleteDoc(followerRef)]);
  } else {
    await Promise.all([
      setDoc(followingRef, { uid: targetUid, createdAt: serverTimestamp() }),
      setDoc(followerRef, { uid, createdAt: serverTimestamp() }),
    ]);
    try {
      await addDoc(collection(db, 'notifications'), {
        userId: targetUid,
        senderId: uid,
        type: 'follow',
        title: 'নতুন অনুসারী পেয়েছেন!',
        body: 'একজন পাঠক আপনাকে ফলো করা শুরু করেছেন।',
        linkView: 'studio',
        read: false,
        createdAt: serverTimestamp(),
      });
      void sendPushViaWorker(null, {
        mode: 'user',
        targetUserId: targetUid,
        type: 'follow',
        title: 'নতুন অনুসারী পেয়েছেন!',
        body: 'একজন পাঠক আপনাকে ফলো করা শুরু করেছেন।',
        url: '/?view=studio',
        tag: `follow-${uid}`,
      });
    } catch {
      // Non-blocking notification
    }
  }
}

// ---- COMMENTS & REVIEWS ----
export async function fetchStoryComments(storyId: string): Promise<StoryComment[]> {
  const q = query(collection(db, 'stories', storyId, 'comments'), orderBy('createdAt', 'asc'), limit(150));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as StoryComment));
}

export async function addStoryComment(storyId: string, uid: string, name: string, text: string, parentId?: string | null): Promise<void> {
  const payload: Record<string, unknown> = {
    uid,
    name: name.slice(0, 80),
    text: text.slice(0, 2000),
    createdAt: serverTimestamp(),
  };
  if (parentId) payload.parentId = parentId;
  await addDoc(collection(db, 'stories', storyId, 'comments'), payload);
  // Best-effort notification to the story author (non-blocking)
  try {
    const storySnap = await getDoc(doc(db, 'stories', storyId));
    if (storySnap.exists()) {
      const s = storySnap.data() as Story;
      if (s.authorId && s.authorId !== uid) {
        await addDoc(collection(db, 'notifications'), {
          userId: s.authorId,
          senderId: uid,
          type: 'comment',
          title: 'আপনার গল্পে নতুন মন্তব্য!',
          body: `${name.slice(0, 80)} "${s.title}" গল্পে মন্তব্য করেছেন: ${text.slice(0, 120)}`,
          linkView: 'reader',
          linkId: storyId,
          read: false,
          createdAt: serverTimestamp(),
        });
        void sendPushViaWorker(null, {
          mode: 'user',
          targetUserId: s.authorId,
          type: 'comment',
          title: 'আপনার গল্পে নতুন মন্তব্য!',
          body: `${name.slice(0, 80)} "${s.title}" গল্পে মন্তব্য করেছেন: ${text.slice(0, 120)}`,
          url: `/?story=${encodeURIComponent(storyId)}`,
          tag: `comment-${storyId}`,
        });
      }
    }
  } catch {
    // Non-blocking if rules restrict client notifications
  }
}

export async function editStoryComment(storyId: string, commentId: string, text: string): Promise<void> {
  await updateDoc(doc(db, 'stories', storyId, 'comments', commentId), {
    text: text.slice(0, 2000),
    edited: true,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteStoryComment(storyId: string, commentId: string): Promise<void> {
  await deleteDoc(doc(db, 'stories', storyId, 'comments', commentId));
}

export async function fetchStoryReviews(storyId: string): Promise<StoryReview[]> {
  const snap = await getDocs(query(collection(db, 'stories', storyId, 'reviews'), limit(100)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as StoryReview));
}

export async function submitStoryReview(storyId: string, uid: string, name: string, rating: number, text: string): Promise<void> {
  await setDoc(doc(db, 'stories', storyId, 'reviews', uid), {
    uid,
    name: name.slice(0, 80),
    rating: Math.min(5, Math.max(1, Math.round(rating))),
    text: text.slice(0, 1000),
    createdAt: serverTimestamp(),
  });
}

// ---- SUPPORT MESSAGES ----
export async function fetchMySupportMessages(uid: string): Promise<SupportMessage[]> {
  const q = query(collection(db, 'supportMessages'), where('userId', '==', uid), limit(50));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as SupportMessage));
}

export async function sendSupportMessage(user: UserProfile, message: string): Promise<void> {
  await addDoc(collection(db, 'supportMessages'), {
    userId: user.uid,
    userName: (user.name || 'User').slice(0, 80),
    userEmail: (user.email || '').slice(0, 150),
    message: message.slice(0, 3000),
    reply: '',
    status: 'unread',
    createdAt: serverTimestamp(),
  });
}

// ---- COMMUNITY FEED & CLUBS ----
export async function fetchCommunityPosts(): Promise<CommunityPost[]> {
  const snap = await getDocs(query(collection(db, 'communityPosts'), orderBy('createdAt', 'desc'), limit(60)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as CommunityPost)).filter((p) => !p.hidden);
}

export async function createCommunityPost(post: Omit<CommunityPost, 'id' | 'likes' | 'replyCount' | 'hidden' | 'createdAt'>): Promise<void> {
  await addDoc(collection(db, 'communityPosts'), {
    ...post,
    likes: 0,
    replyCount: 0,
    hidden: false,
    createdAt: serverTimestamp(),
  });
}

export async function fetchPostReplies(postId: string): Promise<CommunityReply[]> {
  const snap = await getDocs(query(collection(db, 'communityPosts', postId, 'replies'), orderBy('createdAt', 'asc'), limit(100)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as CommunityReply));
}

export async function addPostReply(postId: string, authorId: string, authorName: string, body: string): Promise<void> {
  await addDoc(collection(db, 'communityPosts', postId, 'replies'), {
    authorId,
    authorName,
    body: body.slice(0, 1500),
    createdAt: serverTimestamp(),
  });
  try {
    await updateDoc(doc(db, 'communityPosts', postId), { replyCount: increment(1) });
  } catch {}
}

export async function fetchReadingClubs(): Promise<ReadingClub[]> {
  const snap = await getDocs(query(collection(db, 'readingClubs'), limit(40)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ReadingClub));
}

export async function createReadingClub(club: Omit<ReadingClub, 'id' | 'memberCount' | 'createdAt'>): Promise<void> {
  const docRef = await addDoc(collection(db, 'readingClubs'), {
    ...club,
    memberCount: 1,
    createdAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'readingClubs', docRef.id, 'members', club.ownerId), {
    uid: club.ownerId,
    name: club.ownerName,
    role: 'owner',
    joinedAt: serverTimestamp(),
  });
}

export async function joinReadingClub(clubId: string, uid: string, name: string): Promise<void> {
  const memRef = doc(db, 'readingClubs', clubId, 'members', uid);
  const existing = await getDoc(memRef);
  if (existing.exists()) return;
  await setDoc(memRef, { uid, name, role: 'member', joinedAt: serverTimestamp() });
  try {
    await updateDoc(doc(db, 'readingClubs', clubId), { memberCount: increment(1) });
  } catch {}
}

// ---- DIRECT MESSAGING ----
export async function fetchDirectThreads(uid: string): Promise<DirectThread[]> {
  const q = query(collection(db, 'directThreads'), where('participants', 'array-contains', uid), limit(50));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as DirectThread));
}

export async function fetchThreadMessages(threadId: string): Promise<DirectMessage[]> {
  const snap = await getDocs(query(collection(db, 'directThreads', threadId, 'messages'), orderBy('createdAt', 'asc'), limit(100)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as DirectMessage));
}

export async function sendDirectMessage(
  sender: UserProfile,
  recipientUid: string,
  recipientName: string,
  text: string
): Promise<string> {
  const threadId = buildDirectThreadId(sender.uid, recipientUid);
  const threadRef = doc(db, 'directThreads', threadId);
  await setDoc(
    threadRef,
    {
      participants: [sender.uid, recipientUid].sort(),
      participantNames: { [sender.uid]: sender.name, [recipientUid]: recipientName },
      lastMessage: text.slice(0, 200),
      lastSenderId: sender.uid,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await addDoc(collection(db, 'directThreads', threadId, 'messages'), {
    senderId: sender.uid,
    senderName: sender.name,
    text: text.slice(0, 2000),
    createdAt: serverTimestamp(),
  });
  if (recipientUid !== sender.uid) {
    try {
      await addDoc(collection(db, 'notifications'), {
        userId: recipientUid,
        senderId: sender.uid,
        type: 'message',
        title: `${sender.name.slice(0, 80)} আপনাকে মেসেজ পাঠিয়েছেন`,
        body: text.slice(0, 140),
        linkView: 'community',
        read: false,
        createdAt: serverTimestamp(),
      });
      void sendPushViaWorker(null, {
        mode: 'user',
        targetUserId: recipientUid,
        type: 'message',
        title: `${sender.name.slice(0, 80)} আপনাকে মেসেজ পাঠিয়েছেন`,
        body: text.slice(0, 140),
        url: '/?view=community',
        tag: `dm-${threadId}`,
      });
    } catch {
      // Non-blocking notification
    }
  }
  return threadId;
}

// ---- REPORTS & SAFETY ----
export async function submitReport(report: Omit<ContentReport, 'id' | 'status' | 'createdAt'>): Promise<void> {
  await addDoc(collection(db, 'reports'), {
    ...report,
    status: 'pending',
    createdAt: serverTimestamp(),
  });
}

// ---- NOTIFICATIONS ----
export async function fetchMyNotifications(uid: string): Promise<AppNotification[]> {
  const q = query(collection(db, 'notifications'), where('userId', '==', uid), limit(100));
  const snap = await getDocs(q);
  return sortNotificationsNewestFirst(
    snap.docs.map((d) => ({ id: d.id, ...d.data() } as AppNotification))
  );
}

export function subscribeMyNotifications(
  uid: string,
  onData: (list: AppNotification[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(collection(db, 'notifications'), where('userId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = sortNotificationsNewestFirst(
        snap.docs.map((d) => ({ id: d.id, ...d.data() } as AppNotification))
      );
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function markNotificationRead(id: string): Promise<void> {
  await updateDoc(doc(db, 'notifications', id), { read: true });
}

export async function markAllNotificationsRead(ids: string[]): Promise<void> {
  if (!ids.length) return;
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((id) => batch.update(doc(db, 'notifications', id), { read: true }));
    await batch.commit();
  }
}

export async function sendBroadcastNotification(
  recipients: string[],
  payload: Omit<AppNotification, 'id' | 'userId' | 'read' | 'createdAt'>
): Promise<void> {
  const unique = Array.from(new Set(recipients.filter(Boolean)));
  for (let i = 0; i < unique.length; i += 400) {
    const batch = writeBatch(db);
    unique.slice(i, i + 400).forEach((uid) => {
      const refDoc = doc(collection(db, 'notifications'));
      batch.set(refDoc, {
        ...payload,
        userId: uid,
        read: false,
        createdAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }
}

// ---- VERIFICATION & WITHDRAWALS ----
export async function fetchMyVerificationRequest(uid: string): Promise<VerificationRequest | null> {
  const snap = await getDoc(doc(db, 'verificationRequests', uid));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as VerificationRequest) : null;
}

export async function submitVerificationRequest(req: Omit<VerificationRequest, 'id' | 'status' | 'createdAt'>): Promise<void> {
  await setDoc(doc(db, 'verificationRequests', req.uid), {
    uid: req.uid,
    name: req.name,
    email: req.email,
    statement: req.statement,
    ...(req.portfolioUrl ? { portfolioUrl: req.portfolioUrl } : {}),
    status: 'pending',
    adminNote: '',
    createdAt: serverTimestamp(),
  });
}

export async function submitWithdrawalRequest(req: Omit<WithdrawalRequest, 'id' | 'status' | 'createdAt'>): Promise<void> {
  await addDoc(collection(db, 'withdrawals'), {
    ...req,
    status: 'pending',
    createdAt: serverTimestamp(),
  });
}

export async function fetchMyWithdrawals(writerId: string): Promise<WithdrawalRequest[]> {
  const q = query(collection(db, 'withdrawals'), where('writerId', '==', writerId), limit(50));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as WithdrawalRequest));
}

export async function createPaymentIntent(tx: Omit<PaymentTransaction, 'id' | 'status' | 'createdAt'>): Promise<string> {
  // Always creates an unverified pending_gateway record; admin or verified server callback must approve it.
  const refDoc = await addDoc(collection(db, 'transactions'), {
    ...tx,
    status: 'pending_gateway',
    createdAt: serverTimestamp(),
  });
  return refDoc.id;
}

export async function updateTransactionAdmin(
  tx: PaymentTransaction,
  status: 'verified' | 'failed',
  actor: UserProfile
): Promise<void> {
  await updateDoc(doc(db, 'transactions', tx.id), {
    status,
    reviewedBy: actor.uid,
    reviewedAt: serverTimestamp(),
  });

  if (status === 'verified' && tx.type === 'subscription' && tx.userId) {
    const days = tx.targetId === 'yearly' ? 365 : 30;
    const expiry = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    await updateDoc(doc(db, 'users', tx.userId), {
      membershipTier: 'premium',
      membershipExpiry: expiry,
      updatedAt: serverTimestamp(),
    });
    await syncPublicProfileBadges(tx.userId, tx.userName || 'Reader', {
      membershipTier: 'premium',
      membershipExpiry: expiry,
    }).catch(() => {});
    await addDoc(collection(db, 'notifications'), {
      userId: tx.userId,
      type: 'subscription',
      title: 'প্রিমিয়াম সদস্যপদ সক্রিয় হয়েছে!',
      body: `আপনার ${tx.targetId === 'yearly' ? 'বার্ষিক' : 'মাসিক'} পেমেন্ট (৳${tx.amount}) যাচাই সম্পন্ন হয়েছে।`,
      linkView: 'membership',
      read: false,
      createdAt: serverTimestamp(),
    });
  } else if (status === 'verified' && (tx.type === 'donation' || tx.type === 'story_purchase')) {
    const recipientWriterId = tx.writerId || (tx.type === 'donation' ? tx.targetId : '');
    if (recipientWriterId) {
      await addDoc(collection(db, 'notifications'), {
        userId: recipientWriterId,
        type: 'payment',
        title: tx.type === 'donation' ? 'একজন পাঠক আপনাকে সহায়তা পাঠিয়েছেন!' : 'আপনার গল্প / সিরিজ বিক্রি হয়েছে!',
        body: `${tx.userName || 'একজন পাঠক'} আপনাকে ৳${tx.amount} পাঠিয়েছেন${tx.referenceId ? ` (TrxID: ${tx.referenceId})` : ''}।`,
        linkView: 'studio',
        read: false,
        createdAt: serverTimestamp(),
      });
    }
    if (tx.userId) {
      await addDoc(collection(db, 'notifications'), {
        userId: tx.userId,
        type: 'payment',
        title: tx.type === 'story_purchase' ? 'পেইড সিরিজ/গল্প আনলক হয়েছে!' : 'আপনার সহায়তা যাচাই সম্পন্ন হয়েছে!',
        body:
          tx.type === 'story_purchase'
            ? `আপনার পেমেন্ট (৳${tx.amount}) যাচাই হয়েছে। এখন আপনি সম্পূর্ণ লেখা/সিরিজ পড়তে পারবেন।`
            : `আপনার ৳${tx.amount} সহায়তা সফলভাবে লেখকের ড্যাশবোর্ডে যুক্ত হয়েছে।`,
        linkView: tx.type === 'story_purchase' ? (tx.seriesKey ? 'series' : 'reader') : 'home',
        ...(tx.type === 'story_purchase' && (tx.seriesKey || tx.targetId) ? { linkId: tx.seriesKey || tx.targetId } : {}),
        read: false,
        createdAt: serverTimestamp(),
      });
    }
  }

  await logAdminAction(
    actor,
    `payment_${status}`,
    'transaction',
    tx.id,
    `${tx.userName || tx.userId} · ৳${tx.amount} · ${tx.referenceId || tx.targetId || tx.type}`
  );
}

export async function deleteTransactionAdmin(id: string, actor: UserProfile): Promise<void> {
  await deleteDoc(doc(db, 'transactions', id));
  await logAdminAction(actor, 'payment_delete', 'transaction', id, 'Deleted duplicate or stale transaction');
}

export async function fetchMyWriterEarnings(
  writerId: string
): Promise<{ transactions: PaymentTransaction[]; permissionBlocked: boolean }> {
  const results = await Promise.allSettled([
    getDocs(query(collection(db, 'transactions'), where('targetId', '==', writerId), limit(200))),
    getDocs(query(collection(db, 'transactions'), where('writerId', '==', writerId), limit(200))),
  ]);

  const byId = new Map<string, PaymentTransaction>();
  let anyFulfilled = false;
  let sawPermissionDenied = false;

  for (const res of results) {
    if (res.status === 'fulfilled') {
      anyFulfilled = true;
      for (const d of res.value.docs) {
        const tx = { id: d.id, ...(d.data() as Omit<PaymentTransaction, 'id'>) } as PaymentTransaction;
        if (isEarnedWriterTransaction(tx)) {
          byId.set(tx.id, tx);
        }
      }
    } else {
      const code = (res.reason as { code?: string })?.code || '';
      if (code === 'permission-denied') sawPermissionDenied = true;
    }
  }

  if (!anyFulfilled && sawPermissionDenied) {
    return { transactions: [], permissionBlocked: true };
  }

  const list = Array.from(byId.values()).sort(
    (a, b) => getTransactionSortMs(b.createdAt) - getTransactionSortMs(a.createdAt)
  );
  return { transactions: list, permissionBlocked: false };
}

export async function fetchMyPurchasedTransactions(uid: string): Promise<PaymentTransaction[]> {
  try {
    const q = query(collection(db, 'transactions'), where('userId', '==', uid), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentTransaction, 'id'>) } as PaymentTransaction))
      .filter((tx) => isVerifiedStoryPurchase(tx));
  } catch {
    return [];
  }
}

export async function claimFreeTrialDirect(uid: string, displayName?: string): Promise<string> {
  const nowIso = new Date().toISOString();
  const expiryIso = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  await updateDoc(doc(db, 'users', uid), {
    membershipTier: 'premium',
    membershipExpiry: expiryIso,
    freeTrialUsed: true,
    freeTrialStartedAt: nowIso,
    updatedAt: serverTimestamp(),
  });
  await syncPublicProfileBadges(uid, displayName || 'Reader', {
    membershipTier: 'premium',
    membershipExpiry: expiryIso,
  }).catch(() => {});
  return expiryIso;
}

export async function grantUserSubscriptionAdmin(
  target: Pick<UserProfile, 'uid' | 'name'>,
  plan: 'monthly' | 'yearly' | 'free',
  actor: UserProfile
): Promise<void> {
  if (plan === 'free') {
    await updateDoc(doc(db, 'users', target.uid), {
      membershipTier: 'free',
      membershipExpiry: null,
      updatedAt: serverTimestamp(),
    });
    await syncPublicProfileBadges(target.uid, target.name, {
      membershipTier: 'free',
      membershipExpiry: null,
    }).catch(() => {});
    await logAdminAction(actor, 'subscription_revoked', 'user', target.uid, `${target.name} set to free`);
    return;
  }

  const days = plan === 'yearly' ? 365 : 30;
  const expiry = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  await updateDoc(doc(db, 'users', target.uid), {
    membershipTier: 'premium',
    membershipExpiry: expiry,
    updatedAt: serverTimestamp(),
  });
  await syncPublicProfileBadges(target.uid, target.name, {
    membershipTier: 'premium',
    membershipExpiry: expiry,
  }).catch(() => {});
  await addDoc(collection(db, 'notifications'), {
    userId: target.uid,
    type: 'subscription',
    title: 'প্রিমিয়াম সদস্যপদ সক্রিয় হয়েছে!',
    body: `অ্যাডমিন আপনার অ্যাকাউন্টে ${plan === 'yearly' ? 'বার্ষিক' : 'মাসিক'} প্রিমিয়াম সদস্যপদ চালু করেছেন।`,
    linkView: 'membership',
    read: false,
    createdAt: serverTimestamp(),
  });
  await logAdminAction(
    actor,
    'subscription_granted',
    'user',
    target.uid,
    `${target.name} granted ${plan} (${days} days)`
  );
}

// ---- IMAGE UPLOADS (via Cloudflare Worker -> ImgBB; Firebase Spark friendly) ----
export async function uploadImageAsset(
  pathPrefix: string,
  file: File,
  workerUrl?: string | null
): Promise<string> {
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('ছবির আকার সর্বোচ্চ 2MB হতে পারবে। (Max image size 2MB.)');
  }
  const allowed = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowed.includes(file.type)) {
    throw new Error('শুধুমাত্র PNG, JPG বা WEBP ছবি সমর্থিত।');
  }
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('ছবি আপলোড করতে অনুগ্রহ করে লগইন করুন।');
  }
  const base = resolvePushWorkerBase(workerUrl);
  if (!base) {
    throw new Error('Cloudflare Worker URL পাওয়া যায়নি।');
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const folder = resolveUploadFolder(pathPrefix);
  const formData = new FormData();
  formData.append('file', file);
  formData.append('folder', folder);
  formData.append('name', safeName);

  const idToken = await currentUser.getIdToken();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(`${base}/upload-image`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      body: formData,
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string; error?: string };
    if (!res.ok || !data.ok || !data.url || !data.url.startsWith('https://')) {
      throw new Error(data.error || `ছবি আপলোড করা যায়নি (${res.status})।`);
    }
    return data.url;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('ছবি আপলোড হতে বেশি সময় নিচ্ছে। আবার চেষ্টা করুন।');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

// ---- ADMIN OPERATIONS ----
export async function fetchAllAdminData() {
  const queries = [
    { key: 'stories', promise: getDocs(query(collection(db, 'stories'), limit(300))) },
    { key: 'users', promise: getDocs(query(collection(db, 'users'), limit(300))) },
    { key: 'supportMessages', promise: getDocs(query(collection(db, 'supportMessages'), limit(150))) },
    { key: 'reports', promise: getDocs(query(collection(db, 'reports'), limit(150))) },
    { key: 'verificationRequests', promise: getDocs(query(collection(db, 'verificationRequests'), limit(100))) },
    { key: 'withdrawals', promise: getDocs(query(collection(db, 'withdrawals'), limit(100))) },
    { key: 'transactions', promise: getDocs(query(collection(db, 'transactions'), limit(150))) },
    { key: 'ads', promise: getDocs(query(collection(db, 'ads'), limit(50))) },
    { key: 'auditLogs', promise: getDocs(query(collection(db, 'auditLogs'), limit(120))) },
  ] as const;

  const results = await Promise.allSettled(queries.map((q) => q.promise));
  const errors: Record<string, string> = {};
  results.forEach((res, idx) => {
    if (res.status === 'rejected') {
      const reason = res.reason as { code?: string; message?: string } | undefined;
      errors[queries[idx].key] = reason?.code || reason?.message || 'load-failed';
    }
  });

  const mapDocs = <T,>(res: PromiseSettledResult<Awaited<ReturnType<typeof getDocs>>>, idKey = 'id'): T[] =>
    res.status === 'fulfilled'
      ? res.value.docs.map((d) => ({ [idKey]: d.id, ...(d.data() as Record<string, unknown>) } as T))
      : [];

  return {
    stories: mapDocs<Story>(results[0]),
    users: mapDocs<UserProfile>(results[1], 'uid'),
    supportMessages: mapDocs<SupportMessage>(results[2]),
    reports: mapDocs<ContentReport>(results[3]),
    verificationRequests: mapDocs<VerificationRequest>(results[4]),
    withdrawals: mapDocs<WithdrawalRequest>(results[5]),
    transactions: mapDocs<PaymentTransaction>(results[6]),
    ads: mapDocs<AdPlacement>(results[7]),
    auditLogs: mapDocs<AuditLog>(results[8]),
    errors,
  };
}

export async function logAdminAction(actor: UserProfile, action: string, targetType: string, targetId: string, details: string): Promise<void> {
  try {
    await addDoc(collection(db, 'auditLogs'), {
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action,
      targetType,
      targetId,
      details: details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit log write
  }
}

let promoteDueInFlight: Promise<number> | null = null;

export async function moderateStoryAdmin(
  id: string,
  status: StoryStatus,
  adminNote: string,
  actor: UserProfile
): Promise<void> {
  const storyRef = doc(db, 'stories', id);
  const preSnap = await getDoc(storyRef).catch(() => null);
  const existing = preSnap && preSnap.exists() ? (preSnap.data() as Story) : null;
  let scheduledAtTs: Timestamp | null = null;
  if (status === 'scheduled' && existing && !existing.hiddenByAdmin) {
    const ms =
      parseScheduledTimestampMs(existing.scheduledAtTs) ||
      parseScheduledTimestampMs(existing.scheduledAt);
    if (ms > 0) scheduledAtTs = Timestamp.fromMillis(ms);
  }
  await updateDoc(storyRef, {
    status,
    scheduledAtTs,
    adminNote: adminNote.slice(0, 500),
    reviewedBy: actor.uid,
    reviewedAt: serverTimestamp(),
  });
  try {
    const s = existing;
    if (s && s.authorId) {
      await addDoc(collection(db, 'notifications'), {
        userId: s.authorId,
        type: 'moderation',
        title:
          status === 'published'
            ? 'আপনার লেখা প্রকাশিত হয়েছে!'
            : status === 'scheduled'
              ? 'আপনার লেখা সিডিউল করা হয়েছে'
              : status === 'rejected'
                ? 'আপনার লেখাটি রিজেক্ট করা হয়েছে'
                : 'আপনার লেখার স্ট্যাটাস আপডেট হয়েছে',
        body:
          status === 'published'
            ? `"${s.title}" এখন পাঠকদের জন্য প্রকাশিত হয়েছে।`
            : status === 'scheduled'
              ? `"${s.title}" নির্ধারিত সময়ে স্বয়ংক্রিয়ভাবে প্রকাশিত হবে।`
              : status === 'rejected'
                ? `"${s.title}" প্রকাশিত হয়নি।${adminNote.trim() ? ` কারণ: ${adminNote.trim()}` : ''}`
                : `"${s.title}" এর বর্তমান অবস্থা: ${status}`,
        linkView: status === 'published' ? 'reader' : 'studio',
        ...(status === 'published' ? { linkId: id } : {}),
        read: false,
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking notification
  }
  await logAdminAction(actor, `story_${status}`, 'story', id, adminNote || `Set status to ${status}`);
}

export async function promoteDueScheduledStoriesAdmin(actor: UserProfile): Promise<number> {
  if (promoteDueInFlight) return promoteDueInFlight;
  promoteDueInFlight = (async () => {
    try {
      const q = query(
        collection(db, 'stories'),
        where('status', '==', 'scheduled'),
        limit(50)
      );
      const snap = await getDocs(q);
      if (snap.empty) return 0;
      const nowMs = Date.now();
      const due = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Story, 'id'>) } as Story))
        .filter((s) => !s.hiddenByAdmin && isScheduledStoryDue(s, nowMs));
      if (!due.length) return 0;

      for (const s of due) {
        await moderateStoryAdmin(s.id, 'published', 'Auto-published at scheduled time', actor);
      }
      return due.length;
    } catch {
      return 0;
    } finally {
      promoteDueInFlight = null;
    }
  })();
  return promoteDueInFlight;
}

export async function updateStoryFlagsAdmin(id: string, patch: Partial<Story>, actor: UserProfile): Promise<void> {
  const safePatch: Record<string, unknown> = { ...patch, updatedAt: serverTimestamp() };
  if (patch.hiddenByAdmin === true) {
    safePatch.scheduledAtTs = null;
  }
  await updateDoc(doc(db, 'stories', id), safePatch);
  await logAdminAction(actor, 'story_update', 'story', id, JSON.stringify(patch).slice(0, 300));
}

export async function deleteStoryAdmin(id: string, actor: UserProfile): Promise<void> {
  await deleteDoc(doc(db, 'stories', id));
  await logAdminAction(actor, 'story_delete', 'story', id, 'Deleted story permanently');
}

export async function updateUserRoleAdmin(uid: string, role: UserRole, actor: UserProfile): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { role, updatedAt: serverTimestamp() });
  await logAdminAction(actor, 'user_role_change', 'user', uid, `Changed role to ${role}`);
}

export async function toggleUserBanAdmin(uid: string, banned: boolean, actor: UserProfile): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { banned, updatedAt: serverTimestamp() });
  await logAdminAction(actor, banned ? 'user_ban' : 'user_unban', 'user', uid, banned ? 'Banned user' : 'Unbanned user');
}

export async function verifyWriterAdmin(uid: string, verified: boolean, actor: UserProfile): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), { verified, verificationStatus: verified ? 'approved' : 'none', updatedAt: serverTimestamp() });
  const qSnap = await getDocs(query(collection(db, 'stories'), where('authorId', '==', uid), limit(100)));
  qSnap.docs.forEach((d) => batch.update(doc(db, 'stories', d.id), { authorVerified: verified }));
  await batch.commit();
  await syncPublicProfileBadges(uid, 'Writer', { verified }).catch(() => {});
  await logAdminAction(actor, verified ? 'writer_verify' : 'writer_unverify', 'user', uid, `Verified=${verified}`);
}

export async function resolveVerificationRequestAdmin(
  uid: string,
  decision: 'approved' | 'rejected',
  adminNote: string,
  actor: UserProfile
): Promise<void> {
  const cleanNote = adminNote.trim().slice(0, 500);
  const approved = decision === 'approved';
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), {
    verified: approved,
    verificationStatus: decision,
    verificationNote: cleanNote,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'verificationRequests', uid),
    {
      status: decision,
      adminNote: cleanNote,
      reviewedBy: actor.uid,
      reviewedAt: serverTimestamp(),
    },
    { merge: true }
  );
  if (approved) {
    const qSnap = await getDocs(query(collection(db, 'stories'), where('authorId', '==', uid), limit(100)));
    qSnap.docs.forEach((d) => batch.update(doc(db, 'stories', d.id), { authorVerified: true }));
  }
  await batch.commit();
  await syncPublicProfileBadges(uid, 'Writer', { verified: approved }).catch(() => {});

  // Best-effort in-app notification to the writer
  try {
    await addDoc(collection(db, 'notifications'), {
      userId: uid,
      type: 'verification',
      title: approved ? 'ভেরিফিকেশন অনুমোদিত হয়েছে!' : 'ভেরিফিকেশন আবেদন প্রত্যাখ্যান হয়েছে',
      body: approved
        ? 'অভিনন্দন! আপনার অ্যাকাউন্টটি Verified Writer ব্যাজ পেয়েছে।'
        : cleanNote
          ? `কারণ: ${cleanNote}`
          : 'বর্তমানে আপনার আবেদনটি অনুমোদন করা যায়নি। শর্তাবলি পূরণ করে আবার আবেদন করুন।',
      linkView: 'studio',
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking notification
  }

  await logAdminAction(
    actor,
    approved ? 'verification_approve' : 'verification_reject',
    'user',
    uid,
    cleanNote || `Decision=${decision}`
  );
}

export async function replySupportMessageAdmin(id: string, reply: string): Promise<void> {
  await updateDoc(doc(db, 'supportMessages', id), {
    reply: reply.slice(0, 3000),
    status: 'replied',
    repliedAt: serverTimestamp(),
  });
  try {
    const snap = await getDoc(doc(db, 'supportMessages', id));
    if (snap.exists()) {
      const msg = snap.data() as SupportMessage;
      if (msg.userId) {
        await addDoc(collection(db, 'notifications'), {
          userId: msg.userId,
          type: 'message',
          title: 'সাপোর্ট মেসেজের উত্তর এসেছে',
          body: reply.slice(0, 160),
          linkView: 'notifications',
          read: false,
          createdAt: serverTimestamp(),
        });
      }
    }
  } catch {
    // Non-blocking notification
  }
}

export async function deleteSupportMessageAdmin(id: string): Promise<void> {
  await deleteDoc(doc(db, 'supportMessages', id));
}

export async function updateReportStatusAdmin(id: string, status: ContentReport['status'], actor: UserProfile): Promise<void> {
  await updateDoc(doc(db, 'reports', id), { status, reviewedBy: actor.uid, reviewedAt: serverTimestamp() });
  await logAdminAction(actor, 'report_' + status, 'report', id, `Report marked ${status}`);
}

export async function saveAdPlacementAdmin(
  ad: Partial<Omit<AdPlacement, 'id' | 'impressions' | 'clicks' | 'createdAt'>>,
  existingId?: string
): Promise<void> {
  const payload: Record<string, unknown> = {};
  if (ad.title !== undefined) payload.title = ad.title;
  if (ad.placement !== undefined) payload.placement = ad.placement;
  if (ad.targetUrl !== undefined) payload.targetUrl = ad.targetUrl;
  if (ad.imageUrl !== undefined) payload.imageUrl = ad.imageUrl;
  if (ad.active !== undefined) payload.active = ad.active;
  if (ad.expiresAt !== undefined) payload.expiresAt = ad.expiresAt;

  if (existingId) {
    await updateDoc(doc(db, 'ads', existingId), payload);
    return;
  }
  await addDoc(collection(db, 'ads'), {
    ...payload,
    active: ad.active ?? true,
    impressions: 0,
    clicks: 0,
    createdAt: serverTimestamp(),
  });
}

export async function fetchActiveAds(): Promise<AdPlacement[]> {
  try {
    const snap = await getDocs(query(collection(db, 'ads'), where('active', '==', true), limit(20)));
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as AdPlacement & { adType?: string }))
      .filter((ad) => isValidBannerAd(ad))
      .sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
  } catch {
    return [];
  }
}

export async function deleteAdPlacementAdmin(id: string): Promise<void> {
  await deleteDoc(doc(db, 'ads', id));
}

export async function updateWithdrawalAdmin(id: string, status: WithdrawalRequest['status'], note: string, actor: UserProfile): Promise<void> {
  await updateDoc(doc(db, 'withdrawals', id), { status, adminNote: note, reviewedAt: serverTimestamp() });
  try {
    const snap = await getDoc(doc(db, 'withdrawals', id));
    if (snap.exists()) {
      const w = snap.data() as WithdrawalRequest;
      if (w.writerId) {
        await addDoc(collection(db, 'notifications'), {
          userId: w.writerId,
          type: 'withdrawal',
          title:
            status === 'approved' || status === 'paid'
              ? 'উইথড্র আবেদন অনুমোদিত হয়েছে!'
              : status === 'rejected'
                ? 'উইথড্র আবেদন প্রত্যাখ্যান হয়েছে'
                : 'উইথড্র আবেদনের স্ট্যাটাস আপডেট হয়েছে',
          body: `৳${w.amount} (${w.method}) উইথড্র আবেদন — ${status}${note ? ` · ${note}` : ''}`,
          linkView: 'studio',
          read: false,
          createdAt: serverTimestamp(),
        });
      }
    }
  } catch {
    // Non-blocking notification
  }
  await logAdminAction(actor, 'withdrawal_' + status, 'withdrawal', id, note || `Set status ${status}`);
}

// ---- DISCOUNTS & COUPONS ----

export async function fetchActiveDiscounts(): Promise<DiscountOffer[]> {
  try {
    const snap = await getDocs(query(collection(db, 'discounts'), where('active', '==', true), limit(50)));
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as DiscountOffer))
      .sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
  } catch {
    return [];
  }
}

export function subscribeActiveDiscounts(
  onUpdate: (list: DiscountOffer[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(collection(db, 'discounts'), where('active', '==', true), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as DiscountOffer))
        .sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function fetchAllDiscountsAdmin(): Promise<DiscountOffer[]> {
  const snap = await getDocs(query(collection(db, 'discounts'), limit(100)));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as DiscountOffer))
    .sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
}

export async function fetchMySeriesDiscounts(ownerId: string): Promise<DiscountOffer[]> {
  const snap = await getDocs(query(collection(db, 'discounts'), where('ownerId', '==', ownerId), limit(60)));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as DiscountOffer))
    .filter((d) => d.scope === 'series')
    .sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
}

export async function saveDiscountOffer(
  offer: {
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
  },
  existingId?: string
): Promise<string> {
  const pct = sanitizePromoPercent(offer.discountPercent);
  if (pct < 1) throw new Error('ডিসকাউন্ট ১% থেকে ৯০%-এর মধ্যে হতে হবে।');
  const title = offer.title.trim().slice(0, 120);
  if (!title) throw new Error('ডিসকাউন্টের শিরোনাম লিখুন।');

  const payload: Record<string, unknown> = {
    scope: offer.scope,
    title,
    badgeText: (offer.badgeText || '').trim().slice(0, 40),
    discountPercent: pct,
    planTarget: offer.scope === 'subscription' ? offer.planTarget || 'all' : 'all',
    seriesKey: offer.scope === 'series' ? (offer.seriesKey || null) : null,
    storyId: offer.scope === 'series' ? (offer.storyId || null) : null,
    seriesTitle: offer.scope === 'series' ? ((offer.seriesTitle || '').trim().slice(0, 120) || null) : null,
    ownerId: offer.ownerId,
    active: Boolean(offer.active),
    expiresAt: (offer.expiresAt || '').trim() || null,
    updatedAt: serverTimestamp(),
  };

  if (existingId) {
    await updateDoc(doc(db, 'discounts', existingId), payload);
    return existingId;
  }
  const refDoc = await addDoc(collection(db, 'discounts'), {
    ...payload,
    createdAt: serverTimestamp(),
  });
  return refDoc.id;
}

export async function toggleDiscountActive(id: string, active: boolean): Promise<void> {
  await updateDoc(doc(db, 'discounts', id), { active, updatedAt: serverTimestamp() });
}

export async function deleteDiscountOffer(id: string): Promise<void> {
  await deleteDoc(doc(db, 'discounts', id));
}

export async function fetchAllCouponsAdmin(): Promise<CouponCode[]> {
  const snap = await getDocs(query(collection(db, 'coupons'), limit(150)));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as CouponCode))
    .sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
}

export async function fetchMySeriesCoupons(ownerId: string): Promise<CouponCode[]> {
  const snap = await getDocs(query(collection(db, 'coupons'), where('ownerId', '==', ownerId), limit(80)));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as CouponCode))
    .filter((c) => c.scope === 'series')
    .sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
}

export async function saveCouponCode(
  coupon: {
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
    expiresAt?: string | null;
  },
  existingId?: string
): Promise<string> {
  const code = normalizeCouponCode(coupon.code);
  if (!isValidCouponCode(code)) {
    throw new Error('কুপন কোড কমপক্ষে ৩ অক্ষরের ইংরেজি অক্ষর বা সংখ্যা হতে হবে (যেমন: EID20)।');
  }
  const pct = sanitizePromoPercent(coupon.discountPercent);
  if (pct < 1) throw new Error('কুপন ছাড় ১% থেকে ৯০%-এর মধ্যে হতে হবে।');
  const maxUsesNum = Number(coupon.maxUses || 0);
  const maxUses = Number.isFinite(maxUsesNum) && maxUsesNum > 0 ? Math.floor(maxUsesNum) : null;

  const basePayload: Record<string, unknown> = {
    code,
    scope: coupon.scope,
    discountPercent: pct,
    planTarget: coupon.scope === 'subscription' ? coupon.planTarget || 'all' : 'all',
    seriesKey: coupon.scope === 'series' ? (coupon.seriesKey || null) : null,
    storyId: coupon.scope === 'series' ? (coupon.storyId || null) : null,
    seriesTitle: coupon.scope === 'series' ? ((coupon.seriesTitle || '').trim().slice(0, 120) || null) : null,
    ownerId: coupon.ownerId,
    active: Boolean(coupon.active),
    maxUses,
    expiresAt: (coupon.expiresAt || '').trim() || null,
    updatedAt: serverTimestamp(),
  };

  if (existingId) {
    await updateDoc(doc(db, 'coupons', existingId), basePayload);
    return existingId;
  }

  const docId =
    coupon.scope === 'subscription'
      ? buildSubscriptionCouponId(code)
      : buildSeriesCouponId(coupon.seriesKey || coupon.storyId || coupon.ownerId, code);

  const existing = await getDoc(doc(db, 'coupons', docId));
  if (existing.exists()) {
    throw new Error(`"${code}" কুপন কোডটি ইতিমধ্যে রয়েছে। অন্য কোড ব্যবহার করুন।`);
  }

  await setDoc(doc(db, 'coupons', docId), {
    ...basePayload,
    usedCount: 0,
    createdAt: serverTimestamp(),
  });
  return docId;
}

export async function toggleCouponActive(id: string, active: boolean): Promise<void> {
  await updateDoc(doc(db, 'coupons', id), { active, updatedAt: serverTimestamp() });
}

export async function deleteCouponCode(id: string): Promise<void> {
  await deleteDoc(doc(db, 'coupons', id));
}

export async function lookupSubscriptionCoupon(rawCode: string): Promise<CouponCode | null> {
  if (!isValidCouponCode(rawCode)) return null;
  const snap = await getDoc(doc(db, 'coupons', buildSubscriptionCouponId(rawCode)));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() } as CouponCode;
}

export async function lookupSeriesCoupon(
  rawCode: string,
  target: { seriesKey?: string | null; storyId?: string | null }
): Promise<CouponCode | null> {
  if (!isValidCouponCode(rawCode)) return null;
  const candidates: string[] = [];
  if (target.seriesKey) candidates.push(buildSeriesCouponId(target.seriesKey, rawCode));
  if (target.storyId) candidates.push(buildSeriesCouponId(target.storyId, rawCode));
  for (const id of [...new Set(candidates)]) {
    const snap = await getDoc(doc(db, 'coupons', id));
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() } as CouponCode;
    }
  }
  return null;
}

