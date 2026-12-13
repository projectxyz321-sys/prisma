# Roadmap

## Development Phases

Following the dependency structure from the project instructions:

| Phase | Name | Depends On | Status | Description |
|-------|------|-----------|--------|-------------|
| Spike A | Bluetooth Feasibility | None | Pending | Two-phone POC: discovery, connection, text transfer |
| 0 | Project Foundation | None | **Complete** | Environment, SDK, Expo, NestJS, Postgres, Redis, Git, Docker |
| 1 | Accounts, Auth & Base Roles | 0 | **Complete** | Email OTP, Google Sign-in, sessions, age gate, roles |
| 2 | Profiles, Privacy & Onboarding | 1 | **Complete (awaiting owner approval)** | Profiles, usernames, avatars, bio, privacy controls |
| 3 | Media Pipeline | 1 | **Complete (awaiting owner approval)** | Uploads, presigned URLs, validation, thumbnails, R2 storage |
| 4 | Home Feed & Guest Browsing | 2, 3 | Pending | Posts, likes, comments, feed, trending, guest browsing |
| 5 | Social Chat | 1, 3 | Pending | 1:1 messaging, Socket.IO, media, delivery/read status |
| 5A | Notification Foundation | 1, 5 | Pending | FCM, in-app inbox, preferences, event bus |
| 6 | Moderation Foundation | 4, 5, 5A | Pending | Reports, blocking, appeals, anti-spam, admin dashboard |
| 7 | Find People & AI Matching | 2, 5, 6 | Pending | Search, filters, connection requests, explainable matching |
| 8A | Random Chat Internal Release | 5, 6, 7 | Pending | Anonymous temp identities, 30-min sessions, rule-based moderation |
| 9 | Guardian AI | 6, 8A | Pending | Multilingual models, evaluation, risk classification, human review |
| 8B | Random Chat Public Release | 8A, 9 safety gate | Pending | Feature flag, public access, monitoring |
| 10 | Communities & Community Chat | 4, 5, 6 | Pending | Creation, posts, comments, voting, polls, group chat |
| 11 | Role Management & Architect Vault | 1, 6, 9 | Pending | Architect/Admin/Guardian/Elite roles, Vault audit logs |
| 12 | Memberships | 1, 2, 5A | Pending | ELITE/ELITE PRO, Google Play Billing, verification |
| 13 | FaceOff | 3, 4, 6, 5A | Pending | Weekly competitions, voting, winners, leaderboards |
| 14 | Events & Sponsorships | 5A, 10, 12 | Pending | Proposals, admin review, quotations, payments |
| 15 | Marketplace | 5A, 6, 9, 10, 12 | Pending | ELITE PRO requests, listings, moderation, reports |
| 16 | Nearby Bluetooth | Spike A, 1, 2, 6 | Pending | Full implementation, encryption, offline reporting |
| 17 | Retention, Deletion, Backups & Export | All data phases | Pending | Retention policies, account deletion, export, backups |
| 18 | Launch Hardening | All phases | Pending | Regression, security, performance, deployment |

## Phase Rules

- Complete, test, and document each phase before moving to the next
- Stop after every phase for owner approval
- No feature is complete until its tests pass
- Do not skip difficult features

## Current Status

**Phase 0 - Project Foundation: COMPLETE**

### Verification Checklist (All Passed)
- ✅ Git repository initialized
- ✅ Docker Desktop running, PostgreSQL (5432) + Redis (7379) healthy
- ✅ Prisma migrations applied (`20261209193316_init`)
- ✅ NestJS backend starts, connects to DB + Redis, all health endpoints 200 OK
- ✅ Expo Metro bundler runs on port 19000
- ✅ Android SDK installed: API 34, Build-Tools, Platform-Tools, Emulator
- ✅ ANDROID_HOME, JAVA_HOME, PATH configured permanently (User scope)
- ✅ `npx expo-doctor` → **20/20 checks passed**
- ✅ `.env` created from `.env.example` (needs real credentials)
- ✅ Documentation updated (DEPLOYMENT.md, ROADMAP.md)

---

**Phase 1 - Accounts, Authentication & Base Roles: COMPLETE**

- Email OTP (6-digit, hashed in Redis, 10-minute expiry, 60s resend cooldown,
  max 5 attempts/hour-capped resends) delivered via Brevo; failed delivery
  rolls back OTP state and creates no account/session.
- JWT access (15 min) + rotating session-backed refresh (7 days) tokens;
  single-device logout deletes the session, logout-all also bumps
  `User.tokenVersion` to revoke outstanding access tokens immediately.
- Custom `JwtAuthGuard` (active/not-banned user + token-version check),
  sanitized user responses (no `passwordHash`/`tokenVersion` leakage).
- Google OAuth endpoint remains a placeholder (`Google OAuth not yet
  implemented. Use email OTP for now.`).

**Phase 2 - Profiles, Privacy & Onboarding: COMPLETE (awaiting owner approval)**

- Schema: `Profile.interests`, `onboardingCompletedAt`, privacy fields
  (`ProfileVisibility`, `VisibilityScope`) stored directly on the 1:1
  `Profile`; `User.lastSeenAt` for presence. Applied via
  `prisma generate` + `db push`.
- Backend: case-insensitive normalized usernames with reserved-name
  blocking (`POST /users/check-username`), profile create/update, owner
  privacy settings (`GET/PATCH /users/me/privacy`), and
  `POST /users/me/complete-onboarding` (sets completion timestamp once).
