# Changelog

## v1.0.0 - Phase 10: Communities & Community Chat (2026-12-17)

- Backend (`CommunitiesModule`): full Reddit-like community system
  with strict role separation (`OWNER`/`GUARDIAN`/`MEMBER`).
  - Community CRUD: `POST /communities` (create, unique handle
    validated), `GET /communities` (search q, category, isPrivate,
    cursor pagination), `GET /communities/:id`,
    `PATCH /communities/:id` (owner/guardian), `DELETE
    /communities/:id` (owner only). Private communities require
    owner/guardian approval to join.
  - Membership: `POST /communities/:id/join` (auto-approve public,
    pending for private), `POST /communities/:id/leave`,
    `GET /communities/:id/members` (role filter, pagination),
    `PATCH /communities/:id/members/:userId/role` (owner: member↔guardian),
    `DELETE /communities/:id/members/:userId` (owner/guardian remove),
    mute/unmute with duration (`POST/DELETE
    /communities/:id/members/:userId/mute`). Community-specific
    mute is separate from global suspension/ban.
  - Join requests (private): `GET /communities/:id/join-requests`
    (guardian/owner, status filter), `POST
    /communities/:id/join-requests/:requestId/review` (APPROVE/REJECT),
    `DELETE /communities/:id/join-requests/me` (requester cancel).
  - Community posts: `GET /communities/:id/posts` (cursor, pinned
    included), `POST /communities/:id/posts` (text, images, optional
    poll), `PATCH/DELETE /posts/:id` (author or moderator),
    pin/unpin (`POST/DELETE /posts/:id/pin` — guardian/owner).
  - Polls: created embedded in posts; `POST /polls/:id/vote`
    (idempotent, `PollVote` unique per poll+user), `GET /polls/:id`
    (results with counts, voter flag, expiration).
  - Group chat: `GET /communities/:id/chats` (community chat room),
    Socket.IO `CommunityChatGateway` — membership validated on every
    connection/message/delivered/read/typing event; automatic room
    revocation on leave/remove; rate limit 30 msg/min/user.
  - FCM: approval, comment replies, moderation actions, poll votes
    trigger push via existing `PushService`.
  - Authorization: owner-only delete/transfer; guardian assignment
    restricted to owner; member↔guardian promotion by guardian only;
    private community privacy at every read endpoint.
  - Migration `20261216220000_phase10_communities` (Poll, PollOption,
    PollVote, CommunityJoinRequest, CommunityJoinRequestStatus,
    CommunityMember mute fields, Post.isPinned) — additive, backup
    verified. `deletedAt` migration `20261216223000_community_deleted_at`
    applied separately.
- Mobile: Communities stack in 5-tab navigator (`CommunitiesList`,
  `CommunityDiscovery`, `CommunityDetail`, `CreateCommunity`,
  `CommunityFeed`, `CommunityPostDetail`, `CommunityMembers`,
  `CommunityChat`) with search, category filter, pull-to-refresh,
  cursor pagination, optimistic updates, poll voting UI, realtime
  group chat (socket), moderation controls for guardians/owners.
- Verification: backend `tsc` clean, suite **269 passed | 1 skipped**;
  mobile `tsc` clean; Android export OK. Permissions matrix
  (owner/guardian/member), private privacy, join/leave, guardian
  restrictions, mute, poll vote/expiry, chat membership enforcement,
  socket revocation, blocking/moderation integration all tested.

## v0.9.0 - Phase 8A: Random Chat (Internal Testing Only) (2026-12-16)

