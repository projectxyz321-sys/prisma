import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { ReportStatus, ReportTargetType } from '@prisma/client';

export const MODERATION_ACTION_TYPES = [
  'WARN',
  'MUTE',
  'SUSPEND',
  'BAN',
  'REMOVE_CONTENT',
  'ESCALATE',
] as const;

export const REPORT_STATUS_TRANSITIONS = ['REVIEWING', 'RESOLVED', 'DISMISSED'] as const;

export class ListReportsQueryDto {
  @ApiPropertyOptional({ enum: ReportStatus })
  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;

  @ApiPropertyOptional({ enum: ReportTargetType })
  @IsOptional()
  @IsEnum(ReportTargetType)
  targetType?: ReportTargetType;

  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque cursor: id of the last report from the previous page.' })
  @IsOptional()
  @IsString()
  cursor?: string;
}

export class AssignReportDto {
  @ApiPropertyOptional({ description: 'Moderator user id to assign to (defaults to the caller)' })
  @IsOptional()
  @IsUUID()
  assigneeId?: string;
}

export class UpdateReportStatusDto {
  @ApiProperty({ enum: REPORT_STATUS_TRANSITIONS })
  @IsIn(REPORT_STATUS_TRANSITIONS as unknown as string[])
  status: string;

  @ApiPropertyOptional({ maxLength: 500, description: 'Optional note recorded in the audit trail (dismissals)' })
  @IsOptional()
  @IsString()
  @Length(0, 500)
  reason?: string;
}

export class ModerationActionDto {
  @ApiProperty({ enum: MODERATION_ACTION_TYPES })
  @IsIn(MODERATION_ACTION_TYPES as unknown as string[])
  actionType: string;

  @ApiProperty({ maxLength: 500, description: 'Reason recorded in the audit trail' })
  @IsString()
  @Length(1, 500)
  reason: string;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: 365,
    description: 'Required for SUSPEND; optional for MUTE (default 7 days)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  durationDays?: number;
}

export class RestoreUserDto {
  @ApiProperty({ maxLength: 500, description: 'Reason recorded in the audit trail' })
  @IsString()
  @Length(1, 500)
  reason: string;
}
