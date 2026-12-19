import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { decodeCursor, encodeCursor } from '../users/discovery/matching.js';
import type {
  CreateRestrictionDto,
  ListAuditLogsQueryDto,
  ListRestrictionsQueryDto,
  ListRoleChangesQueryDto,
  ListSecurityEventsQueryDto,
  RevokeRestrictionDto,
  SecurityCaseFileQueryDto,
  VaultAuditLogEntry,
  VaultCaseProfile,
  VaultCaseUser,
  VaultRestriction,
  VaultRole,
  VaultRoleChange,
  VaultSecurityCaseFile,
  VaultSecurityEvent,
} from './dto/vault.dto.js';

const VAULT_DEFAULT_LIMIT = 20;
const VAULT_MAX_LIMIT = 100;
const VAULT_CASE_FILE_DEFAULT_LIMIT = 25;

export interface VaultRequestContext {
  ipAddress?: string;
  userAgent?: string;
  deviceId?: string;
}

interface VaultAuditEntry {
  operation: string;
  targetType?: string;
  targetId?: string;
  filters?: Record<string, unknown> | null;
  result: 'OK' | 'NOT_FOUND' | 'ALREADY_REVOKED' | 'REJECTED';
}

type RestrictionAuditAction =
  'VAULT_RESTRICTION_CREATE' | 'VAULT_RESTRICTION_REVOKE';

@Injectable()
export class VaultService {
  constructor(private readonly prisma: PrismaService) {}

  async listAuditLogs(
    actorId: string,
    query: ListAuditLogsQueryDto,
    context: VaultRequestContext,
  ): Promise<{ auditLogs: VaultAuditLogEntry[]; nextCursor: string | null }> {
    await this.assertArchitect(actorId);
    const { limit, offset } = this.pagination(query);
    const rows = await this.prisma.auditLog.findMany({
      where: this.auditLogWhere(query),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: offset,
      take: limit + 1,
    });
    const hasMore = rows.length > limit;

    await this.recordVaultAccess(actorId, context, {
      operation: 'LIST_AUDIT_LOGS',
      targetType: 'AUDIT_LOG',
      targetId: 'LIST',
      filters: this.auditFilters(query),
      result: 'OK',
    });

    return {
      auditLogs: rows.slice(0, limit).map((row) => this.toAuditEntry(row)),
      nextCursor: hasMore ? encodeCursor(offset + limit) : null,
    };
  }

  async listSecurityEvents(
    actorId: string,
    query: ListSecurityEventsQueryDto,
    context: VaultRequestContext,
  ): Promise<{
    securityEvents: VaultSecurityEvent[];
    nextCursor: string | null;
  }> {
    await this.assertArchitect(actorId);
    const { limit, offset } = this.pagination(query);
    const rows = await this.prisma.securityEvent.findMany({
      where: this.securityEventWhere(query),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: offset,
      take: limit + 1,
    });
    const hasMore = rows.length > limit;

    await this.recordVaultAccess(actorId, context, {
      operation: 'LIST_SECURITY_EVENTS',
      targetType: 'SECURITY_EVENT',
      targetId: 'LIST',
      filters: this.securityEventFilters(query),
      result: 'OK',
    });

    return {
      securityEvents: rows
        .slice(0, limit)
        .map((row) => this.toSecurityEvent(row)),
      nextCursor: hasMore ? encodeCursor(offset + limit) : null,
    };
  }

  async listRoleChanges(
    actorId: string,
    query: ListRoleChangesQueryDto,
    context: VaultRequestContext,
  ): Promise<{ roleChanges: VaultRoleChange[]; nextCursor: string | null }> {
    await this.assertArchitect(actorId);
    const { limit, offset } = this.pagination(query);
    const rows = await this.prisma.globalRoleChange.findMany({
      where: this.roleChangeWhere(query),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: offset,
      take: limit + 1,
    });
    const hasMore = rows.length > limit;

    await this.recordVaultAccess(actorId, context, {
      operation: 'LIST_ROLE_CHANGES',
      targetType: 'GLOBAL_ROLE_CHANGE',
      targetId: 'LIST',
      filters: this.roleChangeFilters(query),
      result: 'OK',
    });

    return {
      roleChanges: rows.slice(0, limit).map((row) => this.toRoleChange(row)),
      nextCursor: hasMore ? encodeCursor(offset + limit) : null,
    };
  }

