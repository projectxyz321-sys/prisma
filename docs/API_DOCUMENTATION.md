# API Documentation

## Base URL

Development: `http://localhost:3000`
Production: `https://api.chattingapp.example.com`

## Authentication

All authenticated endpoints require a Bearer JWT access token in the `Authorization` header.

```
Authorization: Bearer <access_token>
```

## Endpoints

### Authentication

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/auth/send-otp` | Send 6-digit OTP to email | No |
| POST | `/auth/verify-otp` | Verify OTP and create/login user | No |
| POST | `/auth/google` | Google Sign-in (placeholder, not yet implemented) | No |
| POST | `/auth/refresh` | Refresh access token (rotates session) | No |
| POST | `/auth/logout` | Logout from device | Yes |
| POST | `/auth/logout-all` | Logout from all devices | Yes |
| GET | `/auth/me` | Get current authenticated user | Yes |

### Users / Profiles (Phase 2)

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/users/check-username` | Check username availability (`{ username }` → `{ available }`) | No |
| GET | `/users/me` | Get current user including their profile | Yes |
| POST | `/users/profile` | Create profile (onboarding step 1), 201 | Yes |
| PATCH | `/users/profile` | Update own profile | Yes |
| GET | `/users/profile/:username` | Get a profile by username, privacy-shaped for the caller | Yes |
| GET | `/users/me/privacy` | Get own privacy settings (404 if no profile yet) | Yes |
| PATCH | `/users/me/privacy` | Update own privacy settings | Yes |
| POST | `/users/me/complete-onboarding` | Finalize interests + privacy, set `onboardingCompletedAt` | Yes |
| DELETE | `/users/me` | Delete account (soft delete) | Yes |

#### Username rules

- 3-30 characters, letters/numbers/underscores only; stored normalized to
  lowercase, so availability and uniqueness are case-insensitive.
- Reserved names (e.g. `admin`, `support`, `login`) are never available.

#### Privacy enforcement (`GET /users/profile/:username`)

Authentication is required; the response is shaped for the specific viewer
on the backend (never rely on the client to hide fields):

- **Owner** always receives the full profile, including presence.
- **`PUBLIC`** profiles are fully visible to any authenticated viewer.
- **`FRIENDS`** profiles are fully visible only to users with an `ACCEPTED`
  connection; everyone else receives a limited card (username, displayName,
  avatar, timestamps only).
- **`PRIVATE`** profiles are fully visible only to the owner; everyone else
  receives the limited card.
- Even on a full view, `location`, `gender`, and `email` are included only
  when the owner enabled `isLocationPublic` / `isGenderPublic` /
  `isEmailPublic`.
- Presence (`isOnline`, `lastSeenAt`) is included only on a full view and
  only when `onlineStatusVisibility` / `lastSeenVisibility`
  (`EVERYONE` | `FRIENDS` | `NOBODY`) allows that viewer. `isOnline` means
  `lastSeenAt` is within the last 5 minutes; authenticated requests refresh
  `lastSeenAt` at most once per minute.

#### Onboarding completion

`POST /users/me/complete-onboarding` accepts optional `interests` (max 20,
trimmed, de-duplicated case-insensitively, max 30 chars each) and the four
privacy fields (`profileVisibility`: `PUBLIC` | `FRIENDS` | `PRIVATE`;
the rest: `EVERYONE` | `FRIENDS` | `NOBODY`). It sets
`onboardingCompletedAt` once (repeat calls keep the original timestamp) and
returns `{ onboardingCompleted, completedAt, profile, privacy }`. It
requires an existing profile (404 otherwise).

#### Token revocation model

- Access tokens expire after 15 minutes; refresh tokens after 7 days and
  are rotated on every `POST /auth/refresh` (session-backed).
- `POST /auth/logout` deletes only the current session, so the refresh
  token dies immediately, but the stateless access token remains valid
  until it expires (max 15 minutes).
- `POST /auth/logout-all` deletes all sessions **and** bumps the user's
  `tokenVersion`, so every outstanding access token is rejected
  immediately by the auth guard.

### Media (Phase 3)

