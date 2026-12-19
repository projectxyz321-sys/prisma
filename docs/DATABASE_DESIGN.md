# Database Design

## Design Principles

- **PostgreSQL** with **Prisma ORM** for type-safe database access
- **No media stored in database** - images, videos, files go to Tigris Object Storage
- **Media metadata stored in PostgreSQL** - URLs, dimensions, mime types, upload info
- **Relational** for social graph (users, follows, communities, posts, comments)
- **Audit logging** for all moderation and admin actions

## Core Schema (Prisma)

```prisma
// Users and Authentication
model User {
  id            String    @id @default(uuid())
  email         String    @unique
  passwordHash  String?
  googleId      String?   @unique
  isEmailVerified Boolean  @default(false)
  is18Plus      Boolean   @default(false)
  birthYear     Int?
  role          UserRole  @default(USER)
  isActive      Boolean   @default(true)
  isBanned      Boolean   @default(false)
  tokenVersion  Int       @default(0)   // bumped on logout-all to revoke access tokens
  lastSeenAt    DateTime?               // presence, touched by auth guard (throttled)
  bannedReason  String?
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
  
  profile       Profile?
  sessions      Session[]
  reports       Report[]
  posts         Post[]
  comments      Comment[]
  chats         ChatParticipant[]
  connections   Connection[]
}

enum UserRole {
  USER
  ELITE
  ELITE_PRO
  GUARDIAN
  ADMIN
  ARCHITECT
}

model Session {
  id          String   @id @default(uuid())
  userId      String
  refreshToken String  @unique
  deviceId    String?
  deviceInfo  String?
  ipAddress   String?
  expiresAt   DateTime
  createdAt   DateTime @default(now())
  user        User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model Profile {
  id          String   @id @default(uuid())
  userId      String   @unique
  username    String   @unique
  displayName String?
  bio         String?
  avatarUrl   String?
  gender      String?      // Optional
  location    String?      // Optional, city-level only
  isLocationPublic Boolean @default(false)
  isGenderPublic   Boolean @default(false)
  isEmailPublic    Boolean @default(false)
  // Phase 2: privacy settings live directly on Profile (1:1 with User);
  // there is intentionally no separate privacy table.
  interests        String[] @default([])   // max 20, enforced in service/DTO
  profileVisibility       ProfileVisibility @default(PUBLIC)
  friendRequestPermission VisibilityScope   @default(EVERYONE)
  onlineStatusVisibility  VisibilityScope   @default(EVERYONE)
  lastSeenVisibility      VisibilityScope   @default(EVERYONE)
  onboardingCompletedAt   DateTime?         // set once by complete-onboarding
  avatarMediaId           String? @unique   // Phase 3: confirmed avatar Media (SetNull on delete)
  membership    Membership @default(FREE)
  membershipExpiresAt DateTime?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  user          User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}

enum Membership {
  FREE
  ELITE
  ELITE_PRO
}

// Phase 2 privacy enums (stored on Profile)
enum ProfileVisibility {
  PUBLIC
  FRIENDS
  PRIVATE
}

enum VisibilityScope {
  EVERYONE
  FRIENDS
  NOBODY
}

// Phase 3: Media (objects in private Tigris; DB tracks metadata + upload state)
model Media {
  id               String          @id @default(uuid())
  ownerId          String
  key              String          @unique
  category         MediaCategory
  visibility       MediaVisibility @default(PRIVATE)
  mimeType         String
  sizeBytes        Int
  originalFileName String?
  setAsAvatar      Boolean         @default(false)
  status           MediaStatus     @default(PENDING_UPLOAD)
  confirmedAt      DateTime?
  createdAt        DateTime        @default(now())
  updatedAt        DateTime        @updatedAt
  owner            User            @relation("UserMedia", fields: [ownerId], references: [id], onDelete: Cascade)
  profileAvatar    Profile?        @relation("ProfileAvatarMedia")

  @@index([ownerId, status, createdAt])
}

enum MediaCategory {
  PROFILE_PICTURE
  IMAGE
  VIDEO
}

enum MediaStatus {
  PENDING_UPLOAD
  READY
  FAILED
  DELETED
}

enum MediaVisibility {
  PUBLIC
  FRIENDS
  PRIVATE
}

// Posts and Feed (Phase 4)
model Post {
  id          String   @id @default(uuid())
  authorId    String
  communityId String?
  content     String?
  mediaUrl    String?    // legacy, unused by Phase 4 (see PostMedia)
  mediaType   String?    // legacy
  mediaMetadata Json?    // legacy
  visibility  PostVisibility @default(PUBLIC)
  likeCount   Int      @default(0)
  commentCount Int     @default(0)
  isTrending  Boolean  @default(false)
  isPinned    Boolean  @default(false) // Phase 10: community post pinning
  deletedAt   DateTime?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  author      User     @relation("UserPosts", fields: [authorId], references: [id], onDelete: Cascade)
  community   Community? @relation(fields: [communityId], references: [id])
  likes       Like[]   @relation("PostLikes")
  comments    Comment[] @relation("PostComments")
  mediaItems  PostMedia[] @relation("PostMediaItems")
  poll        Poll?    @relation("PostPoll")

  @@index([visibility, createdAt])
  @@index([authorId, createdAt])
}

enum PostVisibility {
  PUBLIC
  FRIENDS
  PRIVATE
}

// Phase 4: image attachments linking posts to Phase 3 media rows
model PostMedia {
  id        String   @id @default(uuid())
  postId    String
  mediaId   String
  sortOrder Int      @default(0)
  createdAt DateTime @default(now())

  post  Post  @relation("PostMediaItems", fields: [postId], references: [id], onDelete: Cascade)
  media Media @relation("MediaPostItems", fields: [mediaId], references: [id], onDelete: Cascade)

  @@unique([postId, mediaId])
  @@index([mediaId])
}

model Like {
  id        String   @id @default(uuid())
  userId    String
  postId    String
  createdAt DateTime @default(now())

  user  User @relation("UserLikes", fields: [userId], references: [id], onDelete: Cascade)
  post  Post @relation("PostLikes", fields: [postId], references: [id], onDelete: Cascade)

  @@unique([userId, postId])
  @@index([postId])
}

model Comment {
  id        String   @id @default(uuid())
  postId    String
  authorId  String
  content   String
  likeCount Int      @default(0)
  deletedAt DateTime?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  post   Post    @relation("PostComments", fields: [postId], references: [id], onDelete: Cascade)
  author User    @relation("UserComments", fields: [authorId], references: [id], onDelete: Cascade)
  commentLikes CommentLike[] @relation("CommentLikes")

  @@index([postId, createdAt])
}

// Chats
model Chat {
  id          String   @id @default(uuid())
  type        ChatType @default(SOCIAL)
  name        String?      // For group chats
  isAnonymous Boolean   @default(false)
  expiresAt   DateTime?    // For anonymous/session chats
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  
  participants ChatParticipant[]
  messages    Message[]
}

enum ChatType {
  SOCIAL
  ANONYMOUS
  COMMUNITY
}

model ChatParticipant {
  id        String   @id @default(uuid())
  chatId    String
  userId    String
  joinedAt  DateTime @default(now())
  leftAt    DateTime?
  isMuted   Boolean  @default(false)
  isBlocked Boolean  @default(false)
  // Phase 5: last-read marker for per-participant unread counts.
  lastReadAt        DateTime?
  lastReadMessageId String?

  chat  Chat @relation(fields: [chatId], references: [id], onDelete: Cascade)
  user  User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([chatId, userId])
}

model Message {
  id          String   @id @default(uuid())
  chatId      String
  senderId    String
  // Phase 5: nullable because a message may carry only media.
  content     String?
  mediaUrl    String?
  mediaType   String?
  // Phase 5: durable attachment link to the Phase 3 Media pipeline.
  mediaId     String?  @unique
  // Phase 5: client-generated idempotency key, unique per sender so
  // socket retries/reconnects can never create duplicates.
  clientMessageId String?
  status      MessageStatus @default(SENT)
  // Phase 5: first DELIVERED / READ transition timestamps.
  deliveredAt DateTime?
  readAt      DateTime?
  replyToId   String?
  createdAt   DateTime @default(now())

  chat      Chat     @relation(fields: [chatId], references: [id], onDelete: Cascade)
  sender    User     @relation("UserMessagesSent", fields: [senderId], references: [id], onDelete: Cascade)
  media     Media?   @relation("MessageMedia", fields: [mediaId], references: [id], onDelete: SetNull)
  replyTo   Message? @relation("MessageReplies", fields: [replyToId], references: [id])
  statuses    MessageStatusLog[] @relation("MessageStatusLogs")
  replies     Message[] @relation("MessageReplies")

  @@unique([senderId, clientMessageId])
  @@index([chatId, createdAt])
}

enum MessageStatus {
  SENT
  DELIVERED
  READ
  FAILED
}

model MessageStatusLog {
  id        String   @id @default(uuid())
  messageId String
  userId    String
  status    MessageStatus
  createdAt DateTime @default(now())
  
  message Message @relation(fields: [messageId], references: [id])
  user    User    @relation(fields: [userId], references: [id])
}

// Connections (Friend requests)
model Connection {
  id        String   @id @default(uuid())
  requesterId String
  addresseeId String
  status    ConnectionStatus @default(PENDING)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  
  requester User @relation(fields: [requesterId], references: [id])
  addressee User @relation(fields: [addresseeId], references: [id])
  
  @@unique([requesterId, addresseeId])
}

enum ConnectionStatus {
  PENDING
  ACCEPTED
  REJECTED
  BLOCKED
}

// Communities
model Community {
  id          String   @id @default(uuid())
  name        String
  handle      String   @unique
  description String?
  iconUrl     String?
  bannerUrl   String?
  ownerId     String
  isPrivate   Boolean  @default(false)
  rules       String?
  category    String?
  memberCount Int      @default(0)
  postCount   Int      @default(0)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  deletedAt   DateTime? // Phase 10: soft delete

  owner    User            @relation(fields: [ownerId], references: [id])
  members  CommunityMember[]
  posts    Post[]
  chat     CommunityChat?
  guardians CommunityGuardian[]
  joinRequests CommunityJoinRequest[]
}

model CommunityMember {
  id        String   @id @default(uuid())
  communityId String
  userId    String
  role      MemberRole @default(MEMBER)
  joinedAt  DateTime @default(now())
  mutedUntil DateTime? // Phase 10: community-specific mute (separate from global suspension)
  
  community Community @relation(fields: [communityId], references: [id])
  user      User    @relation(fields: [userId], references: [id])
  
  @@unique([communityId, userId])
}

enum MemberRole {
  MEMBER
  GUARDIAN
  OWNER
}

model CommunityGuardian {
  id        String   @id @default(uuid())
  communityId String
  userId    String
  assignedBy String   // Admin or Architect who assigned
  assignedAt DateTime @default(now())
  
  community Community @relation(fields: [communityId], references: [id])
  user      User    @relation(fields: [userId], references: [id])
  
  @@unique([communityId, userId])
}

model CommunityChat {
  id        String   @id @default(uuid())
  communityId String @unique
  chatId    String   @unique
  
  community Community @relation(fields: [communityId], references: [id])
  chat      Chat     @relation(fields: [chatId], references: [id])
}

// Phase 10: Communities - Polls, Join Requests
model Poll {
  id        String   @id @default(uuid())
  postId    String   @unique
  question  String
  expiresAt DateTime?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  post      Post     @relation("PostPoll", fields: [postId], references: [id], onDelete: Cascade)
  options   PollOption[]
}

model PollOption {
  id        String   @id @default(uuid())
  pollId    String
  text      String
  sortOrder Int      @default(0)
  voteCount Int      @default(0)
  
  poll      Poll     @relation(fields: [pollId], references: [id], onDelete: Cascade)
  votes     PollVote[]
  
  @@index([pollId])
}

model PollVote {
  id        String   @id @default(uuid())
  pollId    String
  optionId  String
  userId    String
  createdAt DateTime @default(now())
  
  poll      Poll       @relation(fields: [pollId], references: [id], onDelete: Cascade)
  option    PollOption @relation(fields: [optionId], references: [id], onDelete: Cascade)
  
  @@unique([pollId, userId])
  @@index([optionId])
}

enum CommunityJoinRequestStatus {
  PENDING
  APPROVED
  REJECTED
  CANCELLED
}

model CommunityJoinRequest {
  id           String                   @id @default(uuid())
  communityId  String
  userId       String
  status       CommunityJoinRequestStatus @default(PENDING)
  requestedAt  DateTime                 @default(now())
  reviewedAt   DateTime?
  reviewedBy   String?
  
  community    Community @relation(fields: [communityId], references: [id], onDelete: Cascade)
  user         User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  
  @@unique([communityId, userId])
  @@index([communityId, status])
}

// Moderation
model Report {
  id          String   @id @default(uuid())
  reporterId  String
  targetType  ReportTargetType
  targetId    String
  reason      String
  description String?
  status      ReportStatus @default(OPEN)
  severity    ModerationSeverity @default(MEDIUM)
  reviewedBy  String?
  reviewedAt  DateTime?
  createdAt   DateTime @default(now())
  
  reporter User @relation(fields: [reporterId], references: [id])
}

enum ReportTargetType {
  USER
  POST
  COMMENT
  MESSAGE
  COMMUNITY
  LISTING
}

enum ReportStatus {
  OPEN
  REVIEWING
  RESOLVED
  DISMISSED
}

enum ModerationSeverity {
  LOW
  MEDIUM
  HIGH
  CRITICAL
}

model ModerationAction {
  id          String   @id @default(uuid())
  reportId    String?
  moderatorId String
  actionType  ActionType
  targetId    String
  targetType  ReportTargetType
  reason      String
  expiresAt   DateTime?
  createdAt   DateTime @default(now())
  
  report     Report? @relation(fields: [reportId], references: [id])
  moderator  User   @relation(fields: [moderatorId], references: [id])
}

enum ActionType {
  WARN
  MUTE
  SUSPEND
  BAN
  REMOVE_CONTENT
  ESCALATE
}

// FaceOff
model FaceOffCompetition {
  id          String   @id @default(uuid())
  category    String
  weekStart   DateTime
  weekEnd     DateTime
  status      CompetitionStatus @default(ACTIVE)
  createdAt   DateTime @default(now())
  
  submissions FaceOffSubmission[]
  votes       FaceOffVote[]
  winners     FaceOffWinner[]
}

enum CompetitionStatus {
  ACTIVE
  VOTING
  COMPLETED
}

model FaceOffSubmission {
  id          String   @id @default(uuid())
  competitionId String
  userId      String
  photoUrl    String
  perceptualHash String?  // For duplicate detection
  voteCount   Int      @default(0)
  isReported  Boolean  @default(false)
  createdAt   DateTime @default(now())
  
  competition FaceOffCompetition @relation(fields: [competitionId], references: [id])
  user        User     @relation(fields: [userId], references: [id])
  votes       FaceOffVote[]
}

model FaceOffVote {
  id        String   @id @default(uuid())
  submissionId String
  userId    String
  createdAt DateTime @default(now())
  
  submission FaceOffSubmission @relation(fields: [submissionId], references: [id])
  user       User     @relation(fields: [userId], references: [id])
  
  @@unique([submissionId, userId])
}

model FaceOffWinner {
  id          String   @id @default(uuid())
  competitionId String
  userId      String
  rank        Int
  title       String?   // King, Queen, etc.
  createdAt   DateTime @default(now())
}

// Marketplace
model MarketplaceListing {
  id          String   @id @default(uuid())
  sellerId    String
  title       String
  description String
  category    String
  price       Decimal  @db.Decimal(10, 2)
  condition   String
  city        String   // City-level only
  photos      String[] // Array of Tigris URLs
  status      ListingStatus @default(PENDING_REVIEW)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  
  seller  User       @relation(fields: [sellerId], references: [id])
}

enum ListingStatus {
  PENDING_REVIEW
  APPROVED
  REJECTED
  REMOVED
}

// Subscriptions
model Subscription {
  id          String   @id @default(uuid())
  userId      String
  type        SubscriptionType
  startDate   DateTime
  endDate     DateTime
  isActive    Boolean  @default(true)
  googlePlayToken String?  // Purchase token for verification
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  
  user User @relation(fields: [userId], references: [id])
}

enum SubscriptionType {
  ELITE
  ELITE_PRO
}

// Events
model Event {
  id          String   @id @default(uuid())
  organizerId String
  title       String
  description String
  startDate   DateTime
  endDate     DateTime
  location    String?
  status      EventStatus @default(PENDING_REVIEW)
  quotation   Decimal? @db.Decimal(10, 2)
  paymentStatus PaymentStatus @default(PENDING)
  isSponsored Boolean  @default(false)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  
  organizer User @relation(fields: [organizerId], references: [id])
}

enum EventStatus {
  PENDING_REVIEW
  APPROVED
  REJECTED
  COMPLETED
  CANCELLED
}

enum PaymentStatus {
  PENDING
  PAID
  REFUNDED
  FAILED
}

// Security & Vault
model SecurityEvent {
  id          String   @id @default(uuid())
  eventType   String
  actorId     String?
  targetId    String?
  ipAddress   String?
  deviceId    String?
  details     Json?
  createdAt   DateTime @default(now())
}

model IPDeviceRestriction {
  id          String   @id @default(uuid())
  ipAddress   String?
  deviceId    String?
  userId      String?
  reason      String
  isActive    Boolean  @default(true)
  createdBy   String   // Architect who created
  createdAt   DateTime @default(now())
  expiresAt   DateTime?
  revokedBy   String?
  revokedAt   DateTime?
}

model AuditLog {
  id          String   @id @default(uuid())
  actorId     String
  action      String
  targetType  String
  targetId    String
  details     Json?
  ipAddress   String?
  createdAt   DateTime @default(now())
}

model GlobalRoleChange {
  id           String   @id @default(uuid())
  actorId      String
  actorRole    UserRole
  targetUserId String
  fromRole     UserRole
  toRole       UserRole
  reason       String
  metadata     Json?
  ipAddress    String?
  userAgent    String?
  createdAt    DateTime @default(now())

  // No foreign keys: role-change history must survive user deletion, mirroring AuditLog.
  @@index([targetUserId, createdAt])
  @@index([actorId, createdAt])
  @@index([createdAt])
}

// Nearby Bluetooth (temporary, no server history)
model NearbyReport {
  id          String   @id @default(uuid())
  reporterId  String   // Temporary identifier
  deviceId    String   // Temporary device identifier
  description String
  encryptedEvidence String?  // Encrypted locally
  status      ReportStatus @default(PENDING_UPLOAD)
  createdAt   DateTime @default(now())
  uploadedAt  DateTime?
}
```

