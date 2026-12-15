import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { PostsService } from './posts.service.js';
import {
  CreateCommentDto,
  CreatePostDto,
  PaginationQueryDto,
  UpdatePostDto,
} from './dto/post.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';

@ApiTags('Posts')
@Controller('posts')
export class PostsController {
  constructor(private readonly postsService: PostsService) {}

  @UseGuards(OptionalJwtAuthGuard)
  @Get('feed')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Home feed, newest first, cursor paginated. Guests see PUBLIC posts only; signed-in users also see their own posts and FRIENDS posts from accepted friends.',
  })
  @ApiResponse({ status: 200, description: 'Feed page with nextCursor' })
  async getFeed(@CurrentUser() user: any, @Query() query: PaginationQueryDto) {
    return this.postsService.getFeed(user?.sub ?? null, query);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get one post (visibility enforced; guests: PUBLIC only)' })
  @ApiResponse({ status: 200, description: 'Post' })
  @ApiResponse({ status: 404, description: 'Post not found or not visible to viewer' })
  async getPost(@CurrentUser() user: any, @Param('id') id: string) {
    return this.postsService.getPostById(user?.sub ?? null, id);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a post (text and/or up to 10 attached READY images)' })
  @ApiResponse({ status: 201, description: 'Post created' })
  @ApiResponse({ status: 400, description: 'Validation failed (empty post or incompatible media)' })
  async createPost(@CurrentUser() user: any, @Body() dto: CreatePostDto) {
    return this.postsService.createPost(user.sub, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Edit own post (content, visibility, media set)' })
  @ApiResponse({ status: 200, description: 'Post updated' })
  @ApiResponse({ status: 403, description: 'Not the post author' })
  @ApiResponse({ status: 404, description: 'Post not found' })
  async updatePost(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: UpdatePostDto) {
    return this.postsService.updatePost(user.sub, id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete own post (soft delete)' })
  @ApiResponse({ status: 200, description: 'Post deleted' })
  @ApiResponse({ status: 403, description: 'Not the post author' })
  @ApiResponse({ status: 404, description: 'Post not found' })
  async deletePost(@CurrentUser() user: any, @Param('id') id: string) {
    return this.postsService.deletePost(user.sub, id);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Post(':id/like')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Like a post (idempotent; duplicate likes are ignored)' })
  @ApiResponse({ status: 200, description: 'Liked state and accurate like count' })
  @ApiResponse({ status: 404, description: 'Post not found or not visible' })
  async likePost(@CurrentUser() user: any, @Param('id') id: string) {
    return this.postsService.likePost(user.sub, id);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Delete(':id/like')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Unlike a post (idempotent)' })
  @ApiResponse({ status: 200, description: 'Unliked state and accurate like count' })
  @ApiResponse({ status: 404, description: 'Post not found or not visible' })
  async unlikePost(@CurrentUser() user: any, @Param('id') id: string) {
    return this.postsService.unlikePost(user.sub, id);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id/comments')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List comments on a post, oldest first, cursor paginated (guests: PUBLIC posts only)' })
  @ApiResponse({ status: 200, description: 'Comment page with nextCursor' })
  @ApiResponse({ status: 404, description: 'Post not found or not visible' })
  async listComments(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.postsService.listComments(user?.sub ?? null, id, query);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post(':id/comments')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add a comment to a post' })
  @ApiResponse({ status: 201, description: 'Comment created' })
  @ApiResponse({ status: 400, description: 'Empty or overlong comment' })
  @ApiResponse({ status: 404, description: 'Post not found or not visible' })
  async createComment(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.postsService.createComment(user.sub, id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Delete(':id/comments/:commentId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete a comment (comment author or post author)' })
  @ApiResponse({ status: 200, description: 'Comment deleted' })
  @ApiResponse({ status: 403, description: 'Not allowed to delete this comment' })
  @ApiResponse({ status: 404, description: 'Comment or post not found' })
  async deleteComment(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
  ) {
    return this.postsService.deleteComment(user.sub, id, commentId);
  }
}