Media objects live in a **private** Tigris bucket and are only ever
reached through short-lived presigned URLs minted by the backend after an
authorization check. The mobile app never sees Tigris credentials.

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/media/initiate` | Authorize an upload; returns presigned PUT URL (15 min) | Yes |
| POST | `/media/:id/confirm` | Verify the stored object server-side and mark READY | Yes |
| GET | `/media` | List own media (latest first, max 50) | Yes |
| GET | `/media/:id` | Own media metadata | Yes (owner) |
| GET | `/media/:id/access-url` | Authorization-aware presigned GET URL (15 min) | Yes |
| DELETE | `/media/:id` | Delete own media (object removed, avatar refs cleared) | Yes (owner) |

#### Categories, limits and validation

| Category | Allowed MIME types | Default max size |
|----------|--------------------|------------------|
| `PROFILE_PICTURE` | `image/jpeg`, `image/png`, `image/webp` | 5 MB |
| `IMAGE` | `image/jpeg`, `image/png`, `image/webp`, `image/gif` | 10 MB |
| `VIDEO` | `video/mp4`, `video/quicktime`, `video/webm` | 100 MB |

Limits are env-configurable (`MEDIA_MAX_PROFILE_PICTURE_MB`,
`MEDIA_MAX_IMAGE_MB`, `MEDIA_MAX_VIDEO_MB`). Object keys are generated
server-side (`users/{ownerId}/{category}/{uuid}.{ext}`, extension derived
from the validated MIME type); client file names are never used as keys.

Upload flow:

1. `POST /media/initiate` with `{ category, mimeType, sizeBytes, fileName?, visibility?, setAsAvatar? }`
   returns `{ mediaId, key, uploadUrl, expiresInSeconds, requiredHeaders }`.
   `setAsAvatar` is only valid for `PROFILE_PICTURE`.
2. The client `PUT`s the file directly to Tigris at `uploadUrl`, sending the
   exact signed `Content-Type` header from `requiredHeaders`, within
   15 minutes. The backend never proxies file bytes.
3. `POST /media/:id/confirm` — the backend verifies the actual object in
   storage: existence, exact size match, stored content type match, and
   magic-byte sniffing of the first bytes against the declared type
   (client MIME/extension are never trusted alone). Any mismatch deletes
   the object and marks the media `FAILED` (400). On success the media is
   `READY`; a confirmed profile picture with `setAsAvatar` also sets
   `Profile.avatarUrl` to the object key and `Profile.avatarMediaId`.

If Tigris env vars are placeholders/missing, initiate/confirm/access return
`503` ("Media storage is not configured") and nothing is uploaded.

#### Access rules (`GET /media/:id/access-url`)

- **Owner:** always (for `READY` media).
- **Current profile picture:** follows the owner's profile visibility —
  `PUBLIC` profile: any authenticated user; `FRIENDS` profile: accepted
  friends only; `PRIVATE` profile: owner only. Superseded (non-current)
  profile pictures fall back to their own stored visibility.
- **General `IMAGE`/`VIDEO`:** their own stored `visibility`
  (`PUBLIC`/`FRIENDS`/`PRIVATE`, default `PRIVATE`) with the same
  semantics. When posts/chats (Phases 4/5) attach media to a feature,
  that feature's privacy rules will govern access instead.
- Non-`READY` media is never signed for non-owners. Other users' metadata
  is not exposed by `GET /media/:id` (owner-only).

#### Deletion and orphan handling

`DELETE /media/:id` (owner) deletes the Tigris object, clears profile avatar
references if this media was the avatar, and soft-deletes the row
(`status=DELETED`). Objects rejected at confirm are deleted immediately.
Abandoned `PENDING_UPLOAD` rows older than 24h (and their objects) are
cleaned up lazily on that user's next initiate. There is no background
janitor, malware scanning, or content moderation in Phase 3.

Rate limits (per IP, stricter than the global default): initiate
20/min, confirm 60/min, delete 30/min.

`Profile.avatarUrl` compatibility: for Phase 3 uploads `avatarUrl` stores
the private object **key**, not a URL — resolve it via
`Profile.avatarMediaId` + `GET /media/:id/access-url`. Legacy absolute
`http(s)` avatar URLs from before Phase 3 are returned unchanged and can
be displayed directly.

### Posts (Phase 4)

Feed, posts, likes, and comments. Reads use optional auth: guests see
PUBLIC, non-deleted posts only; a valid token additionally sees the
viewer's own posts (any visibility) and FRIENDS posts from accepted
friends. Missing, deleted, or non-visible posts return `404` (existence
is never leaked). Feed and comment lists are cursor-paginated by ID
(newest-first for the feed, oldest-first for comments; invalid cursor →
`400`). Post content max 2000 chars, comments max 500, max 10 media per
post. Attached media must be `READY` images owned by the author and
visibility-compatible (PUBLIC media on any post; FRIENDS media never on a
PUBLIC post; PRIVATE media only on a PRIVATE post).

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/posts/feed` | Home feed, newest first (`?cursor=&limit=`) | Optional |
| GET | `/posts/:id` | Get one visible post | Optional |
| POST | `/posts` | Create post (`201`; 30/min) | Yes |
| PATCH | `/posts/:id` | Edit own post (30/min) | Yes |
| DELETE | `/posts/:id` | Soft-delete own post (30/min) | Yes |
| POST | `/posts/:id/like` | Like post, idempotent (120/min) | Yes |
| DELETE | `/posts/:id/like` | Unlike post, idempotent (120/min) | Yes |
| GET | `/posts/:id/comments` | List comments (`?cursor=&limit=`) | Optional |
| POST | `/posts/:id/comments` | Add comment (`201`; 60/min) | Yes |
| DELETE | `/posts/:id/comments/:commentId` | Delete comment (comment or post author; 60/min) | Yes |

