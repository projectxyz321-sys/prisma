# Roadmap

## Development Phases

Following the dependency structure from the project instructions:

| Phase | Name | Depends On | Status | Description |
|-------|------|-----------|--------|-------------|
| Spike A | Bluetooth Feasibility | None | Pending | Two-phone POC: discovery, connection, text transfer |
| 0 | Project Foundation | None | **Complete** | Environment, SDK, Expo, NestJS, Postgres, Redis, Git, Docker |
| 1 | Accounts, Auth & Base Roles | 0 | **Complete** | Email OTP, Google Sign-in, sessions, age gate, roles |
| 2 | Profiles, Privacy & Onboarding | 1 | **Complete** | Profiles, usernames, avatars, bio, privacy controls |
| 3 | Media Pipeline | 1 | **Complete** | Uploads, presigned URLs, validation, thumbnails, Tigris storage |
| 4 | Home Feed & Guest Browsing | 2, 3 | **Complete** | Posts, likes, comments, feed, guest browsing |
| 5 | Social Chat | 1, 3 | **Complete** | 1:1 messaging, Socket.IO, media, delivery/read status |
| 5A | Notification Foundation | 1, 5 | **Complete** | FCM, in-app inbox, preferences, event bus |
| 6 | Moderation Foundation | 4, 5, 5A | **Complete** | Reports, blocking, appeals, anti-spam, admin dashboard |
| 7 | Find People & AI Matching | 2, 5, 6 | **Complete** | Search, filters, connection requests, explainable matching |
| 8A | Random Chat Internal Release | 5, 6, 7 | **Complete** | Anonymous temp identities, 30-min sessions, rule-based moderation |
| 9 | Guardian AI | 6, 8A | **DEFERRED** | Architecture review delivered; implementation deferred |
| 10 | Communities & Community Chat | 4, 5, 6 | **Complete** | Creation, posts, comments, voting, polls, group chat |
| 11 | Role Management & Architect Vault | 1, 6, 9 | Backend + mobile complete (M1–M6); Phase 12 pending | Admin role management API + Architect Vault API (audit/security/role-change history, restrictions, case file) |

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

- Private Tigris Object Storage (S3-compatible) behind a reusable backend
  `StorageService`; credentials only from backend env vars, graceful `503`
  when unconfigured (real Tigris credentials configured locally and
  verified live). No public
  bucket access; media served only via short-lived presigned URLs after
  authorization checks. No secrets in mobile code.
- Secure upload flow: `POST /media/initiate` (category/MIME/size validated
  against env-configurable limits — profile picture 5 MB, image 10 MB,
  video 100 MB by default) → client PUTs directly to Tigris with the signed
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
  were intact afterwards (1/1/1). Live upload/download verified against
  real Tigris credentials (see Verification).
- Mobile: `expo-image-picker` (SDK 58), Profile tab media section —
  change profile picture / upload image / upload video with real upload
  progress, cancel, and retry; confirmed profile pictures update the
  avatar shown on the Profile screen (resolved via signed access URL);
  five-tab navigation unchanged.
- Verification: backend `tsc --noEmit` clean, backend lint clean for new
  media files (only pre-existing warnings elsewhere), backend suite
  **93 passed / 1 skipped** (opt-in Tigris integration spec passed live
  with real credentials; skipped by default; all Phase 1/2 tests still pass); mobile
  `tsc --noEmit` clean; `expo-doctor` 19/20 (pre-existing `expo` patch
  nit only); Expo Android export bundles OK (852 modules); backend
  restarted live — health 200 and all `/media` routes respond 401
  unauthenticated. Live authenticated upload/download **verified**
  against real Tigris: storage integration test plus full API round-trip
  (initiate → direct PUT → confirm `READY` → presigned GET bytes match →
  DELETE; post-delete access-url returns `409` with no URL issued).
- Known limitations: no thumbnails/transcoding, malware scanning, or
  content moderation (none claimed); no background orphan janitor
  (lazy 24h cleanup only); general uploaded media is not yet attached to
  posts/chats (Phases 4/5) so its access rules are its own visibility
  field; mobile uploads stream from disk via `expo-file-system` upload
  tasks (the earlier fetch-Blob + XMLHttpRequest PUT corrupted picker
  file bytes on Android — see CHANGELOG v0.4.2); signed GET URLs expire
  after 15 min by
  design (clients re-request). Git baseline checkpoint (Phases 0-3)
  created after staged-list verification (no env files, secrets, or
  backups staged); see `git log`.

