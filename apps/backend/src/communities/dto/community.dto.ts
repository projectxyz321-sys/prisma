import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MemberRole } from '@prisma/client';

export const COMMUNITY_NAME_MIN_LENGTH = 3;
export const COMMUNITY_NAME_MAX_LENGTH = 50;
export const COMMUNITY_HANDLE_MAX_LENGTH = 30;
export const COMMUNITY_DESCRIPTION_MAX_LENGTH = 500;
export const COMMUNITY_RULES_MAX_LENGTH = 2000;
export const COMMUNITY_CATEGORY_MAX_LENGTH = 50;
export const COMMUNITY_POST_CONTENT_MAX_LENGTH = 2000;
export const COMMUNITY_COMMENT_CONTENT_MAX_LENGTH = 500;
export const COMMUNITY_POST_MEDIA_MAX_COUNT = 10;
export const COMMUNITY_POLL_OPTION_MIN = 2;
export const COMMUNITY_POLL_OPTION_MAX = 10;
export const COMMUNITY_POLL_QUESTION_MAX_LENGTH = 300;
export const COMMUNITY_POLL_OPTION_TEXT_MAX_LENGTH = 100;
export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 50;

// ---------------------------------------------------------------------------
// Community DTOs
// ---------------------------------------------------------------------------

export class CreateCommunityDto {
  @ApiProperty({ example: 'Photography Enthusiasts', minLength: COMMUNITY_NAME_MIN_LENGTH, maxLength: COMMUNITY_NAME_MAX_LENGTH })
  @IsString()
  @MinLength(COMMUNITY_NAME_MIN_LENGTH)
  @MaxLength(COMMUNITY_NAME_MAX_LENGTH)
  name: string;

  @ApiProperty({ example: 'photo-lovers', maxLength: COMMUNITY_HANDLE_MAX_LENGTH })
  @IsString()
  @MinLength(COMMUNITY_NAME_MIN_LENGTH)
  @MaxLength(COMMUNITY_HANDLE_MAX_LENGTH)
  handle: string;

