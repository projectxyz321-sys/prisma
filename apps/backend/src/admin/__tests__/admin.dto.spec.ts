import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ListUsersQueryDto, UpdateUserRoleDto } from '../dto/admin.dto.js';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

function metadata(metatype: any, type: 'body' | 'query') {
  return { type, metatype, data: undefined } as any;
}

describe('Admin DTOs (Phase 11 M2)', () => {
  it('accepts a valid role-change body and trims nothing at the DTO layer', async () => {
    const dto = await pipe.transform(
      {
        role: 'ELITE',
        reason: 'support grant',
        expiresAt: '2027-01-01T00:00:00.000Z',
      },
      metadata(UpdateUserRoleDto, 'body'),
    );

    expect(dto).toMatchObject({
      role: 'ELITE',
      reason: 'support grant',
      expiresAt: '2027-01-01T00:00:00.000Z',
    });
  });

  it('rejects unknown roles, missing reasons, and non-whitelisted fields', async () => {
    await expect(
      pipe.transform(
        { role: 'ROOT', reason: 'x' },
        metadata(UpdateUserRoleDto, 'body'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ role: 'GUARDIAN' }, metadata(UpdateUserRoleDto, 'body')),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform(
        { role: 'GUARDIAN', reason: 'x', adminSecret: 'nope' },
        metadata(UpdateUserRoleDto, 'body'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid expiresAt dates', async () => {
    await expect(
      pipe.transform(
        { role: 'ELITE', reason: 'grant', expiresAt: 'not-a-date' },
        metadata(UpdateUserRoleDto, 'body'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts valid query filters and numeric limits', async () => {
    const query = await pipe.transform(
      {
        q: 'target',
        role: 'USER',
        status: 'ACTIVE',
        limit: '25',
        cursor: 'abc',
      },
      metadata(ListUsersQueryDto, 'query'),
    );

    expect(query).toMatchObject({
      q: 'target',
      role: 'USER',
      status: 'ACTIVE',
      limit: 25,
      cursor: 'abc',
    });
  });

  it('rejects unknown statuses and out-of-range limits', async () => {
    await expect(
      pipe.transform(
        { status: 'UNKNOWN' },
        metadata(ListUsersQueryDto, 'query'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ limit: '0' }, metadata(ListUsersQueryDto, 'query')),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ limit: '101' }, metadata(ListUsersQueryDto, 'query')),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
