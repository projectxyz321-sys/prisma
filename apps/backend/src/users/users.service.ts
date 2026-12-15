import { Injectable, ConflictException, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { StorageService } from '../media/storage.service.js';
import { CreateProfileDto, UpdateProfileDto, CheckUsernameDto } from './dto/profile.dto.js';
import { UpdatePrivacySettingsDto, CompleteOnboardingDto } from './dto/privacy.dto.js';

const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'support', 'help', 'helpdesk', 'api', 'system',
  'moderator', 'mod', 'official', 'staff', 'root', 'login', 'logout', 'signup',
  'signin', 'register', 'settings', 'profile', 'profiles', 'user', 'users',
  'null', 'undefined', 'test', 'testing', 'guest', 'anonymous', 'deleted',
  'chattingapp', 'about', 'privacy', 'terms', 'contact', 'security', 'safety',
]);

const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const MAX_INTERESTS = 20;

const PRIVACY_SELECT = {
  profileVisibility: true,
  friendRequestPermission: true,
  onlineStatusVisibility: true,
  lastSeenVisibility: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly storage?: StorageService,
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