## Indexing Strategy

- `User.email` - unique, lookup by email
- `User.googleId` - unique, Google Sign-in lookup
- `Profile.username` - unique, public profile lookup
- `Post.authorId` - feed queries (`@@index([authorId, createdAt])` Phase 4)
- `Post.communityId` - community posts
- `Post.visibility + createdAt` - Phase 4 feed queries (`@@index([visibility, createdAt])`)
- `PostMedia.postId` unique with `mediaId`, `PostMedia.mediaId` - Phase 4 attachments
- `Like.postId` - like counts (`@@index([postId])` Phase 4; `@@unique([userId, postId])` keeps likes idempotent)
- `Comment.postId` - comment threads (`@@index([postId, createdAt])` Phase 4)
- `ChatParticipant.userId` - user's chats
- `Message.chatId` - chat history (`@@index([chatId, createdAt])` Phase 5)
- `Message.mediaId` - unique attachment link to Phase 3 media (`@unique` Phase 5; `ON DELETE SET NULL`)
- `Message (senderId, clientMessageId)` - send idempotency/dedup (`@@unique` Phase 5)
- `ChatParticipant.lastReadAt` / `lastReadMessageId` - per-participant unread counts (Phase 5)
- `DeviceToken.token` - FCM delivery target (`@unique` Phase 5A)
- `DeviceToken.userId` - devices per user / multi-device push (`@@index` Phase 5A)
- `Profile.pushNotificationsEnabled` / `showMessagePreview` - push prefs gating sends/previews (Phase 5A)
- `Connection.requesterId` / `Connection.addresseeId` - connection lookups
- `Report.status` - moderation queue
- `Report.assignedToId` - current handler (Phase 6)
- `UserBlock (blockerId, blockedId)` - block pair uniqueness/dedup (`@@unique` Phase 6)
- `UserBlock.blockedId` - incoming-block lookups (`@@index` Phase 6)
- `User.suspendedUntil` / `User.restrictedUntil` - active punishment windows enforced by `JwtAuthGuard` (Phase 6)
- `Profile.isDiscoverable` - Find People opt-out gate for recommendations/search pools (Phase 7)
- `User.isRandomChatTester` - internal-testing authorization for Random Chat (Phase 8A; direct-DB provisioning)
- `RandomChatSession.status + expiresAt` - active-session sweeper lookups (`@@index([status, expiresAt])` Phase 8A)
- `RandomChatSession.userAId` / `userBId` - participant session lookups (`@@index` Phase 8A)
- `RandomChatMessage.sessionId + createdAt` - session history (`@@index([sessionId, createdAt])` Phase 8A)
- `Profile.interests` - shared-interest matching/filtering for discovery pools (Phase 7; array column, matched via `hasSome`)
- `GlobalRoleChange.targetUserId + createdAt`, `actorId + createdAt`, `createdAt` - role-change history lookups (Phase 11)
- `IPDeviceRestriction.userId + isActive`, `ipAddress`, `deviceId` - restriction lookups/revocation (Phase 11)
- `SecurityEvent.eventType + createdAt`, `targetId + createdAt` - security event queries (Phase 11)
- `AuditLog.actorId + createdAt`, `targetType + targetId + createdAt`, `action + createdAt` - audit queries (Phase 11)
- `MarketplaceListing.status` - approved listings
- `Subscription.userId` - active subscriptions

