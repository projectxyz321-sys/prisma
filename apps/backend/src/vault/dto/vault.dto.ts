import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsIP,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const VAULT_ROLES = [
  'USER',
  'ELITE',
  'ELITE_PRO',
  'GUARDIAN',
  'ADMIN',
  'ARCHITECT',
] as const;

export type VaultRole = (typeof VAULT_ROLES)[number];

export const VAULT_DEFAULT_LIMIT = 20;
export const VAULT_MAX_LIMIT = 100;
export const VAULT_CASE_FILE_DEFAULT_LIMIT = 25;
export const VAULT_REASON_MAX_LENGTH = 500;
export const VAULT_DEVICE_ID_MAX_LENGTH = 100;
export const VAULT_ID_MAX_LENGTH = 64;

const booleanTransform = ({ value }: { value: unknown }): unknown => {
  if (value === 'true' || value === true) return true;
  if (value === 'false' || value === false) return false;
  return value;
};

export class ListAuditLogsQueryDto {
  @ApiPropertyOptional({ description: 'Filter by actor user ID.' })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_ID_MAX_LENGTH)
  actorId?: string;

  @ApiPropertyOptional({
    description: 'Filter by audit action (e.g. ROLE_CHANGED, VAULT_ACCESS).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  action?: string;

  @ApiPropertyOptional({
    description: 'Filter by target type (e.g. USER, VAULT, POST).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  targetType?: string;

  @ApiPropertyOptional({ description: 'Filter by target ID.' })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_ID_MAX_LENGTH)
  targetId?: string;

  @ApiPropertyOptional({ description: 'Inclusive start timestamp (ISO 8601).' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'Inclusive end timestamp (ISO 8601).' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({
    description: 'Opaque cursor returned as nextCursor (offset pagination).',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ListSecurityEventsQueryDto {
  @ApiPropertyOptional({
    description:
      'Filter by exact event type (e.g. ROLE_CHANGED, VAULT_ACCESS).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  eventType?: string;

  @ApiPropertyOptional({ description: 'Filter by actor user ID.' })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_ID_MAX_LENGTH)
  actorId?: string;

  @ApiPropertyOptional({ description: 'Filter by target user/entity ID.' })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_ID_MAX_LENGTH)
  targetId?: string;

  @ApiPropertyOptional({ description: 'Filter by device ID.' })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_DEVICE_ID_MAX_LENGTH)
  deviceId?: string;

  @ApiPropertyOptional({ description: 'Inclusive start timestamp (ISO 8601).' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'Inclusive end timestamp (ISO 8601).' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({
    description: 'Opaque cursor returned as nextCursor (offset pagination).',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ListRoleChangesQueryDto {
  @ApiPropertyOptional({ description: 'Filter by target user ID.' })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_ID_MAX_LENGTH)
  targetUserId?: string;

  @ApiPropertyOptional({ description: 'Filter by actor user ID.' })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_ID_MAX_LENGTH)
  actorId?: string;

  @ApiPropertyOptional({
    enum: VAULT_ROLES,
    description: 'Filter by previous global role.',
  })
  @IsOptional()
  @IsIn(VAULT_ROLES as unknown as string[])
  fromRole?: VaultRole;

  @ApiPropertyOptional({
    enum: VAULT_ROLES,
    description: 'Filter by new global role.',
  })
  @IsOptional()
  @IsIn(VAULT_ROLES as unknown as string[])
  toRole?: VaultRole;

  @ApiPropertyOptional({ description: 'Inclusive start timestamp (ISO 8601).' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'Inclusive end timestamp (ISO 8601).' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({
    description: 'Opaque cursor returned as nextCursor (offset pagination).',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ListRestrictionsQueryDto {
  @ApiPropertyOptional({ description: 'Filter by restricted user ID.' })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_ID_MAX_LENGTH)
  userId?: string;

  @ApiPropertyOptional({
    example: true,
    description: 'Filter by active state. Accepts true/false.',
  })
  @IsOptional()
  @Transform(booleanTransform)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Filter by exact IP address.' })
  @IsOptional()
  @IsIP()
  ipAddress?: string;

  @ApiPropertyOptional({ description: 'Filter by exact device ID.' })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_DEVICE_ID_MAX_LENGTH)
  deviceId?: string;

  @ApiPropertyOptional({
    description: 'Filter by restricting architect user ID.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_ID_MAX_LENGTH)
  createdBy?: string;

  @ApiPropertyOptional({ description: 'Inclusive start timestamp (ISO 8601).' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'Inclusive end timestamp (ISO 8601).' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({
    description: 'Opaque cursor returned as nextCursor (offset pagination).',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class CreateRestrictionDto {
  @ApiPropertyOptional({ description: 'IPv4/IPv6 address to restrict.' })
  @IsOptional()
  @IsIP()
  ipAddress?: string;

  @ApiPropertyOptional({ description: 'Device ID to restrict.' })
  @IsOptional()
  @IsString()
  @MaxLength(VAULT_DEVICE_ID_MAX_LENGTH)
  deviceId?: string;

  @ApiPropertyOptional({ description: 'User ID to restrict.' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiProperty({
    maxLength: VAULT_REASON_MAX_LENGTH,
    description: 'Reason for the restriction. Required and audited.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(VAULT_REASON_MAX_LENGTH)
  reason: string;

  @ApiPropertyOptional({
    description:
      'Optional expiry (ISO 8601). Must be in the future. Only allowed with a restriction target.',
  })
  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}

export class RevokeRestrictionDto {
  @ApiProperty({
    maxLength: VAULT_REASON_MAX_LENGTH,
    description: 'Reason for revocation. Required and audited.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(VAULT_REASON_MAX_LENGTH)
  reason: string;
}

export class SecurityCaseFileQueryDto {
  @ApiPropertyOptional({
    example: 25,
    minimum: 1,
    maximum: 100,
    description: 'Maximum records per case-file category. Default 25.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export interface VaultAuditLogEntry {
  id: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: Date;
}

export interface VaultSecurityEvent {
  id: string;
  eventType: string;
  actorId: string | null;
  targetId: string | null;
  ipAddress: string | null;
  deviceId: string | null;
  details: Record<string, unknown> | null;
  createdAt: Date;
}

export interface VaultRoleChange {
  id: string;
  actorId: string;
  actorRole: VaultRole;
  targetUserId: string;
  fromRole: VaultRole;
  toRole: VaultRole;
  reason: string;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface VaultRestriction {
  id: string;
  ipAddress: string | null;
  deviceId: string | null;
  userId: string | null;
  reason: string;
  isActive: boolean;
  createdBy: string;
  createdAt: Date;
  expiresAt: Date | null;
  revokedBy: string | null;
  revokedAt: Date | null;
}

export interface VaultCaseUser {
  id: string;
  role: VaultRole;
  status: 'ACTIVE' | 'BANNED' | 'SUSPENDED' | 'RESTRICTED' | 'INACTIVE';
  isActive: boolean;
  isBanned: boolean;
  suspendedUntil: Date | null;
  restrictedUntil: Date | null;
  bannedReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface VaultCaseProfile {
  username: string;
  displayName: string | null;
  membership: 'FREE' | 'ELITE' | 'ELITE_PRO';
  membershipExpiresAt: Date | null;
}

export interface VaultCategory<T> {
  items: T[];
  total: number;
  truncated: boolean;
}

export interface VaultSecurityCaseFile {
  user: VaultCaseUser;
  profile: VaultCaseProfile | null;
  summary: {
    auditLogs: number;
    securityEvents: number;
    roleChanges: number;
    restrictions: number;
    activeRestrictions: number;
  };
  auditLogs: VaultCategory<VaultAuditLogEntry>;
  securityEvents: VaultCategory<VaultSecurityEvent>;
  roleChanges: VaultCategory<VaultRoleChange>;
  restrictions: VaultCategory<VaultRestriction>;
}