`GET /users/profile/:username` also accepts optional auth in Phase 4:
guests can view PUBLIC profiles; email/presence fields stay gated, and
the avatar is returned as a short-lived presigned URL on full views.

### Chats (Phase 5)

Authenticated one-to-one SOCIAL chats between accepted friends only
(Anonymous/Community chat types are unchanged and deferred). Direct
chats are created idempotently per participant pair; non-participants,
missing chats, and non-friends always see `404`/`403` as documented in
code (self-chat `400`, blocked/non-friend `403`). Every message is
persisted in PostgreSQL before broadcast. Send is idempotent via
`clientMessageId` (unique per sender), so socket retries and reconnects
never duplicate. Receipts are monotonic `SENT -> DELIVERED -> READ`;
marking read also advances delivery. Media attachments reuse the
Phase 3 pipeline: the sender uploads PRIVATE media first, then sends
its `mediaId` (owner-only, must be `READY`, image/video); recipients
get short-lived presigned GET URLs issued only after participant
checks. Presence is privacy-gated (`onlineStatusVisibility` /
`lastSeenVisibility`); online = socket connected (Redis mirror).

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/chats` | Create-or-get direct chat with an accepted friend (`201`, `{participantId}`) | Yes |
| GET | `/chats` | List chats by recent activity (`?limit=&before=`) with latest message, unread count, other-user presence | Yes |
| GET | `/chats/:id` | Get one chat (participants only) | Yes |
| GET | `/chats/:id/messages` | Message history, newest page first internally (`?before=&limit=`, max 50) | Yes |
| POST | `/chats/:id/messages` | Send message (30/min; `{content?, mediaId?, clientMessageId?}`) | Yes |
| POST | `/chats/:id/read` | Mark read up to `messageId` or latest (60/min) | Yes |

Friends prerequisite (Phase 5):

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/users/friends/request` | Send friend request by `userId` or `username` (reverse-pending auto-accepts) | Yes |
| POST | `/users/friends/:connectionId/accept` | Accept incoming request (addressee only) | Yes |
| POST | `/users/friends/:connectionId/reject` | Reject incoming request (addressee only) | Yes |
| GET | `/users/friends` | List accepted friends | Yes |
| GET | `/users/friends/requests/incoming` | List incoming pending requests | Yes |
| GET | `/users/friends/requests/outgoing` | List my outgoing pending requests (Phase 7) | Yes |
| DELETE | `/users/friends/requests/outgoing/:connectionId` | Cancel my outgoing pending request, requester only (`200 {cancelled, connectionId}`; row deleted; anything else `404`) (Phase 7) | Yes |

