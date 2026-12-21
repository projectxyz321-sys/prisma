import { Platform } from "react-native";

export type ProfileVisibility = "PUBLIC" | "FRIENDS" | "PRIVATE";
export type VisibilityScope = "EVERYONE" | "FRIENDS" | "NOBODY";

export interface Profile {
  id: string;
  userId: string;
  username: string;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  gender: string | null;
  location: string | null;
  isLocationPublic: boolean;
  isGenderPublic: boolean;
  isEmailPublic: boolean;
  interests: string[];
  avatarMediaId: string | null;
  profileVisibility: ProfileVisibility;
  friendRequestPermission: VisibilityScope;
  onlineStatusVisibility: VisibilityScope;
  lastSeenVisibility: VisibilityScope;
  onboardingCompletedAt: string | null;
  membership: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  isEmailVerified: boolean;
  is18Plus: boolean;
  birthYear: number | null;
  role: string;
  isActive: boolean;
  isBanned: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
  profile?: Profile | null;
}

export interface PrivacySettings {
  profileVisibility: ProfileVisibility;
  friendRequestPermission: VisibilityScope;
  onlineStatusVisibility: VisibilityScope;
  lastSeenVisibility: VisibilityScope;
  isDiscoverable: boolean;
  pushNotificationsEnabled: boolean;
  showMessagePreview: boolean;
}

export interface DeviceSummary {
  id: string;
  platform: string;
  createdAt: string;
  updatedAt: string;
}

// Phase 6: moderation types.
export type ReportTargetType = "USER" | "POST" | "COMMENT" | "MESSAGE";

export type ReportReasonValue =
  | "SPAM"
  | "HARASSMENT"
  | "HATE_SPEECH"
  | "VIOLENT_CONTENT"
  | "SEXUAL_CONTENT"
  | "SELF_HARM"
  | "IMPERSONATION"
  | "PRIVATE_INFO"
  | "OTHER";

export const REPORT_REASON_OPTIONS: {
  value: ReportReasonValue;
  label: string;
}[] = [
  { value: "SPAM", label: "Spam or scam" },
  { value: "HARASSMENT", label: "Harassment or bullying" },
  { value: "HATE_SPEECH", label: "Hate speech or symbols" },
  { value: "VIOLENT_CONTENT", label: "Violence or threats" },
  { value: "SEXUAL_CONTENT", label: "Sexual or inappropriate content" },
  { value: "SELF_HARM", label: "Self-harm or dangerous behavior" },
  { value: "IMPERSONATION", label: "Impersonation" },
  { value: "PRIVATE_INFO", label: "Shares private information" },
  { value: "OTHER", label: "Something else" },
];

export interface ReportRecord {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  description: string | null;
  status: string;
  severity: string;
  createdAt: string;
}

export interface BlockedUserSummary {
  userId: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  blockedAt: string;
}

export interface BlockResult {
  blockerId: string;
  blockedId: string;
  createdAt: string;
  alreadyBlocked: boolean;
}

export type MediaCategory = "PROFILE_PICTURE" | "IMAGE" | "VIDEO";
export type MediaVisibility = "PUBLIC" | "FRIENDS" | "PRIVATE";

