import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { RolesGuard } from '../roles.guard.js';

function makeContext(user: any) {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as any;
}

function makeGuard(roles: string[] | undefined, userRow: any) {
  const prisma: any = { user: { findUnique: vi.fn(async () => userRow) } };
  const reflector: any = { getAllAndOverride: vi.fn(() => roles) };
  return { guard: new RolesGuard(prisma, reflector), prisma };
}

const MOD_ROLES = ['GUARDIAN', 'ADMIN', 'ARCHITECT'];

describe('RolesGuard (Phase 6)', () => {
  it('allows routes without role metadata without hitting the DB', async () => {
    const { guard, prisma } = makeGuard(undefined, null);
    await expect(guard.canActivate(makeContext({ sub: 'u1' }))).resolves.toBe(true);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('allows a matching moderator role from the database', async () => {
    const { guard } = makeGuard(MOD_ROLES, { role: 'ADMIN' });
    await expect(guard.canActivate(makeContext({ sub: 'mod-1' }))).resolves.toBe(true);
  });

  it('rejects ordinary and paid-membership roles', async () => {
    for (const role of ['USER', 'ELITE', 'ELITE_PRO']) {
      const { guard } = makeGuard(MOD_ROLES, { role });
      await expect(guard.canActivate(makeContext({ sub: 'u1' }))).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('rejects missing users and missing token subjects', async () => {
    const missing = makeGuard(MOD_ROLES, null);
    await expect(missing.guard.canActivate(makeContext({ sub: 'ghost' }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const noSub = makeGuard(MOD_ROLES, { role: 'ADMIN' });
    await expect(noSub.guard.canActivate(makeContext(null))).rejects.toBeInstanceOf(ForbiddenException);
    expect(noSub.prisma.user.findUnique).not.toHaveBeenCalled();
  });
});