- Backend (`RandomChatModule`, isolated from social chat):
  temporary anonymous 1:1 text chat for authorized internal testers
  only. Access is backend-controlled by two gates that must both
  pass: kill-switch env `RANDOM_CHAT_ENABLED=true` (default off) and
  per-account `User.isRandomChatTester=true` (provisioned directly
  in the DB; no provisioning API). Ordinary/gate-off accounts get
  `GET /random-chat/status` → `available:false` and join attempts
  `403 Random Chat is currently unavailable.` (generic, no gate
  details leaked). Checked at queue join and rechecked on every
  message send.
  - Redis-backed FIFO queue + matching under an NX lock: no
    self-match, single queue entry per user, two-pass selection
    preferring non-recent partners (1h recent-pair memory, falls
    back to recent when no alternative waits). Blocked pairs and
    existing `ACCEPTED` friends are never matched; banned,
    suspended, restricted, inactive and non-tester accounts cannot
    queue. Sessions expire absolutely 30 minutes after match
    (60s warning event, 10s sweeper, backend-enforced end).
  - Anonymity: server-generated aliases only. No userIds, emails,
    usernames or avatars in REST or Socket.IO payloads; the partner
    identity is resolved server-side for report/block/friend-request.
    Friend requests from random chat reuse the Phase 7 flow (mutual
    acceptance required for permanent friendship) with an anonymous
    push variant (title `Random Chat`, generic body, no `senderId`).
  - Retention: messages exist only for the live session and are
    hard-deleted at end (leave/skip/block/expiry); session metadata
    (aliases/participants/timestamps/end reason) is retained so
    reports and friend-request conversion keep working.
  - Dedicated `RandomChatSession`/`RandomChatMessage` tables
    (legacy social `Chat` anonymous fields untouched). Migration
    `20261215150000_phase8a_random_chat` purely additive, applied
    with `prisma migrate deploy` after verified backup
    (`backups/chatting_app_pre_phase8a_random_20261216_000411.dump`);
    existing data preserved.
  - REST: `GET /random-chat/status`, `POST|DELETE /random-chat/queue`,
    `GET /random-chat/session/current`,
    `GET /random-chat/session/:id/messages`,
    `POST .../leave|skip|report|block|friend-request` (throttled;
    membership enforced on every call; post-end sends rejected).
    Socket (default namespace): `random:join-queue`,
    `random:leave-queue`, `random:message:send`, `random:typing`,
    `random:leave`, `random:skip`; emits `random:matched`,
    `random:session`, `random:queue-status`, `random:message`,
    `random:message:ack`, `random:partner-disconnected/-reconnected`,
    `random:expiring`, `random:session-ended`.
- Mobile: `RandomChatScreen` (loading/unavailable/idle/searching/
  chat/ended states, alias-only header, live 30-minute countdown,
  partner online/typing indicators, Skip/Leave with confirmations,
  Report with predefined reasons, Block, anonymous Add-friend),
  entered from a Random Chat card on Find People. Join now awaits
  socket connection before the REST queue call so a synchronous
  match event can never be missed. Guest users see a sign-in prompt.
- Verification: backend + mobile `tsc` clean; targeted suites
  **51 passed** (random-chat service, anonymous push, discovery
  threading). Live harness `DONE failures=0` (~68 checks: gate on/off,
  tester vs ordinary vs unauthenticated, alias-only payloads, ack/
  history, non-participant 404, skip rematch + message purge,
  identity-safe report/block/friend-request). Kill-switch verified
  separately (tester + env off → `enabled:false`, join `403`).
  Emulator smoke: entry/idle/searching states, matched chat via
  socket event, session restore after relaunch, leave confirmation
  dialog. Limitation: emulator→host client→server data (REST POSTs
  and socket emits) was unreliable in this environment (adb-reverse
  tunnel and emulator NAT both dropped/stalled traffic), so
  emulator-originated send/skip/leave could not be observed
  end-to-end; those server paths were verified from the host
  against the same backend (matches, message persistence + acks,
  leave/skip endings). Text-only; no media, no group chat, no
  public launch, Guardian AI (Phase 9) not started. Changes left
  uncommitted per owner instruction.

## v0.8.0 - Phase 7: Find People Discovery (2026-12-15)