export interface MediaRecord {
  id: string;
  ownerId: string;
  key: string;
  category: MediaCategory;
  visibility: MediaVisibility;
  mimeType: string;
  sizeBytes: number;
  originalFileName: string | null;
  setAsAvatar: boolean;
  status: "PENDING_UPLOAD" | "READY" | "FAILED" | "DELETED";
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InitiateMediaUploadPayload {
  category: MediaCategory;
  mimeType: string;
  sizeBytes: number;
  fileName?: string;
  visibility?: MediaVisibility;
  setAsAvatar?: boolean;
}

export interface InitiateMediaUploadResponse {
  mediaId: string;
  key: string;
  uploadUrl: string;
  expiresInSeconds: number;
  requiredHeaders: { "Content-Type": string };
  category: MediaCategory;
  mimeType: string;
  sizeBytes: number;
  status: string;
}

export interface MediaAccessUrlResponse {
  url: string;
  expiresInSeconds: number;
  mediaId: string;
}

export type PostVisibility = "PUBLIC" | "FRIENDS" | "PRIVATE";

export interface PostAuthor {
  id: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface PostMediaItem {
  id: string;
  mediaId: string;
  mimeType: string;
  url: string | null;
}

export interface PostRecord {
  id: string;
  content: string | null;
  visibility: PostVisibility;
  createdAt: string;
  updatedAt: string;
  author: PostAuthor;
  media: PostMediaItem[];
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  isOwnPost: boolean;
}

export interface CommentRecord {
  id: string;
  postId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  author: PostAuthor;
  isOwnComment: boolean;
}

export interface FeedResponse {
  posts: PostRecord[];
  nextCursor: string | null;
}

export interface CommentsResponse {
  comments: CommentRecord[];
  nextCursor: string | null;
}

export interface LikeResponse {
  postId: string;
  liked: boolean;
  likeCount: number;
}

export type ChatMessageStatus = "SENT" | "DELIVERED" | "READ" | "FAILED";

export interface ChatOtherUser {
  id: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  isOnline: boolean;
  lastSeenAt: string | null;
}

export interface ChatMediaAttachment {
  id: string;
  category: "IMAGE" | "VIDEO";
  mimeType: string;
  url: string | null;
}

export interface ChatMessageRecord {
  id: string;
  chatId: string;
  senderId: string;
  content: string | null;
  clientMessageId: string | null;
  status: ChatMessageStatus;
  deliveredAt: string | null;
  readAt: string | null;
  createdAt: string;
  media: ChatMediaAttachment | null;
}

export interface ChatRecord {
  id: string;
  type: string;
  createdAt: string;
  updatedAt: string;
  otherUser: ChatOtherUser | null;
  lastMessage: ChatMessageRecord | null;
  unreadCount: number;
}

export interface ChatListResponse {
  chats: ChatRecord[];
  nextCursor: string | null;
}

export interface ChatMessagesResponse {
  messages: ChatMessageRecord[];
  nextCursor: string | null;
}

export interface FriendSummary {
  id: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  isOnline: boolean;
  lastSeenAt: string | null;
}

export interface FriendRequestResult {
  connectionId: string;
  status: "PENDING" | "ACCEPTED" | "REJECTED";
  friend?: FriendSummary;
}

export interface IncomingFriendRequest {
  connectionId: string;
  requestedAt: string;
  user: FriendSummary;
}

// Phase 7: Find People cards with explainable matching signals.
export type PersonRelationship =
  "NONE" | "OUTGOING_PENDING" | "INCOMING_PENDING" | "FRIENDS";

export interface PersonCard {
  userId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  sharedInterests: string[];
  mutualFriends: number;
  reasons: string[];
  relationship: PersonRelationship;
  connectionId: string | null;
  createdAt: string;
}

export interface PeopleResponse {
  people: PersonCard[];
  nextCursor: string | null;
}

// Phase 8A: internal-testing random chat. Payloads are alias-only by
// design — no user ids or profile fields exist in these types.
export interface RandomChatStatus {
  enabled: boolean;
  authorized: boolean;
  available: boolean;
}

export interface RandomSessionView {
  sessionId: string;
  myAlias: string;
  partnerAlias: string;
  partnerOnline: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface RandomMessageRecord {
  id: string;
  alias: string;
  mine: boolean;
  content: string;
  createdAt: string;
}

export type RandomJoinResult =
  { status: "queued" } | { status: "matched"; session: RandomSessionView };

export interface CreatePostPayload {
  content?: string;
  visibility?: PostVisibility;
  mediaIds?: string[];
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponse extends AuthTokens {
  user: AuthUser;
}

export interface CreateProfilePayload {
  username: string;
  displayName?: string;
  bio?: string;
  avatarUrl?: string;
  gender?: string;
  location?: string;
  isLocationPublic?: boolean;
  isGenderPublic?: boolean;
  interests?: string[];
}

export interface UpdateProfilePayload {
  username?: string;
  displayName?: string;
  bio?: string;
  avatarUrl?: string;
  gender?: string;
  location?: string;
  isLocationPublic?: boolean;
  isGenderPublic?: boolean;
  isEmailPublic?: boolean;
  interests?: string[];
}

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function resolveBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL as string | undefined;
  if (fromEnv && fromEnv.trim().length > 0) {
    return fromEnv.replace(/\/+$/, "");
  }
  // Android emulator reaches the host via 10.0.2.2; iOS simulator / web use localhost.
  // On a physical device, set EXPO_PUBLIC_API_URL to the dev machine's LAN IP.
  const host = Platform.OS === "android" ? "10.0.2.2" : "localhost";
  return `http://${host}:3000`;
}

export const API_BASE_URL = resolveBaseUrl();

let accessToken: string | null = null;
let refreshToken: string | null = null;
let tokenListener:
  ((access: string | null, refresh: string | null) => void) | null = null;

export function registerTokenListener(
  listener: ((access: string | null, refresh: string | null) => void) | null,
): void {
  tokenListener = listener;
}

export function setApiTokens(
  access: string | null,
  refresh: string | null,
): void {
  accessToken = access;
  refreshToken = refresh;
  notifyTokensChanged();
}

export function clearApiTokens(): void {
  accessToken = null;
  refreshToken = null;
}

function notifyTokensChanged(): void {
  if (tokenListener) {
    tokenListener(accessToken, refreshToken);
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  auth?: boolean;
}

function extractErrorMessage(data: any, fallback: string): string {
  if (data && typeof data === "object") {
    const message = (data as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) return message;
    if (Array.isArray(message) && message.length > 0) return message.join(", ");
  }
  return fallback;
}

async function parseBody(response: Response): Promise<any> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function refreshTokensOnce(): Promise<boolean> {
  if (!refreshToken) return false;
  try {
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    const data = await parseBody(response);
    if (!response.ok || !data?.accessToken || !data?.refreshToken) {
      clearApiTokens();
      notifyTokensChanged();
      return false;
    }
    accessToken = data.accessToken as string;
    refreshToken = data.refreshToken as string;
    notifyTokensChanged();
    return true;
  } catch {
    clearApiTokens();
    notifyTokensChanged();
    return false;
  }
}

let refreshInFlight: Promise<boolean> | null = null;

function refreshTokensShared(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = refreshTokensOnce().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

export function getAccessToken(): string | null {
  return accessToken;
}

/** Returns a currently-valid access token, proactively refreshing if expired. Used by the chat socket handshake. */
export async function ensureFreshAccessToken(): Promise<string | null> {
  if (!accessToken) {
    return null;
  }
  if (isAccessTokenExpired(accessToken)) {
    await refreshTokensShared();
  }
  return accessToken;
}

function isAccessTokenExpired(token: string): boolean {
  try {
    const part = token.split(".")[1];
    if (!part) return false;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    return (
      typeof payload.exp === "number" &&
      payload.exp * 1000 <= Date.now() + 30_000
    );
  } catch {
    return false;
  }
}

async function request<T>(
  path: string,
  options: RequestOptions = {},
  isRetry = false,
): Promise<T> {
  // Optional-auth endpoints degrade to guest on expired tokens instead of
  // returning 401, so refresh proactively when the access token has expired.
  if (options.auth && accessToken && isAccessTokenExpired(accessToken)) {
    await refreshTokensShared();
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.auth && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body:
        options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      "Could not reach the server. Check that the backend is running and the API URL is correct.",
    );
  }

  const data = await parseBody(response);

  if (response.status === 401 && options.auth && !isRetry && refreshToken) {
    const refreshed = await refreshTokensShared();
    if (refreshed) {
      return request<T>(path, options, true);
    }
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      extractErrorMessage(data, `Request failed (${response.status}).`),
    );
  }

  return data as T;
}

export type MemberRole = "OWNER" | "GUARDIAN" | "MEMBER";

export interface CommunityMember {
  userId: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  role: MemberRole;
  joinedAt: string;
  isMuted: boolean;
  mutedUntil: string | null;
}

export interface Community {
  id: string;
  name: string;
  handle: string;
  description: string | null;
  iconUrl: string | null;
  bannerUrl: string | null;
  ownerId: string;
  isPrivate: boolean;
  rules: string | null;
  category: string | null;
  memberCount: number;
  postCount: number;
  isMember: boolean;
  membershipStatus: "MEMBER" | "PENDING" | "NONE" | null;
  myRole: MemberRole | null;
  isMuted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityPost {
  id: string;
  communityId: string;
  authorId: string;
  content: string | null;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  author: PostAuthor;
  media: PostMediaItem[];
  likeCount: number;
  commentCount: number;
  poll: CommunityPoll | null;
  likedByMe: boolean;
  isOwnPost: boolean;
}

export interface CommunityPoll {
  id: string;
  question: string;
  expiresAt: string | null;
  options: CommunityPollOption[];
  userVote: string | null;
}

export interface CommunityPollOption {
  id: string;
  text: string;
  voteCount: number;
  votedByMe: boolean;
}

export interface CommunityJoinRequest {
  id: string;
  communityId: string;
  userId: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  requestedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  user: {
    id: string;
    username: string | null;
    displayName: string | null;
    avatarUrl: string | null;
  };
}

export interface CommunitiesResponse {
  communities: Community[];
  nextCursor: string | null;
}

export interface CommunityPostsResponse {
  posts: CommunityPost[];
  nextCursor: string | null;
}

export interface CommunityMembersResponse {
  members: CommunityMember[];
  nextCursor: string | null;
}

export interface CommunityJoinRequestsResponse {
  requests: CommunityJoinRequest[];
  nextCursor: string | null;
}

export interface CommunityChatMessage {
  chatId: string;
  senderId: string;
  content: string | null;
  clientMessageId: string | null;
  /** Present only for locally queued optimistic messages. */
  id?: string;
  status: "SENT" | "DELIVERED" | "READ" | "FAILED";
  deliveredAt: string | null;
  readAt: string | null;
  createdAt: string;
  media: ChatMediaAttachment | null;
}

export interface CommunityChat {
  id: string;
  communityId: string;
  type: "COMMUNITY";
  participantIds: string[];
  lastMessage: CommunityChatMessage | null;
  unreadCount: number;
}

// Phase 11: Admin Panel and Architect Vault types.

export const ADMIN_USER_ROLES = [
  "USER",
  "ELITE",
  "ELITE_PRO",
  "GUARDIAN",
  "ADMIN",
  "ARCHITECT",
] as const;
export type AdminUserRole = (typeof ADMIN_USER_ROLES)[number];

export const ADMIN_USER_STATUSES = [
  "ACTIVE",
  "BANNED",
  "SUSPENDED",
  "RESTRICTED",
  "INACTIVE",
  "ALL",
] as const;
export type AdminUserStatus = (typeof ADMIN_USER_STATUSES)[number];

export interface AdminUserSummary {
  id: string;
  email: string;
  role: AdminUserRole;
  status: AdminUserStatus;
  isActive: boolean;
  isBanned: boolean;
  suspendedUntil: string | null;
  restrictedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  profile: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
    membership: string;
    membershipExpiresAt: string | null;
  } | null;
}

export interface AdminListResult {
  users: AdminUserSummary[];
  nextCursor: string | null;
}

export interface AdminUserDetail {
  id: string;
  email: string;
  role: AdminUserRole;
  status: AdminUserStatus;
  isActive: boolean;
  isBanned: boolean;
  suspendedUntil: string | null;
  restrictedUntil: string | null;
  bannedReason: string | null;
  is18Plus: boolean;
  createdAt: string;
  updatedAt: string;
  profile: {
    id: string;
    username: string;
    displayName: string | null;
    bio: string | null;
    avatarUrl: string | null;
    gender: string | null;
    location: string | null;
    isLocationPublic: boolean;
    isGenderPublic: boolean;
    isEmailPublic: boolean;
    interests: string[];
    membership: string;
    membershipExpiresAt: string | null;
    onboardingCompletedAt: string | null;
    createdAt: string;
    updatedAt: string;
  } | null;
  memberships: {
    communityId: string;
    communityName: string;
    communityHandle: string;
    communityIsPrivate: boolean;
    communityDeletedAt: string | null;
    role: string;
    joinedAt: string;
    mutedUntil: string | null;
  }[];
  restrictions: {
    id: string;
    ipAddress: string | null;
    deviceId: string | null;
    reason: string;
    isActive: boolean;
    createdAt: string;
    expiresAt: string | null;
    revokedBy: string | null;
    revokedAt: string | null;
  }[];
}

export interface ChangeUserRolePayload {
  role: AdminUserRole;
  reason: string;
  expiresAt?: string;
}

export interface ChangeUserRoleResult {
  changeId: string;
  userId: string;
  previousRole: AdminUserRole;
  role: AdminUserRole;
  membership: {
    membership: string;
    membershipExpiresAt: string | null;
  } | null;
  changedAt: string;
}

// Vault types
export interface VaultAuditLogEntry {
  id: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface VaultSecurityEvent {
  id: string;
  eventType: string;
  actorId: string | null;
  targetId: string | null;
  ipAddress: string | null;
  deviceId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface VaultRoleChange {
  id: string;
  actorId: string;
  actorRole: AdminUserRole;
  targetUserId: string;
  fromRole: AdminUserRole;
  toRole: AdminUserRole;
  reason: string;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface VaultRestriction {
  id: string;
  ipAddress: string | null;
  deviceId: string | null;
  userId: string | null;
  reason: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  revokedBy: string | null;
  revokedAt: string | null;
}

export interface VaultCategory<T> {
  items: T[];
  total: number;
  truncated: boolean;
  nextCursor: string | null;
}

export interface VaultCaseUser {
  id: string;
  role: AdminUserRole;
  status: "ACTIVE" | "BANNED" | "SUSPENDED" | "RESTRICTED" | "INACTIVE";
  isActive: boolean;
  isBanned: boolean;
  suspendedUntil: string | null;
  restrictedUntil: string | null;
  bannedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VaultCaseProfile {
  username: string;
  displayName: string | null;
  membership: "FREE" | "ELITE" | "ELITE_PRO";
  membershipExpiresAt: string | null;
}

export interface VaultSecurityCaseFile {
  user: VaultCaseUser;
  profile: VaultCaseProfile | null;
  summary: {
    auditLogs: number;
    securityEvents: number;
    roleChanges: number;
    restrictions: number;
    activeRestrictions: number;
  };
  auditLogs: VaultCategory<VaultAuditLogEntry>;
  securityEvents: VaultCategory<VaultSecurityEvent>;
  roleChanges: VaultCategory<VaultRoleChange>;
  restrictions: VaultCategory<VaultRestriction>;
}

export interface CreateRestrictionPayload {
  ipAddress?: string;
  deviceId?: string;
  userId?: string;
  reason: string;
  expiresAt?: string;
}

export interface RevokeRestrictionPayload {
  reason: string;
}

export const api = {
  async health(): Promise<{ status: string }> {
    return request<{ status: string }>("/health");
  },

  async sendOtp(email: string): Promise<{ message: string }> {
    return request<{ message: string }>("/auth/send-otp", {
      method: "POST",
      body: { email },
    });
  },

  async verifyOtp(payload: {
    email: string;
    otp: string;
    is18Plus?: boolean;
    birthYear?: number;
  }): Promise<AuthResponse> {
    return request<AuthResponse>("/auth/verify-otp", {
      method: "POST",
      body: payload,
    });
  },

  async refreshTokens(token: string): Promise<AuthTokens> {
    return request<AuthTokens>("/auth/refresh", {
      method: "POST",
      body: { refreshToken: token },
    });
  },

  async logout(): Promise<{ message: string }> {
    return request<{ message: string }>("/auth/logout", {
      method: "POST",
      auth: true,
      body: { refreshToken: refreshToken ?? undefined },
    });
  },

  async logoutAll(): Promise<{ message: string }> {
    return request<{ message: string }>("/auth/logout-all", {
      method: "POST",
      auth: true,
    });
  },

  async me(): Promise<AuthUser> {
    return request<AuthUser>("/auth/me", { auth: true });
  },

  async checkUsername(username: string): Promise<{ available: boolean }> {
    return request<{ available: boolean }>("/users/check-username", {
      method: "POST",
      body: { username },
    });
  },

  async getMyProfile(): Promise<AuthUser> {
    return request<AuthUser>("/users/me", { auth: true });
  },

  async getProfileByUsername(username: string): Promise<any> {
    return request<any>(`/users/profile/${encodeURIComponent(username)}`, {
      auth: true,
    });
  },

  async createProfile(payload: CreateProfilePayload): Promise<Profile> {
    return request<Profile>("/users/profile", {
      method: "POST",
      auth: true,
      body: payload,
    });
  },

  async updateProfile(payload: UpdateProfilePayload): Promise<Profile> {
    return request<Profile>("/users/profile", {
      method: "PATCH",
      auth: true,
      body: payload,
    });
  },

  async getPrivacySettings(): Promise<PrivacySettings> {
    return request<PrivacySettings>("/users/me/privacy", { auth: true });
  },

  async updatePrivacySettings(
    payload: Partial<PrivacySettings>,
  ): Promise<PrivacySettings> {
    return request<PrivacySettings>("/users/me/privacy", {
      method: "PATCH",
      auth: true,
      body: payload,
    });
  },

  async registerDevice(
    token: string,
    platform: "android" | "ios" | "web",
  ): Promise<DeviceSummary> {
    return request<DeviceSummary>("/devices", {
      method: "POST",
      auth: true,
      body: { token, platform },
    });
  },

  async unregisterDevice(token: string): Promise<void> {
    return request<void>(`/devices/${encodeURIComponent(token)}`, {
      method: "DELETE",
      auth: true,
    });
  },

  async listDevices(): Promise<DeviceSummary[]> {
    return request<DeviceSummary[]>("/devices", { auth: true });
  },

  // Phase 6: reporting and blocking.
  async createReport(payload: {
    targetType: ReportTargetType;
    targetId: string;
    reason: ReportReasonValue;
    description?: string;
  }): Promise<ReportRecord> {
    return request<ReportRecord>("/reports", {
      method: "POST",
      auth: true,
      body: payload,
    });
  },

  async listMyReports(limit = 20): Promise<{ reports: ReportRecord[] }> {
    return request<{ reports: ReportRecord[] }>(`/reports/me?limit=${limit}`, {
      auth: true,
    });
  },

  async blockUser(userId: string): Promise<BlockResult> {
    return request<BlockResult>(`/users/${userId}/block`, {
      method: "POST",
      auth: true,
    });
  },

  async unblockUser(userId: string): Promise<void> {
    return request<void>(`/users/${userId}/block`, {
      method: "DELETE",
      auth: true,
    });
  },

  async listBlockedUsers(): Promise<{ blocked: BlockedUserSummary[] }> {
    return request<{ blocked: BlockedUserSummary[] }>("/users/me/blocked", {
      auth: true,
    });
  },

  async initiateMediaUpload(
    payload: InitiateMediaUploadPayload,
  ): Promise<InitiateMediaUploadResponse> {
    return request<InitiateMediaUploadResponse>("/media/initiate", {
      method: "POST",
      auth: true,
      body: payload,
    });
  },

  async confirmMediaUpload(
    mediaId: string,
  ): Promise<{ media: MediaRecord; alreadyConfirmed: boolean }> {
    return request<{ media: MediaRecord; alreadyConfirmed: boolean }>(
      `/media/${encodeURIComponent(mediaId)}/confirm`,
      {
        method: "POST",
        auth: true,
      },
    );
  },

  async listMyMedia(): Promise<MediaRecord[]> {
    return request<MediaRecord[]>("/media", { auth: true });
  },

  async getMyMedia(mediaId: string): Promise<MediaRecord> {
    return request<MediaRecord>(`/media/${encodeURIComponent(mediaId)}`, {
      auth: true,
    });
  },

  async getMediaAccessUrl(mediaId: string): Promise<MediaAccessUrlResponse> {
    return request<MediaAccessUrlResponse>(
      `/media/${encodeURIComponent(mediaId)}/access-url`,
      { auth: true },
    );
  },

  async deleteMedia(
    mediaId: string,
  ): Promise<{ deleted: boolean; mediaId: string }> {
    return request<{ deleted: boolean; mediaId: string }>(
      `/media/${encodeURIComponent(mediaId)}`,
      {
        method: "DELETE",
        auth: true,
      },
    );
  },

  async completeOnboarding(
    payload: Partial<PrivacySettings> & { interests?: string[] },
  ): Promise<{
    onboardingCompleted: boolean;
    completedAt: string;
    profile: Profile;
    privacy: PrivacySettings;
  }> {
    return request("/users/me/complete-onboarding", {
      method: "POST",
      auth: true,
      body: payload,
    });
  },

  async getFeed(cursor?: string, limit = 20): Promise<FeedResponse> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) params.set("cursor", cursor);
    return request<FeedResponse>(`/posts/feed?${params.toString()}`, {
      auth: true,
    });
  },

  async getPost(postId: string): Promise<PostRecord> {
    return request<PostRecord>(`/posts/${encodeURIComponent(postId)}`, {
      auth: true,
    });
  },

  async createPost(payload: CreatePostPayload): Promise<PostRecord> {
    return request<PostRecord>("/posts", {
      method: "POST",
      auth: true,
      body: payload,
    });
  },

  async updatePost(
    postId: string,
    payload: CreatePostPayload,
  ): Promise<PostRecord> {
    return request<PostRecord>(`/posts/${encodeURIComponent(postId)}`, {
      method: "PATCH",
      auth: true,
      body: payload,
    });
  },

  async deletePost(
    postId: string,
  ): Promise<{ deleted: boolean; postId: string }> {
    return request<{ deleted: boolean; postId: string }>(
      `/posts/${encodeURIComponent(postId)}`,
      {
        method: "DELETE",
        auth: true,
      },
    );
  },

  async likePost(postId: string): Promise<LikeResponse> {
    return request<LikeResponse>(`/posts/${encodeURIComponent(postId)}/like`, {
      method: "POST",
      auth: true,
    });
  },

  async unlikePost(postId: string): Promise<LikeResponse> {
    return request<LikeResponse>(`/posts/${encodeURIComponent(postId)}/like`, {
      method: "DELETE",
      auth: true,
    });
  },

  async listComments(
    postId: string,
    cursor?: string,
    limit = 20,
  ): Promise<CommentsResponse> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) params.set("cursor", cursor);
    return request<CommentsResponse>(
      `/posts/${encodeURIComponent(postId)}/comments?${params.toString()}`,
      { auth: true },
    );
  },