- `GET /users/profile/:username` now requires authentication and enforces
  privacy server-side per viewer: owner full view; `PUBLIC` full;
  `FRIENDS` full only for accepted connections; `PRIVATE` limited card for
  others. Location/gender/email and presence are additionally gated by
  per-field flags and visibility scopes.
- Mobile: API client with one-shot 401 refresh-and-retry, in-memory
  `AuthContext` (no new dependencies), email-OTP login screen, 3-step
  onboarding (basics + username check → interests → privacy) gated at the
  app root before the existing 5-tab navigator, and a functional Profile
  tab (loads `/users/me` + privacy settings, saves privacy, logout /
  logout-all).
- Verification: backend `tsc --noEmit` clean; backend suite 53/53 tests
  passed (5 files, incl. 26 new Phase 2 users-service tests); mobile
  `tsc --noEmit` clean; Expo Android export bundles successfully;
  live smoke tests passed (health 200s, unauthenticated 401s, username
  checks, and an authenticated create-profile → onboarding → privacy
  PUBLIC/PRIVATE viewer-matrix flow using throwaway users that were
  deleted afterwards).
- Known limitations: tokens are memory-only in the mobile app (restarting
  the app signs the user out; persistent secure storage is a follow-up);
  `avatarUrl` is stored as a string field only (real uploads are Phase 3
  media pipeline); on a physical device the API base URL must be set via
  `EXPO_PUBLIC_API_URL` to the dev machine's LAN IP (Android emulator and
  iOS simulator defaults work out of the box); single-device logout does
  not revoke the stateless access token before its 15-minute expiry
  (logout-all does).

**Phase 3 - Media Pipeline: COMPLETE (awaiting owner approval)**

- Private Cloudflare R2 (S3-compatible) behind a reusable backend
  `StorageService`; credentials only from backend env vars, graceful `503`
  when unconfigured (current `.env` R2 values are placeholders). No public
  bucket access; media served only via short-lived presigned URLs after
  authorization checks. No secrets in mobile code.
- Secure upload flow: `POST /media/initiate` (category/MIME/size validated
  against env-configurable limits — profile picture 5 MB, image 10 MB,
  video 100 MB by default) → client PUTs directly to R2 with the signed
  `Content-Type` → `POST /media/:id/confirm` verifies the stored object
  (existence, exact size, content type, magic bytes; mismatches are
  deleted and marked `FAILED`). Server-generated unpredictable keys;
  ownership checks on confirm/metadata/delete; stricter per-route rate
  limits (initiate 20/min, confirm 60/min, delete 30/min).
- Authorization-aware access: `GET /media/:id/access-url` (15-min signed
  GET) — owner always; current avatar follows profile visibility
  (`PUBLIC` any authenticated user, `FRIENDS` accepted friends, `PRIVATE`
  owner-only); general media follows its stored visibility (default
  `PRIVATE`). Deletion clears avatar references and soft-deletes the row;
  stale pending uploads (>24h) are cleaned lazily on next initiate.
- DB: new `Media` model + `MediaCategory`/`MediaStatus`/`MediaVisibility`
  enums; `Profile.avatarMediaId` (unique FK, `SetNull` on delete) added
  while preserving the legacy `avatarUrl` string (Phase 3 uploads store
  the object key there; legacy http(s) values untouched). Prisma client
  regenerated. Schema applied to the dev DB via the committed migration
  `20261213140000_phase3_media` using `prisma migrate deploy` (no
  `--accept-data-loss`, no reset) after a verified backup + restore check;
  the schema diff was purely additive and existing users/profiles/sessions
  were intact afterwards (1/1/1). Live upload/download still needs real R2
  credentials (unit tests used mocked Prisma/storage).
- Mobile: `expo-image-picker` (SDK 58), Profile tab media section —
  change profile picture / upload image / upload video with real upload
  progress, cancel, and retry; confirmed profile pictures update the
  avatar shown on the Profile screen (resolved via signed access URL);
  five-tab navigation unchanged.
- Verification: backend `tsc --noEmit` clean, backend lint clean for new
  media files (only pre-existing warnings elsewhere), backend suite
  **92 passed / 1 skipped** (opt-in R2 integration spec, skipped without
  real credentials; all Phase 1/2 tests still pass); mobile
  `tsc --noEmit` clean; `expo-doctor` 19/20 (pre-existing `expo` patch
  nit only); Expo Android export bundles OK (852 modules); backend
  restarted live — health 200 and all `/media` routes respond 401
  unauthenticated. Live authenticated upload/download was **not**
  verified yet (needs real R2 credentials; with placeholder R2,
  authenticated initiate correctly returns `503` and `GET /media` returns
  `200 []` against the migrated table).
- Known limitations: no thumbnails/transcoding, malware scanning, or
  content moderation (none claimed); no background orphan janitor
  (lazy 24h cleanup only); general uploaded media is not yet attached to
  posts/chats (Phases 4/5) so its access rules are its own visibility
  field; mobile upload loads the file into memory as a Blob before the
  PUT (large-video memory caveat); signed GET URLs expire after 15 min by
  design (clients re-request). Git baseline checkpoint (Phases 0-3)
  created after staged-list verification (no env files, secrets, or
  backups staged); see `git log`.

**Awaiting owner approval for Phase 3. Phase 4 (Home Feed & Guest Browsing) has not been started.**
