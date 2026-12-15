import { IsOptional, IsEnum, IsArray, ArrayMaxSize, IsString, Length, IsBoolean } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ProfileVisibility, VisibilityScope } from '@prisma/client';

export class UpdatePrivacySettingsDto {
  @ApiPropertyOptional({ enum: ProfileVisibility, example: ProfileVisibility.PUBLIC })
  @IsOptional()
  @IsEnum(ProfileVisibility)
  profileVisibility?: ProfileVisibility;

  @ApiPropertyOptional({ enum: VisibilityScope, example: VisibilityScope.EVERYONE })
  @IsOptional()
  @IsEnum(VisibilityScope)
  friendRequestPermission?: VisibilityScope;

  @ApiPropertyOptional({ enum: VisibilityScope, example: VisibilityScope.EVERYONE })
  @IsOptional()
  @IsEnum(VisibilityScope)
  onlineStatusVisibility?: VisibilityScope;

  @ApiPropertyOptional({ enum: VisibilityScope, example: VisibilityScope.EVERYONE })
  @IsOptional()
  @IsEnum(VisibilityScope)
  lastSeenVisibility?: VisibilityScope;

  @ApiPropertyOptional({ default: true, description: 'Receive push notifications for new chat messages' })
  @IsOptional()
  @IsBoolean()
  pushNotificationsEnabled?: boolean;

  @ApiPropertyOptional({ default: true, description: 'Phase 7: appear in Find People discovery and search' })
  @IsOptional()
  @IsBoolean()
  isDiscoverable?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Include message text previews in lock-screen notifications' })
  @IsOptional()
  @IsBoolean()
  showMessagePreview?: boolean;
}

export class CompleteOnboardingDto {
  @ApiPropertyOptional({ example: ['Music', 'Gaming', 'Travel'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 30, { each: true })
  interests?: string[];

  @ApiPropertyOptional({ enum: ProfileVisibility, example: ProfileVisibility.PUBLIC })
  @IsOptional()
  @IsEnum(ProfileVisibility)
  profileVisibility?: ProfileVisibility;

  @ApiPropertyOptional({ enum: VisibilityScope, example: VisibilityScope.EVERYONE })
  @IsOptional()
  @IsEnum(VisibilityScope)
  friendRequestPermission?: VisibilityScope;

  @ApiPropertyOptional({ enum: VisibilityScope, example: VisibilityScope.EVERYONE })
  @IsOptional()
  @IsEnum(VisibilityScope)
  onlineStatusVisibility?: VisibilityScope;

  @ApiPropertyOptional({ enum: VisibilityScope, example: VisibilityScope.EVERYONE })
  @IsOptional()
  @IsEnum(VisibilityScope)
  lastSeenVisibility?: VisibilityScope;
}
