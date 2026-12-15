import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ChatsService } from './chats.service.js';
import { ChatsGateway } from './chats.gateway.js';
import {
  CreateChatDto,
  ListChatsQueryDto,
  ListMessagesQueryDto,
  MarkReadDto,
  SendMessageDto,
} from './dto/chat.dto.js';

@ApiTags('Chats')
@ApiBearerAuth()
@Controller('chats')
@UseGuards(JwtAuthGuard)
export class ChatsController {
  constructor(
    private readonly chatsService: ChatsService,
    private readonly chatsGateway: ChatsGateway,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Start (or resume) a one-to-one chat with an accepted friend' })
  @ApiResponse({ status: 201, description: 'Chat' })
  @ApiResponse({ status: 403, description: 'Not an accepted friend, or blocked' })
  async createChat(@CurrentUser() user: any, @Body() dto: CreateChatDto) {
    return this.chatsService.createOrGetDirectChat(user.sub, dto.participantId);
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List my conversations, newest activity first' })
  async listChats(@CurrentUser() user: any, @Query() query: ListChatsQueryDto) {
    return this.chatsService.listChats(user.sub, query);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get one conversation (participants only)' })
  @ApiResponse({ status: 404, description: 'Chat not found' })
  async getChat(@CurrentUser() user: any, @Param('id') id: string) {
    return this.chatsService.getChat(user.sub, id);
  }

  @Get(':id/messages')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Load message history (cursor pagination, oldest page last)' })
  async listMessages(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Query() query: ListMessagesQueryDto,
  ) {
    return this.chatsService.listMessages(user.sub, id, query);
  }

  @Post(':id/messages')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Send a message via REST (Socket.IO is preferred; both persist identically)' })
  async sendMessage(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: SendMessageDto,
  ) {
    const result = await this.chatsService.sendMessage(user.sub, id, dto);
    if (!result.deduped) {
      await this.chatsGateway.broadcastNewMessage(result.message, user.sub);
    }
    return result.message;
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @ApiOperation({ summary: 'Mark messages read up to a message (default: latest)' })
  async markRead(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: MarkReadDto,
  ) {
    const result = await this.chatsService.markRead(user.sub, id, dto.messageId);
    this.chatsGateway.broadcastReadStatus(result.chatId, result.upToMessageId, result.readAt);
    return result;
  }
}