- Backend (`UsersModule` discovery + friend-request completion):
  explainable rule-based matching, no paid/external AI and no
  exposed match scores/percentages.
  - Recommendations (`GET /users/recommendations?interest=&seed=&limit=&cursor=`,
    throttle 30/min): PUBLIC + discoverable profiles only; excludes
    self, existing friends, blocked pairs (either direction) and
    inactive/banned/suspended accounts. Candidate pool merges up to
    300 interest-matching (`hasSome` viewer interests) + 300 recent
    profiles. Internal rank shared-interests ×10 + mutual friends
    ×3 plus seeded jitter (refreshed via `seed`); cards carry
    `sharedInterests`, `mutualFriends`, human `reasons` (e.g. "You
    both like Programming."), `relationship`
    (`NONE`/`OUTGOING_PENDING`/`INCOMING_PENDING`/`FRIENDS`) and
    `connectionId`.
  - Search (`GET /users/search?q=&interest=&limit=&cursor=`,
    throttle 30/min): username/display-name contains match over
    PUBLIC + FRIENDS visibility (discoverable, active). FRIENDS-
    visibility non-friends get limited cards with empty
    signals/reasons; PRIVATE never appears. Invalid cursor → `400`.
  - Friend requests completed: `GET /users/friends/requests/outgoing`
    and `DELETE /users/friends/requests/outgoing/:connectionId`
    (requester-only cancel of a `PENDING` request; row deleted so
    either side can re-request; otherwise `404 Friend request not
    found.`). Existing send semantics unchanged (pending idempotent,
    reverse-pending auto-accept, rejected re-request flips
    direction). New sends/accepts fire
    `PushService.notifyFriendRequest` (never throws, self-skip,
    respects `pushNotificationsEnabled`, prunes invalid tokens;
    data `{type:'friend-request', kind, senderId, connectionId}`).
  - Privacy: new `Profile.isDiscoverable` (default `true`) on the
    existing privacy endpoints gates both discovery surfaces.
  - Migration `20261215140000_phase7_discovery` additive (single
    column), verified backup first
    (`backups/chatting_app_pre_phase7_discovery_20261215_231028.dump`),
    applied with `prisma migrate deploy`; data preserved. Discovery
    reuses `Profile.interests`, visibility enums, `Connection` and
    `UserBlock` — no new tables.
- Mobile: Find People tab (Discover stack: `FindPeople` +
  `PublicProfile`) with 400ms-debounced search, interest chips from
  the viewer's profile, person cards (Add Friend / Pending — tap to
  cancel / Accept-Reject / Friends), incoming-requests section,
  cursor pagination with pull-to-refresh (fresh seed), and
  loading/error-retry/empty states; guests see a sign-in prompt.
  Friend-request push taps route to Find People with a pending-tap
  stash (`flushPendingFriendRequestTap`) until session + navigation
  are ready. "Show me in Find People" switch in Profile privacy.
- Verification: backend `tsc` clean, suite **245 passed | 1 skipped**
  (new `matching.spec.ts`, `discovery.spec.ts`, push
  friend-request tests); mobile `tsc` clean; Android export OK.
  Live harness against seeded PUBLIC/PRIVATE/FRIENDS/non-discoverable/
  suspended users (reasons, exclusions, limited cards, filters,
  paging, lifecycle, block + opt-out hide/show, chat regression,
  token pruning) and emulator smoke (cards, filter, search,
  send→pending→cancel, incoming reject, discoverability toggle).
  Seeded test users removed afterwards; no later phase started.

## v0.7.0 - Phase 6: Moderation Foundation (2026-12-15)

