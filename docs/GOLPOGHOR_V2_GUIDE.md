# GolpoGhor Version 2.0 — Analysis, Migration, Deployment & Release Guide

## 1. Phase 1 Analysis of Existing GolpoGhor Project
- **Existing Stack**: Single-file HTML (`index.html`, ~2,086 lines) using Firebase JS SDK v10.12.5 via CDN, `manifest.json`, `sw.js`, and `firestore.rules`.
- **Preserved Firebase Project**: `golpoghor-95109` (exact project config retained in `src/firebase/config.ts`).
- **Existing Features Preserved**: Email/Password Auth, Reader/Author signup, Published story catalog & categories, Series/Episode grouping, Story reader with Light/Sepia/Dark & font sizing, Audio TTS (Capacitor + Android WebView + Web Speech), Likes (atomic transaction), Bookmarks & offline cache, Comments (edit/delete), Writer draft/submission editor, Hidden 5-tap logo staff login, Support inbox, Admin Panel (review queue, user management, verification badges, bans, notices, app version, logo upload, maintenance mode).
- **Bugs & Security Weaknesses Fixed**:
  1. Replaced raw `innerHTML` string rendering with safe React JSX bindings (prevents XSS).
  2. Replaced `window.alert` / `window.confirm` / `window.prompt` with accessible inline modals and toast notifications.
  3. Replaced unbounded per-story loops during name updates/verification with atomic `writeBatch`.
  4. Hardened `firestore.rules` with `isValidId()` path validation, granular RBAC (`super_admin`, `admin`, `moderator`, `support`, `author`/`writer`, `reader`), private DM participant checks, and strict `pending_gateway` client payment locks.
  5. Fixed `manifest.json` icon clipping by separating `purpose: "any"` and `purpose: "maskable"` with real PNG assets (`192x192`, `512x512`, `apple-touch-icon.png`).
  6. Fixed `sw.js` `cache.addAll` fragility using `Promise.allSettled` and added `SKIP_WAITING` + push notification click handlers.

## 2. Backward-Compatible Database Migration Plan
No destructive resets are required. All existing collections (`users`, `publicProfiles`, `stories`, `supportMessages`, `settings`) keep their exact names and document IDs.

- **New optional fields** on `users/{uid}`: `membershipTier` (defaults to `'free'`), `membershipExpiry`, `bio`, `avatarUrl`, `coverUrl`, `notificationPrefs`.
- **New optional fields** on `stories/{storyId}`: `tags`, `coverUrl`, `featured`, `editorsChoice`, `isPremium`, `price`, `scheduledAt`, `ratingSum`, `ratingCount`, `averageRating`.
- **New V2 collections**: `communityPosts`, `readingClubs`, `directThreads`, `reports`, `notifications`, `verificationRequests`, `transactions`, `withdrawals`, `ads`, `auditLogs`, and `stories/{id}/reviews`.

All V2 code gracefully treats missing optional fields as default values, so existing v1 documents continue working immediately.

## 3. Firebase Deployment Instructions
1. Install Firebase CLI: `npm install -g firebase-tools`
2. Log in & select project: `firebase login && firebase use golpoghor-95109`
3. Build the web app: `npm run build`
4. Deploy Firestore & Storage rules: `firebase deploy --only firestore:rules,storage`
5. Build & deploy Cloud Functions (requires Blaze plan):
   ```bash
   cd functions && npm install && npm run build && cd ..
   firebase deploy --only functions
   ```
6. Deploy Hosting: `firebase deploy --only hosting`

## 4. Features Requiring External Configuration
- **Live Payment Gateways (bKash / Nagad / SSLCommerz / Cards)**: Set `PAYMENT_WEBHOOK_SECRET` and provider merchant credentials in Firebase Secret Manager and replace the placeholder HMAC check in `functions/src/index.ts`. Until configured, checkouts safely record `pending_gateway` intents without charging users.
- **FCM Push Notifications**: Configure Web Push VAPID key in Firebase Console and store user device tokens for background delivery.
- **Scheduled Publishing**: Requires deploying `publishScheduledStories` Cloud Function on Firebase Blaze plan.
- **Composite Firestore Indexes**: Create indexes if prompted by Firebase Console for `stories` (`status`, `hiddenByAdmin`, `createdAt`) or `directThreads` (`participants`, `updatedAt`).

## 5. Testing Checklist
- [x] Unit tests (`npx --yes tsx --test src/utils/storyUtils.test.ts`)
- [x] TypeScript check (`npm run lint`) & production build (`npm run build`)
- [ ] Email/Password signup & login on live `golpoghor-95109`
- [ ] Writer creates draft, uploads cover, submits for review
- [ ] Admin approves story via RBAC panel (and verifies non-admin cannot access)
- [ ] Reader reads story offline, adjusts font/theme, plays TTS audio, leaves comment/reply & rating
- [ ] Verify Firestore rules in Firebase Emulator Suite before opening commercial payments

## 6. Version 2.0 Release Notes
- Complete modular React + TypeScript architecture preserving GolpoGhor branding & Firebase project
- Personalized Reader Homepage, Continue Reading, Reading History, Favorites, Position Bookmarks & Smart Recommendations
- Full Reader Typography Controls (Font family, size, line spacing, width, Light/Sepia/Dark, Fullscreen, TOC, Audio TTS)
- Search & Discovery 2.0 with multi-facet filters, trending terms, recent searches, and pagination
- Writer Studio 2.0 with analytics, draft auto-save, preview, cover upload, verification request, and withdrawal requests
- Social Community 2.0 with community feed, replies, reading clubs, direct messaging, blocking, and reporting
- Transparent Commercial Architecture (Membership plans, locked premium preview, bKash/Nagad/Card server-verified webhook scaffold)
- RBAC Admin Panel 2.0 with audit log CSV export, ads management, broadcast notifications, moderation queues, and settings
- Upgraded PWA manifest, resilient Service Worker v2.0.0, real PNG icons, and offline reading support
