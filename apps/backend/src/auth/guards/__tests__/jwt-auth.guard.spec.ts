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
  };
  return new JwtAuthGuard(jwtService as any, configService as any, prisma as any);
}

function makeContext(req: any) {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as any;
}

describe('JwtAuthGuard - tokenVersion revocation', () => {
  const req = () => ({ headers: { authorization: 'Bearer test-token' }, user: undefined });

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

    await expect(guard.canActivate(makeContext(req()))).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a legacy token without tv claim when tokenVersion > 0', async () => {
    const guard = makeGuard(
      { sub: 'u1', role: 'USER' },
      { id: 'u1', isActive: true, isBanned: false, tokenVersion: 2 },
    );

    await expect(guard.canActivate(makeContext(req()))).rejects.toThrow(UnauthorizedException);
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

    await expect(guard.canActivate(makeContext(req()))).rejects.toThrow(UnauthorizedException);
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

    await expect(guard.canActivate(makeContext(req()))).rejects.toThrow('Account temporarily suspended.');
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
    const r = { headers: { authorization: 'Bearer test-token' }, method: 'POST', originalUrl: '/posts' };

    await expect(guard.canActivate(makeContext(r))).rejects.toThrow(ForbiddenException);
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
    const r = { headers: { authorization: 'Bearer test-token' }, method: 'GET', originalUrl: '/posts/feed' };

    await expect(guard.canActivate(makeContext(r))).resolves.toBe(true);
  });
});
