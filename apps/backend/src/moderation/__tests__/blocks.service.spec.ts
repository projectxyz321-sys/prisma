import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { BlocksService } from '../blocks.service.js';

const now = new Date('2026-12-15T10:00:00.000Z');

function makeService() {
  const prisma: any = {
    user: { findUnique: vi.fn(async () => ({ id: 'u2' })) },
    userBlock: {
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => []),
      create: vi.fn(async (args: any) => ({
        blockerId: args.data.blockerId,
        blockedId: args.data.blockedId,
        createdAt: now,
      })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
  };
  const storage: any = { isConfigured: () => false, createPresignedGetUrl: vi.fn() };
  const service = new BlocksService(prisma, storage);
  return { service, prisma };
}

describe('BlocksService (Phase 6)', () => {
  it('blocks a user', async () => {
    const { service, prisma } = makeService();
    const result = await service.blockUser('u1', 'u2');
    expect(result).toEqual({ blockerId: 'u1', blockedId: 'u2', createdAt: now, alreadyBlocked: false });
    expect(prisma.userBlock.create).toHaveBeenCalledWith({
      data: { blockerId: 'u1', blockedId: 'u2' },
      select: { blockerId: true, blockedId: true, createdAt: true },
    });
  });

  it('is idempotent when already blocked', async () => {
    const { service, prisma } = makeService();
    prisma.userBlock.findUnique.mockResolvedValue({ blockerId: 'u1', blockedId: 'u2', createdAt: now });
    const result = await service.blockUser('u1', 'u2');
    expect(result.alreadyBlocked).toBe(true);
    expect(prisma.userBlock.create).not.toHaveBeenCalled();
  });

  it('rejects blocking yourself', async () => {
    const { service } = makeService();
    await expect(service.blockUser('u1', 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('404s when the target user does not exist', async () => {
    const { service, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.blockUser('u1', 'ghost')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('unblocks and 404s when no block exists', async () => {
    const { service, prisma } = makeService();
    await service.unblockUser('u1', 'u2');
    expect(prisma.userBlock.deleteMany).toHaveBeenCalledWith({ where: { blockerId: 'u1', blockedId: 'u2' } });

    prisma.userBlock.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.unblockUser('u1', 'u2')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('isBlockedBetween checks both directions and skips self-pairs', async () => {
    const { service, prisma } = makeService();
    expect(await service.isBlockedBetween('u1', 'u1')).toBe(false);
    expect(prisma.userBlock.findFirst).not.toHaveBeenCalled();

    prisma.userBlock.findFirst.mockResolvedValue({ id: 'b1' });
    expect(await service.isBlockedBetween('u1', 'u2')).toBe(true);
    expect(prisma.userBlock.findFirst).toHaveBeenCalledWith({
      where: {
        OR: [
          { blockerId: 'u1', blockedId: 'u2' },
          { blockerId: 'u2', blockedId: 'u1' },
        ],
      },
      select: { id: true },
    });
  });

  it('getHiddenUserIds unions both directions without duplicates', async () => {
    const { service, prisma } = makeService();
    prisma.userBlock.findMany
      .mockResolvedValueOnce([{ blockedId: 'u2' }, { blockedId: 'u3' }])
      .mockResolvedValueOnce([{ blockerId: 'u3' }, { blockerId: 'u4' }]);
    const hidden = await service.getHiddenUserIds('u1');
    expect(hidden.sort()).toEqual(['u2', 'u3', 'u4']);
  });
});