- Backend (`ModerationModule`): reporting + blocking + guarded
  moderation queue with audit trail.
  - Reports (`POST /reports`, `GET /reports/me`): predefined reasons
    only (`SPAM`...`OTHER`, description max 500); severity derived
    server-side (e.g. `SELF_HARM` → CRITICAL); self/own-content reports
    rejected; duplicate active report by same reporter+target returns
    `409`; endpoint throttle 10/min plus 20/hour DB-backed cap.
  - Blocking (`POST`/`DELETE /users/:userId/block`,
    `GET /users/me/blocked`): new `UserBlock` model (unique pair,
    cascade FKs) — distinct from legacy `Connection.BLOCKED`, which
    chat checks still honor. Idempotent block; unblock of a non-block
    is `404`. Enforcement is server-side in users/posts/chats: blocked
    profiles `404`, no friend requests/accepts, blocked authors hidden
    from feed/comments, post detail/likes/comments `404`, chat create
    and message sends (REST + Socket.IO) rejected. Deduplicated
    `getHiddenUserIds` (both directions) drives feed/profile filtering;
    guarded by presence of an optional `BlocksService` so existing
    module wiring/tests keep working.
  - Moderator APIs (`GET /moderation/reports`,
    `GET /moderation/reports/:id`, `PATCH .../assign`,
    `PATCH .../status`, `POST .../actions`,
    `POST /moderation/users/:userId/restore`): `RolesGuard` reads the
    role from the DB (never the token) for `GUARDIAN`/`ADMIN`/
    `ARCHITECT`; `ELITE*` confer nothing. Actions
    `WARN`/`MUTE`/`SUSPEND`/`BAN`/`REMOVE_CONTENT`/`ESCALATE` with
    required reason; guardians cannot permanently ban; self-moderation
    and non-ARCHITECT actioning of ADMIN/ARCHITECT accounts are `403`.
    `MUTE` sets `restrictedUntil` (guard blocks mutating requests with
    `403`, exempting refresh/logout/devices; suspended users degrade
    to guest on optional-auth and are refused socket handshakes);
    `SUSPEND`/`BAN` set `suspendedUntil`/`isBanned` and bump
    `tokenVersion` for immediate revocation; `REMOVE_CONTENT`
    soft-deletes posts/comments, hard-deletes messages; `ESCALATE`
    raises severity one tier. Dismissals and restores are audited;
    every decision appends a `ModerationAction` row.
  - Migration `20261215130000_phase6_moderation` additive (`UserBlock`
    table, `User.suspendedUntil`/`restrictedUntil`,
    `Report.assignedToId`/`updatedAt`, `ActionType.DISMISS`/`RESTORE`),
    verified backup first (`backups/chatting_app_pre_phase6_moderation_20261215_211936.dump`),
    applied with `prisma migrate deploy`; data preserved. Two live-run
    fixes: `JwtAuthGuard` catch-all no longer converts the restricted
    `403` into a generic `401`, and self-moderation is `403`
    (matching the other authorization guards). `ModerationModule`
    imports `AuthModule` via `forwardRef` (guard `JwtService` DI).
- Mobile: shared `ReportModal` (required reason radio list, optional
  description, inline server errors) wired into public profiles
  (Report user), post detail (header Report for non-owners, per-comment
  Report), and chat (header Report/Block, message long-press
  Report/Block menu). Shared `confirmBlockUser`/`confirmUnblockUser`
  Alert flows (`src/utils/blocking.ts`); profile actions reflect live
  blocked state. New `BlockedUsersScreen` (list + unblock, refresh on
  focus, empty state) under a `ProfileStack` with a "Blocked users"
  entry in Profile privacy. API client: `createReport`,
  `listBlockedUsers`, `blockUser`, `unblockUser`, `listMyReports`.
- Verification: backend `tsc` clean; suite **211 passed | 1 skipped**
  (new blocks/reports/moderation services, roles + JWT guards,
  block-awareness in posts/chats/users); mobile `tsc` clean; Android
  export OK; `prisma migrate status` up to date (6 migrations). Live
  REST harness **~75 checks, 0 failures**: report create/severity/
  duplicate-409/self-400/invalid-reason-400 for USER/POST/COMMENT/
  MESSAGE targets, non-moderator `403`, guardian list/detail/assign,
  guardian BAN `403`, WARN audit + RESOLVED, ESCALATE one tier,
  duplicate-on-active `409`, SUSPEND-without-duration `400`, MUTE
  blocks posting `403`, DISMISS audit, block idempotency + profile
  `404` + feed hiding + message rejection + unblock `204`/re-unblock
  `404`, self-moderation `403`, SUSPEND token rejection `401`,
  RESTORE clears restriction (re-login + post OK), audit rows in DB.
  Emulator UI smoke (dev build): post report modal submit, profile
  Report/Block + confirmation + Unblock flip, Blocked users list +
  unblock + empty state, chat header actions, message long-press menu.
  Moderator roles are provisioned directly in the DB (no admin
  role-management API in this phase). No later phase started.

## v0.6.1 - Phase 5A: Notification Foundation (FCM) (2026-12-15)

