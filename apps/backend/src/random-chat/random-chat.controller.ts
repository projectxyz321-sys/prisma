import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Body,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RandomChatService } from './random-chat.service.js';
import { RandomMessagesQueryDto, RandomReportDto } from './dto/random-chat.dto.js';

/**
 * Phase 8A: internal-testing-only random chat REST surface. Every
 * endpoint is authenticated and re-checks the backend feature gate
 * (RANDOM_CHAT_ENABLED + authorized tester account) server-side;
 * ordinary users receive a generic unavailable error.
 */
@ApiTags('Random Chat')
@ApiBearerAuth()
@Controller('random-chat')
@UseGuards(JwtAuthGuard)
export class RandomChatController {
  constructor(private readonly randomChatService: RandomChatService) {}

  @Get('status')
  @ApiOperation({ summary: 'Random Chat availability for this account (Phase 8A)' })
  async getStatus(@CurrentUser() user: any) {
    return this.randomChatService.getStatus(user.sub);
  }

  @Post('queue')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Join the random-chat queue (or return the current session)' })
  @ApiResponse({ status: 403, description: 'Random Chat is currently unavailable.' })
  async joinQueue(@CurrentUser() user: any) {
    return this.randomChatService.joinQueue(user.sub);
  }

  @Delete('queue')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Leave the random-chat queue' })
  async leaveQueue(@CurrentUser() user: any) {
    return this.randomChatService.leaveQueue(user.sub);
  }

  @Get('session/current')
  @ApiOperation({ summary: 'Current active random session for this account, if any' })
  async getCurrentSession(@CurrentUser() user: any) {
    return this.randomChatService.getCurrentSession(user.sub);
  }

  @Get('session/:id/messages')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'History for an active random session (participants only)' })
  async listMessages(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Query() query: RandomMessagesQueryDto,
  ) {
    return this.randomChatService.listMessages(user.sub, id, query);
  }

  @Post('session/:id/leave')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Leave and end a random session' })
  async leaveSession(@CurrentUser() user: any, @Param('id') id: string) {
    return this.randomChatService.leaveSession(user.sub, id);
  }

  @Post('session/:id/skip')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'End this session and re-enter the queue' })
  async skipSession(@CurrentUser() user: any, @Param('id') id: string) {
    const result = await this.randomChatService.skipSession(user.sub, id);
    return result ?? { status: 'ended' as const };
  }

  @Post('session/:id/report')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Report the anonymous partner (creates a real moderation case)' })
  async reportSession(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: RandomReportDto,
  ) {
    return this.randomChatService.reportSession(user.sub, id, dto);
  }

  @Post('session/:id/block')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Block the anonymous partner (existing block system) and end the session' })
  async blockSession(@CurrentUser() user: any, @Param('id') id: string) {
    return this.randomChatService.blockSession(user.sub, id);
  }

  @Post('session/:id/friend-request')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Send a friend request to the anonymous partner (Phase 7 flow)' })
  async friendRequestSession(@CurrentUser() user: any, @Param('id') id: string) {
    return this.randomChatService.friendRequestSession(user.sub, id);
  }
}