## Retention Policies

- **Phase 4 posts:** Applied via migration `20261215043000_phase4_posts`
  (purely additive: `PostVisibility` enum, `Post.visibility`/`deletedAt`,
  `Comment.deletedAt`, `PostMedia` table, feed/like/comment indexes) with
  `prisma migrate deploy` after a verified backup; existing rows preserved.
  Post/comment deletion is soft (`deletedAt`); `likeCount`/`commentCount`
  are denormalized counters kept in sync by the posts service.
- **Phase 5 chats:** Applied via migration `20261215090000_phase5_chats`
  (additive: `Message.content` nullable, `Message.mediaId` unique FK to
  `Media` with `ON DELETE SET NULL`, `Message.clientMessageId` +
  `(senderId, clientMessageId)` unique, `deliveredAt`/`readAt`,
  `ChatParticipant.lastReadAt`/`lastReadMessageId`,
  `@@index([chatId, createdAt])`) with `prisma migrate deploy` after a
  verified backup; existing rows preserved. Direct 1:1 SOCIAL chats are
  persisted before broadcast; `MessageStatusLog` rows record every
  `SENT -> DELIVERED -> READ` transition. Anonymous/Community chats are
  unchanged and deferred. Presence liveness lives in Redis
  (`presence:{userId}`, 90s TTL, best-effort) mirrored from sockets.
