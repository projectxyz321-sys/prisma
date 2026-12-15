import { describe, expect, it, vi } from 'vitest';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UsersService } from '../users.service.js';

const now = new Date('2026-12-15T10:00:00.000Z');

function makeService(blocksService?: any) {
  const prisma: any = {
    user: {
      findUnique: vi.fn(async () => ({
        id: 'u2',
        lastSeenAt: now,
        profile: {
          username: 'bob',
          displayName: 'Bob',
          avatarMediaId: null,
          onlineStatusVisibility: 'EVERYONE',
          lastSeenVisibility: 'EVERYONE',
          avatarMedia: null,
        },
      })),
    },
    profile: { findUnique: vi.fn(async () => ({ friendRequestPermission: 'EVERYONE' })) },
    connection: {
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(),
      create: vi.fn(async () => ({ id: 'conn-1' })),
      update: vi.fn(async () => ({})),
    },
  };
  const service = new UsersService(prisma, undefined, blocksService);
  return { service, prisma };
}

describe('UsersService friend requests (Phase 5 prerequisite)', () => {
  it('creates a PENDING request', async () => {
    const { service, prisma } = makeService();
    prisma.user.findUnique
      .mockResolvedValueOnce({ id: 'u2' })
      .mockResolvedValueOnce({
        id: 'u2',
        lastSeenAt: now,
        profile: {
          username: 'bob',
          displayName: 'Bob',
          avatarMediaId: null,
          onlineStatusVisibility: 'EVERYONE',
          lastSeenVisibility: 'EVERYONE',
          avatarMedia: null,
        },
      });
    const result = await service.sendFriendRequest('u1', { userId: 'u2' });
    expect(result.status).toBe('PENDING');
    expect(prisma.connection.create).toHaveBeenCalled();
  });

  it('rejects friend requests when a Phase 6 block exists', async () => {
    const blocksService: any = { isBlockedBetween: vi.fn(async () => true) };
    const { service, prisma } = makeService(blocksService);
    await expect(service.sendFriendRequest('u1', { userId: 'u2' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.connection.create).not.toHaveBeenCalled();
  });

  it('auto-accepts when the other user already requested you', async () => {
    const { service, prisma } = makeService();
    prisma.connection.findMany.mockResolvedValue([
      { id: 'conn-9', requesterId: 'u2', addresseeId: 'u1', status: 'PENDING' },
    ]);
    const result = await service.sendFriendRequest('u1', { userId: 'u2' });
    expect(result.status).toBe('ACCEPTED');
    expect(prisma.connection.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'ACCEPTED' } }),
    );
  });

  it('conflicts when already friends', async () => {
    const { service, prisma } = makeService();
    prisma.connection.findMany.mockResolvedValue([
      { id: 'conn-1', requesterId: 'u1', addresseeId: 'u2', status: 'ACCEPTED' },
    ]);
    await expect(service.sendFriendRequest('u1', { userId: 'u2' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('forbids requests to users who disabled them', async () => {
    const { service, prisma } = makeService();
    prisma.profile.findUnique.mockResolvedValue({ friendRequestPermission: 'NOBODY' });
    await expect(service.sendFriendRequest('u1', { userId: 'u2' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('only the addressee can accept a request', async () => {
    const { service, prisma } = makeService();
    prisma.connection.findUnique.mockResolvedValue({
      id: 'conn-1',
      requesterId: 'u1',
      addresseeId: 'u2',
      status: 'PENDING',
    });
    await expect(service.acceptFriendRequest('u1', 'conn-1')).rejects.toBeInstanceOf(NotFoundException);
    const result = await service.acceptFriendRequest('u2', 'conn-1');
    expect(result.status).toBe('ACCEPTED');
  });
});
