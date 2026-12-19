import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AdminService } from '../admin.service.js';
import { encodeCursor } from '../../users/discovery/matching.js';

const now = new Date('2026-12-19T09:00:00.000Z');
const ACTOR = 'admin-1';
const TARGET = 'user-2';
const PROFILE = 'profile-2';

function userRow(overrides: any = {}) {
  return {
    id: TARGET,
    email: 'target@example.com',
    role: 'USER',
    isActive: true,
    isBanned: false,
    suspendedUntil: null,
    restrictedUntil: null,
    createdAt: now,
    updatedAt: now,
    profile: {
      id: PROFILE,
      username: 'target',
      displayName: 'Target User',
      avatarUrl: null,
      membership: 'FREE',
      membershipExpiresAt: null,
    },
    ...overrides,
  };
}

function makeService() {
  const tx: any = {
    $queryRaw: vi.fn(async () => []),
    user: {
      findUnique: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
    },
    profile: {
      update: vi.fn(),
    },
    globalRoleChange: {
      create: vi.fn(async (args: any) => ({
        id: 'change-1',
        createdAt: now,
        ...args.data,
      })),
    },
    auditLog: {
      create: vi.fn(async (args: any) => ({ id: 'audit-1', ...args.data })),
    },
    securityEvent: {
      create: vi.fn(async (args: any) => ({ id: 'event-1', ...args.data })),
    },
  };

  const prisma: any = {
    $transaction: vi.fn(async (fn: any) => fn(tx)),
    user: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
    },
    profile: {
      update: vi.fn(),
    },
    iPDeviceRestriction: {
      findMany: vi.fn(async () => []),
    },
    globalRoleChange: {
      create: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    securityEvent: {
      create: vi.fn(),
    },
  };

  return { service: new AdminService(prisma), prisma, tx };
}

function mockActorsAndTargets(
  tx: any,
  actors: Record<string, any>,
  targets: Record<string, any>,
) {
  tx.user.findUnique.mockImplementation((args: any) => {
    const id = args.where.id;
    if (id in actors) return Promise.resolve(actors[id]);
    if (id in targets) return Promise.resolve(targets[id]);
    return Promise.resolve(null);
  });
}

function adminActor(overrides: any = {}) {
  return { id: ACTOR, role: 'ADMIN', ...overrides };
}

function targetUser(overrides: any = {}) {
  return {
    id: TARGET,
    role: 'USER',
    profile: {
      id: PROFILE,
      membership: 'FREE',
      membershipExpiresAt: null,
    },
    ...overrides,
  };
}

