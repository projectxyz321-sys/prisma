import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { BlocksService } from './blocks.service.js';

@ApiTags('Blocks')
@ApiBearerAuth()
@Controller('users')
@UseGuards(JwtAuthGuard)
export class BlocksController {
  constructor(private readonly blocksService: BlocksService) {}

  @Post(':userId/block')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Block a user (idempotent)' })
  @ApiResponse({ status: 200, description: 'User blocked' })
  @ApiResponse({ status: 400, description: 'Cannot block yourself' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async blockUser(@CurrentUser() user: any, @Param('userId') userId: string) {
    return this.blocksService.blockUser(user.sub, userId);
  }

  @Delete(':userId/block')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Unblock a user' })
  @ApiResponse({ status: 204, description: 'User unblocked' })
  @ApiResponse({ status: 404, description: 'Block not found' })
  async unblockUser(@CurrentUser() user: any, @Param('userId') userId: string) {
    await this.blocksService.unblockUser(user.sub, userId);
  }

  @Get('me/blocked')
  @ApiOperation({ summary: 'List users the signed-in user has blocked' })
  async listBlocked(@CurrentUser() user: any) {
    return this.blocksService.listBlocked(user.sub);
  }
}