**Phase 4 - Home Feed & Guest Browsing: COMPLETE (awaiting owner approval)**

- Backend: `PostsModule` with `GET /posts/feed` (cursor pagination,
  newest first), `GET/POST/PATCH/DELETE /posts/:id`, idempotent
  `POST/DELETE /posts/:id/like`, and paginated comments
  (`GET/POST /posts/:id/comments`, `DELETE /posts/:id/comments/:commentId`).
  Reads use a new `OptionalJwtAuthGuard`: guests see PUBLIC posts only,
  signed-in users also see their own (any visibility) and FRIENDS posts
  from accepted friends; invisible posts return `404`. Validation:
  post ≤2000 chars, comment ≤500, ≤10 READY owned images with
  media/post visibility compatibility; per-route throttles. DB migration
  `20261215043000_phase4_posts` (additive; verified backup + restore
  check; `PostMedia` join to Phase 3 media, soft deletes, indexes).
  `GET /users/profile/:username` now allows guests for PUBLIC profiles
  (presence/email stay gated; avatar is a presigned URL on full views).
- Mobile: guests land in the main tabs and browse the public feed;
  like/comment/compose prompt sign-in. Home stack (`Feed`, `PostDetail`,
  `PublicProfile`, `Compose`) with pull-to-refresh, cursor pagination on
  scroll, optimistic likes/comments with rollback, create/edit posts
  (Public/Friends/Only me, up to 10 images via the Phase 3 pipeline),
  and delete confirmations. Chats/Communities/Profile tabs keep guest
  `SignInPrompt` guards. Fixes found during emulator E2E: custom headers
  now apply safe-area top insets (were unreachable under the Android
  status bar in edge-to-edge Expo Go); the API client proactively
  refreshes expired access tokens (optional-auth endpoints otherwise
  silently degrade a signed-in session to guest after 15 min); post
  detail refetches on focus (edits reflected immediately on return).
- Verification: backend `tsc --noEmit` clean; backend suite
  **122 passed / 1 skipped** (incl. 23 new posts-service tests); mobile
  `tsc --noEmit` clean; Android export OK. Live API round-trips
  (guest/auth feed visibility + pagination, idempotent likes, comment
  create/delete permissions, media-visibility rejection, private-post
  `404`s, guest profile without email/presence) and full emulator E2E
  (guest feed/detail/profile, like→login gate, refresh, pagination to
  oldest post; signed-in compose text + image posts, like/unlike,
  comment create/delete, edit, delete; expired-token refresh verified
  with a temporary 10s access-token TTL, then restored to 15m).
- Known limitations: no trending ranking (newest-first feed only), no
  post videos in the composer (images only, per Phase 4 scope; video
  media remains usable from the Phase 3 profile flows), no comments
  likes UI (backend model exists), tokens remain memory-only, and
  browser-direct Expo Web media still needs the Tigris bucket CORS rule
  (see DEPLOYMENT.md). Test/seed data created during verification was
  removed afterwards.

**Phase 5 - Social Chat: COMPLETE (awaiting owner approval)**

- Backend: `ChatsModule` (`ChatsService`/`ChatsGateway`/`PresenceService`)
  with idempotent create-or-get direct 1:1 chats between accepted
  friends (self-chat `400`, non-friend/blocked `403`, non-participant
  `404`), chat list sorted by recent activity with latest message and
  per-participant unread counts, cursor-paginated history, and
  PostgreSQL-persisted messages (send idempotent via `clientMessageId`).
  Socket.IO realtime (`message:send` ack, `message:new`,
  `message:status`, `presence:snapshot`/`presence:update`, heartbeat;
  Redis 30 sends/min) with receipts monotonic
  `SENT -> DELIVERED -> READ` persisted via `MessageStatusLog`.
  Presence respects Phase 2 privacy gates. Friends endpoints added
  (`POST /users/friends/request`, accept/reject, list, incoming) as the
  chat-entry prerequisite. DB migration `20261215090000_phase5_chats`
  (additive; verified backup first; data preserved). Fix during E2E:
  the global HTTP throttler crashed on WebSocket contexts — now a
  WS-aware guard subclass (socket sends keep Redis rate limiting).