- **Phase 5A notifications:** Applied via migration
  `20261215120000_phase5a_notifications` (additive: new `DeviceToken`
  table — `id`, `userId` FK cascade, `token` unique, `platform`,
  timestamps, `@@index([userId])` — plus `Profile.pushNotificationsEnabled`
  default `true` and `Profile.showMessagePreview` default `false`) with
  `prisma migrate deploy` after a verified backup; existing rows
  preserved. Tokens are delivery credentials for their owner only and
  are never exposed via API responses; invalid tokens reported by FCM
  (`registration-token-not-registered`, malformed-token
  `invalid-argument`) are deleted on send.
- **Phase 6 moderation:** Applied via migration
  `20261215130000_phase6_moderation` (additive: new `UserBlock` table —
  `blockerId`/`blockedId` user FKs with cascade, `createdAt`,
  `@@unique([blockerId, blockedId])`, `@@index([blockedId])` — plus
  `User.suspendedUntil`, `User.restrictedUntil`, `Report.assignedToId`,
  `Report.updatedAt`, and `DISMISS`/`RESTORE` values on the `ActionType`
  enum) with `prisma migrate deploy` after a verified backup; existing
  rows preserved. `Report` rows are moderation cases; every moderator
  decision (including dismiss/restore) appends an immutable
  `ModerationAction` audit row. Block state is distinct from the legacy
  `Connection.BLOCKED` status; both are honored by chat enforcement.