  async createComment(postId: string, content: string): Promise<CommentRecord> {
    return request<CommentRecord>(
      `/posts/${encodeURIComponent(postId)}/comments`,
      {
        method: "POST",
        auth: true,
        body: { content },
      },
    );
  },

  async deleteComment(
    postId: string,
    commentId: string,
  ): Promise<{ deleted: boolean; commentId: string }> {
    return request<{ deleted: boolean; commentId: string }>(
      `/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      { method: "DELETE", auth: true },
    );
  },

  async listChats(
    params: { limit?: number; before?: string } = {},
  ): Promise<ChatListResponse> {
    const search = new URLSearchParams();
    if (params.limit) search.set("limit", String(params.limit));
    if (params.before) search.set("before", params.before);
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<ChatListResponse>(`/chats${suffix}`, { auth: true });
  },

  async createChat(participantId: string): Promise<ChatRecord> {
    return request<ChatRecord>("/chats", {
      method: "POST",
      auth: true,
      body: { participantId },
    });
  },

  async getChat(chatId: string): Promise<ChatRecord> {
    return request<ChatRecord>(`/chats/${encodeURIComponent(chatId)}`, {
      auth: true,
    });
  },

  async listChatMessages(
    chatId: string,
    params: { limit?: number; before?: string } = {},
  ): Promise<ChatMessagesResponse> {
    const search = new URLSearchParams();
    if (params.limit) search.set("limit", String(params.limit));
    if (params.before) search.set("before", params.before);
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<ChatMessagesResponse>(
      `/chats/${encodeURIComponent(chatId)}/messages${suffix}`,
      { auth: true },
    );
  },

  async sendChatMessage(
    chatId: string,
    payload: { content?: string; mediaId?: string; clientMessageId?: string },
  ): Promise<ChatMessageRecord> {
    return request<ChatMessageRecord>(
      `/chats/${encodeURIComponent(chatId)}/messages`,
      {
        method: "POST",
        auth: true,
        body: payload,
      },
    );
  },

  async markChatRead(
    chatId: string,
    messageId?: string,
  ): Promise<{
    chatId: string;
    upToMessageId: string | null;
    updatedCount: number;
  }> {
    return request(`/chats/${encodeURIComponent(chatId)}/read`, {
      method: "POST",
      auth: true,
      body: messageId ? { messageId } : {},
    });
  },

  async listFriends(): Promise<{ friends: FriendSummary[] }> {
    return request<{ friends: FriendSummary[] }>("/users/friends", {
      auth: true,
    });
  },

  async sendFriendRequest(payload: {
    userId?: string;
    username?: string;
  }): Promise<FriendRequestResult> {
    return request<FriendRequestResult>("/users/friends/request", {
      method: "POST",
      auth: true,
      body: payload,
    });
  },

  async acceptFriendRequest(
    connectionId: string,
  ): Promise<FriendRequestResult> {
    return request<FriendRequestResult>(
      `/users/friends/${encodeURIComponent(connectionId)}/accept`,
      { method: "POST", auth: true },
    );
  },

  async rejectFriendRequest(
    connectionId: string,
  ): Promise<FriendRequestResult> {
    return request<FriendRequestResult>(
      `/users/friends/${encodeURIComponent(connectionId)}/reject`,
      { method: "POST", auth: true },
    );
  },

  async listIncomingFriendRequests(): Promise<{
    requests: IncomingFriendRequest[];
  }> {
    return request<{ requests: IncomingFriendRequest[] }>(
      "/users/friends/requests/incoming",
      {
        auth: true,
      },
    );
  },

  // Phase 7: Find People discovery + outgoing request management.
  async listOutgoingFriendRequests(): Promise<{
    requests: IncomingFriendRequest[];
  }> {
    return request<{ requests: IncomingFriendRequest[] }>(
      "/users/friends/requests/outgoing",
      {
        auth: true,
      },
    );
  },

  async cancelFriendRequest(
    connectionId: string,
  ): Promise<{ cancelled: boolean; connectionId: string }> {
    return request<{ cancelled: boolean; connectionId: string }>(
      `/users/friends/requests/outgoing/${encodeURIComponent(connectionId)}`,
      { method: "DELETE", auth: true },
    );
  },

  async getRecommendations(
    params: {
      interest?: string;
      seed?: string;
      limit?: number;
      cursor?: string;
    } = {},
  ): Promise<PeopleResponse> {
    const search = new URLSearchParams();
    if (params.interest) search.set("interest", params.interest);
    if (params.seed) search.set("seed", params.seed);
    if (params.limit) search.set("limit", String(params.limit));
    if (params.cursor) search.set("cursor", params.cursor);
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<PeopleResponse>(`/users/recommendations${suffix}`, {
      auth: true,
    });
  },

  async searchPeople(
    params: {
      q?: string;
      interest?: string;
      limit?: number;
      cursor?: string;
    } = {},
  ): Promise<PeopleResponse> {
    const search = new URLSearchParams();
    if (params.q) search.set("q", params.q);
    if (params.interest) search.set("interest", params.interest);
    if (params.limit) search.set("limit", String(params.limit));
    if (params.cursor) search.set("cursor", params.cursor);
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<PeopleResponse>(`/users/search${suffix}`, { auth: true });
  },

  // Phase 8A: random chat (internal testing only, backend-gated).
  async getRandomChatStatus(): Promise<RandomChatStatus> {
    return request<RandomChatStatus>("/random-chat/status", { auth: true });
  },

  async joinRandomQueue(): Promise<RandomJoinResult> {
    return request<RandomJoinResult>("/random-chat/queue", {
      method: "POST",
      auth: true,
    });
  },

  async leaveRandomQueue(): Promise<{ left: true }> {
    return request<{ left: true }>("/random-chat/queue", {
      method: "DELETE",
      auth: true,
    });
  },

  async getCurrentRandomSession(): Promise<{
    available: boolean;
    session: RandomSessionView | null;
  }> {
    return request("/random-chat/session/current", { auth: true });
  },

  async getRandomMessages(
    sessionId: string,
    params: { before?: string; limit?: number } = {},
  ): Promise<{ messages: RandomMessageRecord[]; expiresAt: string }> {
    const search = new URLSearchParams();
    if (params.before) search.set("before", params.before);
    if (params.limit) search.set("limit", String(params.limit));
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request(
      `/random-chat/session/${encodeURIComponent(sessionId)}/messages${suffix}`,
      {
        auth: true,
      },
    );
  },

  async leaveRandomSession(sessionId: string): Promise<{ left: true }> {
    return request(
      `/random-chat/session/${encodeURIComponent(sessionId)}/leave`,
      {
        method: "POST",
        auth: true,
      },
    );
  },

  async skipRandomSession(
    sessionId: string,
  ): Promise<RandomJoinResult | { status: "ended" }> {
    return request(
      `/random-chat/session/${encodeURIComponent(sessionId)}/skip`,
      {
        method: "POST",
        auth: true,
      },
    );
  },

  async reportRandomSession(
    sessionId: string,
    payload: { reason: ReportReasonValue; description?: string },
  ): Promise<{ reported: true; reportId: string }> {
    return request(
      `/random-chat/session/${encodeURIComponent(sessionId)}/report`,
      {
        method: "POST",
        auth: true,
        body: payload,
      },
    );
  },

  async blockRandomSession(sessionId: string): Promise<{ blocked: true }> {
    return request(
      `/random-chat/session/${encodeURIComponent(sessionId)}/block`,
      {
        method: "POST",
        auth: true,
      },
    );
  },

  async sendRandomFriendRequest(
    sessionId: string,
  ): Promise<{ sent: true; status: string }> {
    return request(
      `/random-chat/session/${encodeURIComponent(sessionId)}/friend-request`,
      {
        method: "POST",
        auth: true,
      },
    );
  },

  // Communities
  async listCommunities(
    params: {
      q?: string;
      isPrivate?: boolean;
      category?: string;
      limit?: number;
      cursor?: string;
    } = {},
  ): Promise<CommunitiesResponse> {
    const search = new URLSearchParams();
    if (params.q) search.set("q", params.q);
    if (params.isPrivate !== undefined)
      search.set("isPrivate", String(params.isPrivate));
    if (params.category) search.set("category", params.category);
    if (params.limit) search.set("limit", String(params.limit));
    if (params.cursor) search.set("cursor", params.cursor);
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<CommunitiesResponse>(`/communities${suffix}`, {
      auth: true,
    });
  },

  async getCommunity(communityId: string): Promise<Community> {
    return request<Community>(
      `/communities/${encodeURIComponent(communityId)}`,
      { auth: true },
    );
  },

  async createCommunity(payload: {
    name: string;
    handle: string;
    description?: string;
    isPrivate?: boolean;
    rules?: string;
    category?: string;
    iconMediaId?: string;
    bannerMediaId?: string;
  }): Promise<Community> {
    return request<Community>("/communities", {
      method: "POST",
      auth: true,
      body: payload,
    });
  },

  async updateCommunity(
    communityId: string,
    payload: {
      name?: string;
      description?: string;
      isPrivate?: boolean;
      rules?: string;
      category?: string;
      iconMediaId?: string;
      bannerMediaId?: string;
    },
  ): Promise<Community> {
    return request<Community>(
      `/communities/${encodeURIComponent(communityId)}`,
      {
        method: "PATCH",
        auth: true,
        body: payload,
      },
    );
  },

  async deleteCommunity(communityId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(
      `/communities/${encodeURIComponent(communityId)}`,
      {
        method: "DELETE",
        auth: true,
      },
    );
  },

  async joinCommunity(
    communityId: string,
  ): Promise<{ joined: boolean; status: "MEMBER" | "PENDING" }> {
    return request<{ joined: boolean; status: "MEMBER" | "PENDING" }>(
      `/communities/${encodeURIComponent(communityId)}/join`,
      { method: "POST", auth: true },
    );
  },

  async leaveCommunity(communityId: string): Promise<{ left: boolean }> {
    return request<{ left: boolean }>(
      `/communities/${encodeURIComponent(communityId)}/leave`,
      {
        method: "POST",
        auth: true,
      },
    );
  },

  async listCommunityMembers(
    communityId: string,
    params: { role?: MemberRole; limit?: number; cursor?: string } = {},
  ): Promise<CommunityMembersResponse> {
    const search = new URLSearchParams();
    if (params.role) search.set("role", params.role);
    if (params.limit) search.set("limit", String(params.limit));
    if (params.cursor) search.set("cursor", params.cursor);
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<CommunityMembersResponse>(
      `/communities/${encodeURIComponent(communityId)}/members${suffix}`,
      { auth: true },
    );
  },

  async updateMemberRole(
    communityId: string,
    userId: string,
    role: "GUARDIAN" | "MEMBER",
  ): Promise<{ userId: string; role: MemberRole }> {
    return request<{ userId: string; role: MemberRole }>(
      `/communities/${encodeURIComponent(communityId)}/members/${encodeURIComponent(userId)}/role`,
      { method: "PATCH", auth: true, body: { role } },
    );
  },

  async removeMember(
    communityId: string,
    userId: string,
  ): Promise<{ removed: boolean }> {
    return request<{ removed: boolean }>(
      `/communities/${encodeURIComponent(communityId)}/members/${encodeURIComponent(userId)}`,
      { method: "DELETE", auth: true },
    );
  },

  async muteMember(
    communityId: string,
    userId: string,
    durationMinutes?: number,
  ): Promise<{ muted: boolean }> {
    return request<{ muted: boolean }>(
      `/communities/${encodeURIComponent(communityId)}/members/${encodeURIComponent(userId)}/mute`,
      { method: "POST", auth: true, body: { durationMinutes } },
    );
  },

  async unmuteMember(
    communityId: string,
    userId: string,
  ): Promise<{ unmuted: boolean }> {
    return request<{ unmuted: boolean }>(
      `/communities/${encodeURIComponent(communityId)}/members/${encodeURIComponent(userId)}/mute`,
      { method: "DELETE", auth: true },
    );
  },

  async listJoinRequests(
    communityId: string,
    params: {
      status?: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
      limit?: number;
      cursor?: string;
    } = {},
  ): Promise<CommunityJoinRequestsResponse> {
    const search = new URLSearchParams();
    if (params.status) search.set("status", params.status);
    if (params.limit) search.set("limit", String(params.limit));
    if (params.cursor) search.set("cursor", params.cursor);
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<CommunityJoinRequestsResponse>(
      `/communities/${encodeURIComponent(communityId)}/join-requests${suffix}`,
      { auth: true },
    );
  },

  async reviewJoinRequest(
    communityId: string,
    requestId: string,
    action: "APPROVE" | "REJECT",
  ): Promise<{ requestId: string; status: "APPROVED" | "REJECTED" }> {
    return request<{ requestId: string; status: "APPROVED" | "REJECTED" }>(
      `/communities/${encodeURIComponent(communityId)}/join-requests/${encodeURIComponent(requestId)}/review`,
      { method: "POST", auth: true, body: { action } },
    );
  },

  async cancelJoinRequest(
    communityId: string,
  ): Promise<{ cancelled: boolean }> {
    return request<{ cancelled: boolean }>(
      `/communities/${encodeURIComponent(communityId)}/join-requests/me`,
      { method: "DELETE", auth: true },
    );
  },

  // Community Posts
  async listCommunityPosts(
    communityId: string,
    params: { limit?: number; cursor?: string; includePinned?: boolean } = {},
  ): Promise<CommunityPostsResponse> {
    const search = new URLSearchParams();
    if (params.limit) search.set("limit", String(params.limit));
    if (params.cursor) search.set("cursor", params.cursor);
    if (params.includePinned !== undefined)
      search.set("includePinned", String(params.includePinned));
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<CommunityPostsResponse>(
      `/communities/${encodeURIComponent(communityId)}/posts${suffix}`,
      { auth: true },
    );
  },

  async getCommunityPost(postId: string): Promise<CommunityPost> {
    return request<CommunityPost>(`/posts/${encodeURIComponent(postId)}`, {
      auth: true,
    });
  },

  async createCommunityPost(
    communityId: string,
    payload: {
      content?: string;
      visibility?: "PUBLIC" | "FRIENDS" | "PRIVATE";
      mediaIds?: string[];
      poll?: { question: string; options: string[]; expiresAt?: string };
    },
  ): Promise<CommunityPost> {
    return request<CommunityPost>(
      `/communities/${encodeURIComponent(communityId)}/posts`,
      {
        method: "POST",
        auth: true,
        body: payload,
      },
    );
  },

  async updateCommunityPost(
    postId: string,
    payload: { content?: string; isPinned?: boolean },
  ): Promise<CommunityPost> {
    return request<CommunityPost>(`/posts/${encodeURIComponent(postId)}`, {
      method: "PATCH",
      auth: true,
      body: payload,
    });
  },

  async deleteCommunityPost(postId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(
      `/posts/${encodeURIComponent(postId)}`,
      {
        method: "DELETE",
        auth: true,
      },
    );
  },

  async pinCommunityPost(postId: string): Promise<{ pinned: boolean }> {
    return request<{ pinned: boolean }>(
      `/posts/${encodeURIComponent(postId)}/pin`,
      {
        method: "POST",
        auth: true,
      },
    );
  },

  async unpinCommunityPost(postId: string): Promise<{ unpinned: boolean }> {
    return request<{ unpinned: boolean }>(
      `/posts/${encodeURIComponent(postId)}/pin`,
      {
        method: "DELETE",
        auth: true,
      },
    );
  },

  // Community Polls
  async votePoll(
    pollId: string,
    optionId: string,
  ): Promise<{ voted: boolean }> {
    return request<{ voted: boolean }>(
      `/polls/${encodeURIComponent(pollId)}/vote`,
      {
        method: "POST",
        auth: true,
        body: { optionId },
      },
    );
  },

  async getPollResults(pollId: string): Promise<CommunityPoll> {
    return request<CommunityPoll>(`/polls/${encodeURIComponent(pollId)}`, {
      auth: true,
    });
  },

  // Community Chat
  async listCommunityChats(
    communityId: string,
  ): Promise<{ chats: CommunityChat[] }> {
    return request<{ chats: CommunityChat[] }>(
      `/communities/${encodeURIComponent(communityId)}/chats`,
      { auth: true },
    );
  },

  async getCommunityChat(chatId: string): Promise<CommunityChat> {
    return request<CommunityChat>(`/chats/${encodeURIComponent(chatId)}`, {
      auth: true,
    });
  },

  async sendCommunityChatMessage(
    chatId: string,
    payload: { content?: string; mediaId?: string; clientMessageId?: string },
  ): Promise<CommunityChatMessage> {
    return request<CommunityChatMessage>(
      `/chats/${encodeURIComponent(chatId)}/messages`,
      {
        method: "POST",
        auth: true,
        body: payload,
      },
    );
  },

  async listCommunityChatMessages(
    chatId: string,
    params: { limit?: number; before?: string } = {},
  ): Promise<{ messages: CommunityChatMessage[]; nextCursor: string | null }> {
    const search = new URLSearchParams();
    if (params.limit) search.set("limit", String(params.limit));
    if (params.before) search.set("before", params.before);
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<{
      messages: CommunityChatMessage[];
      nextCursor: string | null;
    }>(`/chats/${encodeURIComponent(chatId)}/messages${suffix}`, {
      auth: true,
    });
  },

  async markCommunityChatRead(
    chatId: string,
    messageId?: string,
  ): Promise<{
    chatId: string;
    upToMessageId: string | null;
    updatedCount: number;
  }> {
    return request(`/chats/${encodeURIComponent(chatId)}/read`, {
      method: "POST",
      auth: true,
      body: messageId ? { messageId } : {},
    });
  },

  // Phase 11: Admin Panel
  async listAdminUsers(
    params: {
      q?: string;
      role?: AdminUserRole;
      status?: AdminUserStatus;
      cursor?: string;
      limit?: number;
    } = {},
  ): Promise<AdminListResult> {
    const search = new URLSearchParams();
    if (params.q) search.set("q", params.q);
    if (params.role) search.set("role", params.role);
    if (params.status) search.set("status", params.status);
    if (params.cursor) search.set("cursor", params.cursor);
    if (params.limit) search.set("limit", String(params.limit));
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<AdminListResult>(`/admin/users${suffix}`, { auth: true });
  },

  async getAdminUser(id: string): Promise<AdminUserDetail> {
    return request<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`, {
      auth: true,
    });
  },

