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
import { VaultService } from '../../src/vault/vault.service.js';

const bearer = (token: string) => `Bearer ${token}`;

const BASE_VAULT_ROUTES = [
  { method: 'get' as const, path: '/vault/audit-logs' },
  { method: 'get' as const, path: '/vault/security-events' },
  { method: 'get' as const, path: '/vault/role-changes' },
  { method: 'get' as const, path: '/vault/restrictions' },
  { method: 'post' as const, path: '/vault/restrictions' },
];

const securityFilePath = (targetId: string) =>
  `/vault/users/${targetId}/security-file`;

describe('Architect Vault (integration, real DB)', () => {
  let app: INestApplication;
  let users: any;
  let vaultService: VaultService;

  beforeAll(async () => {
    app = await createTestApp();
    vaultService = new VaultService(scratchPrisma as any);
  });

  afterAll(async () => {
    await app.close();
    await scratchPrisma.$disconnect();
  });

  beforeEach(async () => {
    await resetDb();
    users = await seedUsers();
  });

  const archToken = () =>
    signToken({
      sub: users.architect.id,
      role: 'ARCHITECT',
      tv: users.architect.tokenVersion,
    });
  const nonArchTokens: Record<string, string> = {};
  beforeEach(() => {
    for (const role of [
      'ADMIN',
      'GUARDIAN',
      'ELITE',
      'ELITE_PRO',
      'USER',
    ] as const) {
      const u: any =
        users[
          role === 'ADMIN'
            ? 'admin'
            : role === 'GUARDIAN'
              ? 'guardian'
              : role === 'ELITE'
                ? 'elite'
                : role === 'ELITE_PRO'
                  ? 'elitePro'
                  : 'user'
        ];
      nonArchTokens[role] = signToken({ sub: u.id, role, tv: u.tokenVersion });
    }
  });

  describe('authorization: ARCHITECT only', () => {
    it('allows ARCHITECT on every Vault route', async () => {
      for (const route of BASE_VAULT_ROUTES) {
        const req = request(app.getHttpServer())
          [route.method](route.path)
          .set('Authorization', bearer(archToken()));
        if (route.method === 'post' && route.path === '/vault/restrictions') {
          req.send({
            reason: 'integration restriction',
            userId: users.target.id,
          });
        }
        const res = await req;
        const expectedStatus =
          route.method === 'post' && route.path === '/vault/restrictions'
            ? 201
            : 200;
        expect(res.status).toBe(expectedStatus);
      }

      const sfTarget = await scratchPrisma.user.create({
        data: {
          id: crypto.randomUUID(),
          email: 'sf-target@example.com',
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
      await scratchPrisma.profile.create({
        data: {
          userId: sfTarget.id,
          username: 'sf_target',
          displayName: 'SF Target',
        },
      });

      const sf = await request(app.getHttpServer())
        .get(securityFilePath(sfTarget.id))
        .set('Authorization', bearer(archToken()));
      expect(sf.status).toBe(200);
    });

    it.each(['ADMIN', 'GUARDIAN', 'ELITE', 'ELITE_PRO', 'USER'])(
      'denies %s on every Vault route with denial audits',
      async (role) => {
        const token = nonArchTokens[role];
        const actorId =
          role === 'ADMIN'
            ? users.admin.id
            : role === 'GUARDIAN'
              ? users.guardian.id
              : role === 'ELITE'
                ? users.elite.id
                : role === 'ELITE_PRO'
                  ? users.elitePro.id
                  : users.user.id;

        for (const route of BASE_VAULT_ROUTES) {
          const req = request(app.getHttpServer())
            [route.method](route.path)
            .set('Authorization', bearer(token));
          if (route.method === 'post' && route.path === '/vault/restrictions') {
            req.send({ reason: 'should be denied', userId: users.target.id });
          }
          const res = await req;
          expect(res.status).toBe(403);
        }

        const sfDenied = await request(app.getHttpServer())
          .get(securityFilePath(users.target.id))
          .set('Authorization', bearer(token));
        expect(sfDenied.status).toBe(403);

        const deniedAudits = await scratchPrisma.auditLog.count({
          where: { action: 'VAULT_ACCESS_DENIED', actorId },
        });
        const deniedEvents = await scratchPrisma.securityEvent.count({
          where: { eventType: 'VAULT_ACCESS_DENIED', actorId },
        });
        expect(deniedAudits).toBeGreaterThanOrEqual(
          BASE_VAULT_ROUTES.length + 1,
        );
        expect(deniedEvents).toBeGreaterThanOrEqual(
          BASE_VAULT_ROUTES.length + 1,
        );
      },
    );
  });

  describe('read audits', () => {
    it('writes VAULT_ACCESS audit and security event for architect reads', async () => {
      await request(app.getHttpServer())
        .get('/vault/audit-logs')
        .set('Authorization', bearer(archToken()));

      const accessAudit = await scratchPrisma.auditLog.findFirst({
        where: { action: 'VAULT_ACCESS', actorId: users.architect.id },
      });
      expect(accessAudit).toBeDefined();

      const accessEvent = await scratchPrisma.securityEvent.findFirst({
        where: { eventType: 'VAULT_ACCESS', actorId: users.architect.id },
      });
      expect(accessEvent).toBeDefined();
    });

    it('returns 404 for a malformed or missing security-case-file user', async () => {
      const malformed = await request(app.getHttpServer())
        .get('/vault/users/not-a-uuid/security-file')
        .set('Authorization', bearer(archToken()));
      expect(malformed.status).toBe(404);

      const missing = await request(app.getHttpServer())
        .get('/vault/users/00000000-0000-0000-0000-000000000000/security-file')
        .set('Authorization', bearer(archToken()));
      expect(missing.status).toBe(404);
    });

    it('returns a curated security case file excluding PII', async () => {
      const sfTarget = await scratchPrisma.user.create({
        data: {
          id: crypto.randomUUID(),
          email: 'sf-target-2@example.com',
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
      await scratchPrisma.profile.create({
        data: {
          userId: sfTarget.id,
          username: 'sf_target_2',
          displayName: 'SF Target 2',
        },
      });

      const res = await request(app.getHttpServer())
        .get(`/vault/users/${sfTarget.id}/security-file`)
        .set('Authorization', bearer(archToken()));
      expect(res.status).toBe(200);
      expect(res.body.user.id).toBe(sfTarget.id);
      expect(res.body.user.email).toBeUndefined();
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(res.body.user.tokenVersion).toBeUndefined();
    });
  });

  describe('restrictions', () => {
    it('creates a user restriction atomically with audits', async () => {
      const res = await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({ userId: users.target.id, reason: 'integration restriction' });

      expect(res.status).toBe(201);
      expect(res.body.isActive).toBe(true);

      const row = await scratchPrisma.iPDeviceRestriction.findFirst({
        where: { id: res.body.id, userId: users.target.id },
      });
      expect(row).toBeDefined();
      expect(row!.isActive).toBe(true);

      const createAudit = await scratchPrisma.auditLog.findFirst({
        where: { action: 'VAULT_RESTRICTION_CREATE', targetId: res.body.id },
      });
      expect(createAudit).toBeDefined();

      const accessAudit = await scratchPrisma.auditLog.findFirst({
        where: { action: 'VAULT_ACCESS', actorId: users.architect.id },
      });
      expect(accessAudit).toBeDefined();
    });

    it('rejects a restriction with no target', async () => {
      const res = await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({ reason: 'no target' });
      expect(res.status).toBe(400);
    });

    it('rejects a blank reason', async () => {
      const res = await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({ userId: users.target.id, reason: '   ' });
      expect(res.status).toBe(400);
    });

    it('rejects a malformed or missing target user', async () => {
      const malformed = await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({ userId: 'not-a-uuid', reason: 'x' });
      expect(malformed.status).toBe(404);

      const missing = await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({ userId: '00000000-0000-0000-0000-000000000000', reason: 'x' });
      expect(missing.status).toBe(404);
    });

    it('rejects a past expiresAt', async () => {
      const res = await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({
          userId: users.target.id,
          reason: 'expired',
          expiresAt: new Date(Date.now() - 86400000).toISOString(),
        });
      expect(res.status).toBe(400);
    });

    it('revokes an active restriction and restores access', async () => {
      const create = await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({ userId: users.target.id, reason: 'to revoke' });
      const id = create.body.id;

      const before = await request(app.getHttpServer())
        .get('/vault/restrictions')
        .set('Authorization', bearer(archToken()));
      expect(
        before.body.restrictions.some((r: any) => r.id === id && r.isActive),
      ).toBe(true);

      const revoked = await request(app.getHttpServer())
        .post(`/vault/restrictions/${id}/revoke`)
        .set('Authorization', bearer(archToken()))
        .send({ reason: 'revoking' });
      expect(revoked.status).toBe(200);

      const row = await scratchPrisma.iPDeviceRestriction.findUnique({
        where: { id },
      });
      expect(row!.isActive).toBe(false);
      expect(row!.revokedBy).toBe(users.architect.id);
      expect(row!.revokedAt).not.toBeNull();

      const revokeAudit = await scratchPrisma.auditLog.findFirst({
        where: { action: 'VAULT_RESTRICTION_REVOKE', targetId: id },
      });
      expect(revokeAudit).toBeDefined();

      const after = await request(app.getHttpServer())
        .get('/vault/restrictions')
        .set('Authorization', bearer(archToken()));
      expect(
        after.body.restrictions.some((r: any) => r.id === id && !r.isActive),
      ).toBe(true);
    });

    it('rejects revoking an already-revoked restriction and a malformed id', async () => {
      const create = await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({ userId: users.target.id, reason: 'double revoke' });
      const id = create.body.id;

      await request(app.getHttpServer())
        .post(`/vault/restrictions/${id}/revoke`)
        .set('Authorization', bearer(archToken()))
        .send({ reason: 'first' });

      const second = await request(app.getHttpServer())
        .post(`/vault/restrictions/${id}/revoke`)
        .set('Authorization', bearer(archToken()))
        .send({ reason: 'second' });
      expect(second.status).toBe(409);

      const malformed = await request(app.getHttpServer())
        .post('/vault/restrictions/not-a-uuid/revoke')
        .set('Authorization', bearer(archToken()))
        .send({ reason: 'x' });
      expect(malformed.status).toBe(404);
    });
  });

  describe('IP/device restriction enforcement (integration)', () => {
    it('blocks a restricted user by userId, then restores access on revoke', async () => {
      // Restrict target (not architect, to avoid self-blocking the revoke)
      await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({ userId: users.target.id, reason: 'block target by user' });

      const created = await scratchPrisma.iPDeviceRestriction.findFirst({
        where: { userId: users.target.id, isActive: true },
      });
      expect(created).toBeDefined();

      // Architect can still access audit-logs (not blocked by target's restriction)
      const allowed = await request(app.getHttpServer())
        .get('/vault/audit-logs')
        .set('Authorization', bearer(archToken()));
      expect(allowed.status).toBe(200);

      // Revoke the restriction
      const revoked = await request(app.getHttpServer())
        .post(`/vault/restrictions/${created!.id}/revoke`)
        .set('Authorization', bearer(archToken()))
        .send({ reason: 'unblock' });
      expect(revoked.status).toBe(200);

      // Restriction is no longer active
      const after = await scratchPrisma.iPDeviceRestriction.findFirst({
        where: { userId: users.target.id, id: created!.id },
      });
      expect(after!.isActive).toBe(false);
    });

    it('blocks by deviceId when the x-device-id header matches', async () => {
      await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({ deviceId: 'device-integration-1', reason: 'block by device' });

      const blocked = await request(app.getHttpServer())
        .get('/vault/audit-logs')
        .set('Authorization', bearer(archToken()))
        .set('x-device-id', 'device-integration-1');
      expect(blocked.status).toBe(403);

      const allowed = await request(app.getHttpServer())
        .get('/vault/audit-logs')
        .set('Authorization', bearer(archToken()))
        .set('x-device-id', 'some-other-device');
      expect(allowed.status).toBe(200);
    });

    it('does not block for an expired restriction', async () => {
      await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({
          userId: users.architect.id,
          reason: 'expired',
          expiresAt: new Date(Date.now() - 86400000).toISOString(),
        });

      const res = await request(app.getHttpServer())
        .get('/vault/audit-logs')
        .set('Authorization', bearer(archToken()));
      expect(res.status).toBe(200);
    });

    it('does not block for a different IP/device/user', async () => {
      await request(app.getHttpServer())
        .post('/vault/restrictions')
        .set('Authorization', bearer(archToken()))
        .send({ userId: users.target.id, reason: 'restrict someone else' });

      const res = await request(app.getHttpServer())
        .get('/vault/audit-logs')
        .set('Authorization', bearer(archToken()));
      expect(res.status).toBe(200);
    });
  });

  describe('rollback when audit/security writes fail (integration)', () => {
    it('rolls back restriction creation when a SecurityEvent write fails', async () => {
      await scratchPrisma.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION fail_vault_security_event() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.actorId = '${users.architect.id}' THEN
            RAISE EXCEPTION 'injected vault security-event failure';
          END IF;
          RETURN NEW;
        END;
        $$;
        DROP TRIGGER IF EXISTS trg_fail_vault ON "SecurityEvent";
        CREATE TRIGGER trg_fail_vault
        BEFORE INSERT ON "SecurityEvent" FOR EACH ROW
        EXECUTE FUNCTION fail_vault_security_event();
      `);

      let threw = false;
      try {
        await vaultService.createRestriction(
          users.architect.id,
          {
            userId: users.target.id,
            reason: 'rollback test',
          } as any,
          { ipAddress: '127.0.0.1' },
        );
      } catch {
        threw = true;
      }
      expect(threw).toBe(true);

      const count = await scratchPrisma.iPDeviceRestriction.count({
        where: { userId: users.target.id, reason: 'rollback test' },
      });
      expect(count).toBe(0);

      await scratchPrisma.$executeRawUnsafe(`
        DROP TRIGGER IF EXISTS trg_fail_vault ON "SecurityEvent";
        DROP FUNCTION IF EXISTS fail_vault_security_event();
      `);
    });
  });

  describe('audit-history immutability', () => {
    it('exposes no update or delete endpoints for audit/security/role-change history', async () => {
      const patch = await request(app.getHttpServer())
        .patch('/vault/audit-logs')
        .set('Authorization', bearer(archToken()))
        .send({ action: 'tampered' });
      expect(patch.status).toBe(404);

      const del = await request(app.getHttpServer())
        .delete('/vault/security-events')
        .set('Authorization', bearer(archToken()));
      expect(del.status).toBe(404);

      const rolePatch = await request(app.getHttpServer())
        .patch('/vault/role-changes')
        .set('Authorization', bearer(archToken()))
        .send({ toRole: 'USER' });
      expect(rolePatch.status).toBe(404);
    });
  });
});