- **Phase 7 discovery:** Applied via migration
  `20261215140000_phase7_discovery` (single additive column:
  `Profile.isDiscoverable BOOLEAN NOT NULL DEFAULT true`) with
  `prisma migrate deploy` after a verified backup; existing rows
  preserved. Discovery reuses `Profile.interests`,
  `Profile.profileVisibility`, the existing `Connection` model
  (`@@unique([requesterId, addresseeId])`, statuses
  `PENDING`/`ACCEPTED`/`REJECTED`/`BLOCKED`), and `UserBlock` — no new
  tables or enums. Cancelling an outgoing friend request deletes the
  `Connection` row (rather than flipping it to `REJECTED`) so either
  side can start a fresh request later.
- **Phase 8A random chat (internal testing only):** Applied via
  migration `20261215150000_phase8a_random_chat` (additive:
  `User.isRandomChatTester BOOLEAN NOT NULL DEFAULT false`,
  `RandomSessionStatus`/`RandomSessionEndReason` enums, new
  `RandomChatSession` table — aliases, participant FKs with cascade,
  `status`, `expiresAt`, indexes `[status, expiresAt]`, `[userAId]`,
  `[userBId]` — and `RandomChatMessage` table — cascade FK,
  `@@index([sessionId, createdAt])`) with `prisma migrate deploy`
  after a verified backup; existing rows preserved. Live queue/
  match/session state lives in Redis (`random:queue` LIST,
  `random:sessions:expiry` ZSET, per-session HASH + per-user pointer,
  recent-pair SETs, NX match lock). Messages are hard-deleted when
  a session ends (leave/skip/block/expiry); session metadata is
  retained for report resolution and friend-request conversion.
  Deliberately separate from social `Chat`/`Message` (whose legacy
  anonymous fields remain unused).
