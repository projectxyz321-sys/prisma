import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class RecommendationsQueryDto {
  @ApiPropertyOptional({ description: 'Only include people who listed this interest' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  interest?: string;

  @ApiPropertyOptional({ description: 'Refresh seed: reshuffles equal-ranked people' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  seed?: string;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque pagination cursor from a previous response' })
  @IsOptional()
  @IsString()
  @MaxLength(256)
  cursor?: string;
}

export class SearchPeopleQueryDto {
  @ApiPropertyOptional({ description: 'Username or display-name search text' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  q?: string;

  @ApiPropertyOptional({ description: 'Only include people who listed this interest' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  interest?: string;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque pagination cursor from a previous response' })
  @IsOptional()
  @IsString()
  @MaxLength(256)
  cursor?: string;
}