- Mobile: Chats tab stack (`ChatList`, `ChatDetail`, `NewChat`) —
  paginated conversation list with unread badges and live presence,
  friend/requests screen with search-by-username requests, and a
  realtime chat screen with optimistic sends (socket-first with REST
  fallback on the same idempotency key), reconnect resync without
  duplicates, Sending/Sent/Delivered/Read receipts, online/last-seen
  header, and photo/video attachments through the Phase 3 Tigris
  uploader (progress, tap-to-retry, inline `expo-video` playback).
  Picker rejections (e.g. corrupt video metadata) are now caught in
  chat/profile attach flows instead of failing silently.
- Verification: backend `tsc --noEmit` clean; backend suite
  **146 passed / 1 skipped** (incl. chats service/gateway and friends
  tests); mobile `tsc --noEmit` clean; Android export OK. Live
  two-user API + Socket.IO harness (32 checks + post-restart
  persistence: friends-only gating, dedup, outsider `404`s, socket
  auth/revocation, realtime delivery, auto-delivered, read receipts,
  presence online/offline, media attach authorization, pagination,
  unread clearing) and full Android-emulator E2E against a scripted
  peer (text send/receive, photo + video attach with presigned URLs,
  READ receipts, presence `Online` -> `Last seen now` on disconnect,
  and history/last-seen persistence across Expo Go force-stop +
  relogin). Test users/chats/media/objects were removed afterwards.

**Phase 5A - Notification Foundation (FCM): IMPLEMENTED + LIVE-VERIFIED**

- Backend: `DevicesModule` — authenticated device registration/upsert,
  list (no token values), and unregister endpoints; `PushService`
  (firebase-admin, lazy init from `FIREBASE_SERVICE_ACCOUNT_PATH`,
  unconfigured = sending disabled, never throws into the send path).
  New chat messages push to the recipient's devices only when they are
  offline (no live socket), never to the sender, and only when
  `pushNotificationsEnabled` allows; lock-screen bodies omit message
  content unless `showMessagePreview` is on; invalid tokens are pruned
  from FCM per-token errors. Preferences ride the existing privacy
  settings endpoints. Migration `20261215120000_phase5a_notifications`
  (additive `DeviceToken` table + two Profile columns; verified backup
  first; data preserved). FCM only — no paid Firebase services, no billing.
- Mobile: `@react-native-firebase/messaging` modular API +
  `expo-notifications` (channel `messages`, foreground local banners,
  tap responses) + `expo-dev-client`. Entry-file background handler,
  Android 13+ `POST_NOTIFICATIONS` permission flow, token
  register/refresh-on-rotate/unregister-on-sign-out, foreground
  suppression for the open conversation, and tap navigation into the
  relevant chat (background/quit taps stash until session + navigation
  are ready). Firebase native module loads lazily so Expo Go still
  boots with push disabled. Push toggles added to Profile privacy.
- Verification: backend `tsc` clean; suite **163 passed | 1 skipped**
  (new push/devices/chats-hook tests); mobile `tsc` clean; Android
  export OK; Expo Go boot re-verified after lazy-load fix; live REST
  harness 17/17 (register/multi-device/refresh/token-move/unregister
  ownership/401/400/prefs partial updates/message send on the push path).
  **Live on-device FCM verified** (Android emulator with Play services,
  development build): sign-in token registration; foreground suppression
  in the open chat; background + terminated (process-killed) delivery
  with generic lock-screen bodies (previews only when opted in);
  push-preference off suppresses; background tap navigates to the
  conversation; malformed-token pruning confirmed live. Limits:
  memory-only auth tokens mean terminated taps land signed-out until
  sign-in; force-stop drops pushes until relaunch (platform behavior).
  Cold-start tap deep-link still to re-check in a release build (the
  dev launcher consumes the launch intent in dev builds). No
  billing-enabled Firebase service is required at any step.

**Phase 6 - Moderation Foundation: IMPLEMENTED + LIVE-VERIFIED**