- **Phase 11 role management & Architect Vault:** Applied via migrations
  `20261219092355_phase11_role_vault` through
  `20261219130000_create_enum_types` (5 additive migrations). New
  `GlobalRoleChange` table with indexes `[targetUserId, createdAt]`,
  `[actorId, createdAt]`, `[createdAt]`; `UserRole` enum type; indexes on
  `SecurityEvent.eventType/createdAt`, `SecurityEvent.targetId/createdAt`,
  `IPDeviceRestriction.userId/isActive`, `IPDeviceRestriction.ipAddress`,
  `IPDeviceRestriction.deviceId`, `AuditLog.actorId/createdAt`,
  `AuditLog.targetType/targetId/createdAt`, `AuditLog.action/createdAt`;
  plus `Profile_membershipExpiresAt_idx` index (in migration 4, where the
  `membershipExpiresAt` column is added). No tables, columns, or data are
  altered or dropped. **Not applied to the live database** (live remains at
  10 migrations); apply with `prisma migrate deploy` after a verified
  backup.
- **Anonymous chat messages:** Deleted after 30-minute session expiry
- **Report evidence:** Retained while report is open, deleted after resolution per policy
- **Deleted accounts:** Anonymized after 30 days, hard-deleted after 90 days
- **Security events:** Retained for 2 years (Architect Vault)
- **Media:** Deleted when associated content is deleted

