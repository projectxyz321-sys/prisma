# Changelog

## v0.4.0 - Phase 3: Media Infrastructure (2026-12-13)

### Git / security preflight
- Audited git status and `.gitignore`: closed the `.env.*` gap (all env
  variants at every level now ignored; only `.env.example` committed),
  added keystore/key/cert patterns; verified no real secrets in code
  (only a fake mock test key). Baseline commit skipped at owner direction
  (no git identity configured yet).

### Database
- New `Media` model (`ownerId`, unique `key`, `category`, `visibility`,
  `mimeType`, `sizeBytes`, `originalFileName`, `setAsAvatar`, `status`,
  `confirmedAt`, timestamps) with enums `MediaCategory`,
  `MediaStatus`, `MediaVisibility`; `User.media` relation
- `Profile.avatarMediaId` (unique FK to Media, `onDelete: SetNull`) added;
  legacy `avatarUrl` preserved (Phase 3 uploads store the object key;
  legacy http(s) values untouched)
- Prisma client regenerated. Schema applied via committed migration
  `20261213140000_phase3_media` (`prisma migrate deploy`; no
  `--accept-data-loss`, no reset) after a verified backup + restore
  check; existing users/profiles/sessions intact (1/1/1)

### Backend
- `StorageService`: reusable Cloudflare R2 (S3-compatible) client —
  presigned PUT/GET (15 min), HEAD, ranged prefix GET, delete; private
  bucket only, credentials from backend env exclusively, graceful `503`
  when env values are placeholders/unconfigured
- Media APIs: `POST /media/initiate`, `POST /media/:id/confirm`,
  `GET /media`, `GET /media/:id`, `GET /media/:id/access-url`,
  `DELETE /media/:id` — all authenticated; server-generated keys;
  category MIME allowlists and env-configurable size limits (profile
  picture 5 MB, image 10 MB, video 100 MB defaults); confirm verifies
  existence, exact size, content type and magic bytes server-side
  (mismatch = object deleted + `FAILED`); ownership checks throughout;
  authorization-aware access (owner; current avatar follows profile
  visibility PUBLIC/FRIENDS/PRIVATE; general media follows its stored
  visibility); soft delete with avatar cleanup; lazy stale-pending
  cleanup; per-route throttles (initiate 20/min, confirm 60/min,
  delete 30/min)
- Fixed live-startup DI bug found on restart: `MediaModule` now imports
  `AuthModule` so `JwtAuthGuard` resolves `JwtService`
- Dependencies: `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`

### Mobile
- `expo-image-picker` (SDK 58) + app.json picker plugin
- `mediaUpload` service: pick image/video/profile picture → backend
  initiate → direct PUT to R2 via XMLHttpRequest with real progress,
  cancellation (abort), and retry (re-uploads the same picked file)
- Profile tab: avatar displayed via signed access URL (legacy http(s)
  avatars still supported), "Change profile picture" / "Upload image" /
  "Upload video" with progress bar and uploaded-image preview; five-tab
  navigation unchanged

### Verification
- Backend: `tsc --noEmit` clean; oxlint clean in new media files; suite
  **92 passed / 1 skipped** (39 new tests: storage, upload authorization,
  invalid MIME/size, magic-byte/size/content-type rejection, ownership
  and visibility access matrix, avatar set/delete; 1 opt-in R2
  integration test skipped without real credentials/flag; all Phase 1/2
  tests pass)
- Mobile: `tsc --noEmit` clean; `expo-doctor` 19/20 (pre-existing expo
  patch nit); Android `expo export` bundles OK (852 modules)
- Live backend restart: health 200, all `/media` routes 401
  unauthenticated. Authenticated end-to-end R2 upload **not** verified:
  needs real R2 credentials (placeholders in `.env`); authenticated
  initiate returns `503` and `GET /media` returns `200 []`
- Not implemented (not claimed): thumbnails/transcoding, malware
  scanning, content moderation, background orphan janitor

## v0.3.0 - Phase 2: Profiles, Privacy & Onboarding (2026-12-12)

### Database
- `Profile`: added `interests String[]`, `profileVisibility`,
  `friendRequestPermission`, `onlineStatusVisibility`,
  `lastSeenVisibility`, `onboardingCompletedAt` (privacy stored directly on
  the 1:1 Profile; no separate privacy table)
- `User`: added `lastSeenAt` for presence tracking
- New enums: `ProfileVisibility (PUBLIC/FRIENDS/PRIVATE)`,
  `VisibilityScope (EVERYONE/FRIENDS/NOBODY)`
- Schema synced with `prisma generate` + `db push`

### Backend
- Case-insensitive normalized usernames with reserved-name blocking;
  `POST /users/check-username` returns `{ available }`
- Profile create/update extended with `avatarUrl` and `interests`
  (trimmed, de-duplicated case-insensitively, max 20)