- Backend (`DevicesModule`): authenticated FCM device-token registry
  (`POST /devices` register/refresh upsert, `GET /devices` own list
  without token values, `DELETE /devices/:token` owner-scoped remove;
  multiple devices per account, tokens reassign on account switch).
  `PushService` (firebase-admin `sendEachForMulticast`) notifies the
  recipient of new persisted chat messages only — never the sender,
  skipped while the recipient has a live socket or
  `pushNotificationsEnabled=false`. Lock-screen bodies stay generic
  unless `showMessagePreview` is enabled; data payload carries ids only
  (`type/chatId/messageId/senderId`). Invalid tokens
  (`registration-token-not-registered`) are pruned on send. Lazy init
  from `FIREBASE_SERVICE_ACCOUNT_PATH` (root `.env`); unconfigured =
  sending disabled, registration still works. FCM only; no paid
  Firebase services or billing. Migration
  `20261215120000_phase5a_notifications` additive (`DeviceToken` table,
  `Profile.pushNotificationsEnabled=true`, `Profile.showMessagePreview=false`),
  verified backup first, data preserved.
- Mobile: React Native Firebase messaging (modular API; classic
  registration tokens for now) + `expo-notifications` + `expo-dev-client`.
  `messages` Android channel, Android 13+ permission request, token
  registration after sign-in, refresh-on-rotate, unregister + token
  invalidation on sign-out, entry-file background handler, foreground
  local banners (suppressed for the open conversation), and tap
  navigation to the chat (cold-start taps stash until login/navigation
  ready). Native Firebase loads lazily so Expo Go still boots with push
  disabled; live delivery requires a development build. Push toggles
  added to Profile privacy (push on/off, previews). Config:
  `expo-dev-client`/`expo-notifications`/RNFirebase plugins, Android
  package `com.chattingapplication.mobile`, `POST_NOTIFICATIONS`,
  `googleServicesFile` (file itself is manual setup, gitignored).
- Verification: backend `tsc` clean, suite **163 passed | 1 skipped**
  (push payload/privacy/cleanup, device registry, chats push-hook
  tests); mobile `tsc` clean; Android export OK; live REST harness
  17/17 (registration, multi-device, refresh, token move, unregister
  ownership, 401/400, prefs, send-on-push-path). **Live on-device FCM
  delivery verified** on the Android emulator (Play services) with a
  development build: token fetched + registered at sign-in; foreground
  message in the open chat delivered by socket with no duplicate banner;
  background and process-killed (terminated) messages posted
  notifications with generic bodies by default and message previews only
  when `showMessagePreview` is on; `pushNotificationsEnabled=off`
  suppressed delivery; background tap opened the conversation; a
  malformed bogus token was pruned after send (FCM
  `invalid-argument` added to the prune codes from this live test).
  Known limits: auth tokens are memory-only, so a terminated-state tap
  lands signed-out and needs sign-in before the conversation can open;
  Android force-stop (stopped state) drops pushes until the next launch
  (platform behavior). No later phase started.

## v0.6.0 - Phase 5: Social Chat (2026-12-15)

- Backend (`ChatsModule`): authenticated one-to-one SOCIAL chats between
  accepted friends only — idempotent create-or-get per participant pair,
  recent-activity chat list with latest message + unread counts (per-
  participant `lastReadAt`/`lastReadMessageId`), cursor-paginated
  history, and PostgreSQL-persisted messages. Socket.IO gateway
  (handshake JWT auth before connect, rooms `user:{id}`/`chat:{id}`):
  `message:send` (ack via `message:ack`, Redis 30/min), `message:new`,
  `message:status`, `presence:heartbeat`/`presence:snapshot`/
  `presence:update`. Receipts monotonic `SENT -> DELIVERED -> READ`
  with `deliveredAt`/`readAt` + `MessageStatusLog`; presence respects
  Phase 2 privacy gates (Redis mirror `presence:{userId}`, 90s TTL).
  Sends are idempotent via `clientMessageId`
  (`@@unique([senderId, clientMessageId])`); media attachments reuse
  Phase 3 Tigris (sender-owned READY image/video, presigned GETs only
  after participant checks). Friends endpoints added as the chat-entry
  prerequisite (`/users/friends/*`). Migration
  `20261215090000_phase5_chats` additive (verified backup first; data
  preserved). Fix: global `ThrottlerGuard` crashed on WebSocket
  contexts (`reading 'header'`) — replaced with a WS-aware subclass;
  REST throttling unchanged and socket sends keep Redis limiting.
