import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PostVisibility } from '@prisma/client';

export const POST_CONTENT_MAX_LENGTH = 2000;
export const COMMENT_CONTENT_MAX_LENGTH = 500;
export const POST_MEDIA_MAX_COUNT = 10;

export class CreatePostDto {
  @ApiPropertyOptional({
    example: 'Hello Phase 4!',
    maxLength: POST_CONTENT_MAX_LENGTH,
    description: 'Post text. Required unless mediaIds are provided.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(POST_CONTENT_MAX_LENGTH)
  content?: string;

  @ApiPropertyOptional({
    enum: PostVisibility,
    example: PostVisibility.PUBLIC,
    description: 'Who can see the post. Defaults to PUBLIC.',
  })
  @IsOptional()
  @IsEnum(PostVisibility)
  visibility?: PostVisibility;

  @ApiPropertyOptional({
    type: [String],
    description:
      'READY IMAGE media IDs owned by the author to attach (max 10). Media visibility must be compatible with the post visibility.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(POST_MEDIA_MAX_COUNT)
  @IsUUID('all', { each: true })
  mediaIds?: string[];
}

export class UpdatePostDto {
  @ApiPropertyOptional({ maxLength: POST_CONTENT_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(POST_CONTENT_MAX_LENGTH)
  content?: string;

  @ApiPropertyOptional({ enum: PostVisibility })
  @IsOptional()
  @IsEnum(PostVisibility)
  visibility?: PostVisibility;

  @ApiPropertyOptional({
    type: [String],
    description: 'When provided, replaces the attached media set (empty array detaches all).',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(POST_MEDIA_MAX_COUNT)
  @IsUUID('all', { each: true })
  mediaIds?: string[];
}

export class CreateCommentDto {
  @ApiProperty({ example: 'Nice post!', maxLength: COMMENT_CONTENT_MAX_LENGTH })
  @IsString()
  @MinLength(1)
  @MaxLength(COMMENT_CONTENT_MAX_LENGTH)
  content: string;
}

export class PaginationQueryDto {
  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({
    description: 'Opaque cursor: the id of the last item from the previous page.',
  })
  @IsOptional()
  @IsString()
  cursor?: string;
}