- `GET/PATCH /users/me/privacy` and `POST /users/me/complete-onboarding`
  (sets `onboardingCompletedAt` once)
- `GET /users/profile/:username` is now authenticated and privacy-aware:
  owner full view, `PUBLIC` full, `FRIENDS` full only for accepted
  connections, `PRIVATE` limited card otherwise; location/gender/email and
  presence additionally gated by per-field flags and scopes
- Auth guard best-effort refreshes `lastSeenAt` (throttled to 1/minute)

### Mobile
- Typed API client (`src/services/api.ts`) with Bearer auth and one-shot
  401 refresh-and-retry; base URL from `EXPO_PUBLIC_API_URL`
  (Android emulator `10.0.2.2` / iOS simulator `localhost` defaults)
- `AuthContext` with in-memory tokens (no new dependencies; app restart
  signs out — persistence is a follow-up)
- Email-OTP login screen (send → 6-digit verify, resend, optional 18+
  confirmation)
- 3-step onboarding (profile basics + live username check → interests →
  privacy preferences), gated at the app root before the 5-tab navigator
- Profile tab wired to the real API: shows own profile, edits privacy
  settings, logout / logout-all

### Verification
- Backend: `tsc --noEmit` clean; 53/53 unit tests passed (5 files,
  including 26 new Phase 2 users-service tests)
- Mobile: `tsc --noEmit` clean; `expo export` (Android) bundles OK
- Live smoke tests: health endpoints 200, unauthenticated profile/privacy
  endpoints 401, username availability (free/reserved/case-insensitive),
  and a full authenticated profile → onboarding → privacy viewer-matrix
  flow (throwaway users deleted after the test)
- Known limitations: no avatar file upload yet (`avatarUrl` string only,
  Phase 3), no token persistence across app restarts, Google OAuth still
  a placeholder, single-device logout leaves the access token valid until
  its 15-minute expiry (logout-all revokes immediately)

## v0.2.0 - Phase 1: Accounts, Authentication & Base Roles (2026-12-12)

### Backend
- Email OTP auth: 6-digit codes hashed in Redis (10-min expiry, 60s resend
  cooldown, max 5 failed attempts, capped resends), delivered via Brevo;
  delivery failure rolls back OTP state with no account/session created
- JWT access (15 min) + rotating session-backed refresh (7 days) tokens;
  logout deletes the session, logout-all deletes all sessions and bumps
  `tokenVersion` to revoke outstanding access tokens immediately
- Custom `JwtAuthGuard` (active/not-banned + token-version check) and
  sanitized user responses
- Google OAuth remains a placeholder pending real verification
- Live-verified: real OTP email delivery, single-use OTP, Redis cleanup,
  session creation

## v0.1.0 - Project Foundation (2026-12-10)

### Infrastructure
- Project repository initialized with Git
- Docker Compose: PostgreSQL 15 (port 5432) + Redis 7 (host port 7379)
- Prisma schema with complete data model (User, Profile, Post, Chat, Message, Community, Report, Subscription, Event, Marketplace, FaceOff, SecurityEvent, AuditLog, NearbyReport)
- Prisma migrations applied (`20261209193316_init`)

### Backend (NestJS + TypeScript)
- Modular architecture: ConfigModule, AuthModule, UsersModule, PrismaService
- Global ValidationPipe, CORS configuration
- Health endpoints: `GET /`, `/health`, `/auth/health`, `/users/health`
- Public route decorator for unauthenticated endpoints
- TypeScript compilation passes (strict mode)

### Mobile (Expo + React Native + TypeScript)
- Bottom tab navigation (5 tabs: Home, Discover, Chats, Communities, Profile)
- 5 placeholder screens implemented
- Expo SDK 58 with all dependencies aligned (20/20 expo-doctor checks passed)
- React Navigation 7 with bottom tabs

### Android SDK
- Installed: API 34, Build-Tools 36.1.0/37.0.0, Platform-Tools, Emulator
- ANDROID_HOME, JAVA_HOME, PATH configured permanently (User scope)
- adb 1.0.41, emulator 37.3.10.0 verified

### Documentation (15 files)
- PROJECT_OVERVIEW, ARCHITECTURE, ROADMAP, DATABASE_DESIGN, API_DOCUMENTATION
- SECURITY, PRIVACY, AI_EVALUATION, BLUETOOTH_TEST_REPORT
- EXTERNAL_INTEGRATIONS, DEPLOYMENT, TESTING, USER_GUIDE, CHANGELOG, DECISIONS

### Environment
- `.env.example` with all required variables
- `.env` created (needs real credentials)
- `.gitignore` protects all secrets

## Upcoming

- Phase 4: Home Feed & Guest Browsing (not started; awaiting Phase 3 owner approval)
- (See docs/ROADMAP.md for complete phase list)