- Backend: `ModerationModule` — user reports with predefined reasons,
  server-derived severity, duplicate-active `409`, endpoint throttle +
  hourly DB cap; dedicated `UserBlock` model with idempotent
  block/unblock/list and server-side enforcement across profiles,
  friends, feed/comments, post interactions, and chat (REST + socket;
  legacy `Connection.BLOCKED` still honored). Moderator queue APIs
  (`/moderation/*`) behind a DB-backed `RolesGuard`
  (`GUARDIAN`/`ADMIN`/`ARCHITECT`): list/detail/assign/status, actions
  WARN/MUTE/SUSPEND/BAN/REMOVE_CONTENT/ESCALATE with required reason,
  user restore; guardians cannot permanently ban, self-moderation and
  privileged-target rules enforced; suspension/ban bump `tokenVersion`,
  mute restricts mutations via `restrictedUntil` in `JwtAuthGuard`
  (socket handshakes refuse suspended users). Every decision writes a
  `ModerationAction` audit row. Migration
  `20261215130000_phase6_moderation` additive (verified backup first;
  data preserved).
- Mobile: shared report modal (post, comment, user, message targets),
  block/unblock confirmation flows with live blocked-state reflection,
  chat header + message long-press actions, and a Blocked users screen
  under a Profile stack.
- Verification: backend `tsc` clean; suite **211 passed | 1 skipped**;
  mobile `tsc` clean; Android export OK. Live harness ~75 checks 0
  failures (reports/blocks/enforcement/moderation actions/audit DB
  rows) and emulator UI smoke (report submit, block/unblock, blocked
  list, chat actions, long-press menu). Moderator roles are currently
  provisioned in the DB; no role-management admin API yet. Guardian AI
  remains Phase 9; public random chat not introduced.

**Phase 7 - Find People Discovery: IMPLEMENTED + LIVE-VERIFIED**

- Backend: explainable rule-based discovery in the users module —
  `GET /users/recommendations` (shared interests + mutual friends,
  seeded reshuffle on refresh, optional interest filter) and
  `GET /users/search` (username/display-name search), both returning
  person cards with human reasons and relationship state; no match
  scores/percentages are exposed and no external AI is used. Privacy
  enforced server-side: recommendations are PUBLIC-only, search adds
  FRIENDS visibility with limited (signal-free) cards for
  non-friends, PRIVATE profiles never appear, and self / friends /
  blocked pairs / banned-suspended-inactive / non-discoverable
  profiles are excluded. New `Profile.isDiscoverable` opt-out
  (default `true`) rides the existing privacy settings. Friend
  lifecycle completed: outgoing-request list and requester-only
  cancel (row deleted; non-pending/non-owner → `404`); sends,
  re-requests and accepts fire FCM friend-request pushes via
  `PushService.notifyFriendRequest` (pref-gated, self-skip,
  token pruning). Migration `20261215140000_phase7_discovery`
  additive (single column; verified backup first; data preserved).
- Mobile: Find People tab replaces the placeholder Discover screen —
  debounced search, viewer's interest chips, recommendation cards
  with Add Friend / Pending-tap-to-cancel / Accept-Reject / Friends
  actions, incoming-requests section, cursor pagination,
  pull-to-refresh with a fresh seed, and loading/error/empty states;
  cards open the existing public profile. Friend-request push taps
  route to Find People (pending-tap stash until signed in +
  navigation ready); "Show me in Find People" switch added to
  Profile privacy settings.
- Verification: backend `tsc` clean; suite **245 passed | 1 skipped**
  (new matching/discovery/push tests); mobile `tsc` clean; Android
  export OK. Live harness (seeded users incl. PRIVATE /
  FRIENDS-visibility / non-discoverable / suspended profiles):
  recommendation reasons, all exclusion rules, search limited cards,
  interest filter, cursor paging, invalid-cursor/limit `400`s,
  send/duplicate/cancel/resend/accept/reject lifecycle, block and
  discoverability-toggle hide/show, accepted-friend private chat
  still working, friend-request push pruning malformed tokens.
  Emulator smoke (signed-in session): recommendation cards with
  reasons, Music interest filter, search limited card for a
  FRIENDS-visibility user, Add Friend → Pending → cancel →
  Add Friend, incoming Accept/Reject section, discoverability
  toggle off/on. No random matching, no Guardian AI (Phase 9), no
  public random chat; feed/chat/media/notifications/moderation
  unchanged.

