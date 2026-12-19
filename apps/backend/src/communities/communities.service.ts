import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { StorageService } from '../media/storage.service.js';
import { BlocksService } from '../moderation/blocks.service.js';
import { ModerationService } from '../moderation/moderation.service.js';
import { ReportsService } from '../moderation/reports.service.js';
import { PushService } from '../devices/push.service.js';
import { CommunityChatRoomService } from './community-chat-room.service.js';
import {
  CreateCommunityDto,
  CommunityMemberView,
  CommunityQueryDto,
  CommunityView,
  CreateCommunityPostDto,
  MuteMemberDto,
  ReviewJoinRequestDto,
  UpdateCommunityDto,
  UpdateCommunityPostDto,
  UpdateMemberRoleDto,
  VotePollDto,
  COMMUNITY_POST_CONTENT_MAX_LENGTH,
  COMMUNITY_COMMENT_CONTENT_MAX_LENGTH,
  COMMUNITY_POST_MEDIA_MAX_COUNT,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  CommunityChatMessageResult,
  CommunityChatDeliveredResult,
  CommunityChatReadResult,
} from './dto/community.dto.js';

const DEFAULT_MEDIA_TTL_SECONDS = 900;

@Injectable()
export class CommunitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly blocksService: BlocksService,
    private readonly moderationService: ModerationService,
    private readonly reportsService: ReportsService,
    @Optional() private readonly pushService?: PushService,
    @Optional() private readonly communityChatRoomService?: CommunityChatRoomService,
  ) {}

  // =========================================================================
  // Community lifecycle
  // =========================================================================

  async createCommunity(userId: string, dto: CreateCommunityDto): Promise<CommunityView> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, isActive: true, isBanned: true, suspendedUntil: true, restrictedUntil: true },
    });
    if (!user || !user.isActive || user.isBanned) {
      throw new NotFoundException('User not found or account disabled.');
    }
    const now = new Date();
    if (user.suspendedUntil && user.suspendedUntil > now) {
      throw new ForbiddenException('Account temporarily suspended.');
    }
    if (user.restrictedUntil && user.restrictedUntil > now) {
      throw new ForbiddenException('Account temporarily restricted from posting.');
    }

    const existingHandle = await this.prisma.community.findUnique({
      where: { handle: dto.handle },
      select: { id: true },
    });
    if (existingHandle) {
      throw new BadRequestException('Community handle is already taken.');
    }
    const existingName = await this.prisma.community.findFirst({
      where: { name: dto.name },
      select: { id: true },
    });
    if (existingName) {
      throw new BadRequestException('Community name is already taken.');
    }

    let iconUrl: string | null = null;
    let bannerUrl: string | null = null;
    if (dto.mediaIds && dto.mediaIds.length > 0) {
      const mediaRows = await this.prisma.media.findMany({
        where: { id: { in: dto.mediaIds }, ownerId: userId, status: 'READY', category: 'IMAGE' },
      });
      const byId = new Map<string, any>(mediaRows.map((m) => [m.id, m]));
      for (const mediaId of dto.mediaIds) {
        const media = byId.get(mediaId);
        if (!media) {
          throw new BadRequestException(`Media ${mediaId} not found or not owned by you.`);
        }
        if (iconUrl === null) {
          iconUrl = media.key;
        } else if (bannerUrl === null) {
          bannerUrl = media.key;
        }
      }
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const community = await tx.community.create({
        data: {
          name: dto.name,
          handle: dto.handle,
          description: dto.description ?? null,
          iconUrl,
          bannerUrl,
          ownerId: userId,
          isPrivate: dto.isPrivate ?? false,
          rules: dto.rules ?? null,
          category: dto.category ?? null,
          memberCount: 1,
          postCount: 0,
        },
      });
      await tx.communityMember.create({
        data: { communityId: community.id, userId, role: 'OWNER' },
      });
      return community;
    });

    return this.toCommunityView(created, userId, { isMember: true, myRole: 'OWNER', isMuted: false });
  }

  async getCommunities(
    viewerId: string | null,
    query: CommunityQueryDto,
  ): Promise<{ communities: CommunityView[]; nextCursor: string | null }> {
    const limit = this.normalizeLimit(query.limit);
    const memberIds = viewerId
      ? await this.prisma.communityMember.findMany({
          where: { userId: viewerId },
          select: { communityId: true, role: true },
        })
      : [];
    const myCommunityIds = new Set(memberIds.map((m) => m.communityId));
    const myRoles = new Map(memberIds.map((m) => [m.communityId, m.role as any]));

    const where: any = {
      deletedAt: null,
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { handle: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    if (viewerId && query.includeMyCommunities && myCommunityIds.size > 0) {
      where.OR = where.OR
        ? [...where.OR, { id: { in: [...myCommunityIds] } }]
        : [{ id: { in: [...myCommunityIds] } }];
    } else if (!viewerId) {
      where.isPrivate = false;
    }

    if (query.cursor) {
      const cursorCommunity = await this.prisma.community.findUnique({
        where: { id: query.cursor },
        select: { id: true },
      });
      if (!cursorCommunity) {
        throw new BadRequestException('Invalid pagination cursor.');
      }
    }

    const orderBy: any = query.sort === 'popular' ? { memberCount: 'desc' } : query.sort === 'top' ? { postCount: 'desc' } : { createdAt: 'desc' };

    const rows = await this.prisma.community.findMany({
      where,
      orderBy: [orderBy, { id: 'desc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    const views = await Promise.all(
      page.map(async (c) => {
        const isMember = myCommunityIds.has(c.id);
        const isMuted = isMember && viewerId ? await this.isMemberMuted(c.id, viewerId) : false;
        return this.toCommunityView(c, viewerId ?? null, {
          isMember,
          myRole: isMember ? myRoles.get(c.id) : null,
          isMuted,
        });
      }),
    );

    return { communities: views, nextCursor: hasMore ? page[page.length - 1].id : null };
  }

  async getCommunity(communityId: string, viewerId: string | null): Promise<CommunityView> {
    const community = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { id: true, ownerId: true, deletedAt: true, iconUrl: true, bannerUrl: true, isPrivate: true },
    });
    if (!community || community.deletedAt) {
      throw new NotFoundException('Community not found.');
    }
    if (community.isPrivate && viewerId) {
      const membership = await this.prisma.communityMember.findUnique({
        where: { communityId_userId: { communityId, userId: viewerId } },
        select: { role: true },
      });
      if (!membership) {
        throw new NotFoundException('Community not found.');
      }
      const isMuted = await this.isMemberMuted(communityId, viewerId);
      return this.toCommunityView(community, viewerId, {
        isMember: true,
        myRole: membership.role as any,
        isMuted,
      });
    }
    if (community.isPrivate && !viewerId) {
      throw new NotFoundException('Community not found.');
    }

    const membership = viewerId
      ? await this.prisma.communityMember.findUnique({
          where: { communityId_userId: { communityId, userId: viewerId } },
          select: { role: true },
        })
      : null;
    const isMuted = membership && viewerId ? await this.isMemberMuted(communityId, viewerId) : false;
    return this.toCommunityView(community, viewerId, {
      isMember: !!membership,
      myRole: membership?.role as any,
      isMuted,
    });
  }

  async updateCommunity(
    userId: string,
    communityId: string,
    dto: UpdateCommunityDto,
  ): Promise<CommunityView> {
    const community = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { id: true, ownerId: true, deletedAt: true, iconUrl: true, bannerUrl: true, isPrivate: true },
    });
    if (!community || community.deletedAt) {
      throw new NotFoundException('Community not found.');
    }
    const role = await this.getMemberRole(userId, communityId);
    if (!role) {
      throw new NotFoundException('Community not found.');
    }
    if (role !== 'OWNER') {
      throw new ForbiddenException('Only the community owner can update community settings.');
    }

    let iconUrl = community.iconUrl;
    let bannerUrl = community.bannerUrl;
    if (dto.mediaIds && dto.mediaIds.length > 0) {
      const mediaRows = await this.prisma.media.findMany({
        where: { id: { in: dto.mediaIds }, ownerId: userId, status: 'READY', category: 'IMAGE' },
      });
      const byId = new Map<string, any>(mediaRows.map((m) => [m.id, m]));
      for (const mediaId of dto.mediaIds) {
        const media = byId.get(mediaId);
        if (!media) {
          throw new BadRequestException(`Media ${mediaId} not found or not owned by you.`);
        }
        if (iconUrl === null) iconUrl = media.key;
        else if (bannerUrl === null) bannerUrl = media.key;
      }
    }

    const updated = await this.prisma.community.update({
      where: { id: communityId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.rules !== undefined ? { rules: dto.rules } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.isPrivate !== undefined ? { isPrivate: dto.isPrivate } : {}),
        ...(iconUrl !== community.iconUrl ? { iconUrl } : {}),
        ...(bannerUrl !== community.bannerUrl ? { bannerUrl } : {}),
      },
    });
    return this.toCommunityView(updated, userId, {
      isMember: true,
      myRole: 'OWNER',
      isMuted: false,
    });
  }

  async deleteCommunity(userId: string, communityId: string): Promise<{ deleted: boolean }> {
    const community = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { id: true, ownerId: true, deletedAt: true },
    });
    if (!community || community.deletedAt) {
      throw new NotFoundException('Community not found.');
    }
    if (community.ownerId !== userId) {
      throw new ForbiddenException('Only the community owner can delete a community.');
    }

    await this.prisma.community.update({
      where: { id: communityId },
      data: { deletedAt: new Date() },
    });
    return { deleted: true };
  }

  // =========================================================================
  // Join / leave / membership
  // =========================================================================

  async joinCommunity(userId: string, communityId: string): Promise<{ status: 'member' | 'pending' }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, isActive: true, isBanned: true, suspendedUntil: true, restrictedUntil: true },
    });
    if (!user || !user.isActive || user.isBanned) {
      throw new NotFoundException('User not found or account disabled.');
    }
    const community = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { id: true, isPrivate: true, deletedAt: true },
    });
    if (!community || community.deletedAt) {
      throw new NotFoundException('Community not found.');
    }

    const existing = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId } },
      select: { id: true, role: true },
    });
    if (existing) {
      return { status: 'member' };
    }

    if (community.isPrivate) {
      const existingRequest = await this.prisma.communityJoinRequest.findUnique({
        where: { communityId_userId: { communityId, userId } },
        select: { id: true, status: true },
      });
      if (existingRequest) {
        if (existingRequest.status === 'PENDING') {
          return { status: 'pending' };
        }
        if (existingRequest.status === 'APPROVED') {
          await this.prisma.communityMember.create({
            data: { communityId, userId, role: 'MEMBER' },
          });
          await this.prisma.community.update({
            where: { id: communityId },
            data: { memberCount: { increment: 1 } },
          });
          return { status: 'member' };
        }
        throw new BadRequestException('Your join request was previously rejected.');
      }
      await this.prisma.communityJoinRequest.create({
        data: { communityId, userId, status: 'PENDING' },
      });
      return { status: 'pending' };
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.communityMember.create({
        data: { communityId, userId, role: 'MEMBER' },
      });
      await tx.community.update({
        where: { id: communityId },
        data: { memberCount: { increment: 1 } },
      });
    });
    return { status: 'member' };
  }

  async leaveCommunity(userId: string, communityId: string): Promise<{ left: boolean }> {
    const community = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { id: true, ownerId: true, deletedAt: true },
    });
    if (!community || community.deletedAt) {
      throw new NotFoundException('Community not found.');
    }
    if (community.ownerId === userId) {
      throw new BadRequestException('The community owner cannot leave. Transfer ownership or delete the community instead.');
    }

    const membership = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId } },
      select: { id: true, role: true },
    });
    if (!membership) {
      throw new NotFoundException('You are not a member of this community.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.communityMember.delete({ where: { id: membership.id } });
      await tx.community.update({
        where: { id: communityId },
        data: { memberCount: { decrement: 1 } },
      });
      await this.revokeCommunityChatAccess(tx, communityId, userId);
    });
    this.communityChatRoomService?.revokeUserAccess(communityId, userId);
    return { left: true };
  }

  // =========================================================================
  // Members
  // =========================================================================

  async getMembers(
    communityId: string,
    viewerId: string | null,
  ): Promise<{ members: CommunityMemberView[] }> {
    const community = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { id: true, isPrivate: true, deletedAt: true },
    });
    if (!community || community.deletedAt) {
      throw new NotFoundException('Community not found.');
    }
    if (community.isPrivate && viewerId) {
      const membership = await this.prisma.communityMember.findUnique({
        where: { communityId_userId: { communityId, userId: viewerId } },
        select: { id: true },
      });
      if (!membership) {
        throw new NotFoundException('Community not found.');
      }
    } else if (community.isPrivate && !viewerId) {
      throw new NotFoundException('Community not found.');
    }

    const rows = await this.prisma.communityMember.findMany({
      where: { communityId },
      include: {
        user: {
          select: {
            id: true,
            profile: {
              select: {
                username: true,
                displayName: true,
                avatarMediaId: true,
                avatarMedia: { select: { key: true, status: true } },
              },
            },
          },
        },
      },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    });

    const members = await Promise.all(
      rows.map(async (row) => this.toMemberView(row)),
    );
    return { members };
  }

  async updateMemberRole(
    actorId: string,
    communityId: string,
    targetUserId: string,
    dto: UpdateMemberRoleDto,
  ): Promise<{ userId: string; role: string }> {
    if (actorId === targetUserId) {
      throw new BadRequestException('You cannot change your own role.');
    }
    const actorRole = await this.getMemberRole(actorId, communityId);
    if (!actorRole) {
      throw new NotFoundException('Community not found or you are not a member.');
    }
    if (actorRole !== 'OWNER') {
      throw new ForbiddenException('Only the community owner can change member roles.');
    }
    if (dto.role === 'OWNER') {
      throw new ForbiddenException('Only a single owner exists; ownership cannot be transferred this way.');
    }

    const target = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId: targetUserId } },
      select: { id: true, role: true },
    });
    if (!target) {
      throw new NotFoundException('Target user is not a member of this community.');
    }
    if (target.role === 'OWNER') {
      throw new ForbiddenException('Cannot change the owner role.');
    }

    const updated = await this.prisma.communityMember.update({
      where: { id: target.id },
      data: { role: dto.role },
      select: { userId: true, role: true },
    });

    if (dto.role === 'GUARDIAN') {
      await this.prisma.communityGuardian.upsert({
        where: { communityId_userId: { communityId, userId: targetUserId } },
        create: { communityId, userId: targetUserId, assignedBy: actorId },
        update: { assignedBy: actorId, assignedAt: new Date() },
      });
    } else {
      await this.prisma.communityGuardian.deleteMany({
        where: { communityId, userId: targetUserId },
      });
    }

    return { userId: updated.userId, role: updated.role };
  }

  async removeMember(actorId: string, communityId: string, targetUserId: string): Promise<{ removed: boolean }> {
    if (actorId === targetUserId) {
      throw new BadRequestException('Use leave instead of remove for yourself.');
    }
    const actorRole = await this.getMemberRole(actorId, communityId);
    if (!actorRole) {
      throw new NotFoundException('Community not found or you are not a member.');
    }
    if (actorRole !== 'OWNER' && actorRole !== 'GUARDIAN') {
      throw new ForbiddenException('Only owners and guardians can remove members.');
    }

    const target = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId: targetUserId } },
      select: { id: true, role: true },
    });
    if (!target) {
      throw new NotFoundException('Target user is not a member of this community.');
    }
    if (target.role === 'OWNER') {
      throw new ForbiddenException('Cannot remove the community owner.');
    }
    if (actorRole === 'GUARDIAN' && target.role === 'GUARDIAN') {
      throw new ForbiddenException('Guardians cannot remove other guardians.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.communityMember.delete({ where: { id: target.id } });
      await tx.community.update({
        where: { id: communityId },
        data: { memberCount: { decrement: 1 } },
      });
      await this.revokeCommunityChatAccess(tx, communityId, targetUserId);
    });
    this.communityChatRoomService?.revokeUserAccess(communityId, targetUserId);
    return { removed: true };
  }

  // =========================================================================
  // Join requests (private communities)
  // =========================================================================

  async getJoinRequests(
    communityId: string,
    viewerId: string,
  ): Promise<{ requests: Array<{ userId: string; username: string | null; displayName: string | null; requestedAt: string }> }> {
    const actorRole = await this.getMemberRole(viewerId, communityId);
    if (!actorRole) {
      throw new NotFoundException('Community not found or you are not a member.');
    }
    if (actorRole !== 'OWNER' && actorRole !== 'GUARDIAN') {
      throw new ForbiddenException('Only owners and guardians can view join requests.');
    }

    const rows = await this.prisma.communityJoinRequest.findMany({
      where: { communityId, status: 'PENDING' },
      include: {
        user: {
          select: { id: true, profile: { select: { username: true, displayName: true } } },
        },
      },
      orderBy: { requestedAt: 'asc' },
    });

    return {
      requests: rows.map((r) => ({
        userId: r.userId,
        username: r.user.profile?.username ?? null,
        displayName: r.user.profile?.displayName ?? null,
        requestedAt: r.requestedAt.toISOString(),
      })),
    };
  }

  async reviewJoinRequest(
    actorId: string,
    communityId: string,
    targetUserId: string,
    dto: ReviewJoinRequestDto,
  ): Promise<{ userId: string; status: string }> {
    const actorRole = await this.getMemberRole(actorId, communityId);
    if (!actorRole) {
      throw new NotFoundException('Community not found or you are not a member.');
    }
    if (actorRole !== 'OWNER' && actorRole !== 'GUARDIAN') {
      throw new ForbiddenException('Only owners and guardians can review join requests.');
    }

    const request = await this.prisma.communityJoinRequest.findUnique({
      where: { communityId_userId: { communityId, userId: targetUserId } },
      select: { id: true, status: true },
    });
    if (!request || request.status !== 'PENDING') {
      throw new NotFoundException('No pending join request for this user.');
    }

    const newStatus = dto.action === 'approve' ? 'APPROVED' : 'REJECTED';
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.communityJoinRequest.update({
        where: { id: request.id },
        data: { status: newStatus, reviewedAt: new Date(), reviewedBy: actorId },
      });
      if (newStatus === 'APPROVED') {
        const existing = await tx.communityMember.findUnique({
          where: { communityId_userId: { communityId, userId: targetUserId } },
          select: { id: true },
        });
        if (!existing) {
          await tx.communityMember.create({
            data: { communityId, userId: targetUserId, role: 'MEMBER' },
          });
          await tx.community.update({
            where: { id: communityId },
            data: { memberCount: { increment: 1 } },
          });
        }
      }
      return row;
    });

    return { userId: targetUserId, status: updated.status };
  }

  // =========================================================================
  // Community-specific mute
  // =========================================================================

  async muteMember(
    actorId: string,
    communityId: string,
    targetUserId: string,
    dto: MuteMemberDto,
  ): Promise<{ userId: string; mutedUntil: Date | null }> {
    if (actorId === targetUserId) {
      throw new BadRequestException('You cannot mute yourself.');
    }
    const actorRole = await this.getMemberRole(actorId, communityId);
    if (!actorRole) {
      throw new NotFoundException('Community not found or you are not a member.');
    }
    if (actorRole !== 'OWNER' && actorRole !== 'GUARDIAN') {
      throw new ForbiddenException('Only owners and guardians can mute members.');
    }

    const target = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId: targetUserId } },
      select: { id: true, role: true },
    });
    if (!target) {
      throw new NotFoundException('Target user is not a member of this community.');
    }
    if (target.role === 'OWNER') {
      throw new ForbiddenException('Cannot mute the community owner.');
    }
    if (actorRole === 'GUARDIAN' && target.role === 'GUARDIAN') {
      throw new ForbiddenException('Guardians cannot mute other guardians.');
    }

    const now = new Date();
    const mutedUntil = dto.durationDays
      ? new Date(now.getTime() + dto.durationDays * 24 * 60 * 60 * 1000)
      : null;

    const updated = await this.prisma.communityMember.update({
      where: { id: target.id },
      data: {
        mutedUntil,
        mutedBy: actorId,
        mutedAt: now,
        muteReason: dto.reason ?? null,
      },
      select: { userId: true, mutedUntil: true },
    });

    return { userId: updated.userId, mutedUntil: updated.mutedUntil };
  }

  async unmuteMember(
    actorId: string,
    communityId: string,
    targetUserId: string,
  ): Promise<{ userId: string }> {
    const actorRole = await this.getMemberRole(actorId, communityId);
    if (!actorRole) {
      throw new NotFoundException('Community not found or you are not a member.');
    }
    if (actorRole !== 'OWNER' && actorRole !== 'GUARDIAN') {
      throw new ForbiddenException('Only owners and guardians can unmute members.');
    }

    const target = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId: targetUserId } },
      select: { id: true },
    });
    if (!target) {
      throw new NotFoundException('Target user is not a member of this community.');
    }

    await this.prisma.communityMember.update({
      where: { id: target.id },
      data: { mutedUntil: null, mutedBy: null, mutedAt: null, muteReason: null },
    });
    return { userId: targetUserId };
  }

  async isMemberMuted(communityId: string, userId: string): Promise<boolean> {
    const member = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId } },
      select: { mutedUntil: true },
    });
    if (!member || !member.mutedUntil) return false;
    return member.mutedUntil > new Date();
  }

  // =========================================================================
  // Community posts
  // =========================================================================

  async createCommunityPost(
    userId: string,
    communityId: string,
    dto: CreateCommunityPostDto,
  ): Promise<any> {
    const membership = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId } },
      select: { role: true, mutedUntil: true },
    });
    if (!membership) {
      throw new NotFoundException('Community not found or you are not a member.');
    }
    if (membership.mutedUntil && membership.mutedUntil > new Date()) {
      throw new ForbiddenException('You are muted in this community and cannot post.');
    }

    const content = dto.content?.trim() ? dto.content.trim() : null;
    const mediaIds = this.dedupe(dto.mediaIds ?? []);

    if (!content && mediaIds.length === 0 && !dto.linkUrl) {
      throw new BadRequestException('A post must contain text, media, or a link.');
    }
    if (content && content.length > COMMUNITY_POST_CONTENT_MAX_LENGTH) {
      throw new BadRequestException(`Post content must be at most ${COMMUNITY_POST_CONTENT_MAX_LENGTH} characters.`);
    }

    if (mediaIds.length > COMMUNITY_POST_MEDIA_MAX_COUNT) {
      throw new BadRequestException(`A post can attach at most ${COMMUNITY_POST_MEDIA_MAX_COUNT} images.`);
    }

    const mediaRows = await this.validateAttachableMedia(userId, mediaIds);

    const created = await this.prisma.$transaction(async (tx) => {
      const post = await tx.post.create({
        data: {
          authorId: userId,
          communityId,
          content,
          linkUrl: dto.linkUrl ?? null,
          visibility: 'PUBLIC',
          mediaItems: {
            create: mediaRows.map((media, index) => ({ mediaId: media.id, sortOrder: index })),
          },
        },
      });
      await tx.community.update({
        where: { id: communityId },
        data: { postCount: { increment: 1 } },
      });
      return tx.post.findUnique({ where: { id: post.id } });
    });

    return this.toPostView(created!, userId, new Set());
  }

  async listCommunityPosts(
    communityId: string,
    viewerId: string | null,
    query: CommunityQueryDto,
  ): Promise<{ posts: any[]; nextCursor: string | null }> {
    const community = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { id: true, isPrivate: true, deletedAt: true },
    });
    if (!community || community.deletedAt) {
      throw new NotFoundException('Community not found.');
    }
    if (community.isPrivate && viewerId) {
      const membership = await this.prisma.communityMember.findUnique({
        where: { communityId_userId: { communityId, userId: viewerId } },
        select: { id: true, mutedUntil: true },
      });
      if (!membership) {
        throw new NotFoundException('Community not found.');
      }
    } else if (community.isPrivate && !viewerId) {
      throw new NotFoundException('Community not found.');
    }

    const limit = this.normalizeLimit(query.limit);
    const hiddenIds = viewerId ? await this.getBlockedIds(viewerId) : [];

    const orderBy: any = query.sort === 'popular' ? { likeCount: 'desc' } : query.sort === 'top' ? { isPinned: 'desc', likeCount: 'desc' } : { isPinned: 'desc', createdAt: 'desc' };

    const rows = await this.prisma.post.findMany({
      where: {
        communityId,
        deletedAt: null,
        ...(hiddenIds.length > 0 ? { authorId: { notIn: hiddenIds } } : {}),
      },
      orderBy,
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const likedIds = await this.getLikedPostIds(viewerId, page.map((p) => p.id));
    const views = await Promise.all(
      page.map((p) => this.toPostView(p, viewerId, likedIds)),
    );
    return { posts: views, nextCursor: hasMore ? page[page.length - 1].id : null };
  }

  async updateCommunityPost(
    userId: string,
    postId: string,
    dto: UpdateCommunityPostDto,
  ): Promise<any> {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, authorId: true, communityId: true, deletedAt: true, content: true },
    });
    if (!post || post.deletedAt) {
      throw new NotFoundException('Post not found.');
    }
    if (post.authorId !== userId) {
      const role = await this.getMemberRole(userId, post.communityId!);
      if (role !== 'OWNER' && role !== 'GUARDIAN') {
        throw new ForbiddenException('You can only edit your own posts.');
      }
    }

    const content = dto.content !== undefined ? (dto.content.trim() ? dto.content.trim() : null) : post.content;
    if (content && content.length > COMMUNITY_POST_CONTENT_MAX_LENGTH) {
      throw new BadRequestException(`Post content must be at most ${COMMUNITY_POST_CONTENT_MAX_LENGTH} characters.`);
    }

    const updated = await this.prisma.post.update({
      where: { id: postId },
      data: {
        ...(dto.content !== undefined ? { content } : {}),
        ...(dto.linkUrl !== undefined ? { linkUrl: dto.linkUrl } : {}),
      },
    });
    return this.toPostView(updated, userId, new Set());
  }

  async deleteCommunityPost(userId: string, postId: string): Promise<{ deleted: boolean }> {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, authorId: true, communityId: true, deletedAt: true },
    });
    if (!post || post.deletedAt) {
      throw new NotFoundException('Post not found.');
    }
    if (post.authorId !== userId) {
      const role = await this.getMemberRole(userId, post.communityId!);
      if (role !== 'OWNER' && role !== 'GUARDIAN') {
        throw new ForbiddenException('You can only delete your own posts.');
      }
    }
    await this.prisma.post.update({
      where: { id: postId },
      data: { deletedAt: new Date() },
    });
    return { deleted: true };
  }

  async pinPost(actorId: string, postId: string): Promise<{ pinned: boolean }> {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, authorId: true, communityId: true, deletedAt: true },
    });
    if (!post || post.deletedAt) {
      throw new NotFoundException('Post not found.');
    }
    const role = await this.getMemberRole(actorId, post.communityId!);
    if (!role) {
      throw new NotFoundException('Community not found or you are not a member.');
    }
    if (role !== 'OWNER' && role !== 'GUARDIAN') {
      throw new ForbiddenException('Only owners and guardians can pin posts.');
    }
    await this.prisma.post.update({
      where: { id: postId },
      data: { isPinned: true },
    });
    return { pinned: true };
  }

  async unpinPost(actorId: string, postId: string): Promise<{ pinned: boolean }> {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, communityId: true, deletedAt: true },
    });
    if (!post || post.deletedAt) {
      throw new NotFoundException('Post not found.');
    }
    const role = await this.getMemberRole(actorId, post.communityId!);
    if (!role) {
      throw new NotFoundException('Community not found or you are not a member.');
    }
    if (role !== 'OWNER' && role !== 'GUARDIAN') {
      throw new ForbiddenException('Only owners and guardians can unpin posts.');
    }
    await this.prisma.post.update({
      where: { id: postId },
      data: { isPinned: false },
    });
    return { pinned: false };
  }

  // =========================================================================
  // Polls
  // =========================================================================

  async createPoll(
    userId: string,
    communityId: string,
    dto: { question: string; options: string[]; expiresAt?: string },
  ): Promise<{ pollId: string }> {
    const membership = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId } },
      select: { role: true, mutedUntil: true },
    });
    if (!membership) {
      throw new NotFoundException('Community not found or you are not a member.');
    }
    if (membership.mutedUntil && membership.mutedUntil > new Date()) {
      throw new ForbiddenException('You are muted in this community and cannot create polls.');
    }

    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && expiresAt <= new Date()) {
      throw new BadRequestException('Poll expiration must be in the future.');
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const poll = await tx.poll.create({
        data: { communityId, authorId: userId, question: dto.question, expiresAt },
      });
      await tx.pollOption.createMany({
        data: dto.options.map((text, index) => ({ pollId: poll.id, text, sortOrder: index })),
      });
      return poll;
    });
    return { pollId: created.id };
  }

  async votePoll(userId: string, pollId: string, dto: VotePollDto): Promise<{ voted: boolean }> {
    const poll = await this.prisma.poll.findUnique({
      where: { id: pollId },
      select: { id: true, communityId: true, expiresAt: true },
    });
    if (!poll) {
      throw new NotFoundException('Poll not found.');
    }
    if (poll.expiresAt && poll.expiresAt <= new Date()) {
      throw new BadRequestException('This poll has expired.');
    }

    const membership = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId: poll.communityId, userId } },
      select: { id: true, mutedUntil: true },
    });
    if (!membership) {
      throw new NotFoundException('You are not a member of this community.');
    }
    if (membership.mutedUntil && membership.mutedUntil > new Date()) {
      throw new ForbiddenException('You are muted in this community and cannot vote.');
    }

    const option = await this.prisma.pollOption.findUnique({
      where: { id: dto.optionId },
      select: { id: true, pollId: true },
    });
    if (!option || option.pollId !== pollId) {
      throw new NotFoundException('Poll option not found.');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.pollVote.create({
          data: { pollId, optionId: dto.optionId, userId },
        });
        await tx.pollOption.update({
          where: { id: dto.optionId },
          data: { voteCount: { increment: 1 } },
        });
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        throw new BadRequestException('You have already voted on this poll.');
      }
      throw error;
    }
    return { voted: true };
  }

  async getPollResults(pollId: string): Promise<{ pollId: string; question: string; expired: boolean; options: Array<{ optionId: string; text: string; voteCount: number; votedByMe: boolean | null }> }> {
    const poll = await this.prisma.poll.findUnique({
      where: { id: pollId },
      select: { id: true, question: true, expiresAt: true },
    });
    if (!poll) {
      throw new NotFoundException('Poll not found.');
    }
    const options = await this.prisma.pollOption.findMany({
      where: { pollId },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, text: true, voteCount: true },
    });
    return {
      pollId: poll.id,
      question: poll.question,
      expired: !!poll.expiresAt && poll.expiresAt <= new Date(),
      options: options.map((o) => ({ optionId: o.id, text: o.text, voteCount: o.voteCount, votedByMe: null })),
    };
  }

  // =========================================================================
  // Community Group Chat
  // =========================================================================

  async sendCommunityChatMessage(
    userId: string,
    chatId: string,
    dto: { content?: string; mediaId?: string; clientMessageId?: string },
  ): Promise<CommunityChatMessageResult> {
    const participant = await this.prisma.chatParticipant.findUnique({
      where: { chatId_userId: { chatId, userId } },
    });
    if (!participant || participant.leftAt) {
      throw new NotFoundException('Chat not found.');
    }

    const chat = await this.prisma.chat.findUnique({
      where: { id: chatId },
      select: { id: true, type: true, communityChat: { select: { communityId: true } } },
    });
    if (!chat || chat.type !== 'COMMUNITY' || !chat.communityChat) {
      throw new NotFoundException('Not a community chat.');
    }

    const membership = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId: chat.communityChat.communityId, userId } },
      select: { id: true, mutedUntil: true },
    });
    if (!membership) {
      throw new NotFoundException('You are not a member of this community.');
    }
    if (membership.mutedUntil && membership.mutedUntil > new Date()) {
      throw new ForbiddenException('You are muted in this community and cannot send messages.');
    }

    const content = dto.content?.trim() ? dto.content.trim() : null;
    const mediaId = dto.mediaId ?? null;
    const clientMessageId = dto.clientMessageId ?? null;

    if (!content && !mediaId) {
      throw new BadRequestException('A message must have text or an attachment.');
    }

    if (clientMessageId) {
      const existing = await this.prisma.message.findUnique({
        where: { senderId_clientMessageId: { senderId: userId, clientMessageId } },
        include: { media: true },
      });
      if (existing) {
        return { message: await this.toCommunityChatMessageView(existing, userId), deduped: true };
      }
    }

    let mediaType: string | null = null;
    if (mediaId) {
      const media = await this.prisma.media.findUnique({
        where: { id: mediaId },
        select: { id: true, ownerId: true, status: true, category: true },
      });
      if (!media) {
        throw new BadRequestException('Attached media was not found.');
      }
      if (media.ownerId !== userId) {
        throw new ForbiddenException('You can only attach your own media.');
      }
      if (media.status !== 'READY') {
        throw new ConflictException('Attached media is not ready yet.');
      }
      if (media.category === 'PROFILE_PICTURE') {
        throw new BadRequestException('Profile pictures cannot be attached to messages.');
      }
      mediaType = media.category;
    }

    try {
      const created = await this.prisma.message.create({
        data: {
          chatId,
          senderId: userId,
          content,
          mediaId,
          mediaType,
          clientMessageId,
          status: 'SENT',
        },
        include: { media: true },
      });
      return { message: await this.toCommunityChatMessageView(created, userId), deduped: false };
    } catch (error: any) {
      if (error?.code === 'P2002') {
        if (clientMessageId) {
          const existing = await this.prisma.message.findUnique({
            where: { senderId_clientMessageId: { senderId: userId, clientMessageId } },
            include: { media: true },
          });
          if (existing) {
            return { message: await this.toCommunityChatMessageView(existing, userId), deduped: true };
          }
        }
        if (mediaId) {
          throw new ConflictException('This media is already attached to a message.');
        }
      }
      throw error;
    }
  }

  async markCommunityChatDelivered(userId: string, messageId: string): Promise<CommunityChatDeliveredResult> {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, chatId: true, senderId: true, status: true, deliveredAt: true, readAt: true },
    });
    if (!message) {
      throw new NotFoundException('Message not found.');
    }
    if (message.senderId === userId) {
      throw new BadRequestException('You cannot mark your own message as delivered.');
    }

    const participant = await this.prisma.chatParticipant.findUnique({
      where: { chatId_userId: { chatId: message.chatId, userId } },
    });
    if (!participant || participant.leftAt) {
      throw new NotFoundException('Chat not found.');
    }

    const transition = await this.transitionCommunityChatToDelivered(message.id, userId);
    return {
      messageId: message.id,
      chatId: message.chatId,
      status: transition.status,
      deliveredAt: transition.deliveredAt,
    };
  }

  async markCommunityChatDeliveredSystem(messageId: string, recipientId: string): Promise<{ changed: boolean; chatId: string; messageId: string; status: string; deliveredAt: Date | null }> {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, chatId: true, senderId: true, status: true },
    });
    if (!message || message.senderId === recipientId) {
      return { changed: false, chatId: '', messageId: '', status: '', deliveredAt: null };
    }

    const participant = await this.prisma.chatParticipant.findUnique({
      where: { chatId_userId: { chatId: message.chatId, userId: recipientId } },
    });
    if (!participant || participant.leftAt) {
      return { changed: false, chatId: '', messageId: '', status: '', deliveredAt: null };
    }

    const transition = await this.transitionCommunityChatToDelivered(message.id, recipientId);
    return {
      changed: transition.status === 'DELIVERED' && !!transition.deliveredAt,
      chatId: message.chatId,
      messageId: message.id,
      status: transition.status,
      deliveredAt: transition.deliveredAt,
    };
  }

  async markCommunityChatRead(
    userId: string,
    chatId: string,
    upToMessageId?: string,
  ): Promise<CommunityChatReadResult> {
    const participant = await this.prisma.chatParticipant.findUnique({
      where: { chatId_userId: { chatId, userId } },
    });
    if (!participant || participant.leftAt) {
      throw new NotFoundException('Chat not found.');
    }

    let target: { id: string; createdAt: Date } | null = null;
    if (upToMessageId) {
      const message = await this.prisma.message.findUnique({
        where: { id: upToMessageId },
        select: { id: true, chatId: true, createdAt: true },
      });
      if (!message || message.chatId !== chatId) {
        throw new BadRequestException('Invalid message.');
      }
      target = message;
    } else {
      target = await this.prisma.message.findFirst({
        where: { chatId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, createdAt: true },
      });
    }

    if (!target) {
      return { chatId, upToMessageId: null, updatedCount: 0, readAt: null };
    }

    const now = new Date();
    const updatedCount = await this.prisma.$transaction(async (tx) => {
      await tx.chatParticipant.update({
        where: { chatId_userId: { chatId, userId } },
        data: { lastReadAt: target!.createdAt, lastReadMessageId: target!.id },
      });

      const toRead = await tx.message.findMany({
        where: {
          chatId,
          senderId: { not: userId },
          createdAt: { lte: target!.createdAt },
          status: { in: ['SENT', 'DELIVERED'] },
        },
        select: { id: true },
      });

      if (toRead.length > 0) {
        const ids = toRead.map((m) => m.id);
        await tx.message.updateMany({
          where: { id: { in: ids }, deliveredAt: null },
          data: { deliveredAt: now },
        });
        await tx.message.updateMany({
          where: { id: { in: ids } },
          data: { status: 'READ', readAt: now },
        });
        await tx.messageStatusLog.createMany({
          data: ids.map((id) => ({ messageId: id, userId, status: 'READ' as const })),
        });
      }

      return toRead.length;
    });

    return { chatId, upToMessageId: target.id, updatedCount, readAt: now };
  }

  private async transitionCommunityChatToDelivered(messageId: string, recipientId: string): Promise<{ messageId: string; status: string; deliveredAt: Date | null; readAt: Date | null }> {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, status: true, deliveredAt: true, readAt: true },
    });
    if (!message) {
      throw new NotFoundException('Message not found.');
    }
    if (message.status !== 'SENT') {
      return {
        messageId: message.id,
        status: message.status,
        deliveredAt: message.deliveredAt,
        readAt: message.readAt,
      };
    }
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.message.update({
        where: { id: message.id },
        data: { status: 'DELIVERED', deliveredAt: now },
      }),
      this.prisma.messageStatusLog.create({
        data: { messageId: message.id, userId: recipientId, status: 'DELIVERED' },
      }),
    ]);
    return { messageId: message.id, status: 'DELIVERED', deliveredAt: now, readAt: message.readAt };
  }

  private async toCommunityChatMessageView(message: any, viewerId: string): Promise<any> {
    let media: any = null;
    if (message.media) {
      media = {
        id: message.media.id,
        category: message.media.category,
        mimeType: message.media.mimeType,
        url: null,
      };
    }
    return {
      id: message.id,
      chatId: message.chatId,
      senderId: message.senderId,
      content: message.content ?? null,
      clientMessageId: message.clientMessageId ?? null,
      status: message.status,
      deliveredAt: message.deliveredAt ?? null,
      readAt: message.readAt ?? null,
      createdAt: message.createdAt,
      media,
    };
  }

  // =========================================================================
  // Private helpers
  // =========================================================================

  private async getMemberRole(userId: string, communityId: string): Promise<string | null> {
    const member = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId } },
      select: { role: true },
    });
    return member?.role ?? null;
  }

  private async revokeCommunityChatAccess(tx: any, communityId: string, userId: string): Promise<void> {
    const communityChat = await tx.communityChat.findUnique({
      where: { communityId },
      select: { chatId: true },
    });
    if (!communityChat) return;
    await tx.chatParticipant.updateMany({
      where: { chatId: communityChat.chatId, userId },
      data: { leftAt: new Date() },
    });
  }

  private async validateAttachableMedia(userId: string, mediaIds: string[]): Promise<any[]> {
    if (mediaIds.length === 0) return [];
    const rows = await this.prisma.media.findMany({ where: { id: { in: mediaIds } } });
    const byId = new Map<string, any>(rows.map((m) => [m.id, m]));
    return mediaIds.map((mediaId) => {
      const media = byId.get(mediaId);
      if (!media) throw new BadRequestException(`Attached media ${mediaId} not found.`);
      if (media.ownerId !== userId) throw new ForbiddenException(`Media ${mediaId} does not belong to you.`);
      if (media.status !== 'READY') throw new BadRequestException(`Media ${mediaId} is not ready yet.`);
      if (media.category !== 'IMAGE') throw new BadRequestException('Only image media can be attached to posts.');
      return media;
    });
  }

  private async getBlockedIds(userId: string): Promise<string[]> {
    const [given, received] = await Promise.all([
      this.prisma.userBlock.findMany({ where: { blockerId: userId }, select: { blockedId: true } }),
      this.prisma.userBlock.findMany({ where: { blockedId: userId }, select: { blockerId: true } }),
    ]);
    return [...new Set([...given.map((r) => r.blockedId), ...received.map((r) => r.blockerId)])];
  }

  private async getLikedPostIds(viewerId: string | null, postIds: string[]): Promise<Set<string>> {
    if (!viewerId || postIds.length === 0) return new Set();
    const likes = await this.prisma.like.findMany({
      where: { userId: viewerId, postId: { in: postIds } },
      select: { postId: true },
    });
    return new Set(likes.map((l) => l.postId));
  }

  private dedupe(ids: string[]): string[] {
    return [...new Set(ids)];
  }

  private normalizeLimit(limit?: number): number {
    if (!limit || Number.isNaN(limit)) return DEFAULT_PAGE_LIMIT;
    return Math.min(Math.max(Math.floor(limit), 1), MAX_PAGE_LIMIT);
  }

  private toMemberView(row: any): CommunityMemberView {
    const profile = row.user?.profile ?? null;
    let avatarUrl: string | null = null;
    if (profile?.avatarMediaId && profile.avatarMedia?.status === 'READY') {
      avatarUrl = profile.avatarMedia.key;
    }
    return {
      userId: row.userId,
      username: profile?.username ?? null,
      displayName: profile?.displayName ?? null,
      avatarUrl,
      role: row.role,
      joinedAt: row.joinedAt.toISOString(),
      isMuted: !!(row.mutedUntil && row.mutedUntil > new Date()),
    };
  }

  private toCommunityView(
    community: any,
    viewerId: string | null,
    membership: { isMember: boolean; myRole: any; isMuted: boolean },
  ): CommunityView {
    return {
      id: community.id,
      name: community.name,
      handle: community.handle,
      description: community.description,
      iconUrl: community.iconUrl,
      bannerUrl: community.bannerUrl,
      ownerId: community.ownerId,
      isPrivate: community.isPrivate,
      rules: community.rules,
      category: community.category,
      memberCount: community.memberCount,
      postCount: community.postCount,
      isMember: membership.isMember,
      membershipStatus: membership.isMember ? (membership.myRole as any) : null,
      myRole: membership.myRole,
      isMuted: membership.isMuted,
      createdAt: community.createdAt.toISOString(),
      updatedAt: community.updatedAt.toISOString(),
    };
  }

  private async toPostView(post: any, viewerId: string | null, likedIds: Set<string>): Promise<any> {
    const authorProfile = post.author?.profile ?? null;
    let avatarUrl: string | null = null;
    if (authorProfile?.avatarMediaId && authorProfile.avatarMedia?.status === 'READY') {
      avatarUrl = authorProfile.avatarMedia.key;
    }
    return {
      id: post.id,
      content: post.content,
      linkUrl: post.linkUrl,
      communityId: post.communityId,
      author: {
        id: post.authorId,
        username: authorProfile?.username ?? null,
        displayName: authorProfile?.displayName ?? null,
        avatarUrl,
      },
      media: (post.mediaItems ?? [])
        .filter((item: any) => item.media && item.media.status === 'READY')
        .map((item: any) => ({
          id: item.id,
          mediaId: item.media.id,
          mimeType: item.media.mimeType,
          url: null,
        })),
      createdAt: post.createdAt.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
      likeCount: post.likeCount ?? 0,
      commentCount: post.commentCount ?? 0,
      likedByMe: likedIds.has(post.id),
      isOwnPost: viewerId !== null && viewerId === post.authorId,
      isPinned: post.isPinned ?? false,
    };
  }
}

// Vitest-compatible optional decorator helper (avoids import-time decorator issues).
function OptionalPush(): ParameterDecorator {
  return () => undefined;
}
