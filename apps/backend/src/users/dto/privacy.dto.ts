import { IsOptional, IsEnum, IsArray, ArrayMaxSize, IsString, Length } from 'class-validator';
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
