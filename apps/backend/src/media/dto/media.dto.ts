import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MediaCategory, MediaVisibility } from '@prisma/client';

export class InitiateMediaUploadDto {
  @ApiProperty({ enum: MediaCategory, example: MediaCategory.PROFILE_PICTURE })
  @IsEnum(MediaCategory)
  category: MediaCategory;

  @ApiProperty({ example: 'image/jpeg', description: 'Client-declared MIME type; independently verified at confirm time' })
  @IsString()
  @MaxLength(100)
  mimeType: string;

  @ApiProperty({ example: 204800, description: 'File size in bytes as measured on the client; verified against the stored object at confirm time' })
  @IsInt()
  @Min(1)
  sizeBytes: number;

  @ApiPropertyOptional({ example: 'avatar.jpg', description: 'Original file name (informational only; never used to build the object key)' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  fileName?: string;

  @ApiPropertyOptional({
    enum: MediaVisibility,
    example: MediaVisibility.PRIVATE,
    description: 'Access scope for IMAGE/VIDEO media. PROFILE_PICTURE access follows the profile visibility instead.',
  })
  @IsOptional()
  @IsEnum(MediaVisibility)
  visibility?: MediaVisibility;

  @ApiPropertyOptional({
    example: true,
    description: 'PROFILE_PICTURE only: set this media as the profile avatar once confirmed.',
  })
  @IsOptional()
  @IsBoolean()
  setAsAvatar?: boolean;
}
