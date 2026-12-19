import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { VaultService } from '../vault.service.js';
import { encodeCursor } from '../../users/discovery/matching.js';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const TARGET = '22222222-2222-4222-8222-222222222222';
const RESTRICTION_ID = '33333333-3333-4333-8333-333333333333';
const NOW = new Date('2026-12-19T10:00:00.000Z');
const CTX = {
  ipAddress: '203.0.113.5',
  userAgent: 'vitest',
  deviceId: 'device-1',
};

function userRow(id: string, role: string, overrides: any = {}) {
  return {
    id,
    role,
    isActive: true,
    isBanned: false,
    suspendedUntil: null,
    restrictedUntil: null,
    bannedReason: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function restrictionRow(overrides: any = {}) {
  return {
    id: RESTRICTION_ID,
    ipAddress: null,
    deviceId: null,
    userId: null,
    reason: 'reason',
    isActive: true,
    createdBy: ACTOR,
    createdAt: NOW,
    expiresAt: null,
    revokedBy: null,
    revokedAt: null,
    ...overrides,
  };
}

function auditRow(overrides: any = {}) {
  return {
    id: 'audit-1',
    actorId: ACTOR,
    action: 'ROLE_CHANGED',
    targetType: 'USER',
    targetId: TARGET,
    details: { fromRole: 'USER', toRole: 'GUARDIAN' },
    ipAddress: '203.0.113.5',
    createdAt: NOW,
    ...overrides,
  };
}

function eventRow(overrides: any = {}) {
  return {
    id: 'event-1',
    eventType: 'ROLE_CHANGED',
    actorId: ACTOR,
    targetId: TARGET,
    ipAddress: '203.0.113.5',
    deviceId: 'device-1',
    details: { fromRole: 'USER', toRole: 'GUARDIAN' },
    createdAt: NOW,
    ...overrides,
  };
}

function roleChangeRow(overrides: any = {}) {
  return {
    id: 'change-1',
    actorId: ACTOR,
    actorRole: 'ARCHITECT',
    targetUserId: TARGET,
    fromRole: 'USER',
    toRole: 'GUARDIAN',
    reason: 'promote',
    metadata: null,
    ipAddress: '203.0.113.5',
    userAgent: 'vitest',
    createdAt: NOW,
    ...overrides,
  };
}

function makeService(actorRole = 'ARCHITECT', actorOverrides: any = {}) {
  const prisma: any = {
    user: { findUnique: vi.fn() },
    auditLog: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      create: vi.fn(async (args: any) => ({ id: 'audit-1', ...args.data })),
    },
    securityEvent: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      create: vi.fn(async (args: any) => ({ id: 'event-1', ...args.data })),
    },
    globalRoleChange: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      create: vi.fn(),
    },
    iPDeviceRestriction: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      create: vi.fn(async (args: any) => restrictionRow(args.data)),
      updateMany: vi.fn(async () => ({ count: 0 })),
      findUnique: vi.fn(async () => null),
      findUniqueOrThrow: vi.fn(async () => restrictionRow({})),
    },
    profile: { findUnique: vi.fn(async () => null) },
    $transaction: vi.fn(async (fn: any) => fn(prisma)),
  };

  prisma.user.findUnique.mockImplementation(async ({ where }: any) => {
    if (where.id === ACTOR) {
      return {
        id: ACTOR,
        role: actorRole,
        isActive: true,
        isBanned: false,
        ...actorOverrides,
      };
    }
    if (where.id === TARGET) {
      return userRow(TARGET, 'USER');
    }
    return null;
  });

  const service = new VaultService(prisma);
  return { service, prisma };
}

function expectAccessAudit(prisma: any, operation: string, result = 'OK') {
  const auditCall = prisma.auditLog.create.mock.calls.find(
    (call: any[]) =>
      call[0]?.data?.action === 'VAULT_ACCESS' &&
      call[0].data.details?.operation === operation,
  );
  expect(auditCall).toBeDefined();
  expect(auditCall[0].data.details).toMatchObject({ result });
  expect(prisma.securityEvent.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        eventType: 'VAULT_ACCESS',
        actorId: ACTOR,
      }),
    }),
  );
}

