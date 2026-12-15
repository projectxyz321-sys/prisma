import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';

/** Predefined report reasons (Phase 6). Severity is derived server-side. */
export const REPORT_REASONS = [
  'SPAM',
  'HARASSMENT',
  'HATE_SPEECH',
  'VIOLENT_CONTENT',
  'SEXUAL_CONTENT',
  'SELF_HARM',
  'IMPERSONATION',
  'PRIVATE_INFO',
  'OTHER',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORTABLE_TARGET_TYPES = ['USER', 'POST', 'COMMENT', 'MESSAGE'] as const;

export class CreateReportDto {
  @ApiProperty({ enum: REPORTABLE_TARGET_TYPES, description: 'What is being reported' })
  @IsIn(REPORTABLE_TARGET_TYPES as unknown as string[])
  targetType: string;

  @ApiProperty({ description: 'Id of the user, post, comment, or message being reported' })
  @IsUUID()
  targetId: string;

  @ApiProperty({ enum: REPORT_REASONS, description: 'Predefined report reason' })
  @IsIn(REPORT_REASONS as unknown as string[])
  reason: string;

  @ApiPropertyOptional({ maxLength: 500, description: 'Optional details for moderators' })
  @IsOptional()
  @IsString()
  @Length(0, 500)
  description?: string;
}