  async listRestrictions(
    actorId: string,
    query: ListRestrictionsQueryDto,
    context: VaultRequestContext,
  ): Promise<{ restrictions: VaultRestriction[]; nextCursor: string | null }> {
    await this.assertArchitect(actorId);
    const { limit, offset } = this.pagination(query);
    const rows = await this.prisma.iPDeviceRestriction.findMany({
      where: this.restrictionWhere(query),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: offset,
      take: limit + 1,
    });
    const hasMore = rows.length > limit;

    await this.recordVaultAccess(actorId, context, {
      operation: 'LIST_RESTRICTIONS',
      targetType: 'IP_DEVICE_RESTRICTION',
      targetId: 'LIST',
      filters: this.restrictionFilters(query),
      result: 'OK',
    });

    return {
      restrictions: rows.slice(0, limit).map((row) => this.toRestriction(row)),
      nextCursor: hasMore ? encodeCursor(offset + limit) : null,
    };
  }

  async createRestriction(
    actorId: string,
    dto: CreateRestrictionDto,
    context: VaultRequestContext,
  ): Promise<VaultRestriction> {
    await this.assertArchitect(actorId);

    const reason = dto.reason?.trim() ?? '';
    const ipAddress = dto.ipAddress?.trim() || null;
    const deviceId = dto.deviceId?.trim() || null;
    const userId = dto.userId ?? null;

    if (!reason) {
      return this.reject(
        actorId,
        context,
        {
          operation: 'CREATE_RESTRICTION',
          targetType: 'IP_DEVICE_RESTRICTION',
          targetId: 'UNRESOLVED',
          result: 'REJECTED',
        },
        new BadRequestException('reason is required.'),
      );
    }

    if (!ipAddress && !deviceId && !userId) {
      return this.reject(
        actorId,
        context,
        {
          operation: 'CREATE_RESTRICTION',
          targetType: 'IP_DEVICE_RESTRICTION',
          targetId: 'UNRESOLVED',
          filters: { reasonLength: reason.length },
          result: 'REJECTED',
        },
        new BadRequestException('Provide ipAddress, deviceId, or userId.'),
      );
    }

    let expiresAt: Date | null = null;
    if (dto.expiresAt) {
      expiresAt = new Date(dto.expiresAt);
      if (
        Number.isNaN(expiresAt.getTime()) ||
        expiresAt.getTime() <= Date.now()
      ) {
        return this.reject(
          actorId,
          context,
          {
            operation: 'CREATE_RESTRICTION',
            targetType: 'IP_DEVICE_RESTRICTION',
            targetId: 'UNRESOLVED',
            filters: { expiresAt: dto.expiresAt },
            result: 'REJECTED',
          },
          new BadRequestException('expiresAt must be a future date.'),
        );
      }
    }

    if (userId) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });
      if (!user) {
        try {
          await this.recordVaultAccess(actorId, context, {
            operation: 'CREATE_RESTRICTION',
            targetType: 'USER',
            targetId: userId,
            result: 'NOT_FOUND',
          });
        } catch {
          // Preserve the primary 404 if the denial audit cannot be written.
        }
        throw new NotFoundException('User not found.');
      }
    }

    return this.prisma.$transaction(async (tx: any) => {
      const restriction = await tx.iPDeviceRestriction.create({
        data: {
          ipAddress,
          deviceId,
          userId,
          reason,
          isActive: true,
          createdBy: actorId,
          expiresAt,
        },
      });

      await this.writeVaultAudit(tx, actorId, context, {
        operation: 'CREATE_RESTRICTION',
        targetType: 'IP_DEVICE_RESTRICTION',
        targetId: restriction.id,
        filters: {
          ipAddress,
          deviceId,
          userId,
          expiresAt: expiresAt ? expiresAt.toISOString() : null,
        },
        result: 'OK',
      });

      await this.writeRestrictionAudit(
        tx,
        actorId,
        context,
        'VAULT_RESTRICTION_CREATE',
        restriction,
        reason,
      );

      return this.toRestriction(restriction);
    });
  }

  async revokeRestriction(
    actorId: string,
    restrictionId: string,
    dto: RevokeRestrictionDto,
    context: VaultRequestContext,
  ): Promise<VaultRestriction> {
    await this.assertArchitect(actorId);

    if (!this.isUuid(restrictionId)) {
      return this.rejectNotFound(
        actorId,
        context,
        restrictionId,
        'REVOKE_RESTRICTION',
      );
    }

    const reason = dto.reason?.trim() ?? '';
    if (!reason) {
      return this.reject(
        actorId,
        context,
        {
          operation: 'REVOKE_RESTRICTION',
          targetType: 'IP_DEVICE_RESTRICTION',
          targetId: restrictionId,
          result: 'REJECTED',
        },
        new BadRequestException('reason is required.'),
      );
    }

    try {
      return await this.prisma.$transaction(async (tx: any) => {
        const updated = await tx.iPDeviceRestriction.updateMany({
          where: { id: restrictionId, isActive: true },
          data: {
            isActive: false,
            revokedBy: actorId,
            revokedAt: new Date(),
          },
        });

        if (updated.count === 0) {
          const existing = await tx.iPDeviceRestriction.findUnique({
            where: { id: restrictionId },
          });
          if (!existing) {
            throw new NotFoundException('Restriction not found.');
          }
          throw new ConflictException('Restriction is already revoked.');
        }

        const restriction = await tx.iPDeviceRestriction.findUniqueOrThrow({
          where: { id: restrictionId },
        });

        await this.writeVaultAudit(tx, actorId, context, {
          operation: 'REVOKE_RESTRICTION',
          targetType: 'IP_DEVICE_RESTRICTION',
          targetId: restriction.id,
          filters: { previousState: 'ACTIVE' },
          result: 'OK',
        });

        await this.writeRestrictionAudit(
          tx,
          actorId,
          context,
          'VAULT_RESTRICTION_REVOKE',
          restriction,
          reason,
        );

        return this.toRestriction(restriction);
      });
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof ConflictException
      ) {
        try {
          await this.recordVaultAccess(actorId, context, {
            operation: 'REVOKE_RESTRICTION',
            targetType: 'IP_DEVICE_RESTRICTION',
            targetId: restrictionId,
            result:
              error instanceof NotFoundException
                ? 'NOT_FOUND'
                : 'ALREADY_REVOKED',
          });
        } catch {
          // Preserve the original 404/409 if the denial audit cannot be written.
        }
      }
      throw error;
    }
  }

  async getSecurityCaseFile(
    actorId: string,
    userId: string,
    query: SecurityCaseFileQueryDto,
    context: VaultRequestContext,
  ): Promise<VaultSecurityCaseFile> {
    await this.assertArchitect(actorId);

    if (!this.isUuid(userId)) {
      return this.rejectNotFound(
        actorId,
        context,
        userId,
        'GET_SECURITY_CASE_FILE',
      );
    }

    const limit =
      query.limit && query.limit > 0
        ? Math.min(query.limit, VAULT_MAX_LIMIT)
        : VAULT_CASE_FILE_DEFAULT_LIMIT;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        isActive: true,
        isBanned: true,
        suspendedUntil: true,
        restrictedUntil: true,
        bannedReason: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      try {
        await this.recordVaultAccess(actorId, context, {
          operation: 'GET_SECURITY_CASE_FILE',
          targetType: 'USER',
          targetId: userId,
          result: 'NOT_FOUND',
        });
      } catch {
        // Preserve the primary 404 if the denial audit cannot be written.
      }
      throw new NotFoundException('User not found.');
    }

    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      select: {
        username: true,
        displayName: true,
        membership: true,
        membershipExpiresAt: true,
      },
    });

    const auditWhere: Prisma.AuditLogWhereInput = {
      OR: [{ targetId: userId }, { actorId: userId }],
    };
    const eventWhere: Prisma.SecurityEventWhereInput = {
      OR: [{ targetId: userId }, { actorId: userId }],
    };
    const roleChangeWhere: Prisma.GlobalRoleChangeWhereInput = {
      targetUserId: userId,
    };
    const restrictionWhere: Prisma.IPDeviceRestrictionWhereInput = { userId };

    const [
      auditTotal,
      eventTotal,
      roleChangeTotal,
      restrictionTotal,
      activeRestrictionTotal,
      auditRows,
      eventRows,
      roleChangeRows,
      restrictionRows,
    ] = await Promise.all([
      this.prisma.auditLog.count({ where: auditWhere }),
      this.prisma.securityEvent.count({ where: eventWhere }),
      this.prisma.globalRoleChange.count({ where: roleChangeWhere }),
      this.prisma.iPDeviceRestriction.count({ where: restrictionWhere }),
      this.prisma.iPDeviceRestriction.count({
        where: { ...restrictionWhere, isActive: true },
      }),
      this.prisma.auditLog.findMany({
        where: auditWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
      this.prisma.securityEvent.findMany({
        where: eventWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
      this.prisma.globalRoleChange.findMany({
        where: roleChangeWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
      this.prisma.iPDeviceRestriction.findMany({
        where: restrictionWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
    ]);

    await this.recordVaultAccess(actorId, context, {
      operation: 'GET_SECURITY_CASE_FILE',
      targetType: 'USER',
      targetId: userId,
      filters: { limit },
      result: 'OK',
    });

    return {
      user: this.toCaseUser(user),
      profile: profile ? this.toCaseProfile(profile) : null,
      summary: {
        auditLogs: auditTotal,
        securityEvents: eventTotal,
        roleChanges: roleChangeTotal,
        restrictions: restrictionTotal,
        activeRestrictions: activeRestrictionTotal,
      },
      auditLogs: {
        items: auditRows.slice(0, limit).map((row) => this.toAuditEntry(row)),
        total: auditTotal,
        truncated: auditRows.length > limit,
      },
      securityEvents: {
        items: eventRows
          .slice(0, limit)
          .map((row) => this.toSecurityEvent(row)),
        total: eventTotal,
        truncated: eventRows.length > limit,
      },
      roleChanges: {
        items: roleChangeRows
          .slice(0, limit)
          .map((row) => this.toRoleChange(row)),
        total: roleChangeTotal,
        truncated: roleChangeRows.length > limit,
      },
      restrictions: {
        items: restrictionRows
          .slice(0, limit)
          .map((row) => this.toRestriction(row)),
        total: restrictionTotal,
        truncated: restrictionRows.length > limit,
      },
    };
  }

  private async assertArchitect(actorId: string): Promise<void> {
    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { id: true, role: true, isActive: true, isBanned: true },
    });

    if (!actor || !actor.isActive || actor.isBanned) {
      throw new ForbiddenException('Account is disabled or banned.');
    }
    if (actor.role !== UserRole.ARCHITECT) {
      throw new ForbiddenException(
        'Architect Vault access requires the ARCHITECT role.',
      );
    }
  }

  private async reject(
    actorId: string,
    context: VaultRequestContext,
    entry: VaultAuditEntry,
    error: Error,
  ): Promise<never> {
    try {
      await this.recordVaultAccess(actorId, context, entry);
    } catch {
      // Preserve the primary validation error if the rejection audit cannot be written.
    }
    throw error;
  }

  private async rejectNotFound(
    actorId: string,
    context: VaultRequestContext,
    targetId: string,
    operation: string,
  ): Promise<never> {
    try {
      await this.recordVaultAccess(actorId, context, {
        operation,
        targetType: 'RESOURCE',
        targetId,
        result: 'NOT_FOUND',
      });
    } catch {
      // Preserve the primary 404 if the denial audit cannot be written.
    }
    throw new NotFoundException('Resource not found.');
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    );
  }

  private pagination(query: { cursor?: string; limit?: number }): {
    limit: number;
    offset: number;
  } {
    const requested = Math.floor(query.limit ?? VAULT_DEFAULT_LIMIT);
    const limit =
      Number.isFinite(requested) && requested > 0
        ? Math.min(requested, VAULT_MAX_LIMIT)
        : VAULT_DEFAULT_LIMIT;

    let offset = 0;
    if (query.cursor) {
      try {
        offset = decodeCursor(query.cursor);
      } catch {
        throw new BadRequestException('Invalid pagination cursor.');
      }
    }

    return { limit, offset };
  }

  private createdAtFilter(query: {
    from?: string;
    to?: string;
  }): Prisma.DateTimeFilter {
    const filter: Prisma.DateTimeFilter = {};
    let from: Date | null = null;
    let to: Date | null = null;

    if (query.from) {
      from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException('from must be a valid ISO date.');
      }
      filter.gte = from;
    }

    if (query.to) {
      to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException('to must be a valid ISO date.');
      }
      filter.lte = to;
    }

    if (from && to && from.getTime() > to.getTime()) {
      throw new BadRequestException('from must be before or equal to to.');
    }

    return filter;
  }

  private auditLogWhere(
    query: ListAuditLogsQueryDto,
  ): Prisma.AuditLogWhereInput {
    const where: Prisma.AuditLogWhereInput = {};
    if (query.actorId) where.actorId = query.actorId;
    if (query.action) where.action = query.action;
    if (query.targetType) where.targetType = query.targetType;
    if (query.targetId) where.targetId = query.targetId;

    const range = this.createdAtFilter(query);
    if (Object.keys(range).length > 0) where.createdAt = range;
    return where;
  }

  private securityEventWhere(
    query: ListSecurityEventsQueryDto,
  ): Prisma.SecurityEventWhereInput {
    const where: Prisma.SecurityEventWhereInput = {};
    if (query.eventType) where.eventType = query.eventType;
    if (query.actorId) where.actorId = query.actorId;
    if (query.targetId) where.targetId = query.targetId;
    if (query.deviceId) where.deviceId = query.deviceId;

    const range = this.createdAtFilter(query);
    if (Object.keys(range).length > 0) where.createdAt = range;
    return where;
  }

  private roleChangeWhere(
    query: ListRoleChangesQueryDto,
  ): Prisma.GlobalRoleChangeWhereInput {
    const where: Prisma.GlobalRoleChangeWhereInput = {};
    if (query.targetUserId) where.targetUserId = query.targetUserId;
    if (query.actorId) where.actorId = query.actorId;
    if (query.fromRole) where.fromRole = query.fromRole;
    if (query.toRole) where.toRole = query.toRole;

    const range = this.createdAtFilter(query);
    if (Object.keys(range).length > 0) where.createdAt = range;
    return where;
  }

  private restrictionWhere(
    query: ListRestrictionsQueryDto,
  ): Prisma.IPDeviceRestrictionWhereInput {
    const where: Prisma.IPDeviceRestrictionWhereInput = {};
    if (query.userId) where.userId = query.userId;
    if (query.isActive !== undefined) where.isActive = query.isActive;
    if (query.ipAddress) where.ipAddress = query.ipAddress;
    if (query.deviceId) where.deviceId = query.deviceId;
    if (query.createdBy) where.createdBy = query.createdBy;

    const range = this.createdAtFilter(query);
    if (Object.keys(range).length > 0) where.createdAt = range;
    return where;
  }

  private auditFilters(query: ListAuditLogsQueryDto): Record<string, unknown> {
    return {
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.targetType ? { targetType: query.targetType } : {}),
      ...(query.targetId ? { targetId: query.targetId } : {}),
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
    };
  }

  private securityEventFilters(
    query: ListSecurityEventsQueryDto,
  ): Record<string, unknown> {
    return {
      ...(query.eventType ? { eventType: query.eventType } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.targetId ? { targetId: query.targetId } : {}),
      ...(query.deviceId ? { deviceId: query.deviceId } : {}),
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
    };
  }

  private roleChangeFilters(
    query: ListRoleChangesQueryDto,
  ): Record<string, unknown> {
    return {
      ...(query.targetUserId ? { targetUserId: query.targetUserId } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.fromRole ? { fromRole: query.fromRole } : {}),
      ...(query.toRole ? { toRole: query.toRole } : {}),
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
    };
  }

  private restrictionFilters(
    query: ListRestrictionsQueryDto,
  ): Record<string, unknown> {
    return {
      ...(query.userId ? { userId: query.userId } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.ipAddress ? { ipAddress: query.ipAddress } : {}),
      ...(query.deviceId ? { deviceId: query.deviceId } : {}),
      ...(query.createdBy ? { createdBy: query.createdBy } : {}),
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
    };
  }

  private async recordVaultAccess(
    actorId: string,
    context: VaultRequestContext,
    entry: VaultAuditEntry,
  ): Promise<void> {
    await this.prisma.$transaction((tx: any) =>
      this.writeVaultAudit(tx, actorId, context, entry),
    );
  }

  private async writeVaultAudit(
    tx: any,
    actorId: string,
    context: VaultRequestContext,
    entry: VaultAuditEntry,
  ): Promise<void> {
    const details = {
      operation: entry.operation,
      targetType: entry.targetType ?? 'VAULT',
      targetId: entry.targetId ?? null,
      filters: entry.filters ?? null,
      result: entry.result,
      userAgent: context.userAgent ?? null,
    };

    await tx.auditLog.create({
      data: {
        actorId,
        action: 'VAULT_ACCESS',
        targetType: entry.targetType ?? 'VAULT',
        targetId: entry.targetId ?? 'VAULT',
        details,
        ipAddress: context.ipAddress ?? null,
      },
    });

    await tx.securityEvent.create({
      data: {
        eventType: 'VAULT_ACCESS',
        actorId,
        targetId: entry.targetId ?? null,
        ipAddress: context.ipAddress ?? null,
        deviceId: context.deviceId ?? null,
        details,
      },
    });
  }

  private async writeRestrictionAudit(
    tx: any,
    actorId: string,
    context: VaultRequestContext,
    action: RestrictionAuditAction,
    restriction: VaultRestriction,
    reason: string,
  ): Promise<void> {
    const details = {
      restrictionId: restriction.id,
      ipAddress: restriction.ipAddress,
      deviceId: restriction.deviceId,
      userId: restriction.userId,
      reason,
      expiresAt: restriction.expiresAt
        ? restriction.expiresAt.toISOString()
        : null,
      createdBy: restriction.createdBy,
      revokedBy:
        action === 'VAULT_RESTRICTION_REVOKE' ? restriction.revokedBy : null,
      revokedAt:
        action === 'VAULT_RESTRICTION_REVOKE' && restriction.revokedAt
          ? restriction.revokedAt.toISOString()
          : null,
    };

    await tx.auditLog.create({
      data: {
        actorId,
        action,
        targetType: 'IP_DEVICE_RESTRICTION',
        targetId: restriction.id,
        details,
        ipAddress: context.ipAddress ?? null,
      },
    });

    await tx.securityEvent.create({
      data: {
        eventType: action,
        actorId,
        targetId: restriction.id,
        ipAddress: context.ipAddress ?? null,
        deviceId: context.deviceId ?? null,
        details,
      },
    });
  }

  private toAuditEntry(row: any): VaultAuditLogEntry {
    return {
      id: row.id,
      actorId: row.actorId,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      details: (row.details as Record<string, unknown> | null) ?? null,
      ipAddress: row.ipAddress ?? null,
      createdAt: row.createdAt,
    };
  }

  private toSecurityEvent(row: any): VaultSecurityEvent {
    return {
      id: row.id,
      eventType: row.eventType,
      actorId: row.actorId ?? null,
      targetId: row.targetId ?? null,
      ipAddress: row.ipAddress ?? null,
      deviceId: row.deviceId ?? null,
      details: (row.details as Record<string, unknown> | null) ?? null,
      createdAt: row.createdAt,
    };
  }

  private toRoleChange(row: any): VaultRoleChange {
    return {
      id: row.id,
      actorId: row.actorId,
      actorRole: row.actorRole as VaultRole,
      targetUserId: row.targetUserId,
      fromRole: row.fromRole as VaultRole,
      toRole: row.toRole as VaultRole,
      reason: row.reason,
      metadata: (row.metadata as Record<string, unknown> | null) ?? null,
      ipAddress: row.ipAddress ?? null,
      userAgent: row.userAgent ?? null,
      createdAt: row.createdAt,
    };
  }

  private toRestriction(row: any): VaultRestriction {
    return {
      id: row.id,
      ipAddress: row.ipAddress ?? null,
      deviceId: row.deviceId ?? null,
      userId: row.userId ?? null,
      reason: row.reason,
      isActive: row.isActive,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt ?? null,
      revokedBy: row.revokedBy ?? null,
      revokedAt: row.revokedAt ?? null,
    };
  }

  private toCaseUser(row: any): VaultCaseUser {
    const now = new Date();
    let status: VaultCaseUser['status'] = 'ACTIVE';
    if (!row.isActive) status = 'INACTIVE';
    else if (row.isBanned) status = 'BANNED';
    else if (row.suspendedUntil && row.suspendedUntil > now)
      status = 'SUSPENDED';
    else if (row.restrictedUntil && row.restrictedUntil > now)
      status = 'RESTRICTED';

    return {
      id: row.id,
      role: row.role as VaultRole,
      status,
      isActive: row.isActive,
      isBanned: row.isBanned,
      suspendedUntil: row.suspendedUntil ?? null,
      restrictedUntil: row.restrictedUntil ?? null,
      bannedReason: row.bannedReason ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private toCaseProfile(row: any): VaultCaseProfile {
    return {
      username: row.username,
      displayName: row.displayName ?? null,
      membership: row.membership as VaultCaseProfile['membership'],
      membershipExpiresAt: row.membershipExpiresAt ?? null,
    };
  }
}
