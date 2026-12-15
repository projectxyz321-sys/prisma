import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';

export const MESSAGE_CONTENT_MAX_LENGTH = 4000;

export class CreateChatDto {
  @IsUUID()
  participantId!: string;
}

export class SendMessageDto {
  @IsOptional()
  @IsString()
  @MaxLength(MESSAGE_CONTENT_MAX_LENGTH)
  content?: string;

  @IsOptional()
  @IsUUID()
  mediaId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  clientMessageId?: string;
}

export class MarkReadDto {
  @IsOptional()
  @IsUUID()
  messageId?: string;
}

export class ListChatsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  before?: string;
}

export class ListMessagesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @IsOptional()
  @IsUUID()
  before?: string;
}