  async changeAdminUserRole(
    id: string,
    payload: ChangeUserRolePayload,
  ): Promise<ChangeUserRoleResult> {
    return request<ChangeUserRoleResult>(
      `/admin/users/${encodeURIComponent(id)}/role`,
      { method: "PATCH", auth: true, body: payload },
    );
  },

  // Phase 11: Architect Vault
  async listVaultAuditLogs(
    params: {
      actorId?: string;
      action?: string;
      targetType?: string;
      targetId?: string;
      from?: string;
      to?: string;
      cursor?: string;
      limit?: number;
    } = {},
  ): Promise<VaultCategory<VaultAuditLogEntry>> {
    const search = new URLSearchParams();
    if (params.actorId) search.set("actorId", params.actorId);
    if (params.action) search.set("action", params.action);
    if (params.targetType) search.set("targetType", params.targetType);
    if (params.targetId) search.set("targetId", params.targetId);
    if (params.from) search.set("from", params.from);
    if (params.to) search.set("to", params.to);
    if (params.cursor) search.set("cursor", params.cursor);
    if (params.limit) search.set("limit", String(params.limit));
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<VaultCategory<VaultAuditLogEntry>>(
      `/vault/audit-logs${suffix}`,
      {
        auth: true,
      },
    );
  },

  async listVaultSecurityEvents(
    params: {
      eventType?: string;
      actorId?: string;
      targetId?: string;
      deviceId?: string;
      from?: string;
      to?: string;
      cursor?: string;
      limit?: number;
    } = {},
  ): Promise<VaultCategory<VaultSecurityEvent>> {
    const search = new URLSearchParams();
    if (params.eventType) search.set("eventType", params.eventType);
    if (params.actorId) search.set("actorId", params.actorId);
    if (params.targetId) search.set("targetId", params.targetId);
    if (params.deviceId) search.set("deviceId", params.deviceId);
    if (params.from) search.set("from", params.from);
    if (params.to) search.set("to", params.to);
    if (params.cursor) search.set("cursor", params.cursor);
    if (params.limit) search.set("limit", String(params.limit));
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<VaultCategory<VaultSecurityEvent>>(
      `/vault/security-events${suffix}`,
      {
        auth: true,
      },
    );
  },