Socket.IO (default namespace; handshake `auth.token` or
`Authorization: Bearer`, same JWT rules as REST). Rooms: `user:{id}`,
`chat:{id}`. Client -> server: `presence:heartbeat`, `message:send`,
`message:delivered`, `message:read` (Redis rate limit 30 sends/min,
fail-open). Server -> client: `auth:error`, `presence:snapshot`,
`presence:update`, `message:new`, `message:status`, `message:ack`
(`{clientMessageId, ok, message|error}` emitted back to the sender).

### Devices & Push Notifications (Phase 5A)

FCM-only push for new chat messages (free tier; no other Firebase
services). The mobile app registers its FCM registration token after
sign-in and notification-permission grant; the backend stores one row
per device token (multiple devices per account supported, token
refresh re-upserts and reassigns on account switch). On a new persisted
message the backend sends a multicast push to the recipient's devices —
skipped when the recipient has a live socket, when
`pushNotificationsEnabled` is off, or when the sender is the recipient.
Token values are never returned by the API. Tokens Firebase reports as
not registered (or malformed) are deleted automatically. Privacy: lock-screen body is
generic (`You have a new message.` / media placeholders) unless the
recipient enabled `showMessagePreview`; title is the sender's display
name/username; data payload carries only ids
(`type=chat-message, chatId, messageId, senderId`) for tap routing.
Sending is disabled (registration/preferences still work) until
`FIREBASE_SERVICE_ACCOUNT_PATH` points at a Firebase service-account
key in the backend `.env`.

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/devices` | Register/refresh device token (`{token, platform: android\|ios\|web}`; `200`, no token echoed) | Yes |
| GET | `/devices` | List own registered devices (no token values) | Yes |
| DELETE | `/devices/:token` | Unregister one own token (`204`; `404` if not owned) | Yes |

Push preferences live on the existing privacy settings
(`GET`/`PATCH /users/me/privacy`): `pushNotificationsEnabled`
(default `true`), `showMessagePreview` (default `false`).

### Communities

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/communities` | List communities | No |
| POST | `/communities` | Create community | Yes |
| GET | `/communities/:id` | Get community details | No |
| POST | `/communities/:id/join` | Join community | Yes |
| POST | `/communities/:id/leave` | Leave community | Yes |

### Moderation & Blocking (Phase 6)

Reporting (authenticated; throttled 10/min per user + 20/hour DB cap):

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/reports` | Submit report — predefined `reason` (`SPAM`, `HARASSMENT`, `HATE_SPEECH`, `VIOLENT_CONTENT`, `SEXUAL_CONTENT`, `SELF_HARM`, `IMPERSONATION`, `PRIVATE_INFO`, `OTHER`), `targetType` (`USER`/`POST`/`COMMENT`/`MESSAGE`), `targetId` (UUID), optional `description` (max 500). Severity is derived server-side. Duplicate active report by same reporter+target → `409`. Self/own-content reports → `400`. | Yes |
| GET | `/reports/me?limit=` | List my submitted reports (owner-scoped) | Yes |

Blocking (authenticated, idempotent):

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/users/:userId/block` | Block user (re-block returns existing block) | Yes |
| DELETE | `/users/:userId/block` | Unblock user (`404` when no block exists) | Yes |
| GET | `/users/me/blocked` | List users I blocked (summary + `blockedAt`) | Yes |

Blocked pairs are enforced server-side everywhere: profiles `404`,
friend requests/accepts rejected, blocked authors hidden from feed and
comment lists, post detail/likes/comments `404`, chat create/message
send rejected (REST + Socket.IO). Legacy `Connection.BLOCKED` chat
checks are retained.

