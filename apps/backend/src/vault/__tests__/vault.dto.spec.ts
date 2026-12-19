import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  CreateRestrictionDto,
  ListAuditLogsQueryDto,
  ListRestrictionsQueryDto,
  ListRoleChangesQueryDto,
  ListSecurityEventsQueryDto,
  RevokeRestrictionDto,
  SecurityCaseFileQueryDto,
} from '../dto/vault.dto.js';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

function metadata(metatype: any, type: 'body' | 'query') {
  return { type, metatype, data: undefined } as any;
}

describe('Vault DTOs (Phase 11 M3)', () => {
  it('parses audit-list filters and numeric limits', async () => {
    const query = await pipe.transform(
      {
        actorId: '11111111-1111-4111-8111-111111111111',
        action: 'ROLE_CHANGED',
        targetType: 'USER',
        targetId: '22222222-2222-4222-8222-222222222222',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-31T23:59:59.999Z',
        limit: '25',
        cursor: 'abc',
      },
      metadata(ListAuditLogsQueryDto, 'query'),
    );

    expect(query).toMatchObject({
      actorId: '11111111-1111-4111-8111-111111111111',
      action: 'ROLE_CHANGED',
      targetType: 'USER',
      targetId: '22222222-2222-4222-8222-222222222222',
      limit: 25,
      cursor: 'abc',
    });
  });

  it('rejects invalid dates and out-of-range limits', async () => {
    await expect(
      pipe.transform(
        { from: 'not-a-date' },
        metadata(ListAuditLogsQueryDto, 'query'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      pipe.transform({ limit: '0' }, metadata(ListAuditLogsQueryDto, 'query')),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform(
        { limit: '101' },
        metadata(ListAuditLogsQueryDto, 'query'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('parses security-event filters and enforces role values on role changes', async () => {
    const events = await pipe.transform(
      {
        eventType: 'ROLE_CHANGED',
        actorId: 'actor',
        targetId: 'target',
        deviceId: 'device',
        limit: '50',
      },
      metadata(ListSecurityEventsQueryDto, 'query'),
    );
    expect(events).toMatchObject({ eventType: 'ROLE_CHANGED', limit: 50 });

    const changes = await pipe.transform(
      {
        targetUserId: 'target',
        actorId: 'actor',
        fromRole: 'ADMIN',
        toRole: 'ARCHITECT',
      },
      metadata(ListRoleChangesQueryDto, 'query'),
    );
    expect(changes).toMatchObject({ fromRole: 'ADMIN', toRole: 'ARCHITECT' });

    await expect(
      pipe.transform(
        { toRole: 'ROOT' },
        metadata(ListRoleChangesQueryDto, 'query'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('transforms string booleans and validates IP filters', async () => {
    const active = await pipe.transform(
      { isActive: 'true', limit: '10' },
      metadata(ListRestrictionsQueryDto, 'query'),
    );
    expect(active.isActive).toBe(true);

    const inactive = await pipe.transform(
      { isActive: 'false' },
      metadata(ListRestrictionsQueryDto, 'query'),
    );
    expect(inactive.isActive).toBe(false);

    await expect(
      pipe.transform(
        { ipAddress: 'not-an-ip' },
        metadata(ListRestrictionsQueryDto, 'query'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('validates restriction creation targets and expiry without enforcing target presence', async () => {
    const dto = await pipe.transform(
      {
        ipAddress: '203.0.113.10',
        reason: 'Abusive behaviour',
        expiresAt: '2027-01-01T00:00:00.000Z',
      },
      metadata(CreateRestrictionDto, 'body'),
    );
    expect(dto).toMatchObject({
      ipAddress: '203.0.113.10',
      reason: 'Abusive behaviour',
    });

    await expect(
      pipe.transform(
        { ipAddress: 'not-an-ip', reason: 'bad' },
        metadata(CreateRestrictionDto, 'body'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      pipe.transform(
        {
          userId: '22222222-2222-4222-8222-222222222222',
          reason: 'bad',
          expiresAt: 'not-a-date',
        },
        metadata(CreateRestrictionDto, 'body'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      pipe.transform(
        { ipAddress: '203.0.113.10' },
        metadata(CreateRestrictionDto, 'body'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      pipe.transform(
        {
          deviceId: 'device-1',
          reason: 'bad',
          extra: 'not-whitelisted',
        },
        metadata(CreateRestrictionDto, 'body'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Target presence is a service rule; the DTO only shapes fields.
    const noTarget = await pipe.transform(
      { reason: 'no target yet' },
      metadata(CreateRestrictionDto, 'body'),
    );
    expect(noTarget.reason).toBe('no target yet');
  });

  it('validates revocation reasons and case-file limits', async () => {
    await expect(
      pipe.transform(
        { reason: 'abuse' },
        metadata(RevokeRestrictionDto, 'body'),
      ),
    ).resolves.toMatchObject({ reason: 'abuse' });

    await expect(
      pipe.transform({}, metadata(RevokeRestrictionDto, 'body')),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      pipe.transform(
        { limit: '25' },
        metadata(SecurityCaseFileQueryDto, 'query'),
      ),
    ).resolves.toMatchObject({ limit: 25 });

    await expect(
      pipe.transform(
        { limit: '0' },
        metadata(SecurityCaseFileQueryDto, 'query'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
