import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Membership, UserRole } from '@prisma/client';

export const ADMIN_USER_ROLES = [
  'USER',
  'ELITE',
  'ELITE_PRO',
  'GUARDIAN',
  'ADMIN',
  'ARCHITECT',
] as const;

export type AdminUserRole = (typeof ADMIN_USER_ROLES)[number];

export const ADMIN_USER_STATUSES = [
  'ACTIVE',
  'BANNED',
  'SUSPENDED',
  'RESTRICTED',
  'INACTIVE',
  'ALL',
] as const;

export type AdminUserStatus = (typeof ADMIN_USER_STATUSES)[number];

export const ADMIN_REASON_MAX_LENGTH = 500;
export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

export class ListUsersQueryDto {
  @ApiPropertyOptional({
    description: 'Search username, display name, or email (case-insensitive).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({
    enum: ADMIN_USER_ROLES,
    description: 'Filter by global role.',
  })
  @IsOptional()
  @IsIn(ADMIN_USER_ROLES as unknown as string[])
  role?: AdminUserRole;

  @ApiPropertyOptional({
    enum: ADMIN_USER_STATUSES,
    description: 'Filter by effective status. ALL includes every account.',
  })
  @IsOptional()
  @IsIn(ADMIN_USER_STATUSES as unknown as string[])
  status?: AdminUserStatus;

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

export class UpdateUserRoleDto {
  @ApiProperty({ enum: ADMIN_USER_ROLES, description: 'Target global role.' })
  @IsIn(ADMIN_USER_ROLES as unknown as string[])
  role: AdminUserRole;

  @ApiProperty({
    maxLength: ADMIN_REASON_MAX_LENGTH,
    description: 'Reason for the change. Required and audited.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(ADMIN_REASON_MAX_LENGTH)
  reason: string;

  @ApiPropertyOptional({
    description:
      'Expiry for ELITE/ELITE_PRO grants (ISO 8601). Must be in the future. ' +
      'Only allowed when assigning a membership tier.',
  })
  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}

export interface AdminProfileSummary {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  membership: Membership;
  membershipExpiresAt: Date | null;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  role: UserRole;
  status: AdminUserStatus;
  isActive: boolean;
  isBanned: boolean;
  suspendedUntil: Date | null;
  restrictedUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
  profile: AdminProfileSummary | null;
}

export interface AdminMembership {
  communityId: string;
  communityName: string;
  communityHandle: string;
  communityIsPrivate: boolean;
  communityDeletedAt: Date | null;
  role: string;
  joinedAt: Date;
  mutedUntil: Date | null;
}

export interface AdminRestriction {
  id: string;
  ipAddress: string | null;
  deviceId: string | null;
  reason: string;
  isActive: boolean;
  createdAt: Date;
  expiresAt: Date | null;
  revokedBy: string | null;
  revokedAt: Date | null;
}

export interface AdminUserDetail {
  id: string;
  email: string;
  role: UserRole;
  status: AdminUserStatus;
  isActive: boolean;
  isBanned: boolean;
  suspendedUntil: Date | null;
  restrictedUntil: Date | null;
  bannedReason: string | null;
  is18Plus: boolean;
  createdAt: Date;
  updatedAt: Date;
  profile: {
    id: string;
    username: string;
    displayName: string | null;
    bio: string | null;
    avatarUrl: string | null;
    gender: string | null;
    location: string | null;
    isLocationPublic: boolean;
    isGenderPublic: boolean;
    isEmailPublic: boolean;
    interests: string[];
    membership: Membership;
    membershipExpiresAt: Date | null;
    onboardingCompletedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  } | null;
  memberships: AdminMembership[];
  restrictions: AdminRestriction[];
}

export interface RoleChangeResult {
  changeId: string;
  userId: string;
  previousRole: UserRole;
  role: UserRole;
  membership: {
    membership: Membership;
    membershipExpiresAt: Date | null;
  } | null;
  changedAt: Date;
}

export interface AdminListResult {
  users: AdminUserSummary[];
  nextCursor: string | null;
}