Moderator queue (roles `GUARDIAN`/`ADMIN`/`ARCHITECT` checked against
the DB role by `RolesGuard`; everyone else `403`):

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/moderation/reports?status=&targetType=&cursor=&limit=` | List moderation queue (cursor pagination) | Moderator |
| GET | `/moderation/reports/:id` | Report detail incl. audit actions | Moderator |
| PATCH | `/moderation/reports/:id/assign` | Assign to moderator (defaults to caller); sets `REVIEWING` | Moderator |
| PATCH | `/moderation/reports/:id/status` | Status transition `REVIEWING`/`RESOLVED`/`DISMISSED` (dismissals audited) | Moderator |
| POST | `/moderation/reports/:id/actions` | Take action: `actionType` (`WARN`, `MUTE`, `SUSPEND`, `BAN`, `REMOVE_CONTENT`, `ESCALATE`), `reason` (required), `durationDays` (1–365; required for `SUSPEND`, `MUTE` defaults 7) | Moderator |
| POST | `/moderation/users/:userId/restore` | Clear ban/suspension/restriction (audited `RESTORE`) | Moderator |

Guardrails: Guardians cannot permanently ban; nobody moderates
themselves/their own content; non-ARCHITECT moderators cannot action
ADMIN/ARCHITECT accounts. `SUSPEND`/`BAN` bump `tokenVersion`
(immediate token revocation); `MUTE` sets `restrictedUntil` (mutating
requests `403`, refresh/logout/devices exempt); `REMOVE_CONTENT`
soft-deletes posts/comments and hard-deletes messages. Every action
writes a `ModerationAction` audit row.

### Find People — Discovery (Phase 7)

Explainable, rule-based people discovery under `/users` (no paid or
external AI; no match percentage/score is ever exposed). Both
discovery endpoints are authenticated and throttled 30/min and return
`{people: PersonCard[], nextCursor}` with opaque offset-cursor
pagination (`limit` 1–50, default 10; invalid cursor → `400`):

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/users/recommendations?interest=&seed=&limit=&cursor=` | Ranked people cards: shared interests + mutual-friend signals, optional single-interest filter; `seed` reshuffles equal-ranked results on refresh | Yes |
| GET | `/users/search?q=&interest=&limit=&cursor=` | Search people by username/display name (case-insensitive contains) with optional interest filter | Yes |

