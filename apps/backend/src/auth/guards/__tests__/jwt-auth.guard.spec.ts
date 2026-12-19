import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from '../jwt-auth.guard.js';
import { vi } from 'vitest';

function makeGuard(payload: any, user: any) {
  const jwtService = { verify: vi.fn().mockReturnValue(payload) };
  const configService = { get: vi.fn().mockReturnValue('test-secret') };
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue(user),
      update: vi.fn().mockResolvedValue({}),
    },
    iPDeviceRestriction: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
  };
  return new JwtAuthGuard(
    jwtService as any,
    configService as any,
    prisma as any,
  );
}

function makeContext(req: any) {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as any;
}

describe('JwtAuthGuard - tokenVersion revocation', () => {
  const req = () => ({
    headers: { authorization: 'Bearer test-token' },
    user: undefined,
  });

  it('allows a token whose tv matches the user tokenVersion', async () => {
    const r = req();
    const guard = makeGuard(
      { sub: 'u1', role: 'USER', tv: 0 },
      { id: 'u1', isActive: true, isBanned: false, tokenVersion: 0 },
    );

    await expect(guard.canActivate(makeContext(r))).resolves.toBe(true);
    expect(r.user).toEqual({ sub: 'u1', role: 'USER', tv: 0 });
  });

  it('rejects a revoked token (stale tv after logout-all bump)', async () => {
    const guard = makeGuard(
      { sub: 'u1', role: 'USER', tv: 0 },
      { id: 'u1', isActive: true, isBanned: false, tokenVersion: 1 },
    );

    await expect(guard.canActivate(makeContext(req()))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a legacy token without tv claim when tokenVersion > 0', async () => {
    const guard = makeGuard(
      { sub: 'u1', role: 'USER' },
      { id: 'u1', isActive: true, isBanned: false, tokenVersion: 2 },
    );

    await expect(guard.canActivate(makeContext(req()))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('allows a legacy token without tv claim when tokenVersion is 0', async () => {
    const guard = makeGuard(
      { sub: 'u1', role: 'USER' },
      { id: 'u1', isActive: true, isBanned: false, tokenVersion: 0 },
    );

    await expect(guard.canActivate(makeContext(req()))).resolves.toBe(true);
  });

  it('rejects tokens for banned users regardless of tv', async () => {
    const guard = makeGuard(
      { sub: 'u1', role: 'USER', tv: 0 },
      { id: 'u1', isActive: true, isBanned: true, tokenVersion: 0 },
    );

    await expect(guard.canActivate(makeContext(req()))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects suspended users with a suspended-specific 401', async () => {
    const guard = makeGuard(
      { sub: 'u1', role: 'USER', tv: 0 },
      {
        id: 'u1',
        isActive: true,
        isBanned: false,
        tokenVersion: 0,
        suspendedUntil: new Date(Date.now() + 60_000),
        restrictedUntil: null,
      },
    );

    await expect(guard.canActivate(makeContext(req()))).rejects.toThrow(
      'Account temporarily suspended.',
    );
  });

  it('rejects mutating requests from restricted users with 403 (not generic 401)', async () => {
    const guard = makeGuard(
      { sub: 'u1', role: 'USER', tv: 0 },
      {
        id: 'u1',
        isActive: true,
        isBanned: false,
        tokenVersion: 0,
        suspendedUntil: null,
        restrictedUntil: new Date(Date.now() + 60_000),
      },
    );
    const r = {
      headers: { authorization: 'Bearer test-token' },
      method: 'POST',
      originalUrl: '/posts',
    };

    await expect(guard.canActivate(makeContext(r))).rejects.toThrow(
      ForbiddenException,
    );
    await expect(guard.canActivate(makeContext(r))).rejects.toThrow(
      'Account temporarily restricted from posting.',
    );
  });

  it('allows safe methods for restricted users', async () => {
    const guard = makeGuard(
      { sub: 'u1', role: 'USER', tv: 0 },
      {
        id: 'u1',
        isActive: true,
        isBanned: false,
        tokenVersion: 0,
        suspendedUntil: null,
        restrictedUntil: new Date(Date.now() + 60_000),
      },
    );
    const r = {
      headers: { authorization: 'Bearer test-token' },
      method: 'GET',
      originalUrl: '/posts/feed',
    };

    await expect(guard.canActivate(makeContext(r))).resolves.toBe(true);
  });
});

describe('JwtAuthGuard - IP/device restrictions (Phase 11)', () => {
  const baseUser = {
    id: 'u1',
    isActive: true,
    isBanned: false,
    tokenVersion: 0,
    suspendedUntil: null,
    restrictedUntil: null,
  };

  function makeGuardWithRestriction(restriction: any) {
    const jwtService = {
      verify: vi.fn().mockReturnValue({ sub: 'u1', role: 'USER', tv: 0 }),
    };
    const configService = { get: vi.fn().mockReturnValue('test-secret') };
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(baseUser),
        update: vi.fn().mockResolvedValue({}),
      },
      iPDeviceRestriction: {
        findFirst: vi.fn().mockResolvedValue(restriction),
      },
    };
    const guard = new JwtAuthGuard(
      jwtService as any,
      configService as any,
      prisma as any,
    );
    return { guard, prisma };
  }

  const ctx = (req: any) =>
    ({ switchToHttp: () => ({ getRequest: () => req }) }) as any;

  it('blocks with 403 when an active restriction matches the user', async () => {
    const req: any = {
      headers: { authorization: 'Bearer t' },
      ip: '127.0.0.1',
      method: 'GET',
      originalUrl: '/posts/feed',
    };
    const { guard, prisma } = makeGuardWithRestriction({ id: 'r1' });

    await expect(guard.canActivate(ctx(req))).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.iPDeviceRestriction.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isActive: true,
          OR: expect.arrayContaining([
            { userId: 'u1' },
            { ipAddress: '127.0.0.1' },
          ]),
          AND: expect.any(Array),
        }),
      }),
    );
  });

  it('includes deviceId in the restriction lookup when provided', async () => {
    const req: any = {
      headers: { authorization: 'Bearer t', 'x-device-id': 'dev-1' },
      ip: '127.0.0.1',
      method: 'GET',
      originalUrl: '/posts/feed',
    };
    const { guard, prisma } = makeGuardWithRestriction(null);

    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
    expect(prisma.iPDeviceRestriction.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { userId: 'u1' },
            { ipAddress: '127.0.0.1' },
            { deviceId: 'dev-1' },
          ]),
        }),
      }),
    );
  });

  it('does not block when no active restriction matches', async () => {
    const req: any = {
      headers: { authorization: 'Bearer t' },
      ip: '127.0.0.1',
      method: 'GET',
      originalUrl: '/posts/feed',
    };
    const { guard } = makeGuardWithRestriction(null);

    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
  });
});
