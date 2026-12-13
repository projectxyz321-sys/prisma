import { UnauthorizedException } from '@nestjs/common';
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
});