### Migration-history notes

- All 5 Phase 11 / drift-reconciliation migrations are production-safe and
  apply in timestamp order on both fresh and existing databases:
  1. `20261219092355_phase11_role_vault` — creates `GlobalRoleChange` table,
     `UserRole` enum type (self-contained, idempotent), and indexes on
     existing tables (`SecurityEvent`, `IPDeviceRestriction`, `AuditLog`) with
     `IF NOT EXISTS` guards. The `Profile_membershipExpiresAt_idx` index was
     moved to migration 4 because the column is added there.
  2. `20261219100000_add_token_version_to_user` — adds `User.tokenVersion`
     with `IF NOT EXISTS` guard (idempotent if column already exists).
  3. `20261219110000_add_missing_user_columns` — adds `User.suspendedUntil`,
     `restrictedUntil`, `lastSeenAt`, `bannedReason`, `isRandomChatTester`
     with `IF NOT EXISTS` guards.
  4. `20261219120000_add_missing_profile_columns` — adds `Profile.interests`,
     `isDiscoverable`, `profileVisibility`, `friendRequestPermission`,
     `onlineStatusVisibility`, `lastSeenVisibility`, `pushNotificationsEnabled`,
     `showMessagePreview`, `onboardingCompletedAt`, `avatarMediaId`,
     `membership`, `membershipExpiresAt` with `IF NOT EXISTS` guards, plus
     `Profile_membershipExpiresAt_idx` index.
  5. `20261219130000_create_enum_types` — creates all 24 PG enum types with
     `IF NOT EXISTS` guards, then converts Profile TEXT columns to enum types.

- All migrations are additive only: no tables, columns, enums, or rows are
  dropped. Existing data is preserved.
- The live database remains at 10 migrations; these 5 migrations have NOT
  been applied to production. Apply with `prisma migrate deploy` after a
  verified backup and a separate change window.
- `SecurityEvent` retention is 2 years; `GlobalRoleChange`/`AuditLog` are
  append-only with no deletion endpoint.
- Verified: all 15 migrations apply successfully on a fresh empty database
  and on an existing-schema database with pre-existing data (data preserved).
  Integration tests: 41/41 passing against `chatting_app_m4_test` scratch DB
  (dropped after verification).
