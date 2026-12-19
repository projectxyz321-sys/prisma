import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { ConfigModuleWrapper } from '../../common/config/config.module.js';
import { VaultModule } from '../vault.module.js';
import { VaultService } from '../vault.service.js';

const ARCHITECT = '11111111-1111-4111-8111-111111111111';
const ADMIN = '22222222-2222-4222-8222-222222222222';
const GUARDIAN = '33333333-3333-4333-8333-333333333333';
const ELITE = '44444444-4444-4444-8444-444444444444';
const ELITE_PRO = '55555555-5555-4555-8555-555555555555';
const TARGET = '66666666-6666-4666-8666-666666666666';
const RESTRICTION_ID = '77777777-7777-4777-8777-777777777777';

const ROLES: Record<string, string> = {
  [ARCHITECT]: 'ARCHITECT',
  [ADMIN]: 'ADMIN',
  [GUARDIAN]: 'GUARDIAN',
  [ELITE]: 'ELITE',
  [ELITE_PRO]: 'ELITE_PRO',
};

const ROUTES = [
  { method: 'get' as const, path: '/vault/audit-logs', success: 200 },
  { method: 'get' as const, path: '/vault/security-events', success: 200 },
  { method: 'get' as const, path: '/vault/role-changes', success: 200 },
  { method: 'get' as const, path: '/vault/restrictions', success: 200 },
  {
    method: 'post' as const,
    path: '/vault/restrictions',
    success: 201,
    body: { reason: 'test' },
  },
  {
    method: 'post' as const,
    path: `/vault/restrictions/${RESTRICTION_ID}/revoke`,
    success: 200,
    body: { reason: 'test' },
  },
  {
    method: 'get' as const,
    path: `/vault/users/${TARGET}/security-file`,
    success: 200,
  },
];

let currentActor = ARCHITECT;