- Mobile: Chats tab native stack (`ChatList` / `ChatDetail` / `NewChat`,
  five tabs preserved) — paginated conversation list with unread badges,
  previews, online dots and live presence; friends + incoming-requests
  screen with search-by-username friend requests; realtime chat screen
  with optimistic bubbles, socket-first send + REST fallback on the
  same `clientMessageId`, reconnect resync preserving unsynced locals,
  dedup by server id/`clientMessageId`, Sending/Sent/Delivered/Read
  receipts, and photo/video attach via the Phase 3 uploader (progress,
  failure retry, inline `expo-video` playback with tap-to-play/pause).
  Attach flows now catch picker rejections (e.g. Android metadata
  extraction failure on corrupt videos) and surface an error strip
  instead of an unhandled rejection.
- Verification: backend `tsc` clean, suite **146 passed / 1 skipped**
  (new chats service/gateway + friends tests); mobile `tsc` clean;
  Android export OK. Live two-user REST + Socket.IO harness (32 checks
  + post-restart persistence pass) and Android-emulator E2E with a
  scripted peer: bidirectional realtime text, photo and video attach
  (peer receives presigned media URL, marks READ), presence
  `Online -> Last seen now` on disconnect, and history/receipts/
  last-seen intact after Expo Go force-stop + OTP relogin. Seeded
  test users/chats/messages/media rows and Tigris objects removed
  afterwards; primary account data untouched. No later phase started.

## v0.5.0 - Phase 4: Home Feed & Guest Browsing (2026-12-15)

- Backend (`PostsModule`): personalized newest-first Home Feed with
  cursor pagination, post create/edit/delete (visibility
  PUBLIC/FRIENDS/PRIVATE, ≤2000 chars, ≤10 READY owned images with
  media/post visibility compatibility), idempotent likes
  (`@@unique([userId, postId])`), and comments (≤500 chars; delete by
  comment author or post author). New `OptionalJwtAuthGuard`: guests
  browse PUBLIC posts/profiles; signed-in viewers also see their own
  posts and accepted-friends' FRIENDS posts; invisible posts return
  `404`. Per-route throttles on mutations. Migration
  `20261215043000_phase4_posts` is purely additive (verified backup +
  restore check first; data preserved).
- Mobile: guests land in the five main tabs and browse the public feed;
  like/comment/compose open the login screen (with "Browse as guest").
  Home stack (`Feed` → `PostDetail` / `PublicProfile` / `Compose`) with
  pull-to-refresh, on-scroll pagination, optimistic like/comment updates
  with rollback, and image posts through the Phase 3 Tigris pipeline.
- Fixes from emulator E2E: custom headers apply safe-area top insets
  (previously unreachable under the Android status bar in edge-to-edge
  Expo Go); the API client refreshes expired access tokens proactively
  (optional-auth endpoints otherwise silently degrade signed-in users
  to guest after 15 minutes — verified with a temporary 10s token TTL);
  post detail refetches on focus so edits show immediately on return.
- Verification: backend `tsc` clean, suite **122 passed / 1 skipped**
  (23 new posts tests); mobile `tsc` clean; Android export OK; live API
  visibility/pagination/permission checks and full Android-emulator E2E
  (guest browsing, sign-in-gated actions, compose text+image, like/
  unlike, comment create/delete, edit, delete). No Phase 5 work started.

## v0.4.3 - Web CORS: backend multi-origin allowlist + Tigris bucket rule (2026-12-14)

- Backend (`apps/backend/src/main.ts`): CORS origins now resolved by
  `getAllowedCorsOrigins()` (`src/common/config/cors-origins.ts`):
  `CORS_ORIGINS` (comma-separated) takes precedence, legacy
  `SOCKET_IO_CORS_ORIGIN` is the fallback; outside production the loopback
  Expo web origins (`localhost`/`127.0.0.1` on 8081/19006) are always
  allowed. Credentials remain enabled; never `*`. Unit-tested (6 cases).