describe('AdminService (Phase 11 M2)', () => {
  describe('listUsers', () => {
    it('defaults to 20 per page and returns a null cursor at the end', async () => {
      const { service, prisma } = makeService();
      prisma.user.findMany.mockResolvedValue([]);

      const result = await service.listUsers({});

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 21 }),
      );
      expect(result).toEqual({ users: [], nextCursor: null });
    });

    it('caps the page limit at 100', async () => {
      const { service, prisma } = makeService();
      prisma.user.findMany.mockResolvedValue([]);

      await service.listUsers({ limit: 500 });

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 101 }),
      );
    });

    it('applies search, role, and status filters', async () => {
      const { service, prisma } = makeService();
      prisma.user.findMany.mockResolvedValue([]);

      await service.listUsers({
        q: '  ali  ',
        role: 'USER',
        status: 'ACTIVE',
        limit: 5,
      });

      const args = prisma.user.findMany.mock.calls[0][0];
      expect(args.where.role).toBe('USER');
      expect(args.where.OR).toHaveLength(3);
      expect(args.where.OR[0].profile.is.username.contains).toBe('ali');
      expect(args.where.OR[0].profile.is.username.mode).toBe('insensitive');
      expect(args.where.AND).toHaveLength(1);
      expect(args.where.AND[0]).toEqual(
        expect.objectContaining({ isActive: true, isBanned: false }),
      );
      expect(args.take).toBe(6);
    });

    it('returns an offset cursor when another page exists', async () => {
      const { service, prisma } = makeService();
      prisma.user.findMany.mockResolvedValue([userRow(), userRow()]);

      const result = await service.listUsers({ limit: 1 });

      expect(result.users).toHaveLength(1);
      expect(result.nextCursor).toBe(encodeCursor(1));
      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 2 }),
      );
    });

    it('honours an offset cursor', async () => {
      const { service, prisma } = makeService();
      prisma.user.findMany.mockResolvedValue([]);

      await service.listUsers({ cursor: encodeCursor(2), limit: 5 });

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 2, take: 6 }),
      );
    });

    it('rejects an invalid cursor', async () => {
      const { service, prisma } = makeService();

      await expect(
        service.listUsers({
          cursor: Buffer.from('not-json').toString('base64url'),
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getUser', () => {
    it('returns 404 for a missing user', async () => {
      const { service, prisma } = makeService();
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.getUser('missing')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.iPDeviceRestriction.findMany).not.toHaveBeenCalled();
    });

    it('shapes profiles, community memberships, and active restrictions', async () => {
      const { service, prisma } = makeService();
      prisma.user.findUnique.mockResolvedValue({
        ...userRow(),
        bannedReason: null,
        is18Plus: false,
        communityMemberships: [
          {
            id: 'cm-1',
            role: 'OWNER',
            joinedAt: now,
            mutedUntil: null,
            community: {
              id: 'community-1',
              name: 'Community One',
              handle: 'community-one',
              isPrivate: false,
              deletedAt: null,
            },
          },
        ],
      });
      prisma.iPDeviceRestriction.findMany.mockResolvedValue([
        {
          id: 'restriction-1',
          ipAddress: '127.0.0.1',
          deviceId: 'device-1',
          reason: 'Abusive behaviour',
          isActive: true,
          createdAt: now,
          expiresAt: null,
          revokedBy: null,
          revokedAt: null,
        },
      ]);

      const detail = await service.getUser(TARGET);

      expect(detail).toMatchObject({
        id: TARGET,
        email: 'target@example.com',
        role: 'USER',
        status: 'ACTIVE',
        profile: { username: 'target', membership: 'FREE' },
        memberships: [
          expect.objectContaining({
            communityId: 'community-1',
            role: 'OWNER',
            communityName: 'Community One',
          }),
        ],
        restrictions: [
          expect.objectContaining({
            id: 'restriction-1',
            ipAddress: '127.0.0.1',
            isActive: true,
          }),
        ],
      });
      expect(prisma.iPDeviceRestriction.findMany).toHaveBeenCalledWith({
        where: { userId: TARGET, isActive: true },
        orderBy: { createdAt: 'desc' },
      });
    });

    it('handles a missing profile without failing', async () => {
      const { service, prisma } = makeService();
      prisma.user.findUnique.mockResolvedValue({
        ...userRow(),
        profile: null,
        communityMemberships: [],
      });
      prisma.iPDeviceRestriction.findMany.mockResolvedValue([]);

      const detail = await service.getUser(TARGET);

      expect(detail.profile).toBeNull();
      expect(detail.memberships).toEqual([]);
      expect(detail.restrictions).toEqual([]);
    });

    it('computes effective statuses from moderation timestamps', async () => {
      const { service, prisma } = makeService();

      prisma.user.findUnique.mockResolvedValueOnce({
        ...userRow(),
        suspendedUntil: new Date('2026-12-20T00:00:00.000Z'),
      });
      expect((await service.getUser(TARGET)).status).toBe('SUSPENDED');

      prisma.user.findUnique.mockResolvedValueOnce({
        ...userRow(),
        restrictedUntil: new Date('2026-12-20T00:00:00.000Z'),
      });
      expect((await service.getUser(TARGET)).status).toBe('RESTRICTED');

      prisma.user.findUnique.mockResolvedValueOnce({
        ...userRow(),
        isBanned: true,
      });
      expect((await service.getUser(TARGET)).status).toBe('BANNED');

      prisma.user.findUnique.mockResolvedValueOnce({
        ...userRow(),
        isActive: false,
      });
      expect((await service.getUser(TARGET)).status).toBe('INACTIVE');
    });
  });

  describe('changeUserRole', () => {
    it('returns 404 when the target does not exist', async () => {
      const { service, tx } = makeService();
      mockActorsAndTargets(tx, { [ACTOR]: adminActor() }, {});

      await expect(
        service.changeUserRole(ACTOR, TARGET, {
          role: 'GUARDIAN',
          reason: 'promote',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('rejects self and no-op changes with 409', async () => {
      const { service, tx } = makeService();
      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        { [ACTOR]: targetUser({ role: 'ADMIN' }) },
      );

      await expect(
        service.changeUserRole(ACTOR, ACTOR, {
          role: 'GUARDIAN',
          reason: 'demote',
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        { [TARGET]: targetUser({ role: 'USER' }) },
      );
      await expect(
        service.changeUserRole(ACTOR, TARGET, { role: 'USER', reason: 'noop' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('blocks GUARDIAN, USER, ELITE, and ELITE_PRO actors with 403', async () => {
      const { service, tx } = makeService();
      for (const role of ['GUARDIAN', 'USER', 'ELITE', 'ELITE_PRO']) {
        mockActorsAndTargets(
          tx,
          { [ACTOR]: { id: ACTOR, role } },
          { [TARGET]: targetUser() },
        );
        await expect(
          service.changeUserRole(ACTOR, TARGET, {
            role: 'GUARDIAN',
            reason: 'promote',
          }),
        ).rejects.toBeInstanceOf(ForbiddenException);
      }
    });

    it('blocks ADMIN from assigning ADMIN/ARCHITECT or modifying those accounts', async () => {
      const { service, tx } = makeService();

      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        { [TARGET]: targetUser() },
      );
      await expect(
        service.changeUserRole(ACTOR, TARGET, {
          role: 'ADMIN',
          reason: 'promote',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);

      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        { [TARGET]: targetUser({ role: 'ARCHITECT' }) },
      );
      await expect(
        service.changeUserRole(ACTOR, TARGET, {
          role: 'GUARDIAN',
          reason: 'demote',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects removing the last ARCHITECT with 409', async () => {
      const { service, tx } = makeService();
      mockActorsAndTargets(
        tx,
        { [ACTOR]: { id: ACTOR, role: 'ARCHITECT' } },
        {
          [TARGET]: targetUser({ role: 'ARCHITECT' }),
        },
      );
      tx.user.count.mockResolvedValue(1);

      await expect(
        service.changeUserRole(ACTOR, TARGET, {
          role: 'USER',
          reason: 'demote',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('uses the database role, not the stale token role', async () => {
      const { service, tx } = makeService();
      mockActorsAndTargets(
        tx,
        { [ACTOR]: { id: ACTOR, role: 'GUARDIAN' } },
        { [TARGET]: targetUser() },
      );

      await expect(
        service.changeUserRole(ACTOR, TARGET, {
          role: 'GUARDIAN',
          reason: 'promote',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('promotes USER to GUARDIAN, bumps tokenVersion, and writes all three audit rows', async () => {
      const { service, tx } = makeService();
      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        { [TARGET]: targetUser() },
      );

      const result = await service.changeUserRole(
        ACTOR,
        TARGET,
        { role: 'GUARDIAN', reason: 'trusted moderator' },
        {
          ipAddress: '203.0.113.9',
          userAgent: 'vitest',
          deviceId: 'device-1',
        },
      );

      expect(result).toMatchObject({
        changeId: 'change-1',
        userId: TARGET,
        previousRole: 'USER',
        role: 'GUARDIAN',
        membership: { membership: 'FREE', membershipExpiresAt: null },
      });
      expect(tx.user.update).toHaveBeenCalledWith({
        where: { id: TARGET },
        data: { role: 'GUARDIAN', tokenVersion: { increment: 1 } },
      });
      expect(tx.profile.update).toHaveBeenCalledWith({
        where: { userId: TARGET },
        data: { membership: 'FREE', membershipExpiresAt: null },
      });
      expect(tx.globalRoleChange.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            actorId: ACTOR,
            actorRole: 'ADMIN',
            targetUserId: TARGET,
            fromRole: 'USER',
            toRole: 'GUARDIAN',
            reason: 'trusted moderator',
            ipAddress: '203.0.113.9',
            userAgent: 'vitest',
          }),
        }),
      );
      expect(tx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            actorId: ACTOR,
            action: 'ROLE_CHANGED',
            targetType: 'USER',
            targetId: TARGET,
            ipAddress: '203.0.113.9',
          }),
        }),
      );
      expect(tx.securityEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: 'ROLE_CHANGED',
            actorId: ACTOR,
            targetId: TARGET,
            deviceId: 'device-1',
          }),
        }),
      );
    });

    it('assigns a tier with a future expiry and syncs the profile membership', async () => {
      const { service, tx } = makeService();
      const expiresAt = new Date('2027-01-01T00:00:00.000Z');
      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        { [TARGET]: targetUser() },
      );

      const result = await service.changeUserRole(ACTOR, TARGET, {
        role: 'ELITE',
        reason: 'support grant',
        expiresAt: expiresAt.toISOString(),
      });

      expect(result.membership).toEqual({
        membership: 'ELITE',
        membershipExpiresAt: expiresAt,
      });
      expect(tx.user.update).toHaveBeenCalledWith({
        where: { id: TARGET },
        data: { role: 'ELITE', tokenVersion: { increment: 1 } },
      });
      expect(tx.profile.update).toHaveBeenCalledWith({
        where: { userId: TARGET },
        data: { membership: 'ELITE', membershipExpiresAt: expiresAt },
      });
      expect(tx.globalRoleChange.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            metadata: { membershipExpiresAt: expiresAt.toISOString() },
          }),
        }),
      );
    });

    it('retains the existing expiry for a tier-to-tier change without one', async () => {
      const { service, tx } = makeService();
      const existingExpiry = new Date('2027-06-01T00:00:00.000Z');
      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        {
          [TARGET]: targetUser({
            role: 'ELITE',
            profile: {
              id: PROFILE,
              membership: 'ELITE',
              membershipExpiresAt: existingExpiry,
            },
          }),
        },
      );

      const result = await service.changeUserRole(ACTOR, TARGET, {
        role: 'ELITE_PRO',
        reason: 'upgrade',
      });

      expect(result.membership).toEqual({
        membership: 'ELITE_PRO',
        membershipExpiresAt: existingExpiry,
      });
      expect(tx.profile.update).toHaveBeenCalledWith({
        where: { userId: TARGET },
        data: { membership: 'ELITE_PRO', membershipExpiresAt: existingExpiry },
      });
    });

    it('starts a new tier grant without an expiry at null even if a stale profile expiry exists', async () => {
      const { service, tx } = makeService();
      const staleExpiry = new Date('2027-06-01T00:00:00.000Z');
      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        {
          [TARGET]: targetUser({
            role: 'USER',
            profile: {
              id: PROFILE,
              membership: 'FREE',
              membershipExpiresAt: staleExpiry,
            },
          }),
        },
      );

      const result = await service.changeUserRole(ACTOR, TARGET, {
        role: 'ELITE',
        reason: 'grant',
      });

      expect(result.membership).toEqual({
        membership: 'ELITE',
        membershipExpiresAt: null,
      });
      expect(tx.profile.update).toHaveBeenCalledWith({
        where: { userId: TARGET },
        data: { membership: 'ELITE', membershipExpiresAt: null },
      });
    });

    it('rejects expiresAt on non-tier changes with 400', async () => {
      const { service, tx } = makeService();
      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        { [TARGET]: targetUser() },
      );

      await expect(
        service.changeUserRole(ACTOR, TARGET, {
          role: 'GUARDIAN',
          reason: 'promote',
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('rejects a past tier expiry with 400', async () => {
      const { service, tx } = makeService();
      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        { [TARGET]: targetUser() },
      );

      await expect(
        service.changeUserRole(ACTOR, TARGET, {
          role: 'ELITE',
          reason: 'grant',
          expiresAt: new Date(Date.now() - 86400000).toISOString(),
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('rejects tier grants for users without a profile with 409', async () => {
      const { service, tx } = makeService();
      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        {
          [TARGET]: targetUser({ profile: null }),
        },
      );

      await expect(
        service.changeUserRole(ACTOR, TARGET, {
          role: 'ELITE',
          reason: 'grant',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('clears paid membership when demoting to a non-tier role', async () => {
      const { service, tx } = makeService();
      const expiry = new Date('2027-01-01T00:00:00.000Z');
      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        {
          [TARGET]: targetUser({
            role: 'ELITE_PRO',
            profile: {
              id: PROFILE,
              membership: 'ELITE_PRO',
              membershipExpiresAt: expiry,
            },
          }),
        },
      );

      const result = await service.changeUserRole(ACTOR, TARGET, {
        role: 'USER',
        reason: 'revoke',
      });

      expect(result.membership).toEqual({
        membership: 'FREE',
        membershipExpiresAt: null,
      });
      expect(tx.profile.update).toHaveBeenCalledWith({
        where: { userId: TARGET },
        data: { membership: 'FREE', membershipExpiresAt: null },
      });
    });

    it('propagates audit write failures after the history writes are attempted', async () => {
      const { service, tx } = makeService();
      mockActorsAndTargets(
        tx,
        { [ACTOR]: adminActor() },
        { [TARGET]: targetUser() },
      );
      tx.securityEvent.create.mockRejectedValue(
        new Error('audit write failed'),
      );

      await expect(
        service.changeUserRole(ACTOR, TARGET, {
          role: 'GUARDIAN',
          reason: 'promote',
        }),
      ).rejects.toThrow('audit write failed');
      expect(tx.globalRoleChange.create).toHaveBeenCalledTimes(1);
      expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
      expect(tx.securityEvent.create).toHaveBeenCalledTimes(1);
    });
  });
});
