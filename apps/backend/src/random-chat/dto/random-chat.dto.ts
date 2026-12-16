import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsISO8601, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { REPORT_REASONS } from '../../moderation/dto/report.dto.js';

/** Phase 8A: report the anonymous partner of a random session. The
 *  partner's identity is resolved server-side from the session — the
 *  client never sends (and never learns) a user id. */
export class RandomReportDto {
  @ApiPropertyOptional({ enum: REPORT_REASONS, description: 'Predefined report reason' })
  @IsIn(REPORT_REASONS as unknown as string[])
  reason: string;

  @ApiPropertyOptional({ maxLength: 500, description: 'Optional details for moderators' })
  @IsOptional()
  @IsString()
  @Length(0, 500)
  description?: string;
}

export class RandomMessagesQueryDto {
  @ApiPropertyOptional({ description: 'ISO timestamp cursor; only older messages are returned' })
  @IsOptional()
  @IsISO8601()
  before?: string;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}
