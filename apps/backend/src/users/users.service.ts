import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ConflictException,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { StorageService } from '../media/storage.service.js';
import { CreateProfileDto, UpdateProfileDto, CheckUsernameDto } from './dto/profile.dto.js';
import { UpdatePrivacySettingsDto, CompleteOnboardingDto } from './dto/privacy.dto.js';
import { SendFriendRequestDto } from './dto/friend.dto.js';
import { RecommendationsQueryDto, SearchPeopleQueryDto } from './dto/discovery.dto.js';
import { BlocksService } from '../moderation/blocks.service.js';
import { PushService } from '../devices/push.service.js';
import {
  buildMatchReasons,
  computeSharedInterests,
  decodeCursor,
  encodeCursor,
  hasInterest,
  matchRankScore,
  seededJitter,
  type MatchSignals,
} from './discovery/matching.js';

const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'support', 'help', 'helpdesk', 'api', 'system',
  'moderator', 'mod', 'official', 'staff', 'root', 'login', 'logout', 'signup',
  'signin', 'register', 'settings', 'profile', 'profiles', 'user', 'users',
  'null', 'undefined', 'test', 'testing', 'guest', 'anonymous', 'deleted',
  'chattingapp', 'about', 'privacy', 'terms', 'contact', 'security', 'safety',
]);

const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const MAX_INTERESTS = 20;

// Phase 7: candidate pool cap per source query. Ranking happens in
// memory over this bounded pool (see discovery/matching.ts), which keeps
// responses explainable and consistent; raise deliberately with scale.
const DISCOVERY_POOL_LIMIT = 300;
const DISCOVERY_SEARCH_LIMIT = 200;

const CANDIDATE_PROFILE_SELECT = {
  userId: true,
  username: true,
  displayName: true,
  avatarMediaId: true,
  interests: true,
  profileVisibility: true,
  createdAt: true,
  avatarMedia: { select: { key: true, status: true } },
} as const;

type CandidateProfile = {
  userId: string;
  username: string;
  displayName: string | null;
  avatarMediaId: string | null;
  interests: string[];
  profileVisibility: string;
  createdAt: Date;
  avatarMedia: { key: string; status: string } | null;
};

type RelationshipState = 'NONE' | 'OUTGOING_PENDING' | 'INCOMING_PENDING' | 'FRIENDS';

interface RelationshipMaps {
  friendIds: Set<string>;
  acceptedConnectionIdByUserId: Map<string, string>;
  pendingByUserId: Map<string, { connectionId: string; direction: 'OUTGOING' | 'INCOMING' }>;
  mutualFriendsByUserId: Map<string, number>;
}

