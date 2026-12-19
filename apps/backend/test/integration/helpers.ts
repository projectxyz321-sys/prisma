import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { PrismaClient, UserRole } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { ensureScratchEnv, TEST_JWT_SECRET } from './scratch.js';
import { ConfigModuleWrapper } from '../../src/common/config/config.module.js';
import { AdminModule } from '../../src/admin/admin.module.js';
import { VaultModule } from '../../src/vault/vault.module.js';

ensureScratchEnv();

export const scratchPrisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

export function signToken(payload: {
  sub: string;
  role: string;
  tv: number;
}): string {
  return new JwtService().sign(payload, { secret: TEST_JWT_SECRET });
}

export const TABLES_FOR_RESET =
  '"IPDeviceRestriction","GlobalRoleChange","AuditLog","SecurityEvent","Session","CommunityMember","CommunityGuardian","Community","Profile","User"';

export async function resetDb(
  prisma: PrismaClient = scratchPrisma,
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${TABLES_FOR_RESET} RESTART IDENTITY CASCADE`,
  );
}

export interface SeedUsers {
  architect: any;
  admin: any;
  guardian: any;
  elite: any;
  elitePro: any;
  user: any;
  target: any;
}

export async function seedUsers(
  prisma: PrismaClient = scratchPrisma,
): Promise<SeedUsers> {
  const counter = { n: 0 };
  const make = async (role: UserRole, kind: string) => {
    counter.n += 1;
    const id = `seed-${kind}-${counter.n}`;
    const email = `${id}@example.com`;
    const username = `seed_${kind}_${counter.n}`;
    const user = await prisma.user.upsert({
      where: { id },
      update: {},
      create: {
        id,
        email,
        role,
        isActive: true,
        isBanned: false,
        tokenVersion: 0,
        passwordHash: null,
        isEmailVerified: true,
        is18Plus: true,
        birthYear: 1990,
      },
    });
    await prisma.profile.upsert({
      where: { userId: id },
      update: {},
      create: { userId: id, username, displayName: `${kind} ${counter.n}` },
    });
    return user;
  };

  return {
    architect: await make('ARCHITECT', 'architect'),
    admin: await make('ADMIN', 'admin'),
    guardian: await make('GUARDIAN', 'guardian'),
    elite: await make('ELITE', 'elite'),
    elitePro: await make('ELITE_PRO', 'elitePro'),
    user: await make('USER', 'user'),
    target: await make('USER', 'target'),
  };
}

export async function createTestApp(): Promise<INestApplication> {
  ensureScratchEnv();
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModuleWrapper, AdminModule, VaultModule],
  }).compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}