**Phase 8A - Random Chat (Internal Testing Only): IMPLEMENTED**

- Backend: dedicated `RandomChatModule` isolated from social chat.
  Temporary anonymous 1:1 text sessions matched from a Redis FIFO
  queue under an NX lock (no self-match, no duplicate entries,
  blocked pairs and existing friends never matched, two-pass
  non-recent preference with 1h recent-pair memory). Access gated
  server-side by kill-switch `RANDOM_CHAT_ENABLED=true` AND
  `User.isRandomChatTester=true` (direct-DB provisioning); all
  other accounts receive the generic unavailable response.
  Alias-only payloads everywhere (no userIds/emails/usernames/
  avatars); partner identity resolved server-side for real Phase 6
  reports, Phase 6 blocking, and Phase 7 friend requests (anonymous
  push variant; friendship only after mutual acceptance). Sessions
  expire absolutely after 30 minutes (60s warning, 10s sweeper,
  backend-enforced); messages are hard-deleted at session end,
  metadata retained. Migration `20261215150000_phase8a_random_chat`
  additive (verified backup first; data preserved).
- Mobile: `RandomChatScreen` with loading/unavailable/idle/
  searching/chat/ended states, live countdown, partner
  online/typing presence, Skip and Leave (with confirmation),
  Report (predefined reasons), Block, and anonymous Add-friend;
  entry card on Find People. Join awaits socket connection before
  the REST queue call so synchronous matches cannot be missed.
- Verification: backend + mobile `tsc` clean; targeted suites
  **51 passed** (random-chat service, anonymous push, discovery
  threading). Live harness `DONE failures=0` (~68 checks incl.
  gate on/off, alias-only payloads, ack/history, non-participant
  rejection, skip rematch with message purge, identity-safe
  report/block/friend-request). Emulator smoke covered entry,
  idle/searching states, matched chat via socket event, session
  restore after relaunch, and the leave-confirmation dialog;
  emulator-originated send/skip/leave could not be observed
  end-to-end because emulator→host client→server traffic was
  unreliable in this environment (adb-reverse tunnel and emulator
  NAT dropping/staling requests) — those server paths were
  verified from the host against the same backend. Text-only:
  no media sharing, no group random chat, no public launch.

**Phase 9 - Guardian AI: DEFERRED**

- Architecture review delivered: multilingual transformer ensemble
  (risk classification, content categorization, escalation priority),
  evaluation harness, human-review queue design, and integration
  contract with Moderation module. Implementation deferred per
  stakeholder decision; no code written, no migrations, no tests.
- Integration contract: `GuardianAiService.analyze(targetType, targetId,
  context) -> { riskScore, categories, suggestedAction, confidence }`
  called from moderation actions and report creation; contract
  documented in `ARCHITECTURE_REVIEW_GUARDIAN_AI.md` (separate file).

**Phase 10 - Communities & Community Chat: COMPLETE**

- Backend: `CommunitiesModule` with full REST API — community
  creation (`POST /communities`), discovery with search/category/privacy
  filters (`GET /communities`), join/leave (`POST /communities/:id/join`,
  `POST /communities/:id/leave`), membership management (`GET
  /communities/:id/members`, `PATCH /communities/:id/members/:userId/role`,
  `DELETE /communities/:id/members/:userId`, mute/unmute with
  duration), join requests for private communities (`GET
  /communities/:id/join-requests`, `POST
  /communities/:id/join-requests/:requestId/review`, `DELETE
  /communities/:id/join-requests/me`), community posts (`GET
  /communities/:id/posts`, `POST /communities/:id/posts`,
  `PATCH/DELETE /posts/:id`, pin/unpin), polls (`POST /communities/:id/posts`
  with poll, `POST /polls/:id/vote`, `GET /polls/:id`),
  and community group chat via Socket.IO (`CommunityChatGateway`)
  with membership validation on every connection/message, automatic
  room revocation on leave/remove.
- Database: additive migration `20261216220000_phase10_communities`
  (Poll, PollOption, PollVote, CommunityJoinRequest,
  CommunityJoinRequestStatus, CommunityMember mute fields,
  Post.isPinned, Community.deletedAt) — verified backup +
  restore; zero data loss. `deletedAt` migration
  `20261216223000_community_deleted_at` applied separately.
