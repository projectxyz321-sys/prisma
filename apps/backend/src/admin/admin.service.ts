import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Membership, Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { decodeCursor, encodeCursor } from '../users/discovery/matching.js';
import type {
  AdminListResult,
  AdminUserDetail,
  AdminUserSummary,
  AdminUserStatus,
  RoleChangeResult,
  UpdateUserRoleDto,
} from './dto/admin.dto.js';

const LAST_ARCHITECT_LOCK_KEY = 918273645;

function isTierRole(role: UserRole): boolean {
  return role === UserRole.ELITE || role === UserRole.ELITE_PRO;
}

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async listUsers(query: {
    q?: string;
    role?: any;
    status?: any;
    cursor?: string;
    limit?: number;
  }): Promise<AdminListResult> {
    const requestedLimit = Math.floor(query.limit ?? 20);
    const limit =
      Number.isFinite(requestedLimit) && requestedLimit > 0
        ? Math.min(requestedLimit, 100)
        : 20;

    let offset = 0;
    if (query.cursor) {
      try {
        offset = decodeCursor(query.cursor);
      } catch {
        throw new BadRequestException('Invalid pagination cursor.');
      }
    }

    const now = new Date();
    const where: Prisma.UserWhereInput = {};

    const search = query.q?.trim();
    if (search) {
      where.OR = [
        {
          profile: {
            is: { username: { contains: search, mode: 'insensitive' } },
          },
        },
        {
          profile: {
            is: { displayName: { contains: search, mode: 'insensitive' } },
          },
        },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (query.role) {
      where.role = query.role;
    }

    const status = (query.status ?? 'ALL') as AdminUserStatus;
    if (status !== 'ALL') {
      where.AND = [this.statusWhere(status, now)];
    }

    const rows = await this.prisma.user.findMany({
      where,
      include: {
        profile: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarUrl: true,
            membership: true,
            membershipExpiresAt: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: offset,
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    return {
      users: page.map((row) => this.toSummary(row)),
      nextCursor: hasMore ? encodeCursor(offset + limit) : null,
    };
  }

  async getUser(userId: string): Promise<AdminUserDetail> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        profile: true,
        communityMemberships: {
          orderBy: { joinedAt: 'asc' },
          select: {
            id: true,
            role: true,
            joinedAt: true,
            mutedUntil: true,
            community: {
              select: {
                id: true,
                name: true,
                handle: true,
                isPrivate: true,
                deletedAt: true,
              },
            },
          },
        },
      },
    });
    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const restrictions = await this.prisma.iPDeviceRestriction.findMany({
      where: { userId: userId, isActive: true },
      orderBy: { createdAt: 'desc' },
    });

    return this.toDetail(user, restrictions);
  }

  async changeUserRole(
    actorId: string,
    targetUserId: string,
    dto: UpdateUserRoleDto,
    context?: { ipAddress?: string; userAgent?: string; deviceId?: string },
  ): Promise<RoleChangeResult> {
    const newRole = dto.role as UserRole;
    const reason = dto.reason?.trim() ?? '';
    if (!reason) {
      throw new BadRequestException('reason is required.');
    }

    const requestedExpiry = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (
      dto.expiresAt &&
      (!requestedExpiry || Number.isNaN(requestedExpiry.getTime()))
    ) {
      throw new BadRequestException('expiresAt must be a valid ISO date.');
    }

    return this.prisma.$transaction(async (tx: any) => {
      // Serialize global role changes per deployment so last-architect and
      // role-counter invariants are evaluated under a consistent snapshot.
      // The IS NULL wrapper gives Prisma a boolean column to deserialize;
      // the lock itself is still taken as a statement side effect.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${LAST_ARCHITECT_LOCK_KEY}) IS NULL AS locked`;

      const [actor, target] = await Promise.all([
        tx.user.findUnique({
          where: { id: actorId },
          select: { id: true, role: true },
        }),
        tx.user.findUnique({
          where: { id: targetUserId },
          select: {
            id: true,
            role: true,
            profile: {
              select: {
                id: true,
                membership: true,
                membershipExpiresAt: true,
              },
            },
          },
        }),
      ]);

      if (!target) {
        throw new NotFoundException('User not found.');
      }
      if (!actor) {
        throw new ForbiddenException('Moderator role required.');
      }

      if (actor.id === target.id) {
        throw new ConflictException('You cannot change your own role.');
      }
      if (target.role === newRole) {
        throw new ConflictException('The user already has this role.');
      }

      this.assertRoleChangePermission(actor.role, target.role, newRole);

      if (
        target.role === UserRole.ARCHITECT &&
        newRole !== UserRole.ARCHITECT
      ) {
        const architectCount = await tx.user.count({
          where: { role: UserRole.ARCHITECT },
        });
        if (architectCount <= 1) {
          throw new ConflictException('Cannot remove the last ARCHITECT.');
        }
      }

      const tier = isTierRole(newRole);
      const previousTier = isTierRole(target.role);
      let membershipExpiresAt: Date | null = null;

      if (tier) {
        if (!target.profile) {
          throw new ConflictException(
            'Target user has no profile; cannot assign a membership tier.',
          );
        }
        if (dto.expiresAt) {
          if (
            !requestedExpiry ||
            Number.isNaN(requestedExpiry.getTime()) ||
            requestedExpiry.getTime() <= Date.now()
          ) {
            throw new BadRequestException('expiresAt must be a future date.');
          }
          membershipExpiresAt = requestedExpiry;
        } else if (previousTier) {
          // Tier-to-tier upgrades keep the existing expiry when none is supplied.
          membershipExpiresAt = target.profile.membershipExpiresAt;
        } else {
          // New grants start with no expiry unless one is supplied.
          membershipExpiresAt = null;
        }
      } else if (dto.expiresAt) {
        throw new BadRequestException(
          'expiresAt is only allowed when assigning ELITE or ELITE_PRO.',
        );
      }

      await tx.user.update({
        where: { id: targetUserId },
        data: {
          role: newRole,
          tokenVersion: { increment: 1 },
        },
      });

      const membership = tier
        ? (newRole as unknown as Membership)
        : Membership.FREE;
      if (target.profile) {
        await tx.profile.update({
          where: { userId: targetUserId },
          data: {
            membership,
            membershipExpiresAt: tier ? membershipExpiresAt : null,
          },
        });
      }

      const change = await tx.globalRoleChange.create({
        data: {
          actorId,
          actorRole: actor.role,
          targetUserId,
          fromRole: target.role,
          toRole: newRole,
          reason,
          metadata: {
            membershipExpiresAt: membershipExpiresAt
              ? membershipExpiresAt.toISOString()
              : null,
          },
          ipAddress: context?.ipAddress ?? null,
          userAgent: context?.userAgent ?? null,
        },
        select: { id: true, createdAt: true },
      });

      const auditDetails = {
        fromRole: target.role,
        toRole: newRole,
        reason,
        membershipExpiresAt: membershipExpiresAt
          ? membershipExpiresAt.toISOString()
          : null,
      };

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'ROLE_CHANGED',
          targetType: 'USER',
          targetId: targetUserId,
          details: auditDetails,
          ipAddress: context?.ipAddress ?? null,
        },
      });

      await tx.securityEvent.create({
        data: {
          eventType: 'ROLE_CHANGED',
          actorId,
          targetId: targetUserId,
          ipAddress: context?.ipAddress ?? null,
          deviceId: context?.deviceId ?? null,
          details: auditDetails,
        },
      });

      return {
        changeId: change.id,
        userId: targetUserId,
        previousRole: target.role,
        role: newRole,
        membership: target.profile
          ? {
              membership: tier
                ? (newRole as unknown as Membership)
                : Membership.FREE,
              membershipExpiresAt: tier ? membershipExpiresAt : null,
            }
          : null,
        changedAt: change.createdAt,
      };
    });
  }

  private assertRoleChangePermission(
    actorRole: UserRole,
    targetRole: UserRole,
    newRole: UserRole,
  ): void {
    if (actorRole === UserRole.ADMIN) {
      if (newRole === UserRole.ADMIN || newRole === UserRole.ARCHITECT) {
        throw new ForbiddenException(
          'Only an architect can assign ADMIN or ARCHITECT.',
        );
      }
      if (targetRole === UserRole.ADMIN || targetRole === UserRole.ARCHITECT) {
        throw new ForbiddenException(
          'Only an architect can modify ADMIN or ARCHITECT accounts.',
        );
      }
      return;
    }

    if (actorRole !== UserRole.ARCHITECT) {
      throw new ForbiddenException('Insufficient role to change global roles.');
    }
  }

  private statusWhere(
    status: AdminUserStatus,
    now: Date,
  ): Prisma.UserWhereInput {
    switch (status) {
      case 'INACTIVE':
        return { isActive: false };
      case 'BANNED':
        return { isActive: true, isBanned: true };
      case 'SUSPENDED':
        return { isActive: true, isBanned: false, suspendedUntil: { gt: now } };
      case 'RESTRICTED':
        return {
          isActive: true,
          isBanned: false,
          OR: [{ suspendedUntil: null }, { suspendedUntil: { lte: now } }],
          restrictedUntil: { gt: now },
        };
      case 'ACTIVE':
        return {
          isActive: true,
          isBanned: false,
          OR: [{ suspendedUntil: null }, { suspendedUntil: { lte: now } }],
          AND: [
            {
              OR: [
                { restrictedUntil: null },
                { restrictedUntil: { lte: now } },
              ],
            },
          ],
        };
      default:
        return {};
    }
  }

  private toSummary(row: any): AdminUserSummary {
    return {
      id: row.id,
      email: row.email,
      role: row.role,
      status: this.effectiveStatus(row),
      isActive: row.isActive,
      isBanned: row.isBanned,
      suspendedUntil: row.suspendedUntil,
      restrictedUntil: row.restrictedUntil,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      profile: row.profile
        ? {
            id: row.profile.id,
            username: row.profile.username,
            displayName: row.profile.displayName,
            avatarUrl: row.profile.avatarUrl,
            membership: row.profile.membership,
            membershipExpiresAt: row.profile.membershipExpiresAt,
          }
        : null,
    };
  }

  private toDetail(user: any, restrictions: any[]): AdminUserDetail {
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      status: this.effectiveStatus(user),
      isActive: user.isActive,
      isBanned: user.isBanned,
      suspendedUntil: user.suspendedUntil,
      restrictedUntil: user.restrictedUntil,
      bannedReason: user.bannedReason ?? null,
      is18Plus: user.is18Plus,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      profile: user.profile
        ? {
            id: user.profile.id,
            username: user.profile.username,
            displayName: user.profile.displayName,
            bio: user.profile.bio,
            avatarUrl: user.profile.avatarUrl,
            gender: user.profile.gender,
            location: user.profile.location,
            isLocationPublic: user.profile.isLocationPublic,
            isGenderPublic: user.profile.isGenderPublic,
            isEmailPublic: user.profile.isEmailPublic,
            interests: user.profile.interests ?? [],
            membership: user.profile.membership,
            membershipExpiresAt: user.profile.membershipExpiresAt,
            onboardingCompletedAt: user.profile.onboardingCompletedAt,
            createdAt: user.profile.createdAt,
            updatedAt: user.profile.updatedAt,
          }
        : null,
      memberships: (user.communityMemberships ?? []).map((membership: any) => ({
        communityId: membership.community.id,
        communityName: membership.community.name,
        communityHandle: membership.community.handle,
        communityIsPrivate: membership.community.isPrivate,
        communityDeletedAt: membership.community.deletedAt,
        role: membership.role,
        joinedAt: membership.joinedAt,
        mutedUntil: membership.mutedUntil ?? null,
      })),
      restrictions: restrictions.map((restriction: any) => ({
        id: restriction.id,
        ipAddress: restriction.ipAddress ?? null,
        deviceId: restriction.deviceId ?? null,
        reason: restriction.reason,
        isActive: restriction.isActive,
        createdAt: restriction.createdAt,
        expiresAt: restriction.expiresAt ?? null,
        revokedBy: restriction.revokedBy ?? null,
        revokedAt: restriction.revokedAt ?? null,
      })),
    };
  }

  private effectiveStatus(
    user: {
      isActive: boolean;
      isBanned: boolean;
      suspendedUntil: Date | null;
      restrictedUntil: Date | null;
    },
    now: Date = new Date(),
  ): AdminUserStatus {
    if (!user.isActive) return 'INACTIVE';
    if (user.isBanned) return 'BANNED';
    if (user.suspendedUntil && user.suspendedUntil > now) return 'SUSPENDED';
    if (user.restrictedUntil && user.restrictedUntil > now) return 'RESTRICTED';
    return 'ACTIVE';
  }
}