describe('VaultController authorization (HTTP)', () => {
  let app: INestApplication;
  let prisma: any;
  let vaultService: any;
  let deniedAudits: any[];
  let deniedEvents: any[];

  beforeEach(async () => {
    currentActor = ARCHITECT;
    deniedAudits = [];
    deniedEvents = [];

    const auditLogCreate = vi.fn(async (args: any) => {
      if (args.data?.action === 'VAULT_ACCESS_DENIED')
        deniedAudits.push(args.data);
      return args.data;
    });
    const securityEventCreate = vi.fn(async (args: any) => {
      if (args.data?.eventType === 'VAULT_ACCESS_DENIED')
        deniedEvents.push(args.data);
      return args.data;
    });

    prisma = {
      user: {
        findUnique: vi.fn(async ({ where }: any) => ({
          id: where.id,
          role: ROLES[where.id] ?? 'ELITE',
          isActive: true,
          isBanned: false,
          tokenVersion: 0,
          lastSeenAt: new Date(),
        })),
      },
      iPDeviceRestriction: {
        findFirst: vi.fn(async () => null),
      },
      auditLog: { create: auditLogCreate },
      securityEvent: { create: securityEventCreate },
      $transaction: vi.fn(async (fn: any) =>
        fn({
          auditLog: { create: auditLogCreate },
          securityEvent: { create: securityEventCreate },
        }),
      ),
    };

    vaultService = {
      listAuditLogs: vi.fn(async () => ({
        items: [],
        nextCursor: null,
        total: 0,
      })),
      listSecurityEvents: vi.fn(async () => ({
        items: [],
        nextCursor: null,
        total: 0,
      })),
      listRoleChanges: vi.fn(async () => ({
        items: [],
        nextCursor: null,
        total: 0,
      })),
      listRestrictions: vi.fn(async () => ({
        items: [],
        nextCursor: null,
        total: 0,
      })),
      createRestriction: vi.fn(async () => ({
        id: RESTRICTION_ID,
        isActive: true,
      })),
      revokeRestriction: vi.fn(async () => ({
        id: RESTRICTION_ID,
        isActive: false,
      })),
      getSecurityCaseFile: vi.fn(async () => ({ user: { id: TARGET } })),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [VaultModule, ConfigModuleWrapper],
    })
      .overrideProvider(VaultService)
      .useValue(vaultService)
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(JwtService)
      .useValue({
        verify: vi.fn(() =>
          currentActor ? { sub: currentActor, tv: 0 } : { tv: 0 },
        ),
      })
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function call(route: (typeof ROUTES)[number]) {
    const req = request(app.getHttpServer())
      [route.method](route.path)
      .set('Authorization', 'Bearer test-token');
    return route.body ? req.send(route.body) : req;
  }

  it('allows an ARCHITECT through every route', async () => {
    for (const route of ROUTES) {
      const res = await call(route);
      expect(res.status).toBe(route.success);
    }

    expect(vaultService.listAuditLogs).toHaveBeenCalledTimes(1);
    expect(vaultService.listSecurityEvents).toHaveBeenCalledTimes(1);
    expect(vaultService.listRoleChanges).toHaveBeenCalledTimes(1);
    expect(vaultService.listRestrictions).toHaveBeenCalledTimes(1);
    expect(vaultService.createRestriction).toHaveBeenCalledTimes(1);
    expect(vaultService.revokeRestriction).toHaveBeenCalledTimes(1);
    expect(vaultService.getSecurityCaseFile).toHaveBeenCalledTimes(1);
    expect(deniedAudits).toHaveLength(0);
    expect(deniedEvents).toHaveLength(0);
  });

  it.each(['ADMIN', 'GUARDIAN', 'ELITE', 'ELITE_PRO'])(
    'denies %s on every Vault route with a denial audit',
    async (role) => {
      const actorId = Object.keys(ROLES).find((id) => ROLES[id] === role)!;
      currentActor = actorId;

      for (const route of ROUTES) {
        const res = await call(route);
        expect(res.status).toBe(403);
        expect(deniedAudits).toHaveLength(1);
        expect(deniedEvents).toHaveLength(1);
        expect(deniedAudits[0]).toMatchObject({
          action: 'VAULT_ACCESS_DENIED',
          targetType: 'VAULT',
          targetId: 'DENIED',
          actorId,
          details: expect.objectContaining({
            reason: 'INSUFFICIENT_ROLE',
            role,
          }),
        });
        expect(deniedEvents[0]).toMatchObject({
          eventType: 'VAULT_ACCESS_DENIED',
          actorId,
          details: expect.objectContaining({
            reason: 'INSUFFICIENT_ROLE',
            role,
          }),
        });
        deniedAudits = [];
        deniedEvents = [];
      }

      expect(vaultService.listAuditLogs).not.toHaveBeenCalled();
      expect(vaultService.createRestriction).not.toHaveBeenCalled();
      expect(vaultService.revokeRestriction).not.toHaveBeenCalled();
      expect(vaultService.getSecurityCaseFile).not.toHaveBeenCalled();
    },
  );

  it('returns 401 without an actor id', async () => {
    currentActor = '';
    const res = await request(app.getHttpServer())
      .get('/vault/audit-logs')
      .set('Authorization', 'Bearer test-token');
    expect(res.status).toBe(401);
    expect(vaultService.listAuditLogs).not.toHaveBeenCalled();
  });

  it('returns 401 for a disabled or banned architect', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({
      id: ARCHITECT,
      role: 'ARCHITECT',
      isActive: false,
      isBanned: false,
      tokenVersion: 0,
      lastSeenAt: new Date(),
    });

    const res = await request(app.getHttpServer())
      .get('/vault/audit-logs')
      .set('Authorization', 'Bearer test-token');
    expect(res.status).toBe(401);
    expect(vaultService.listAuditLogs).not.toHaveBeenCalled();
  });

  it('returns 401 for a banned architect', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({
      id: ARCHITECT,
      role: 'ARCHITECT',
      isActive: true,
      isBanned: true,
      tokenVersion: 0,
      lastSeenAt: new Date(),
    });

    const res = await request(app.getHttpServer())
      .get('/vault/audit-logs')
      .set('Authorization', 'Bearer test-token');
    expect(res.status).toBe(401);
    expect(vaultService.listAuditLogs).not.toHaveBeenCalled();
  });
});