  @ApiPropertyOptional({ example: 'A community for photography lovers.', maxLength: COMMUNITY_DESCRIPTION_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(COMMUNITY_DESCRIPTION_MAX_LENGTH)
  description?: string;

  @ApiPropertyOptional({ example: 'Be respectful. No spam.', maxLength: COMMUNITY_RULES_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(COMMUNITY_RULES_MAX_LENGTH)
  rules?: string;

  @ApiPropertyOptional({ example: 'Photography', maxLength: COMMUNITY_CATEGORY_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(COMMUNITY_CATEGORY_MAX_LENGTH)
  category?: string;

  @ApiPropertyOptional({ example: false, description: 'Private communities require approval to join.' })
  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'READY media IDs owned by the author (icon, banner).' })
  @IsOptional()
  @IsArray()
  @Max(2)
  @IsUUID('all', { each: true })
  mediaIds?: string[];
}

export class UpdateCommunityDto {
  @ApiPropertyOptional({ minLength: COMMUNITY_NAME_MIN_LENGTH, maxLength: COMMUNITY_NAME_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MinLength(COMMUNITY_NAME_MIN_LENGTH)
  @MaxLength(COMMUNITY_NAME_MAX_LENGTH)
  name?: string;

  @ApiPropertyOptional({ maxLength: COMMUNITY_DESCRIPTION_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(COMMUNITY_DESCRIPTION_MAX_LENGTH)
  description?: string;

  @ApiPropertyOptional({ maxLength: COMMUNITY_RULES_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(COMMUNITY_RULES_MAX_LENGTH)
  rules?: string;

  @ApiPropertyOptional({ maxLength: COMMUNITY_CATEGORY_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(COMMUNITY_CATEGORY_MAX_LENGTH)
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'READY media IDs owned by the author (icon, banner).' })
  @IsOptional()
  @IsArray()
  @Max(2)
  @IsUUID('all', { each: true })
  mediaIds?: string[];
}

export class CommunityQueryDto {
  @ApiPropertyOptional({ example: 'photography', description: 'Search community name or handle.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ example: 'newest', enum: ['newest', 'popular', 'top'] })
  @IsOptional()
  @IsEnum(['newest', 'popular', 'top'])
  sort?: 'newest' | 'popular' | 'top';

  @ApiPropertyOptional({ example: false, description: 'Include private communities the user is a member of.' })
  @IsOptional()
  @IsBoolean()
  includeMyCommunities?: boolean;

  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque cursor: id of the last community from the previous page.' })
  @IsOptional()
  @IsString()
  cursor?: string;
}

// ---------------------------------------------------------------------------
// Membership DTOs
// ---------------------------------------------------------------------------

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: [MemberRole.MEMBER, MemberRole.GUARDIAN], description: 'New role for the member.' })
  @IsEnum([MemberRole.MEMBER, MemberRole.GUARDIAN])
  role: MemberRole;
}

export class MuteMemberDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 365, description: 'Mute duration in days. Omit for indefinite mute.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  durationDays?: number;

  @ApiPropertyOptional({ maxLength: 500, description: 'Reason for the mute.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ReviewJoinRequestDto {
  @ApiProperty({ enum: ['approve', 'reject'], description: 'Approve or reject the join request.' })
  @IsEnum(['approve', 'reject'])
  action: 'approve' | 'reject';
}

// ---------------------------------------------------------------------------
// Community Post DTOs
// ---------------------------------------------------------------------------

export class CreateCommunityPostDto {
  @ApiPropertyOptional({ maxLength: COMMUNITY_POST_CONTENT_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(COMMUNITY_POST_CONTENT_MAX_LENGTH)
  content?: string;

  @ApiPropertyOptional({ type: [String], description: 'READY IMAGE media IDs owned by the author (max 10).' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(COMMUNITY_POST_MEDIA_MAX_COUNT)
  @IsUUID('all', { each: true })
  mediaIds?: string[];

  @ApiPropertyOptional({ example: 'https://example.com/article', description: 'Link URL for link posts.' })
  @IsOptional()
  @IsString()
  linkUrl?: string;
}

export class UpdateCommunityPostDto {
  @ApiPropertyOptional({ maxLength: COMMUNITY_POST_CONTENT_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(COMMUNITY_POST_CONTENT_MAX_LENGTH)
  content?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @Max(COMMUNITY_POST_MEDIA_MAX_COUNT)
  @IsUUID('all', { each: true })
  mediaIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  linkUrl?: string;
}

// ---------------------------------------------------------------------------
// Poll DTOs
// ---------------------------------------------------------------------------

export class CreatePollDto {
  @ApiProperty({ maxLength: COMMUNITY_POLL_QUESTION_MAX_LENGTH })
  @IsString()
  @MinLength(1)
  @MaxLength(COMMUNITY_POLL_QUESTION_MAX_LENGTH)
  question: string;

  @ApiProperty({ type: [String], minItems: COMMUNITY_POLL_OPTION_MIN, maxItems: COMMUNITY_POLL_OPTION_MAX })
  @IsArray()
  @Min(COMMUNITY_POLL_OPTION_MIN)
  @Max(COMMUNITY_POLL_OPTION_MAX)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(COMMUNITY_POLL_OPTION_TEXT_MAX_LENGTH, { each: true })
  options: string[];

  @ApiPropertyOptional({ description: 'Optional expiration date for the poll.' })
  @IsOptional()
  @IsString()
  expiresAt?: string;
}

export class VotePollDto {
  @ApiProperty()
  @IsUUID()
  optionId: string;
}

// ---------------------------------------------------------------------------
// View types
// ---------------------------------------------------------------------------

export interface CommunityMemberView {
  userId: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  role: string;
  joinedAt: string;
  isMuted: boolean;
}

export interface CommunityView {
  id: string;
  name: string;
  handle: string;
  description: string | null;
  iconUrl: string | null;
  bannerUrl: string | null;
  ownerId: string;
  isPrivate: boolean;
  rules: string | null;
  category: string | null;
  memberCount: number;
  postCount: number;
  isMember: boolean;
  membershipStatus: 'MEMBER' | 'PENDING' | 'NONE' | null;
  myRole: MemberRole | null;
  isMuted: boolean;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Community Chat DTOs
// ---------------------------------------------------------------------------

export const COMMUNITY_CHAT_MESSAGE_MAX_LENGTH = 4000;

export class SendCommunityChatMessageDto {
  @IsOptional()
  @IsString()
  @MaxLength(COMMUNITY_CHAT_MESSAGE_MAX_LENGTH)
  content?: string;

  @IsOptional()
  @IsUUID()
  mediaId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  clientMessageId?: string;
}

export interface CommunityChatMessageResult {
  message: any;
  deduped: boolean;
}

export interface CommunityChatDeliveredResult {
  messageId: string;
  chatId: string;
  status: string;
  deliveredAt: Date | null;
}

export interface CommunityChatReadResult {
  chatId: string;
  upToMessageId: string | null;
  updatedCount: number;
  readAt: Date | null;
}