describe('VaultService (Phase 11 M3)', () => {
  describe('authorization', () => {
    it.each(['ADMIN', 'GUARDIAN', 'ELITE', 'ELITE_PRO', 'USER'])(
      'rejects %s with 403 before reading or auditing',
      async (role) => {
        const { service, prisma } = makeService(role);

        await expect(
          service.listAuditLogs(ACTOR, {} as any, CTX),
        ).rejects.toBeInstanceOf(ForbiddenException);

        expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
        expect(prisma.auditLog.create).not.toHaveBeenCalled();
        expect(prisma.securityEvent.create).not.toHaveBeenCalled();
      },
    );

    it('rejects a disabled or banned architect', async () => {
      const { service, prisma } = makeService('ARCHITECT', { isBanned: true });

      await expect(
        service.listAuditLogs(ACTOR, {} as any, CTX),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
    });
  });

  describe('listAuditLogs', () => {
    it('filters, orders, paginates, and writes a VAULT_ACCESS audit', async () => {
      const { service, prisma } = makeService();
      prisma.auditLog.findMany.mockResolvedValue([
        auditRow({ id: 'audit-2', action: 'VAULT_ACCESS' }),
        auditRow({ id: 'audit-1' }),
      ]);

      const result = await service.listAuditLogs(
        ACTOR,
        {
          actorId: ACTOR,
          action: 'ROLE_CHANGED',
          targetType: 'USER',
          targetId: TARGET,
          from: '2026-12-01T00:00:00.000Z',
          to: '2026-12-31T00:00:00.000Z',
          limit: 2,
        } as any,
        CTX,
      );

      expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            actorId: ACTOR,
            action: 'ROLE_CHANGED',
            targetType: 'USER',
            targetId: TARGET,
            createdAt: expect.objectContaining({
              gte: new Date('2026-12-01T00:00:00.000Z'),
              lte: new Date('2026-12-31T00:00:00.000Z'),
            }),
          }),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: 0,
          take: 3,
        }),
      );
      expect(result.auditLogs).toHaveLength(2);
      expect(result.nextCursor).toBeNull();
      expectAccessAudit(prisma, 'LIST_AUDIT_LOGS');

      const access = prisma.auditLog.create.mock.calls.find(
        (call: any[]) => call[0]?.data?.action === 'VAULT_ACCESS',
      )[0];
      expect(access.data.details).toMatchObject({
        operation: 'LIST_AUDIT_LOGS',
        result: 'OK',
        filters: {
          actorId: ACTOR,
          action: 'ROLE_CHANGED',
          targetType: 'USER',
          targetId: TARGET,
        },
      });
    });

    it('returns an offset cursor when another page exists', async () => {
      const { service, prisma } = makeService();
      prisma.auditLog.findMany.mockResolvedValue([
        auditRow(),
        auditRow(),
        auditRow(),
      ]);

      const result = await service.listAuditLogs(
        ACTOR,
        { limit: 2 } as any,
        CTX,
      );

      expect(result.auditLogs).toHaveLength(2);
      expect(result.nextCursor).toBe(encodeCursor(2));
      expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 3 }),
      );
    });

    it('honours an offset cursor and caps the limit at 100', async () => {
      const { service, prisma } = makeService();
      prisma.auditLog.findMany.mockResolvedValue([]);

      await service.listAuditLogs(
        ACTOR,
        { cursor: encodeCursor(4), limit: 500 } as any,
        CTX,
      );

      expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 4, take: 101 }),
      );
    });

    it('defaults to 20 per page', async () => {
      const { service, prisma } = makeService();
      prisma.auditLog.findMany.mockResolvedValue([]);

      await service.listAuditLogs(ACTOR, {} as any, CTX);

      expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 21 }),
      );
    });

    it('rejects an invalid cursor or date range before reading', async () => {
      const { service, prisma } = makeService();

      await expect(
        service.listAuditLogs(
          ACTOR,
          { cursor: Buffer.from('not-json').toString('base64url') } as any,
          CTX,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.listAuditLogs(ACTOR, { from: 'not-a-date' } as any, CTX),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.listAuditLogs(
          ACTOR,
          {
            from: '2026-12-31T00:00:00.000Z',
            to: '2026-12-01T00:00:00.000Z',
          } as any,
          CTX,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('does not return data when the VAULT_ACCESS audit write fails', async () => {
      const { service, prisma } = makeService();
      prisma.auditLog.findMany.mockResolvedValue([auditRow()]);
      prisma.auditLog.create.mockRejectedValue(new Error('audit write failed'));

      await expect(
        service.listAuditLogs(ACTOR, {} as any, CTX),
      ).rejects.toThrow('audit write failed');
    });
  });

  describe('listSecurityEvents', () => {
    it('filters by event, actor, target, device, and date, and audits the read', async () => {
      const { service, prisma } = makeService();
      prisma.securityEvent.findMany.mockResolvedValue([eventRow()]);

      const result = await service.listSecurityEvents(
        ACTOR,
        {
          eventType: 'ROLE_CHANGED',
          actorId: ACTOR,
          targetId: TARGET,
          deviceId: 'device-1',
          from: '2026-12-01T00:00:00.000Z',
          to: '2026-12-31T00:00:00.000Z',
          limit: 10,
        } as any,
        CTX,
      );

      expect(prisma.securityEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            eventType: 'ROLE_CHANGED',
            actorId: ACTOR,
            targetId: TARGET,
            deviceId: 'device-1',
            createdAt: expect.objectContaining({
              gte: new Date('2026-12-01T00:00:00.000Z'),
              lte: new Date('2026-12-31T00:00:00.000Z'),
            }),
          }),
          take: 11,
        }),
      );
      expect(result.securityEvents).toHaveLength(1);
      expectAccessAudit(prisma, 'LIST_SECURITY_EVENTS');
    });
  });

  describe('listRoleChanges', () => {
    it('filters by target/actor/roles and audits the read', async () => {
      const { service, prisma } = makeService();
      prisma.globalRoleChange.findMany.mockResolvedValue([roleChangeRow()]);

      const result = await service.listRoleChanges(
        ACTOR,
        {
          targetUserId: TARGET,
          actorId: ACTOR,
          fromRole: 'USER',
          toRole: 'GUARDIAN',
          limit: 10,
        } as any,
        CTX,
      );

      expect(prisma.globalRoleChange.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            targetUserId: TARGET,
            actorId: ACTOR,
            fromRole: 'USER',
            toRole: 'GUARDIAN',
          }),
          take: 11,
        }),
      );
      expect(result.roleChanges).toHaveLength(1);
      expect(result.roleChanges[0]).toMatchObject({
        targetUserId: TARGET,
        fromRole: 'USER',
        toRole: 'GUARDIAN',
        reason: 'promote',
      });
      expectAccessAudit(prisma, 'LIST_ROLE_CHANGES');
    });
  });

  describe('listRestrictions', () => {
    it('filters by user/state/IP/device/creator/date and audits the read', async () => {
      const { service, prisma } = makeService();
      prisma.iPDeviceRestriction.findMany.mockResolvedValue([
        restrictionRow({ id: RESTRICTION_ID, userId: TARGET, isActive: false }),
      ]);

      const result = await service.listRestrictions(
        ACTOR,
        {
          userId: TARGET,
          isActive: false,
          ipAddress: '203.0.113.10',
          deviceId: 'device-1',
          createdBy: ACTOR,
          from: '2026-12-01T00:00:00.000Z',
          to: '2026-12-31T00:00:00.000Z',
          limit: 5,
        } as any,
        CTX,
      );

      expect(prisma.iPDeviceRestriction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: TARGET,
            isActive: false,
            ipAddress: '203.0.113.10',
            deviceId: 'device-1',
            createdBy: ACTOR,
            createdAt: expect.objectContaining({
              gte: new Date('2026-12-01T00:00:00.000Z'),
              lte: new Date('2026-12-31T00:00:00.000Z'),
            }),
          }),
          take: 6,
        }),
      );
      expect(result.restrictions).toHaveLength(1);
      expectAccessAudit(prisma, 'LIST_RESTRICTIONS');
    });
  });

  describe('createRestriction', () => {
    it('creates a user restriction, trims the reason, and writes both audits atomically', async () => {
      const { service, prisma } = makeService();

      const result = await service.createRestriction(
        ACTOR,
        {
          userId: TARGET,
          reason: '  abuse  ',
          expiresAt: '2027-01-01T00:00:00.000Z',
        } as any,
        CTX,
      );

      expect(prisma.iPDeviceRestriction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          ipAddress: null,
          deviceId: null,
          userId: TARGET,
          reason: 'abuse',
          isActive: true,
          createdBy: ACTOR,
          expiresAt: new Date('2027-01-01T00:00:00.000Z'),
        }),
      });
      expect(result).toMatchObject({
        userId: TARGET,
        reason: 'abuse',
        isActive: true,
      });
      expectAccessAudit(prisma, 'CREATE_RESTRICTION');

      const specific = prisma.auditLog.create.mock.calls.find(
        (call: any[]) => call[0]?.data?.action === 'VAULT_RESTRICTION_CREATE',
      );
      expect(specific).toBeDefined();
      expect(specific[0].data).toMatchObject({
        actorId: ACTOR,
        targetType: 'IP_DEVICE_RESTRICTION',
        targetId: RESTRICTION_ID,
      });
      expect(specific[0].data.details).toMatchObject({
        restrictionId: RESTRICTION_ID,
        userId: TARGET,
        reason: 'abuse',
      });
      expect(prisma.securityEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: 'VAULT_RESTRICTION_CREATE',
            targetId: RESTRICTION_ID,
          }),
        }),
      );
    });

    it('accepts IP-only and device-only targets', async () => {
      const { service, prisma } = makeService();

      await service.createRestriction(
        ACTOR,
        { ipAddress: '203.0.113.10', reason: 'ip' } as any,
        CTX,
      );
      expect(prisma.iPDeviceRestriction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          ipAddress: '203.0.113.10',
          deviceId: null,
          userId: null,
        }),
      });

      await service.createRestriction(
        ACTOR,
        { deviceId: 'device-2', reason: 'device' } as any,
        CTX,
      );
      expect(prisma.iPDeviceRestriction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          ipAddress: null,
          deviceId: 'device-2',
          userId: null,
        }),
      });
    });

    it('rejects a missing target, blank reason, and past expiry with REJECTED audits', async () => {
      const { service, prisma } = makeService();

      await expect(
        service.createRestriction(ACTOR, { reason: 'no target' } as any, CTX),
      ).rejects.toBeInstanceOf(BadRequestException);
      expectAccessAudit(prisma, 'CREATE_RESTRICTION', 'REJECTED');
      expect(prisma.iPDeviceRestriction.create).not.toHaveBeenCalled();

      await expect(
        service.createRestriction(
          ACTOR,
          { ipAddress: '203.0.113.10', reason: '   ' } as any,
          CTX,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expectAccessAudit(prisma, 'CREATE_RESTRICTION', 'REJECTED');

      await expect(
        service.createRestriction(
          ACTOR,
          {
            ipAddress: '203.0.113.10',
            reason: 'past',
            expiresAt: '2020-01-01T00:00:00.000Z',
          } as any,
          CTX,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expectAccessAudit(prisma, 'CREATE_RESTRICTION', 'REJECTED');
      expect(prisma.iPDeviceRestriction.create).not.toHaveBeenCalled();
    });

    it('returns 404 and audits a missing target user', async () => {
      const { service, prisma } = makeService();
      const missing = '99999999-9999-4999-8999-999999999999';

      await expect(
        service.createRestriction(
          ACTOR,
          { userId: missing, reason: 'x' } as any,
          CTX,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);

      expectAccessAudit(prisma, 'CREATE_RESTRICTION', 'NOT_FOUND');
      expect(prisma.iPDeviceRestriction.create).not.toHaveBeenCalled();
    });
  });

  describe('revokeRestriction', () => {
    it('revokes an active restriction and writes revocation audits', async () => {
      const { service, prisma } = makeService();
      prisma.iPDeviceRestriction.updateMany.mockResolvedValue({ count: 1 });
      prisma.iPDeviceRestriction.findUniqueOrThrow.mockResolvedValue(
        restrictionRow({
          isActive: false,
          revokedBy: ACTOR,
          revokedAt: NOW,
          reason: 'old',
        }),
      );

      const result = await service.revokeRestriction(
        ACTOR,
        RESTRICTION_ID,
        {
          reason: '  abuse ended  ',
        } as any,
        CTX,
      );

      expect(prisma.iPDeviceRestriction.updateMany).toHaveBeenCalledWith({
        where: { id: RESTRICTION_ID, isActive: true },
        data: {
          isActive: false,
          revokedBy: ACTOR,
          revokedAt: expect.any(Date),
        },
      });
      expect(result).toMatchObject({
        id: RESTRICTION_ID,
        isActive: false,
        revokedBy: ACTOR,
      });
      expectAccessAudit(prisma, 'REVOKE_RESTRICTION');

      const specific = prisma.auditLog.create.mock.calls.find(
        (call: any[]) => call[0]?.data?.action === 'VAULT_RESTRICTION_REVOKE',
      );
      expect(specific).toBeDefined();
      expect(specific[0].data).toMatchObject({
        targetType: 'IP_DEVICE_RESTRICTION',
        targetId: RESTRICTION_ID,
      });
      expect(specific[0].data.details).toMatchObject({
        restrictionId: RESTRICTION_ID,
        reason: 'abuse ended',
        revokedBy: ACTOR,
      });
      expect(prisma.securityEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: 'VAULT_RESTRICTION_REVOKE',
            targetId: RESTRICTION_ID,
          }),
        }),
      );
    });

    it('returns 404 and audits a missing restriction', async () => {
      const { service, prisma } = makeService();
      prisma.iPDeviceRestriction.updateMany.mockResolvedValue({ count: 0 });
      prisma.iPDeviceRestriction.findUnique.mockResolvedValue(null);

      await expect(
        service.revokeRestriction(
          ACTOR,
          RESTRICTION_ID,
          { reason: 'x' } as any,
          CTX,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);

      expectAccessAudit(prisma, 'REVOKE_RESTRICTION', 'NOT_FOUND');
      expect(
        prisma.iPDeviceRestriction.findUniqueOrThrow,
      ).not.toHaveBeenCalled();
    });

    it('returns 409 and audits an already revoked restriction', async () => {
      const { service, prisma } = makeService();
      prisma.iPDeviceRestriction.updateMany.mockResolvedValue({ count: 0 });
      prisma.iPDeviceRestriction.findUnique.mockResolvedValue(
        restrictionRow({ isActive: false, revokedBy: ACTOR, revokedAt: NOW }),
      );

      await expect(
        service.revokeRestriction(
          ACTOR,
          RESTRICTION_ID,
          { reason: 'x' } as any,
          CTX,
        ),
      ).rejects.toBeInstanceOf(ConflictException);

      expectAccessAudit(prisma, 'REVOKE_RESTRICTION', 'ALREADY_REVOKED');
    });

    it('rejects a blank reason without updating', async () => {
      const { service, prisma } = makeService();

      await expect(
        service.revokeRestriction(
          ACTOR,
          RESTRICTION_ID,
          { reason: '  ' } as any,
          CTX,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expectAccessAudit(prisma, 'REVOKE_RESTRICTION', 'REJECTED');
      expect(prisma.iPDeviceRestriction.updateMany).not.toHaveBeenCalled();
    });

    it('returns 404 for a malformed restriction id', async () => {
      const { service, prisma } = makeService();

      await expect(
        service.revokeRestriction(
          ACTOR,
          'not-a-uuid',
          { reason: 'x' } as any,
          CTX,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);

      expectAccessAudit(prisma, 'REVOKE_RESTRICTION', 'NOT_FOUND');
      expect(prisma.iPDeviceRestriction.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('getSecurityCaseFile', () => {
    it('aggregates counts and recent records with a curated profile and no email/content', async () => {
      const { service, prisma } = makeService();
      prisma.user.findUnique.mockImplementation(async ({ where }: any) => {
        if (where.id === ACTOR)
          return {
            id: ACTOR,
            role: 'ARCHITECT',
            isActive: true,
            isBanned: false,
          };
        if (where.id === TARGET) {
          return userRow(TARGET, 'ELITE', { bannedReason: 'spam' });
        }
        return null;
      });
      prisma.profile.findUnique.mockResolvedValue({
        username: 'target',
        displayName: 'Target',
        membership: 'ELITE',
        membershipExpiresAt: NOW,
      });
      prisma.auditLog.count.mockResolvedValue(2);
      prisma.securityEvent.count.mockResolvedValue(1);
      prisma.globalRoleChange.count.mockResolvedValue(1);
      prisma.iPDeviceRestriction.count
        .mockResolvedValueOnce(3)
        .mockResolvedValueOnce(1);
      prisma.auditLog.findMany.mockResolvedValue([auditRow()]);
      prisma.securityEvent.findMany.mockResolvedValue([eventRow()]);
      prisma.globalRoleChange.findMany.mockResolvedValue([roleChangeRow()]);
      prisma.iPDeviceRestriction.findMany.mockResolvedValue([
        restrictionRow({ id: RESTRICTION_ID, userId: TARGET }),
      ]);

      const result = await service.getSecurityCaseFile(
        ACTOR,
        TARGET,
        { limit: 5 } as any,
        CTX,
      );

      expect(result.user).toMatchObject({
        id: TARGET,
        role: 'ELITE',
        status: 'ACTIVE',
        bannedReason: 'spam',
      });
      expect(result.profile).toEqual({
        username: 'target',
        displayName: 'Target',
        membership: 'ELITE',
        membershipExpiresAt: NOW,
      });
      expect(result.summary).toEqual({
        auditLogs: 2,
        securityEvents: 1,
        roleChanges: 1,
        restrictions: 3,
        activeRestrictions: 1,
      });
      expect(result.auditLogs).toMatchObject({ total: 2, truncated: false });
      expect(result.securityEvents.total).toBe(1);
      expect(result.roleChanges.total).toBe(1);
      expect(result.restrictions.total).toBe(3);
      expect(result.user).not.toHaveProperty('email');
      expect(result.profile).not.toHaveProperty('bio');
      expect(Object.keys(result.profile!).sort()).toEqual([
        'displayName',
        'membership',
        'membershipExpiresAt',
        'username',
      ]);
      expectAccessAudit(prisma, 'GET_SECURITY_CASE_FILE');

      expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { OR: [{ targetId: TARGET }, { actorId: TARGET }] },
          take: 6,
        }),
      );
      expect(prisma.securityEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { OR: [{ targetId: TARGET }, { actorId: TARGET }] },
          take: 6,
        }),
      );
      expect(prisma.globalRoleChange.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { targetUserId: TARGET },
          take: 6,
        }),
      );
      expect(prisma.iPDeviceRestriction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: TARGET },
          take: 6,
        }),
      );
    });

    it('marks categories truncated when more rows exist than the limit', async () => {
      const { service, prisma } = makeService();
      prisma.user.findUnique.mockImplementation(async ({ where }: any) => {
        if (where.id === ACTOR)
          return {
            id: ACTOR,
            role: 'ARCHITECT',
            isActive: true,
            isBanned: false,
          };
        if (where.id === TARGET) return userRow(TARGET, 'USER');
        return null;
      });
      prisma.auditLog.count.mockResolvedValue(3);
      prisma.securityEvent.count.mockResolvedValue(0);
      prisma.globalRoleChange.count.mockResolvedValue(0);
      prisma.iPDeviceRestriction.count.mockResolvedValue(0);
      prisma.auditLog.findMany.mockResolvedValue([
        auditRow(),
        auditRow(),
        auditRow(),
      ]);

      const result = await service.getSecurityCaseFile(
        ACTOR,
        TARGET,
        { limit: 2 } as any,
        CTX,
      );

      expect(result.auditLogs.items).toHaveLength(2);
      expect(result.auditLogs.truncated).toBe(true);
      expect(result.auditLogs.total).toBe(3);
      expect(result.securityEvents.truncated).toBe(false);
      expect(result.securityEvents.items).toHaveLength(0);
    });

    it('returns 404 and audits a missing user', async () => {
      const { service, prisma } = makeService();
      prisma.user.findUnique.mockImplementation(async ({ where }: any) =>
        where.id === ACTOR
          ? { id: ACTOR, role: 'ARCHITECT', isActive: true, isBanned: false }
          : null,
      );

      await expect(
        service.getSecurityCaseFile(ACTOR, TARGET, {} as any, CTX),
      ).rejects.toBeInstanceOf(NotFoundException);

      expectAccessAudit(prisma, 'GET_SECURITY_CASE_FILE', 'NOT_FOUND');
    });

    it('returns 404 and audits a malformed user id', async () => {
      const { service, prisma } = makeService();

      await expect(
        service.getSecurityCaseFile(ACTOR, 'not-a-uuid', {} as any, CTX),
      ).rejects.toBeInstanceOf(NotFoundException);

      expectAccessAudit(prisma, 'GET_SECURITY_CASE_FILE', 'NOT_FOUND');
      expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
    });
  });
});
