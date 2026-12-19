import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  createTestApp,
  resetDb,
  seedUsers,
  signToken,
  scratchPrisma,
} from './helpers.js';
import { AdminService } from '../../src/admin/admin.service.js';

const bearer = (token: string) => `Bearer ${token}`;

describe('Admin role management (integration, real DB)', () => {
  let app: INestApplication;
  let users: any;
  let adminService: AdminService;

  beforeAll(async () => {
    app = await createTestApp();
    adminService = new AdminService(scratchPrisma as any);
  });

  afterAll(async () => {
    await app.close();
    await scratchPrisma.$disconnect();
  });

  beforeEach(async () => {
    await resetDb();
    users = await seedUsers();
  });

  const actorToken = (user: any) =>
    signToken({ sub: user.id, role: user.role, tv: user.tokenVersion });

  describe('PATCH /admin/users/:id/role', () => {
    it('allows ADMIN to promote a USER to GUARDIAN, bumps tokenVersion, and audits atomically', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/users/${users.target.id}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({ role: 'GUARDIAN', reason: 'promoting to guardian' });

      expect(res.status).toBe(200);
      expect(res.body.role).toBe('GUARDIAN');
      expect(res.body.previousRole).toBe('USER');

      const dbUser = await scratchPrisma.user.findUnique({
        where: { id: users.target.id },
      });
      expect(dbUser).toBeDefined();
      expect(dbUser!.tokenVersion).toBe(1);

      const change = await scratchPrisma.globalRoleChange.findFirst({
        where: { targetUserId: users.target.id },
      });
      expect(change).toBeDefined();
      expect(change!.fromRole).toBe('USER');
      expect(change!.toRole).toBe('GUARDIAN');

      const audit = await scratchPrisma.auditLog.findFirst({
        where: { action: 'ROLE_CHANGED', targetId: users.target.id },
      });
      expect(audit).toBeDefined();

      const event = await scratchPrisma.securityEvent.findFirst({
        where: { eventType: 'ROLE_CHANGED', targetId: users.target.id },
      });
      expect(event).toBeDefined();
    });

    it('allows ARCHITECT to assign ADMIN and to modify an ADMIN account', async () => {
      // Demote admin first so assigning ADMIN is not a no-op
      await request(app.getHttpServer())
        .patch(`/admin/users/${users.admin.id}/role`)
        .set('Authorization', bearer(actorToken(users.architect)))
        .send({ role: 'USER', reason: 'demoting before re-assigning' });

      const promote = await request(app.getHttpServer())
        .patch(`/admin/users/${users.admin.id}/role`)
        .set('Authorization', bearer(actorToken(users.architect)))
        .send({ role: 'ADMIN', reason: 'assigning admin' });
      expect(promote.status).toBe(200);
      expect(promote.body.role).toBe('ADMIN');

      const demote = await request(app.getHttpServer())
        .patch(`/admin/users/${users.admin.id}/role`)
        .set('Authorization', bearer(actorToken(users.architect)))
        .send({ role: 'USER', reason: 'removing admin' });
      expect(demote.status).toBe(200);
      expect(demote.body.role).toBe('USER');
    });

    it('rejects ADMIN assigning ADMIN or ARCHITECT', async () => {
      for (const role of ['ADMIN', 'ARCHITECT'] as const) {
        const res = await request(app.getHttpServer())
          .patch(`/admin/users/${users.user.id}/role`)
          .set('Authorization', bearer(actorToken(users.admin)))
          .send({ role, reason: 'should fail' });
        expect(res.status).toBe(403);
      }
    });

    it('rejects ADMIN modifying ADMIN or ARCHITECT accounts', async () => {
      const adminActor = await scratchPrisma.user.create({
        data: {
          id: 'seed-actor-admin-extra',
          email: 'actor-extra@example.com',
          role: 'ADMIN',
          isActive: true,
          isBanned: false,
          tokenVersion: 0,
          passwordHash: null,
          isEmailVerified: true,
          is18Plus: true,
          birthYear: 1990,
        },
      });
      await scratchPrisma.profile.create({
        data: {
          userId: adminActor.id,
          username: 'actor_extra_admin',
          displayName: 'Actor Extra Admin',
        },
      });

      for (const target of [users.admin, users.architect]) {
        const res = await request(app.getHttpServer())
          .patch(`/admin/users/${target.id}/role`)
          .set(
            'Authorization',
            bearer(signToken({ sub: adminActor.id, role: 'ADMIN', tv: 0 })),
          )
          .send({ role: 'USER', reason: 'should fail' });
        expect(res.status).toBe(403);
      }
    });

    it('rejects non-ADMIN/ARCHITECT actors', async () => {
      for (const actor of [
        users.guardian,
        users.elite,
        users.elitePro,
        users.user,
      ]) {
        const res = await request(app.getHttpServer())
          .patch(`/admin/users/${users.target.id}/role`)
          .set('Authorization', bearer(actorToken(actor)))
          .send({ role: 'GUARDIAN', reason: 'should fail' });
        expect(res.status).toBe(403);
      }
    });

    it('rejects self role change', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/users/${users.admin.id}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({ role: 'GUARDIAN', reason: 'should fail' });
      expect(res.status).toBe(409);
    });

    it('rejects no-op role change', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/users/${users.target.id}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({ role: 'USER', reason: 'no-op' });
      expect(res.status).toBe(409);
    });

    it('rejects a missing target user', async () => {
      const missingId = '00000000-0000-0000-0000-000000000000';
      const res = await request(app.getHttpServer())
        .patch(`/admin/users/${missingId}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({ role: 'GUARDIAN', reason: 'missing' });
      expect(res.status).toBe(404);
    });

    it('rejects blank reason', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/users/${users.target.id}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({ role: 'GUARDIAN', reason: '   ' });
      expect(res.status).toBe(400);
    });

    it('rejects expiresAt for a non-tier role', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/users/${users.target.id}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({
          role: 'GUARDIAN',
          reason: 'should fail',
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
        });
      expect(res.status).toBe(400);
    });

    it('rejects a past expiresAt for a tier grant', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/users/${users.target.id}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({
          role: 'ELITE',
          reason: 'should fail',
          expiresAt: new Date(Date.now() - 86400000).toISOString(),
        });
      expect(res.status).toBe(400);
    });

    it('rejects assigning a tier to a user without a profile', async () => {
      const noProfile = await scratchPrisma.user.create({
        data: {
          id: 'seed-no-profile-user',
          email: 'noprofile@example.com',
          role: 'USER',
          isActive: true,
          isBanned: false,
          tokenVersion: 0,
          passwordHash: null,
          isEmailVerified: true,
          is18Plus: true,
          birthYear: 1990,
        },
      });
      const res = await request(app.getHttpServer())
        .patch(`/admin/users/${noProfile.id}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({ role: 'ELITE', reason: 'should fail' });
      expect(res.status).toBe(409);
    });

    it('grants ELITE with a future expiry and updates profile membership', async () => {
      const expiry = new Date(Date.now() + 86400000).toISOString();
      const res = await request(app.getHttpServer())
        .patch(`/admin/users/${users.target.id}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({ role: 'ELITE', reason: 'trial elite', expiresAt: expiry });

      expect(res.status).toBe(200);
      expect(res.body.role).toBe('ELITE');

      const profile = await scratchPrisma.profile.findUnique({
        where: { userId: users.target.id },
      });
      expect(profile!.membership).toBe('ELITE');
      expect(profile!.membershipExpiresAt).not.toBeNull();
    });

    it("invalidates the target's old access token after a role change", async () => {
      const oldToken = signToken({ sub: users.target.id, role: 'USER', tv: 0 });

      const before = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', bearer(oldToken));
      expect(before.status).toBe(200);

      await request(app.getHttpServer())
        .patch(`/admin/users/${users.target.id}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({ role: 'GUARDIAN', reason: 'revoking old token' });

      const after = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', bearer(oldToken));
      expect(after.status).toBe(401);

      const fresh = signToken({
        sub: users.target.id,
        role: 'GUARDIAN',
        tv: 1,
      });
      const ok = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', bearer(fresh));
      expect(ok.status).toBe(200);
    });
  });

  describe('GET /admin/users', () => {
    it('lists users with roles and statuses', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/users')
        .set('Authorization', bearer(actorToken(users.admin)));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.users)).toBe(true);
      const roles = new Set(res.body.users.map((u: any) => u.role));
      expect(roles.has('ARCHITECT')).toBe(true);
      expect(roles.has('ADMIN')).toBe(true);
    });
  });

  describe('GET /admin/users/:id', () => {
    it('returns user detail including active IP/device restrictions', async () => {
      const res = await request(app.getHttpServer())
        .get(`/admin/users/${users.target.id}`)
        .set('Authorization', bearer(actorToken(users.admin)));
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(users.target.id);
      expect(res.body.role).toBe('USER');
      expect(Array.isArray(res.body.restrictions)).toBe(true);
    });
  });

  describe('concurrency and last-ARCHITECT protection (integration)', () => {
    it('never allows zero architects under concurrent cross-demotions', async () => {
      const architect2 = await scratchPrisma.user.create({
        data: {
          id: 'seed-concurrency-arch2',
          email: 'arch2@example.com',
          role: 'ARCHITECT',
          isActive: true,
          isBanned: false,
          tokenVersion: 0,
          passwordHash: null,
          isEmailVerified: true,
          is18Plus: true,
          birthYear: 1990,
        },
      });
      await scratchPrisma.profile.create({
        data: {
          userId: architect2.id,
          username: 'concurrency_arch2',
          displayName: 'Concurrency Arch2',
        },
      });

      const token1 = signToken({
        sub: users.architect.id,
        role: 'ARCHITECT',
        tv: 0,
      });
      const token2 = signToken({
        sub: architect2.id,
        role: 'ARCHITECT',
        tv: 0,
      });

      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/admin/users/${architect2.id}/role`)
          .set('Authorization', bearer(token1))
          .send({ role: 'USER', reason: 'concurrent demotion 1' }),
        request(app.getHttpServer())
          .patch(`/admin/users/${users.architect.id}/role`)
          .set('Authorization', bearer(token2))
          .send({ role: 'USER', reason: 'concurrent demotion 2' }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toContain(200);
      expect(statuses.some((s) => s === 403 || s === 409)).toBe(true);
      expect(statuses.every((s) => s < 500)).toBe(true);

      const remaining = await scratchPrisma.user.count({
        where: { role: 'ARCHITECT' },
      });
      expect(remaining).toBeGreaterThanOrEqual(1);
    });

    it('blocks removing the sole ARCHITECT', async () => {
      // Only users.architect is an architect. An ADMIN cannot modify an ARCHITECT account.
      const res = await request(app.getHttpServer())
        .patch(`/admin/users/${users.architect.id}/role`)
        .set('Authorization', bearer(actorToken(users.admin)))
        .send({ role: 'USER', reason: 'should fail' });
      expect(res.status).toBe(403);

      // The architect cannot remove themselves.
      const self = await request(app.getHttpServer())
        .patch(`/admin/users/${users.architect.id}/role`)
        .set('Authorization', bearer(actorToken(users.architect)))
        .send({ role: 'USER', reason: 'should fail' });
      expect(self.status).toBe(409);

      const count = await scratchPrisma.user.count({
        where: { role: 'ARCHITECT' },
      });
      expect(count).toBe(1);
    });
  });

  describe('transaction rollback when audit/security writes fail (integration)', () => {
    it('rolls back a role change when the SecurityEvent write fails', async () => {
      const targetId = users.target.id;
      await scratchPrisma.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION fail_role_change_event() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.eventType = 'ROLE_CHANGED' AND NEW.targetId = '${targetId}' THEN
            RAISE EXCEPTION 'injected security-event failure';
          END IF;
          RETURN NEW;
        END;
        $$;
        DROP TRIGGER IF EXISTS trg_fail_role_change ON "SecurityEvent";
        CREATE TRIGGER trg_fail_role_change
        AFTER INSERT ON "SecurityEvent" FOR EACH ROW
        EXECUTE FUNCTION fail_role_change_event();
      `);

      let threw = false;
      try {
        await adminService.changeUserRole(
          users.architect.id,
          targetId,
          {
            role: 'ADMIN',
            reason: 'rollback test',
          } as any,
          { ipAddress: '127.0.0.1' },
        );
      } catch {
        threw = true;
      }
      expect(threw).toBe(true);

      const user = await scratchPrisma.user.findUnique({
        where: { id: targetId },
      });
      expect(user!.role).toBe('USER');
      expect(user!.tokenVersion).toBe(0);

      expect(
        await scratchPrisma.globalRoleChange.count({
          where: { targetUserId: targetId },
        }),
      ).toBe(0);
      expect(
        await scratchPrisma.auditLog.count({
          where: { action: 'ROLE_CHANGED', targetId },
        }),
      ).toBe(0);
      expect(
        await scratchPrisma.securityEvent.count({
          where: { eventType: 'ROLE_CHANGED', targetId },
        }),
      ).toBe(0);

      await scratchPrisma.$executeRawUnsafe(`
        DROP TRIGGER IF EXISTS trg_fail_role_change ON "SecurityEvent";
        DROP FUNCTION IF EXISTS fail_role_change_event();
      `);
    });
  });
});