  async listVaultRoleChanges(
    params: {
      targetUserId?: string;
      actorId?: string;
      fromRole?: AdminUserRole;
      toRole?: AdminUserRole;
      from?: string;
      to?: string;
      cursor?: string;
      limit?: number;
    } = {},
  ): Promise<VaultCategory<VaultRoleChange>> {
    const search = new URLSearchParams();
    if (params.targetUserId) search.set("targetUserId", params.targetUserId);
    if (params.actorId) search.set("actorId", params.actorId);
    if (params.fromRole) search.set("fromRole", params.fromRole);
    if (params.toRole) search.set("toRole", params.toRole);
    if (params.from) search.set("from", params.from);
    if (params.to) search.set("to", params.to);
    if (params.cursor) search.set("cursor", params.cursor);
    if (params.limit) search.set("limit", String(params.limit));
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<VaultCategory<VaultRoleChange>>(
      `/vault/role-changes${suffix}`,
      {
        auth: true,
      },
    );
  },

  async listVaultRestrictions(
    params: {
      userId?: string;
      isActive?: boolean;
      ipAddress?: string;
      deviceId?: string;
      createdBy?: string;
      from?: string;
      to?: string;
      cursor?: string;
      limit?: number;
    } = {},
  ): Promise<VaultCategory<VaultRestriction>> {
    const search = new URLSearchParams();
    if (params.userId) search.set("userId", params.userId);
    if (params.isActive !== undefined)
      search.set("isActive", String(params.isActive));
    if (params.ipAddress) search.set("ipAddress", params.ipAddress);
    if (params.deviceId) search.set("deviceId", params.deviceId);
    if (params.createdBy) search.set("createdBy", params.createdBy);
    if (params.from) search.set("from", params.from);
    if (params.to) search.set("to", params.to);
    if (params.cursor) search.set("cursor", params.cursor);
    if (params.limit) search.set("limit", String(params.limit));
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<VaultCategory<VaultRestriction>>(
      `/vault/restrictions${suffix}`,
      {
        auth: true,
      },
    );
  },

  async createVaultRestriction(
    payload: CreateRestrictionPayload,
  ): Promise<VaultRestriction> {
    return request<VaultRestriction>("/vault/restrictions", {
      method: "POST",
      auth: true,
      body: payload,
    });
  },

  async revokeVaultRestriction(
    id: string,
    payload: RevokeRestrictionPayload,
  ): Promise<VaultRestriction> {
    return request<VaultRestriction>(
      `/vault/restrictions/${encodeURIComponent(id)}/revoke`,
      { method: "POST", auth: true, body: payload },
    );
  },

  async getVaultSecurityFile(id: string): Promise<VaultSecurityCaseFile> {
    return request<VaultSecurityCaseFile>(
      `/vault/users/${encodeURIComponent(id)}/security-file`,
      { auth: true },
    );
  },
};