- Verified live: preflight to `/media/initiate` reflects the allowed
  origins and omits `Access-Control-Allow-Origin` for disallowed origins.
- Expo Web exports cleanly with `expo-file-system` imported (web picker
  URIs are `blob:` and keep the existing Blob/XHR path; Android native
  streaming verified end-to-end: image, video, and avatar all `READY`).
- Tigris bucket CORS is **not yet applied**: presigned PUT/GET preflights
  return no `Access-Control-Allow-*` headers, so browser-direct web
  uploads/downloads remain blocked until the bucket owner adds the rule
  in the Dashboard (bucket Settings → CORS). The app's ReadWrite key
  receives `AccessDenied` for `PutBucketCors`/`GetBucketCors` and cannot
  create IAM policies naming the bucket. Exact rule: `docs/DEPLOYMENT.md`.

## v0.4.2 - Mobile upload fix: stream files instead of Blob PUT (2026-12-13)

- Bug: picker uploads failed — reported as "Upload to storage failed.
  Check your connection and try again." (XHR `onerror`, status 0) on
  device; backend rows stuck at `PENDING_UPLOAD` (initiate succeeded,
  PUT never completed/confirmed).
- Root cause: the mobile flow loaded the picked file via
  `fetch(uri).blob()` and PUT the JS Blob with `XMLHttpRequest`. For
  local picker assets (`file://` cache copies) that path is unreliable on
  Android: reproduced on the emulator with the exact production flow —
  HTTP-fetched blobs uploaded correctly, but picker-file blobs arrived
  with corrupted content (correct length, wrong magic bytes → backend
  confirm rejected with 400), consistent with the on-device PUT failure.
- Fix (`apps/mobile/src/services/mediaUpload.ts`): `file://` assets now
  stream from disk via `expo-file-system` `UploadTask`
  (`PUT`, `BINARY_CONTENT`, signed `Content-Type` header, progress and
  cancellation preserved; size via `getInfoAsync`). Non-file URIs keep
  the previous Blob/XHR fallback. Public API (`startMediaUpload`,
  progress/cancel/retry UX) unchanged; no backend changes.
- Verified live against Tigris through the real picker on the Android
  emulator: profile picture (avatar assigned), image, and video uploads
  all reached `READY` (previously failing JPEG included). Backend suite
  93 passed / 1 skipped; mobile `tsc` clean; Android export OK.

## v0.4.1 - Storage provider: Cloudflare R2 → Tigris (2026-12-13)

- Replaced Cloudflare R2 with Tigris Object Storage (S3-compatible; the
  existing AWS SDK presigned-URL architecture is unchanged). R2 was dropped
  because it requires billing information.
- `StorageService` now reads `TIGRIS_ACCESS_KEY_ID`,
  `TIGRIS_SECRET_ACCESS_KEY`, `TIGRIS_BUCKET_NAME`, `TIGRIS_ENDPOINT`
  (default `https://tigris.dev`), and `TIGRIS_REGION` (default `auto`).
  `R2_*` env vars are removed — deployed envs must rename them.
- Preserved: presigned uploads/downloads, size/MIME validation, magic-byte
  verification, ownership/privacy authorization, soft deletion, upload
  confirm/failure handling, mobile direct uploads. Opt-in integration flag
  renamed to `TIGRIS_INTEGRATION_TEST`.
- Live Tigris round-trip **verified** (2026-12-13): real credentials are
  configured in the local `.env` (values never printed). The opt-in
  integration test passed (presigned PUT → HEAD → magic-byte sniff →
  presigned GET → DELETE → HEAD null), and a full API round-trip passed
  (initiate → direct PUT → confirm `READY` → presigned GET bytes match →
  DELETE; post-delete access-url returns `409` with no URL issued).
  Media endpoints still return `503` when credentials are
  placeholders/missing. Manual setup: `docs/DEPLOYMENT.md`.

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
