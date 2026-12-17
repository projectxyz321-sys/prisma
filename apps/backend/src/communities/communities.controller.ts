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
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { CommunitiesService } from './communities.service.js';
import {
  CommunityQueryDto,
  CreateCommunityDto,
  CreateCommunityPostDto,
  MuteMemberDto,
  ReviewJoinRequestDto,
  UpdateCommunityDto,
  UpdateCommunityPostDto,
  UpdateMemberRoleDto,
  VotePollDto,
} from './dto/community.dto.js';

@ApiTags('Communities')
@ApiBearerAuth()
@Controller('communities')
@UseGuards(JwtAuthGuard)
export class CommunitiesController {
  constructor(private readonly communitiesService: CommunitiesService) {}

  // ---- Community lifecycle ----

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a community' })
  async createCommunity(@CurrentUser() user: any, @Body() dto: CreateCommunityDto) {
    return this.communitiesService.createCommunity(user.sub, dto);
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Discover communities (search, sort, pagination)' })
  async listCommunities(@CurrentUser() user: any, @Query() query: CommunityQueryDto) {
    return this.communitiesService.getCommunities(user?.sub ?? null, query);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get community details and membership status' })
  async getCommunity(@CurrentUser() user: any, @Param('id') id: string) {
    return this.communitiesService.getCommunity(id, user?.sub ?? null);
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update community settings (owner only)' })
  async updateCommunity(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateCommunityDto,
  ) {
    return this.communitiesService.updateCommunity(user.sub, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a community (owner only, soft delete)' })
  async deleteCommunity(@CurrentUser() user: any, @Param('id') id: string) {
    return this.communitiesService.deleteCommunity(user.sub, id);
  }

  // ---- Join / leave / membership ----

  @Post(':id/join')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Join a public community or request to join a private one' })
  async joinCommunity(@CurrentUser() user: any, @Param('id') id: string) {
    return this.communitiesService.joinCommunity(user.sub, id);
  }

  @Delete(':id/leave')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Leave a community' })
  async leaveCommunity(@CurrentUser() user: any, @Param('id') id: string) {
    return this.communitiesService.leaveCommunity(user.sub, id);
  }

  @Get(':id/members')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List community members (membership enforced)' })
  async listMembers(@CurrentUser() user: any, @Param('id') id: string) {
    return this.communitiesService.getMembers(id, user?.sub ?? null);
  }

  @Patch(':id/members/:userId/role')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change member role (owner only)' })
  async updateMemberRole(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.communitiesService.updateMemberRole(user.sub, id, userId, dto);
  }

  @Delete(':id/members/:userId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove a member (owner/guardian)' })
  async removeMember(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ) {
    return this.communitiesService.removeMember(user.sub, id, userId);
  }

  @Patch(':id/members/:userId/mute')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mute a community member (owner/guardian)' })
  async muteMember(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: MuteMemberDto,
  ) {
    return this.communitiesService.muteMember(user.sub, id, userId, dto);
  }

  @Delete(':id/members/:userId/mute')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Unmute a community member (owner/guardian)' })
  async unmuteMember(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ) {
    return this.communitiesService.unmuteMember(user.sub, id, userId);
  }

  // ---- Join requests (private communities) ----

  @Get(':id/requests')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List pending join requests (owner/guardian)' })
  async listJoinRequests(@CurrentUser() user: any, @Param('id') id: string) {
    return this.communitiesService.getJoinRequests(id, user.sub);
  }

  @Post(':id/requests/:userId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve or reject a join request (owner/guardian)' })
  async reviewJoinRequest(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: ReviewJoinRequestDto,
  ) {
    return this.communitiesService.reviewJoinRequest(user.sub, id, userId, dto);
  }

  // ---- Community posts ----

  @Post(':id/posts')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a community post (text, image, or link)' })
  async createCommunityPost(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateCommunityPostDto,
  ) {
    return this.communitiesService.createCommunityPost(user.sub, id, dto);
  }

  @Get(':id/posts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List community posts (membership enforced, paginated)' })
  async listCommunityPosts(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Query() query: CommunityQueryDto,
  ) {
    return this.communitiesService.listCommunityPosts(id, user?.sub ?? null, query);
  }

  @Patch(':id/posts/:postId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Edit a community post (author or moderator)' })
  async updateCommunityPost(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('postId') postId: string,
    @Body() dto: UpdateCommunityPostDto,
  ) {
    return this.communitiesService.updateCommunityPost(user.sub, postId, dto);
  }

  @Delete(':id/posts/:postId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a community post (author or moderator)' })
  async deleteCommunityPost(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('postId') postId: string,
  ) {
    return this.communitiesService.deleteCommunityPost(user.sub, postId);
  }

  @Post(':id/posts/:postId/pin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Pin a community post (owner/guardian)' })
  async pinPost(@CurrentUser() user: any, @Param('id') id: string, @Param('postId') postId: string) {
    return this.communitiesService.pinPost(user.sub, postId);
  }

  @Post(':id/posts/:postId/unpin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Unpin a community post (owner/guardian)' })
  async unpinPost(@CurrentUser() user: any, @Param('id') id: string, @Param('postId') postId: string) {
    return this.communitiesService.unpinPost(user.sub, postId);
  }

  // ---- Polls ----

  @Post(':id/polls')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a community poll' })
  async createPoll(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: { question: string; options: string[]; expiresAt?: string },
  ) {
    return this.communitiesService.createPoll(user.sub, id, dto);
  }

  @Post('polls/:pollId/vote')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Vote on a community poll (one vote per user)' })
  async votePoll(@CurrentUser() user: any, @Param('pollId') pollId: string, @Body() dto: VotePollDto) {
    return this.communitiesService.votePoll(user.sub, pollId, dto);
  }

  @Get('polls/:pollId/results')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get poll results (live counts)' })
  async getPollResults(@Param('pollId') pollId: string) {
    return this.communitiesService.getPollResults(pollId);
  }
}