Person card: `userId`, `username`, `displayName`, `avatarUrl`
(presigned only when the avatar media is `READY`), `sharedInterests`
(case-insensitive overlap with the viewer, viewer's casing),
`mutualFriends` (count), `reasons` (human explanations such as
`You both like Programming.` / `You have 1 friend in common.`),
`relationship` (`NONE`|`OUTGOING_PENDING`|`INCOMING_PENDING`|`FRIENDS`),
`connectionId`, `createdAt`.

Privacy/eligibility rules (enforced server-side):

- Recommendations only include `PUBLIC`, discoverable profiles;
  search includes `PUBLIC` and `FRIENDS` visibility. `PRIVATE`
  profiles never appear in discovery.
- Excluded everywhere: the viewer, blocked pairs (either direction),
  inactive/banned/suspended accounts, and non-discoverable profiles
  (`Profile.isDiscoverable`, default `true`, via
  `GET`/`PATCH /users/me/privacy`).
- Recommendations additionally exclude existing friends. Internal
  ranking is shared-interests ×10 + mutual friends ×3 with a seeded
  jitter for equal ranks — the numeric score stays server-side.
- `FRIENDS`-visibility non-friends found via search get limited
  cards: `sharedInterests: []`, `mutualFriends: 0`, `reasons: []`
  (no interest/social-graph leakage).
- Candidate pools are bounded (recommendations merge up to 300
  interest-matching + 300 recent profiles; search scans up to 200).

Friend-request notifications (Phase 7): newly sent requests (incl.
re-requests after rejection) and accepts fire an FCM push through
`PushService.notifyFriendRequest` — fire-and-forget, never throws,
skips self-sends and recipients with `pushNotificationsEnabled`
off, prunes invalid tokens. Body: `<name> sent you a friend
request.` / `<name> accepted your friend request.`; data payload
`{type: 'friend-request', kind: 'request'|'accepted', senderId,
connectionId}`. Mobile taps route to Find People (chat taps still
route to the conversation).

### Random Chat (Phase 8A, internal testing only)

Temporary anonymous 1:1 text chat with strangers, under
`/random-chat`, on the default Socket.IO namespace. **Internal
testing only — not public.** Access requires BOTH backend gates:
kill-switch env `RANDOM_CHAT_ENABLED=true` (default off) AND
`User.isRandomChatTester=true` (provisioned directly in the DB; no
API). The mobile app only renders UI from `GET /random-chat/status`;
the server re-checks the gate at queue join and on every message.
Accounts failing the gate get `available:false` from status and
`403 Random Chat is currently unavailable.` from every other
endpoint (no gate details leaked).

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/random-chat/status` | `{enabled, authorized, available}` for this account | Yes |
| POST | `/random-chat/queue` (10/min) | Join queue; returns `{status:'matched', session}` if matched immediately, else `{status:'queued'}` | Yes |
| DELETE | `/random-chat/queue` (10/min) | Leave the queue | Yes |
| GET | `/random-chat/session/current` | Current active session view or `null` | Yes |
| GET | `/random-chat/session/:id/messages?before=&limit=` (30/min) | Session history, participants only (`404` otherwise); `limit` 1–50 default 50, `before` ISO cursor | Yes |
| POST | `/random-chat/session/:id/leave` | End the session for both people | Yes |
| POST | `/random-chat/session/:id/skip` | End session and re-enter queue (may match immediately) | Yes |
| POST | `/random-chat/session/:id/report` (5/min) | Report the anonymous partner (`{reason, description?}`); server resolves identity and creates a real Phase 6 report | Yes |
| POST | `/random-chat/session/:id/block` | Block the anonymous partner (Phase 6 blocking) and end the session | Yes |
| POST | `/random-chat/session/:id/friend-request` (5/min) | Send a Phase 7 friend request without exposing identity; pushes are anonymous (title `Random Chat`, no `senderId`) | Yes |

Session view (alias-only — no userIds/emails/usernames/avatars):
`sessionId`, `myAlias`, `partnerAlias`, `partnerOnline`,
`expiresAt` (match + 30 min), `createdAt`. Message records carry
`id`, `sessionId`, `alias`, `content`, `createdAt`, `mine`.

Matching/queue rules (server-side): FIFO with an NX match lock, no
self-match, one queue entry per user, two-pass selection preferring
partners not chatted with in the last hour (recent allowed when no
alternative waits). Blocked pairs and existing accepted friends are
never matched; banned/suspended/restricted/inactive/non-tester
accounts cannot queue. Sends are membership-checked on every event,
rate-limited (30/min), and rejected after the session ends/expires;
a `random:expiring` warning fires 60s before the deadline.

Retention: messages are hard-deleted when the session ends
(leave/skip/block/expiry); session metadata is retained for report
resolution and friend-request conversion.

Socket events — client → server: `random:join-queue`,
`random:leave-queue`, `random:message:send`
(`{sessionId, content, clientMessageId}`),
`random:typing` (`{sessionId, isTyping}`), `random:leave`,
`random:skip`. Server → client: `random:matched` (session view),
`random:session` (reconnect resync), `random:queue-status`,
`random:message`, `random:message:ack`, `random:typing`,
`random:partner-disconnected`, `random:partner-reconnected`,
`random:expiring`, `random:session-ended`
(`reason`: `EXPIRED`/`LEFT`/`SKIPPED`/`BLOCKED` for the actor,
`PARTNER_LEFT` for the other side), `random:error`.

Tester provisioning (manual, internal builds only):
`UPDATE "User" SET "isRandomChatTester" = true WHERE email = '...';`
plus `RANDOM_CHAT_ENABLED=true` in the backend environment.

### Communities (Phase 10)

Full Reddit-like community system with strict role separation
(`OWNER`/`GUARDIAN`/`MEMBER`). All endpoints require authentication.

**Community CRUD**
| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/communities` | Create community (`{name, handle, description?, isPrivate?, rules?, category?, iconMediaId?, bannerMediaId?}`) | Yes |
| GET | `/communities?q=&isPrivate=&category=&limit=&cursor=` | Discover communities (search, filter, cursor pagination) | Yes |
| GET | `/communities/:id` | Get community (privacy-shaped for caller) | Yes |
| PATCH | `/communities/:id` | Update (owner/guardian: name, description, isPrivate, rules, category, iconMediaId, bannerMediaId) | Yes |
| DELETE | `/communities/:id` | Delete community (owner only; soft delete via `deletedAt`) | Yes |

**Membership**
| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/communities/:id/join` | Join community (public → member, private → pending) | Yes |
| POST | `/communities/:id/leave` | Leave community (owner must transfer first) | Yes |
| GET | `/communities/:id/members?role=&limit=&cursor=` | List members (role filter, cursor pagination) | Yes |
| PATCH | `/communities/:id/members/:userId/role` | Update role (owner: member↔guardian; guardian: member only) | Yes |
| DELETE | `/communities/:id/members/:userId` | Remove member (owner/guardian; self = leave) | Yes |
| POST | `/communities/:id/members/:userId/mute` | Mute member (guardian/owner; `{durationMinutes?}`) | Yes |
| DELETE | `/communities/:id/members/:userId/mute` | Unmute member (guardian/owner) | Yes |

**Join Requests (private communities)**
| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/communities/:id/join-requests?status=&limit=&cursor=` | List requests (guardian/owner; status filter) | Yes |
| POST | `/communities/:id/join-requests/:requestId/review` | Review request (guardian/owner; `{action: APPROVE|REJECT}`) | Yes |
| DELETE | `/communities/:id/join-requests/me` | Cancel own pending request | Yes |

**Community Posts**
| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/communities/:id/posts?limit=&cursor=&includePinned=` | List posts (cursor pagination, pinned first) | Yes |
| POST | `/communities/:id/posts` | Create post (`{content?, visibility?, mediaIds?, poll?}`) | Yes |
| GET | `/posts/:id` | Get post (community posts included) | Yes |
| PATCH | `/posts/:id` | Update post (author: content, visibility; moderator: isPinned) | Yes |
| DELETE | `/posts/:id` | Delete post (author/moderator) | Yes |
| POST | `/posts/:id/pin` | Pin post (guardian/owner) | Yes |
| DELETE | `/posts/:id/pin` | Unpin post (guardian/owner) | Yes |

**Polls**
| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/polls/:id/vote` | Vote on poll (`{optionId}`; idempotent) | Yes |
| GET | `/polls/:id` | Get poll results (counts, voter flag, expiration) | Yes |

**Community Group Chat (Socket.IO)**
Namespace: default Socket.IO. Membership validated on every event.
- Client → server: `community:message:send` (`{chatId, content?, mediaId?, clientMessageId}`), `community:message:delivered` (`{messageId}`), `community:message:read` (`{chatId, messageId?}`), `community:typing` (`{chatId, isTyping}`).
- Server → client: `community:message:new`, `community:message:status`, `community:typing`.
- Rate limit: 30 messages/minute per user. Membership revoked automatically on leave/remove.

**Roles & Authorization**
- `OWNER`: full control, delete community, transfer ownership, promote/demote guardians, mute, remove any member, pin posts, review join requests.
- `GUARDIAN`: promote/demote members (to/from guardian), mute, remove members, pin posts, review join requests.
- `MEMBER`: post, comment, vote, chat, request join (private).
- Private communities: `GET /communities/:id` returns limited card for non-members; posts/chats require membership.
- Community mute: separate from global suspension/ban; muted users cannot post/comment in that community only.

**FCM Notifications**
Join request approved, comment reply on own post, moderation action on own content, poll participation → push via `PushService` (offline-only, respects prefs, prunes invalid tokens).

### Role Management & Architect Vault (Phase 11, backend)

All endpoints require a valid access token. Role changes and Vault access are audited; role changes bump the target's `tokenVersion`.

#### Admin Role Management (M2) — ADMIN or ARCHITECT

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/admin/users?search=&role=&status=&limit=&cursor=` | List user summaries (offset pagination) | ADMIN/ARCHITECT |
| GET | `/admin/users/:id` | User detail (profile, community memberships, active restrictions; no role-change history) | ADMIN/ARCHITECT |
| PATCH | `/admin/users/:id/role` | Change global role (`{role, reason?, expiresAt?}`); ADMIN cannot assign/modify ADMIN/ARCHITECT; self/no-op changes and removing the last ARCHITECT are rejected | ADMIN/ARCHITECT |

- Every role change bumps the target's `tokenVersion` and writes `GlobalRoleChange`, `AuditLog`, and `SecurityEvent` atomically. Errors: `400` invalid input/expiry, `403` insufficient role/target protection, `404` user not found, `409` self/no-op/last ARCHITECT.
- `GET /admin/users` and `/admin/users/:id` do not expose Vault/role-change history; that is ARCHITECT-only.

#### Architect Vault (M3) — ARCHITECT only

All Vault routes require the current DB role `ARCHITECT` (enforced by `JwtAuthGuard` → `VaultArchitectGuard` → `RolesGuard`, with a service-level re-check). Other roles receive `403` and produce a `VAULT_ACCESS_DENIED` audit/security event. Every Vault read also writes a `VAULT_ACCESS` audit/security event.

| Method | Endpoint | Description | Success |
|--------|----------|-------------|---------|
| GET | `/vault/audit-logs?actorId=&action=&targetType=&targetId=&from=&to=&limit=&cursor=` | List audit history (offset pagination) | 200 |
| GET | `/vault/security-events?eventType=&actorId=&targetId=&deviceId=&from=&to=&limit=&cursor=` | List security events (offset pagination) | 200 |
| GET | `/vault/role-changes?actorId=&targetId=&fromRole=&toRole=&from=&to=&limit=&cursor=` | List global role changes (offset pagination) | 200 |
| GET | `/vault/restrictions?userId=&isActive=&ipAddress=&deviceId=&createdBy=&from=&to=&limit=&cursor=` | List IP/device restrictions (offset pagination) | 200 |
| POST | `/vault/restrictions` | Create restriction (`ipAddress?`/`deviceId?`/`userId?` — at least one; `reason`; optional future `expiresAt`) | 201 |
| POST | `/vault/restrictions/:id/revoke` | Revoke an active restriction (`{reason}`) | 200 |
| GET | `/vault/users/:id/security-file?limit=` | Curated security case file for a user | 200 |

- Pagination: offset-based opaque cursor (`{ offset }`, base64url), default 20, max 100 (case file default 25). Invalid cursor/date filter → `400`. This is offset pagination, not keyset: deep pages can be slower and results can shift under concurrent writes (known limitation).
- Restrictions: at least one target (`ipAddress`/`deviceId`/`userId`), non-blank `reason` (max 500), optional future `expiresAt`. Missing target user → `404`, malformed IDs → `404`, blank reason → `400`, already-revoked → `409`. Create/revoke writes the restriction plus `VAULT_ACCESS` and `VAULT_RESTRICTION_CREATE`/`VAULT_RESTRICTION_REVOKE` audit/security events atomically.
- Case file exclusions: email, tokens, sessions, device tokens, message content, and profile content. It includes a curated profile summary, counts, and recent audit/security/role-change/restriction records bounded by `limit`.
- Audit/security history is append-only; there are no update/delete endpoints. `GlobalRoleChange` has no foreign keys so history survives user deletion. Security events are retained 2 years.
- Vault errors: `400` invalid cursor/filter/blank reason/past expiry, `403` non-ARCHITECT, `404` unknown user/restriction/malformed ID, `409` already revoked.

### Subscriptions

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/subscriptions/me` | Get current subscription | Yes |
| POST | `/subscriptions/verify-purchase` | Verify Google Play purchase | Yes |

## Error Responses

```json
{
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request"
}
```

## Rate Limits

- Auth endpoints: 5 requests per minute per IP
- General API: 100 requests per 15 minutes per IP
- File uploads: 10 per minute per user

## Media Upload Flow

See **Media (Phase 3)** above. In short: backend-authorize (`POST /media/initiate`,
  presigned PUT, 15 min) → client uploads bytes directly to the private Tigris
bucket → backend verifies the stored object (`POST /media/:id/confirm`:
existence, size, content type, magic bytes) → access only via
authorization-checked presigned GET URLs (`GET /media/:id/access-url`, 15 min).
