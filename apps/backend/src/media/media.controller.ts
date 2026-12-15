import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { MediaService } from './media.service.js';
import { InitiateMediaUploadDto } from './dto/media.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';

@ApiTags('Media')
@Controller('media')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('initiate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Initiate a direct-to-storage upload (returns a short-lived presigned PUT URL)' })
  @ApiResponse({ status: 200, description: 'Presigned upload authorized' })
  @ApiResponse({ status: 400, description: 'Unsupported MIME type or file too large for the category' })
  @ApiResponse({ status: 503, description: 'Media storage is not configured' })
  async initiateUpload(@CurrentUser() user: any, @Body() dto: InitiateMediaUploadDto) {
    return this.mediaService.initiateUpload(user.sub, dto);
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Confirm an upload; backend verifies size, content type and magic bytes in storage' })
  @ApiResponse({ status: 200, description: 'Media verified and ready' })
  @ApiResponse({ status: 400, description: 'Stored object failed verification and was deleted' })
  @ApiResponse({ status: 403, description: 'Media belongs to another user' })
  @ApiResponse({ status: 404, description: 'Media not found' })
  @ApiResponse({ status: 409, description: 'Object not found in storage yet, or media not confirmable' })
  async confirmUpload(@CurrentUser() user: any, @Param('id') id: string) {
    return this.mediaService.confirmUpload(user.sub, id);
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List the current user’s media (latest first)' })
  async listMyMedia(@CurrentUser() user: any) {
    return this.mediaService.listMyMedia(user.sub);
  }

  @Get(':id/access-url')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Get a short-lived presigned GET URL. Authorized for the owner, for anyone when the media/profile is PUBLIC, and for accepted friends when FRIENDS.',
  })
  @ApiResponse({ status: 200, description: 'Presigned access URL issued' })
  @ApiResponse({ status: 403, description: 'Caller is not authorized for this media' })
  @ApiResponse({ status: 404, description: 'Media not found' })
  async getAccessUrl(@CurrentUser() user: any, @Param('id') id: string) {
    return this.mediaService.createAccessUrl(user.sub, id);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get metadata for media owned by the current user' })
  @ApiResponse({ status: 403, description: 'Media belongs to another user' })
  @ApiResponse({ status: 404, description: 'Media not found' })
  async getMyMedia(@CurrentUser() user: any, @Param('id') id: string) {
    return this.mediaService.getMyMedia(user.sub, id);
  }

  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete own media (removes the stored object and clears avatar references)' })
  @ApiResponse({ status: 403, description: 'Media belongs to another user' })
  @ApiResponse({ status: 404, description: 'Media not found' })
  async deleteMedia(@CurrentUser() user: any, @Param('id') id: string) {
    return this.mediaService.deleteMedia(user.sub, id);
  }
}
