import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { DevicesService } from '../devices.service.js';

function makeService() {
  const prisma: any = {
    deviceToken: {
      upsert: vi.fn(async (args: any) => ({
        id: 'd1',
        platform: args.create.platform,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
      findMany: vi.fn(async () => []),
    },
  };
  return { service: new DevicesService(prisma), prisma };
}

describe('DevicesService', () => {
  it('upserts a token and reassigns it to the registering user', async () => {
    const { service, prisma } = makeService();
    await service.registerDevice('u2', { token: 'tok-1', platform: 'android' });
    expect(prisma.deviceToken.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { token: 'tok-1' },
        create: { userId: 'u2', token: 'tok-1', platform: 'android' },
        update: { userId: 'u2', platform: 'android' },
      }),
    );
  });

  it('unregisters only tokens owned by the caller', async () => {
    const { service, prisma } = makeService();
    await service.unregisterDevice('u1', 'tok-1');
    expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({
      where: { token: 'tok-1', userId: 'u1' },
    });
  });

  it('404s when unregistering a token owned by someone else', async () => {
    const { service, prisma } = makeService();
    prisma.deviceToken.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.unregisterDevice('u1', 'tok-other')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lists devices without exposing token values', async () => {
    const { service, prisma } = makeService();
    await service.listDevices('u1');
    const args = prisma.deviceToken.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ userId: 'u1' });
    expect(args.select).not.toHaveProperty('token');
    expect(args.select).toMatchObject({ id: true, platform: true });
  });
});