const PRIVACY_SELECT = {
  profileVisibility: true,
  friendRequestPermission: true,
  onlineStatusVisibility: true,
  lastSeenVisibility: true,
  isDiscoverable: true,
  pushNotificationsEnabled: true,
  showMessagePreview: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly storage?: StorageService,
    @Optional() private readonly blocksService?: BlocksService,
    @Optional() private readonly pushService?: PushService,
  ) {}

  async healthCheck(): Promise<string> {
    return 'users service healthy';
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return this.sanitizeUser(user);
  }

  /**
   * Viewer-aware profile retrieval. Privacy is enforced here on the backend:
   * - Owner always sees the full profile.
   * - PUBLIC profiles are visible to any authenticated viewer.
   * - FRIENDS profiles are fully visible only to users with an ACCEPTED
   *   connection; everyone else receives a limited card.
   * - PRIVATE profiles are fully visible only to the owner; others receive
   *   the limited card.
   * - Anonymous guests (viewerId null) may view PUBLIC profiles only, and
   *   never receive email, online status, or last-seen.
   * Field-level flags (isLocationPublic / isGenderPublic / isEmailPublic)
   * additionally gate location, gender and email even on full views.
   * Online status / last-seen are only exposed when the profile is fully
   * visible to the viewer AND the corresponding visibility scope allows it
   * (EVERYONE, or FRIENDS with an accepted connection; owner always).
   */
  async getProfileByUsername(viewerId: string | null, username: string) {
    const profile = await this.prisma.profile.findUnique({
      where: { username: this.normalizeUsername(username) },
      include: {
        avatarMedia: { select: { key: true, status: true } },
        user: {
          select: {
            id: true,
            role: true,
            createdAt: true,
            email: true,
            lastSeenAt: true,
          },
        },
      },
    });
    if (!profile) throw new NotFoundException('Profile not found');

    const ownerId = profile.userId;
    const isOwner = viewerId === ownerId;

    // Phase 6: a blocked relationship (either direction) hides the
    // profile entirely, without leaking that it exists.
    if (!isOwner && viewerId && this.blocksService && (await this.blocksService.isBlockedBetween(viewerId, ownerId))) {
      throw new NotFoundException('Profile not found');
    }

    let isFriend = false;
    if (!isOwner && viewerId) {
      const connection = await this.prisma.connection.findFirst({
        where: {
          status: 'ACCEPTED',
          OR: [
            { requesterId: viewerId, addresseeId: ownerId },
            { requesterId: ownerId, addresseeId: viewerId },
          ],
        },
        select: { id: true },
      });
      isFriend = !!connection;
    }

    const canViewFull =
      isOwner ||
      profile.profileVisibility === 'PUBLIC' ||
      (profile.profileVisibility === 'FRIENDS' && isFriend);

    const result: any = {
      id: profile.id,
      userId: profile.userId,
      username: profile.username,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      avatarMediaId: profile.avatarMediaId,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
      user: {
        id: profile.user.id,
        role: profile.user.role,
        createdAt: profile.user.createdAt,
      },
    };

    if (canViewFull) {
      result.bio = profile.bio;
      result.interests = profile.interests;
      result.membership = profile.membership;
      // Issue a short-lived presigned avatar URL for full views (including
      // guest views of PUBLIC profiles) so clients need no extra round-trip
      // and guests, who cannot call the authenticated media endpoints, can
      // still see public avatars. Limited cards never receive a signed URL.
      if (
        this.storage?.isConfigured() &&
        profile.avatarMediaId &&
        profile.avatarMedia?.status === 'READY'
      ) {
        try {
          result.avatarUrl = await this.storage.createPresignedGetUrl(
            profile.avatarMedia.key,
            900,
          );
        } catch {
          // Fall back to the legacy avatarUrl value already in the result.
        }
      }
      if (profile.isLocationPublic) result.location = profile.location;
      if (profile.isGenderPublic) result.gender = profile.gender;
      if (profile.isEmailPublic && viewerId) result.email = profile.user.email;

      const scopeAllows = (scope: string) =>
        isOwner ||
        (viewerId !== null && (scope === 'EVERYONE' || (scope === 'FRIENDS' && isFriend)));

      if (scopeAllows(profile.onlineStatusVisibility)) {
        result.isOnline = this.isOnline(profile.user.lastSeenAt);
      }
      if (scopeAllows(profile.lastSeenVisibility)) {
        result.lastSeenAt = profile.user.lastSeenAt;
      }
    }

    return result;
  }

  async checkUsername(dto: CheckUsernameDto) {
    const username = this.normalizeUsername(dto.username);
    if (RESERVED_USERNAMES.has(username)) {
      return { available: false };
    }
    const existing = await this.prisma.profile.findUnique({
      where: { username },
    });
    return { available: !existing };
  }

  async createProfile(userId: string, dto: CreateProfileDto) {
    const existingProfile = await this.prisma.profile.findUnique({
      where: { userId },
    });
    if (existingProfile) {
      throw new ConflictException('Profile already exists. Use update instead.');
    }

    const username = this.normalizeUsername(dto.username);
    await this.assertUsernameAvailable(username, userId);

    const profile = await this.prisma.profile.create({
      data: {
        userId,
        username,
        displayName: dto.displayName,
        bio: dto.bio,
        avatarUrl: dto.avatarUrl,
        gender: dto.gender,
        location: dto.location,
        isLocationPublic: dto.isLocationPublic ?? false,
        isGenderPublic: dto.isGenderPublic ?? false,
        interests: this.normalizeInterests(dto.interests) ?? [],
      },
    });
    return profile;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
    });
    if (!profile) {
      throw new NotFoundException('Profile not found. Create one first.');
    }

    let username: string | undefined;
    if (dto.username !== undefined) {
      username = this.normalizeUsername(dto.username);
      if (username !== profile.username) {
        await this.assertUsernameAvailable(username, userId);
      }
    }

    const updated = await this.prisma.profile.update({
      where: { userId },
      data: {
        username,
        displayName: dto.displayName,
        bio: dto.bio,
        avatarUrl: dto.avatarUrl,
        gender: dto.gender,
        location: dto.location,
        isLocationPublic: dto.isLocationPublic,
        isGenderPublic: dto.isGenderPublic,
        isEmailPublic: dto.isEmailPublic,
        interests: this.normalizeInterests(dto.interests),
      },
    });
    return updated;
  }

  async getPrivacySettings(userId: string) {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      select: PRIVACY_SELECT,
    });
    if (!profile) {
      throw new NotFoundException('Profile not found. Complete onboarding first.');
    }
    return profile;
  }

  async updatePrivacySettings(userId: string, dto: UpdatePrivacySettingsDto) {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      select: PRIVACY_SELECT,
    });
    if (!profile) {
      throw new NotFoundException('Profile not found. Complete onboarding first.');
    }

    return this.prisma.profile.update({
      where: { userId },
      data: {
        profileVisibility: dto.profileVisibility,
        friendRequestPermission: dto.friendRequestPermission,
        onlineStatusVisibility: dto.onlineStatusVisibility,
        lastSeenVisibility: dto.lastSeenVisibility,
        isDiscoverable: dto.isDiscoverable,
        pushNotificationsEnabled: dto.pushNotificationsEnabled,
        showMessagePreview: dto.showMessagePreview,
      },
      select: PRIVACY_SELECT,
    });
  }

  async completeOnboarding(userId: string, dto: CompleteOnboardingDto) {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
    });
    if (!profile) {
      throw new NotFoundException('Profile not found. Complete onboarding first.');
    }

    const updated = await this.prisma.profile.update({
      where: { userId },
      data: {
        interests: this.normalizeInterests(dto.interests),
        profileVisibility: dto.profileVisibility,
        friendRequestPermission: dto.friendRequestPermission,
        onlineStatusVisibility: dto.onlineStatusVisibility,
        lastSeenVisibility: dto.lastSeenVisibility,
        onboardingCompletedAt: profile.onboardingCompletedAt ?? new Date(),
      },
    });

    return {
      onboardingCompleted: true,
      completedAt: updated.onboardingCompletedAt,
      profile: updated,
      privacy: {
        profileVisibility: updated.profileVisibility,
        friendRequestPermission: updated.friendRequestPermission,
        onlineStatusVisibility: updated.onlineStatusVisibility,
        lastSeenVisibility: updated.lastSeenVisibility,
        isDiscoverable: updated.isDiscoverable,
        pushNotificationsEnabled: updated.pushNotificationsEnabled,
        showMessagePreview: updated.showMessagePreview,
      },
    };
  }

  async deleteAccount(userId: string) {
    // Soft delete - mark as inactive and anonymize
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        isActive: false,
        email: `deleted_${Date.now()}_${userId}@deleted.local`,
        profile: {
          update: {
            username: `deleted_${Date.now()}`,
            displayName: 'Deleted User',
            bio: null,
            avatarUrl: null,
          },
        },
      },
    });
    // Also delete all sessions
    await this.prisma.session.deleteMany({ where: { userId } });
    return { message: 'Account deleted successfully. Data will be permanently removed after 30 days.' };
  }

  /**
   * Phase 5 prerequisite: minimal friend-request flow over the existing
   * Connection table so one-to-one chats can require an ACCEPTED connection.
   * Sending a request when the other user already requested you accepts it.
   */
  async sendFriendRequest(
    userId: string,
    dto: SendFriendRequestDto,
    options?: { anonymous?: boolean },
  ) {
    const hasUserId = !!dto.userId;
    const hasUsername = !!dto.username;
    if (hasUserId === hasUsername) {
      throw new BadRequestException('Provide exactly one of userId or username.');
    }

    let addresseeId: string | null = null;
    if (dto.userId) {
      const target = await this.prisma.user.findUnique({
        where: { id: dto.userId },
        select: { id: true },
      });
      addresseeId = target?.id ?? null;
    } else {
      const profile = await this.prisma.profile.findUnique({
        where: { username: this.normalizeUsername(dto.username as string) },
        select: { userId: true },
      });
      addresseeId = profile?.userId ?? null;
    }

    if (!addresseeId) {
      throw new NotFoundException('User not found.');
    }
    if (addresseeId === userId) {
      throw new BadRequestException('You cannot add yourself as a friend.');
    }

    // Phase 6: blocked users cannot start friend requests in either direction.
    if (this.blocksService && (await this.blocksService.isBlockedBetween(userId, addresseeId))) {
      throw new ForbiddenException('Cannot send a friend request to this user.');
    }

    const addresseeProfile = await this.prisma.profile.findUnique({
      where: { userId: addresseeId },
      select: { friendRequestPermission: true },
    });
    if (addresseeProfile?.friendRequestPermission === 'NOBODY') {
      throw new ForbiddenException('This user is not accepting friend requests.');
    }

    const rows = await this.prisma.connection.findMany({
      where: {
        OR: [
          { requesterId: userId, addresseeId },
          { requesterId: addresseeId, addresseeId: userId },
        ],
      },
    });

    if (rows.some((row) => row.status === 'ACCEPTED')) {
      throw new ConflictException('You are already friends.');
    }
    if (rows.some((row) => row.status === 'BLOCKED')) {
      throw new ForbiddenException('Cannot send a friend request to this user.');
    }

    const mine = rows.find((row) => row.status === 'PENDING' && row.requesterId === userId);
    if (mine) {
      return { connectionId: mine.id, status: 'PENDING' as const, friend: await this.toFriendSummary(addresseeId) };
    }

    const theirs = rows.find((row) => row.status === 'PENDING' && row.requesterId === addresseeId);
    if (theirs) {
      await this.prisma.connection.update({
        where: { id: theirs.id },
        data: { status: 'ACCEPTED' },
      });
      this.notifyFriendRequest(addresseeId, userId, 'accepted', theirs.id, options?.anonymous);
      return { connectionId: theirs.id, status: 'ACCEPTED' as const, friend: await this.toFriendSummary(addresseeId) };
    }

    const rejected = rows.find((row) => row.status === 'REJECTED');
    if (rejected) {
      await this.prisma.connection.update({
        where: { id: rejected.id },
        data: { requesterId: userId, addresseeId, status: 'PENDING' },
      });
      this.notifyFriendRequest(addresseeId, userId, 'request', rejected.id, options?.anonymous);
      return { connectionId: rejected.id, status: 'PENDING' as const, friend: await this.toFriendSummary(addresseeId) };
    }

    const created = await this.prisma.connection.create({
      data: { requesterId: userId, addresseeId, status: 'PENDING' },
    });
    this.notifyFriendRequest(addresseeId, userId, 'request', created.id, options?.anonymous);
    return { connectionId: created.id, status: 'PENDING' as const, friend: await this.toFriendSummary(addresseeId) };
  }

  async acceptFriendRequest(userId: string, connectionId: string) {
    const connection = await this.findIncomingPendingOrThrow(userId, connectionId);
    if (this.blocksService && (await this.blocksService.isBlockedBetween(userId, connection.requesterId))) {
      throw new ForbiddenException('You cannot interact with this user.');
    }
    await this.prisma.connection.update({
      where: { id: connection.id },
      data: { status: 'ACCEPTED' },
    });
    this.notifyFriendRequest(connection.requesterId, userId, 'accepted', connection.id);
    return {
      connectionId: connection.id,
      status: 'ACCEPTED' as const,
      friend: await this.toFriendSummary(connection.requesterId),
    };
  }

  async rejectFriendRequest(userId: string, connectionId: string) {
    const connection = await this.findIncomingPendingOrThrow(userId, connectionId);
    await this.prisma.connection.update({
      where: { id: connection.id },
      data: { status: 'REJECTED' },
    });
    return { connectionId: connection.id, status: 'REJECTED' as const };
  }

  async listFriends(userId: string) {
    const connections = await this.prisma.connection.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [{ requesterId: userId }, { addresseeId: userId }],
      },
      select: { requesterId: true, addresseeId: true },
    });
    // Phase 6: blocked relationships are hidden from the friends list.
    const hidden = this.blocksService
      ? new Set(await this.blocksService.getHiddenUserIds(userId))
      : new Set<string>();
    const visible = connections.filter((conn) => {
      const otherId = conn.requesterId === userId ? conn.addresseeId : conn.requesterId;
      return !hidden.has(otherId);
    });
    const friends = await Promise.all(
      visible.map((conn) =>
        this.toFriendSummary(conn.requesterId === userId ? conn.addresseeId : conn.requesterId),
      ),
    );
    return { friends };
  }

  async listIncomingFriendRequests(userId: string) {
    const rows = await this.prisma.connection.findMany({
      where: { addresseeId: userId, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, requesterId: true, createdAt: true },
    });
    const hidden = this.blocksService
      ? new Set(await this.blocksService.getHiddenUserIds(userId))
      : new Set<string>();
    const visible = rows.filter((row) => !hidden.has(row.requesterId));
    const requests = await Promise.all(
      visible.map(async (row) => ({
        connectionId: row.id,
        requestedAt: row.createdAt,
        user: await this.toFriendSummary(row.requesterId),
      })),
    );
    return { requests };
  }

  /**
   * Phase 7: cancel one of my outgoing PENDING requests. The row is
   * deleted (not REJECTED) so either side may start a fresh request
   * later; only the requester can cancel, anything else is a 404.
   */
  async cancelOutgoingFriendRequest(userId: string, connectionId: string) {
    const connection = await this.prisma.connection.findUnique({ where: { id: connectionId } });
    if (!connection || connection.requesterId !== userId || connection.status !== 'PENDING') {
      throw new NotFoundException('Friend request not found.');
    }
    await this.prisma.connection.delete({ where: { id: connection.id } });
    return { cancelled: true, connectionId: connection.id };
  }

  /**
   * Phase 7: my outgoing PENDING requests (same shape as incoming so the
   * mobile client can render both lists uniformly). Blocked pairs are
   * hidden, matching the incoming/friends lists.
   */
  async listOutgoingFriendRequests(userId: string) {
    const rows = await this.prisma.connection.findMany({
      where: { requesterId: userId, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, addresseeId: true, createdAt: true },
    });
    const hidden = this.blocksService
      ? new Set(await this.blocksService.getHiddenUserIds(userId))
      : new Set<string>();
    const visible = rows.filter((row) => !hidden.has(row.addresseeId));
    const requests = await Promise.all(
      visible.map(async (row) => ({
        connectionId: row.id,
        requestedAt: row.createdAt,
        user: await this.toFriendSummary(row.addresseeId),
      })),
    );
    return { requests };
  }

  /**
   * Phase 7: recommended people ranked by transparent signals (shared
   * interests first, then mutual friends). Only PUBLIC, discoverable
   * profiles are eligible; self, blocked pairs, banned/suspended/
   * inactive accounts and existing friends are excluded. Each card
   * carries the human reasons behind its inclusion.
   */
  async getRecommendations(viewerId: string, query: RecommendationsQueryDto) {
    const limit = this.clampLimit(query.limit);
    const offset = this.decodeDiscoveryCursor(query.cursor);
    const viewerInterests = await this.loadViewerInterests(viewerId);
    const hiddenIds = this.blocksService ? await this.blocksService.getHiddenUserIds(viewerId) : [];
    const maps = await this.loadRelationshipMaps(viewerId, []);

    const baseWhere = {
      userId: { notIn: [viewerId, ...hiddenIds] },
      isDiscoverable: true,
      profileVisibility: 'PUBLIC' as const,
      user: {
        isActive: true,
        isBanned: false,
        OR: [{ suspendedUntil: null }, { suspendedUntil: { lt: new Date() } }],
      },
    };

    const byUserId = new Map<string, CandidateProfile>();
    const mergePool = (rows: CandidateProfile[]) => {
      for (const row of rows) {
        if (!byUserId.has(row.userId)) byUserId.set(row.userId, row);
      }
    };

    if (viewerInterests.length > 0) {
      const sharedPool = (await this.prisma.profile.findMany({
        where: { ...baseWhere, interests: { hasSome: viewerInterests } },
        select: CANDIDATE_PROFILE_SELECT,
        orderBy: { createdAt: 'desc' },
        take: DISCOVERY_POOL_LIMIT,
      })) as unknown as CandidateProfile[];
      mergePool(sharedPool);
    }
    const recentPool = (await this.prisma.profile.findMany({
      where: baseWhere,
      select: CANDIDATE_PROFILE_SELECT,
      orderBy: { createdAt: 'desc' },
      take: DISCOVERY_POOL_LIMIT,
    })) as unknown as CandidateProfile[];
    mergePool(recentPool);

    let candidates = [...byUserId.values()].filter((profile) => !maps.friendIds.has(profile.userId));
    if (query.interest?.trim()) {
      candidates = candidates.filter((profile) => hasInterest(profile.interests, query.interest as string));
    }

    const candidateMaps = await this.loadRelationshipMaps(viewerId, candidates.map((p) => p.userId));
    const ranked = candidates
      .map((profile) => {
        const signals = this.computeSignals(viewerInterests, profile, candidateMaps);
        return {
          profile,
          signals,
          score: matchRankScore(signals),
          jitter: seededJitter(query.seed, profile.userId),
        };
      })
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.jitter !== a.jitter) return b.jitter - a.jitter;
        const byCreated = new Date(b.profile.createdAt).getTime() - new Date(a.profile.createdAt).getTime();
        if (byCreated !== 0) return byCreated;
        return a.profile.userId < b.profile.userId ? -1 : 1;
      });

    const page = ranked.slice(offset, offset + limit);
    const people = await Promise.all(
      page.map((entry) => this.toPersonCard(entry.profile, entry.signals, candidateMaps)),
    );
    const nextOffset = offset + limit;
    return {
      people,
      nextCursor: nextOffset < ranked.length ? encodeCursor(nextOffset) : null,
    };
  }

  /**
   * Phase 7: search people by username/display name (case-insensitive
   * contains), optionally filtered to an interest. PUBLIC profiles get
   * full explainable cards; FRIENDS-visibility profiles of non-friends
   * get limited cards (no interests, reasons or mutual counts), and
   * PRIVATE profiles are never enumerated. Blocked/banned/suspended/
   * non-discoverable accounts are excluded server-side.
   */
  async searchPeople(viewerId: string, query: SearchPeopleQueryDto) {
    const limit = this.clampLimit(query.limit);
    const offset = this.decodeDiscoveryCursor(query.cursor);
    const viewerInterests = await this.loadViewerInterests(viewerId);
    const hiddenIds = this.blocksService ? await this.blocksService.getHiddenUserIds(viewerId) : [];

    const q = query.q?.trim();
    const rows = (await this.prisma.profile.findMany({
      where: {
        userId: { notIn: [viewerId, ...hiddenIds] },
        isDiscoverable: true,
        profileVisibility: { in: ['PUBLIC', 'FRIENDS'] },
        user: {
          isActive: true,
          isBanned: false,
          OR: [{ suspendedUntil: null }, { suspendedUntil: { lt: new Date() } }],
        },
        ...(q
          ? {
              OR: [
                { username: { contains: q, mode: 'insensitive' as const } },
                { displayName: { contains: q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      select: CANDIDATE_PROFILE_SELECT,
      orderBy: { username: 'asc' },
      take: DISCOVERY_SEARCH_LIMIT,
    })) as unknown as CandidateProfile[];

    let candidates = rows;
    if (query.interest?.trim()) {
      candidates = candidates.filter((profile) => hasInterest(profile.interests, query.interest as string));
    }

    const maps = await this.loadRelationshipMaps(viewerId, candidates.map((p) => p.userId));
    const page = candidates.slice(offset, offset + limit);
    const people = await Promise.all(
      page.map((profile) =>
        this.toPersonCard(profile, this.computeSignals(viewerInterests, profile, maps), maps),
      ),
    );
    const nextOffset = offset + limit;
    return {
      people,
      nextCursor: nextOffset < candidates.length ? encodeCursor(nextOffset) : null,
    };
  }

  private notifyFriendRequest(
    recipientId: string,
    senderId: string,
    kind: 'request' | 'accepted',
    connectionId: string,
    anonymous?: boolean,
  ): void {
    if (!this.pushService) return;
    // Fire-and-forget: push delivery must never fail the request flow.
    void this.pushService
      .notifyFriendRequest({
        recipientId,
        senderId,
        kind,
        connectionId,
        ...(anonymous ? { anonymous: true } : {}),
      })
      .catch(() => undefined);
  }

  private clampLimit(limit: number | undefined): number {
    const value = limit ?? 10;
    return Math.min(50, Math.max(1, Math.trunc(value)));
  }

  private decodeDiscoveryCursor(cursor: string | undefined): number {
    try {
      return decodeCursor(cursor);
    } catch {
      throw new BadRequestException('Invalid cursor.');
    }
  }

  private async loadViewerInterests(viewerId: string): Promise<string[]> {
    const profile = await this.prisma.profile.findUnique({
      where: { userId: viewerId },
      select: { interests: true },
    });
    return profile?.interests ?? [];
  }

  private async loadRelationshipMaps(
    viewerId: string,
    candidateIds: string[],
  ): Promise<RelationshipMaps> {
    const friendIds = new Set<string>();
    const acceptedConnectionIdByUserId = new Map<string, string>();
    const pendingByUserId = new Map<string, { connectionId: string; direction: 'OUTGOING' | 'INCOMING' }>();

    const viewerConnections = await this.prisma.connection.findMany({
      where: { OR: [{ requesterId: viewerId }, { addresseeId: viewerId }] },
      select: { id: true, requesterId: true, addresseeId: true, status: true },
    });
    for (const conn of viewerConnections) {
      const otherId = conn.requesterId === viewerId ? conn.addresseeId : conn.requesterId;
      if (conn.status === 'ACCEPTED') {
        friendIds.add(otherId);
        acceptedConnectionIdByUserId.set(otherId, conn.id);
      } else if (conn.status === 'PENDING') {
        pendingByUserId.set(otherId, {
          connectionId: conn.id,
          direction: conn.requesterId === viewerId ? 'OUTGOING' : 'INCOMING',
        });
      }
    }

    const mutualFriendsByUserId = new Map<string, number>();
    if (candidateIds.length > 0 && friendIds.size > 0) {
      const candidateConnections = await this.prisma.connection.findMany({
        where: {
          status: 'ACCEPTED',
          OR: [{ requesterId: { in: candidateIds } }, { addresseeId: { in: candidateIds } }],
        },
        select: { requesterId: true, addresseeId: true },
      });
      for (const conn of candidateConnections) {
        const candidatesInRow = [conn.requesterId, conn.addresseeId].filter((id) =>
          candidateIds.includes(id),
        );
        for (const candidateId of candidatesInRow) {
          const otherId = conn.requesterId === candidateId ? conn.addresseeId : conn.requesterId;
          if (friendIds.has(otherId)) {
            mutualFriendsByUserId.set(candidateId, (mutualFriendsByUserId.get(candidateId) ?? 0) + 1);
          }
        }
      }
    }

    return { friendIds, acceptedConnectionIdByUserId, pendingByUserId, mutualFriendsByUserId };
  }

  private computeSignals(
    viewerInterests: string[],
    candidate: CandidateProfile,
    maps: RelationshipMaps,
  ): MatchSignals {
    const { sharedInterests, sharedInterestKeys } = computeSharedInterests(
      viewerInterests,
      candidate.interests,
    );
    return {
      sharedInterests,
      sharedInterestKeys,
      mutualFriends: maps.mutualFriendsByUserId.get(candidate.userId) ?? 0,
      viewerHasInterests: viewerInterests.length > 0,
      candidateHasInterests: (candidate.interests ?? []).length > 0,
    };
  }

  private async toPersonCard(
    profile: CandidateProfile,
    signals: MatchSignals,
    maps: RelationshipMaps,
  ): Promise<any> {
    let relationship: RelationshipState = 'NONE';
    let connectionId: string | null = null;
    if (maps.friendIds.has(profile.userId)) {
      relationship = 'FRIENDS';
      connectionId = maps.acceptedConnectionIdByUserId.get(profile.userId) ?? null;
    } else {
      const pending = maps.pendingByUserId.get(profile.userId);
      if (pending) {
        relationship = pending.direction === 'OUTGOING' ? 'OUTGOING_PENDING' : 'INCOMING_PENDING';
        connectionId = pending.connectionId;
      }
    }

    // FRIENDS-visibility profiles of non-friends expose only the limited
    // card (mirrors getProfileByUsername): no interests or graph signals.
    const limited =
      profile.profileVisibility !== 'PUBLIC' && relationship !== 'FRIENDS';

    let avatarUrl: string | null = null;
    if (
      this.storage?.isConfigured() &&
      profile.avatarMediaId &&
      profile.avatarMedia?.status === 'READY'
    ) {
      try {
        avatarUrl = await this.storage.createPresignedGetUrl(profile.avatarMedia.key, 900);
      } catch {
        avatarUrl = null;
      }
    }

    return {
      userId: profile.userId,
      username: profile.username,
      displayName: profile.displayName,
      avatarUrl,
      sharedInterests: limited ? [] : signals.sharedInterests,
      mutualFriends: limited ? 0 : signals.mutualFriends,
      reasons: limited ? [] : buildMatchReasons(signals),
      relationship,
      connectionId,
      createdAt: profile.createdAt,
    };
  }

  private async findIncomingPendingOrThrow(userId: string, connectionId: string) {
    const connection = await this.prisma.connection.findUnique({ where: { id: connectionId } });
    if (!connection || connection.addresseeId !== userId || connection.status !== 'PENDING') {
      throw new NotFoundException('Friend request not found.');
    }
    return connection;
  }

  private async toFriendSummary(otherUserId: string): Promise<any> {
    const user = await this.prisma.user.findUnique({
      where: { id: otherUserId },
      select: {
        id: true,
        lastSeenAt: true,
        profile: {
          select: {
            username: true,
            displayName: true,
            avatarMediaId: true,
            onlineStatusVisibility: true,
            lastSeenVisibility: true,
            avatarMedia: { select: { key: true, status: true } },
          },
        },
      },
    });
    if (!user) {
      return { id: otherUserId, username: null, displayName: null, avatarUrl: null, isOnline: false, lastSeenAt: null };
    }

    const profile = user.profile;
    let avatarUrl: string | null = null;
    if (
      this.storage?.isConfigured() &&
      profile?.avatarMediaId &&
      profile.avatarMedia?.status === 'READY'
    ) {
      try {
        avatarUrl = await this.storage.createPresignedGetUrl(profile.avatarMedia.key, 900);
      } catch {
        avatarUrl = null;
      }
    }

    const hideOnline = !profile || profile.onlineStatusVisibility === 'NOBODY';
    const hideLastSeen = !profile || profile.lastSeenVisibility === 'NOBODY';
    return {
      id: user.id,
      username: profile?.username ?? null,
      displayName: profile?.displayName ?? null,
      avatarUrl,
      isOnline: hideOnline ? false : this.isOnline(user.lastSeenAt),
      lastSeenAt: hideLastSeen ? null : user.lastSeenAt,
    };
  }

  private normalizeUsername(username: string): string {
    return username.trim().toLowerCase();
  }

  private async assertUsernameAvailable(normalizedUsername: string, excludeUserId: string): Promise<void> {
    if (RESERVED_USERNAMES.has(normalizedUsername)) {
      throw new ConflictException('This username is reserved and cannot be used.');
    }
    const existing = await this.prisma.profile.findUnique({
      where: { username: normalizedUsername },
    });
    if (existing && existing.userId !== excludeUserId) {
      throw new ConflictException('Username is already taken.');
    }
  }

  private normalizeInterests(interests?: string[]): string[] | undefined {
    if (interests === undefined) return undefined;
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of interests) {
      const value = raw.trim();
      if (!value) continue;
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(value);
      if (result.length >= MAX_INTERESTS) break;
    }
    return result;
  }

  private isOnline(lastSeenAt: Date | null): boolean {
    if (!lastSeenAt) return false;
    return Date.now() - new Date(lastSeenAt).getTime() < ONLINE_WINDOW_MS;
  }

  private sanitizeUser(user: any): any {
    const { passwordHash, tokenVersion, ...sanitized } = user;
    return sanitized;
  }
}