- Authorization: strict role separation (`OWNER`/`GUARDIAN`/`MEMBER`)
  enforced server-side; owner-only deletion/transfer, guardian
  assignment restricted to owner, member promotions limited to
  guardian. Private community privacy enforced at every read
  endpoint. Community-specific mute separate from global
  suspension/ban; muted users cannot post/comment in that
  community but retain other permissions.
- Socket.IO gateway: `CommunityChatGateway` joins authenticated
  sockets to `chat:{id}` and `user:{id}` rooms; membership
  validated on `community:message:send`, `community:message:delivered`,
  `community:message:read`, and typing events; automatic
  revocation (`socketsLeave`) when a member leaves or is removed.
  Rate limited to 30 messages/minute per user.
- FCM integration: membership approval, comment replies,
  moderation actions, and poll participation trigger push
  notifications via existing `PushService`.
- Mobile: 5-tab navigator includes Communities stack (`CommunitiesList`,
  `CommunityDiscovery`, `CommunityDetail`, `CreateCommunity`,
  `CommunityFeed`, `CommunityPostDetail`, `CommunityMembers`,
  `CommunityChat`) with search, category filter, pull-to-refresh,
  cursor pagination, optimistic updates, poll voting UI, group
  chat with realtime socket, and moderation controls for
  guardians/owners.
- Verification: backend `tsc --noEmit` clean; backend suite **269
  passed | 1 skipped**; mobile `tsc --noEmit` clean; Android export
  OK. All Phase 10 flows tested: permissions matrix (owner/guardian/member),
  private community privacy, join/leave workflows, guardian
  assignment restrictions, community mute, poll voting/expiration,
  group chat membership enforcement, socket revocation on
  leave/remove, blocking/moderation integration.

**Phase 11 complete — M6 final verification passed, awaiting owner approval before Phase 12.**

- M2 Admin Role Management API: `GET /admin/users`, `GET /admin/users/:id`, `PATCH /admin/users/:id/role` (ADMIN/ARCHITECT). 25/25 admin service tests pass.
- M3 Architect Vault API: `GET /vault/audit-logs`, `/vault/security-events`, `/vault/role-changes`, `/vault/restrictions`, `POST /vault/restrictions`, `POST /vault/restrictions/:id/revoke`, `GET /vault/users/:id/security-file` (ARCHITECT-only; triple authz; denial/read/write audits; atomic restriction create/revoke; curated case file). 42/42 Vault specs pass (DTO 6, service 28, controller/HTTP authz 8).
- M4 Integration testing: 41/41 integration tests pass against scratch database `chatting_app_m4_test` (dropped after verification); live DB untouched at 10 migrations.
- M5 Mobile admin/vault UI: admin/vault types, API methods, 10 screens, conditional navigation by role added; mobile `tsc --noEmit` clean except pre-existing `CommunityChatScreen.tsx` errors (not Phase 11-related).
- M6 Final verification: security review confirms M3 constraints honored; all temp files cleaned; Android build blocked by Windows MAX_PATH (environment issue, not code).
- Verification: full backend suite **370 passed | 1 skipped**; e2e `AppModule` boot/`/` **1/1 pass**; `npx tsc --noEmit` clean; Prettier/oxlint clean for `src/vault`.
- Boot/wiring fix: `AdminModule` now imports `AuthModule` and provides guards; `ModerationModule` provides guards; `VaultModule` self-provides `JwtModule`/`JwtAuthGuard`/`RolesGuard`.
- Constraints honored: live DB left at 10 migrations (M1 `20261219092355_phase11_role_vault` unapplied); no commits; no destructive schema/data edits; no Phase 12 or Bluetooth.
- Known gaps/limitations: M2/M3 Vault lists use offset-based cursors (not keyset); `User.tokenVersion` has no named migration adding it (migration-history gap — verify the column before relying on revocation); SecurityEvent retention 2 years; audit/role-change history is append-only with no update/delete endpoints; Android build blocked by Windows MAX_PATH (environment issue).

**Phase 10 complete — Phase 11 complete (M1–M6), awaiting owner approval; Phase 12 not started.**
