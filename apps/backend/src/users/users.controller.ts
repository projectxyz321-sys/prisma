import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { UsersService } from './users.service.js';
import { CreateProfileDto, UpdateProfileDto, CheckUsernameDto } from './dto/profile.dto.js';
import { UpdatePrivacySettingsDto, CompleteOnboardingDto } from './dto/privacy.dto.js';
import { SendFriendRequestDto } from './dto/friend.dto.js';
import { RecommendationsQueryDto, SearchPeopleQueryDto } from './dto/discovery.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Public()
  @Get('health')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Health check for users module' })
  usersHealth(): { status: string } {
    return { status: 'users module healthy' };
  }

  @Public()
  @Post('check-username')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Check if username is available' })
  @ApiResponse({ status: 200, schema: { properties: { available: { type: 'boolean' } } } })
  async checkUsername(@Body() dto: CheckUsernameDto) {
    return this.usersService.checkUsername(dto);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get('profile/:username')
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get user profile by username (privacy-aware; guests may view PUBLIC profiles without signing in)' })
  @ApiResponse({ status: 200, description: 'Profile shaped by privacy settings' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async getProfileByUsername(@CurrentUser() user: any, @Param('username') username: string) {
    return this.usersService.getProfileByUsername(user?.sub ?? null, username);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user profile' })
  @ApiResponse({ status: 200, description: 'User profile with private fields' })
  async getMyProfile(@CurrentUser() user: any) {
    return this.usersService.getProfile(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/privacy')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user privacy settings' })
  @ApiResponse({ status: 200, description: 'Privacy settings' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async getPrivacySettings(@CurrentUser() user: any) {
    return this.usersService.getPrivacySettings(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/privacy')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update current user privacy settings' })
  @ApiResponse({ status: 200, description: 'Updated privacy settings' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async updatePrivacySettings(@CurrentUser() user: any, @Body() dto: UpdatePrivacySettingsDto) {
    return this.usersService.updatePrivacySettings(user.sub, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post('me/complete-onboarding')
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Complete onboarding (finalize interests and privacy preferences)' })
  @ApiResponse({ status: 200, description: 'Onboarding completed' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async completeOnboarding(@CurrentUser() user: any, @Body() dto: CompleteOnboardingDto) {
    return this.usersService.completeOnboarding(user.sub, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post('profile')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create user profile (onboarding)' })
  @ApiResponse({ status: 201, description: 'Profile created' })
  @ApiResponse({ status: 409, description: 'Profile exists or username taken' })
  async createProfile(@CurrentUser() user: any, @Body() dto: CreateProfileDto) {
    return this.usersService.createProfile(user.sub, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('profile')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update user profile' })
  @ApiResponse({ status: 200, description: 'Profile updated' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  @ApiResponse({ status: 409, description: 'Username taken' })
  async updateProfile(@CurrentUser() user: any, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(user.sub, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post('friends/request')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Send a friend request by userId or username (Phase 5 prerequisite for chats)' })
  @ApiResponse({ status: 201, description: 'Request sent, already pending, or auto-accepted' })
  @ApiResponse({ status: 409, description: 'Already friends' })
  async sendFriendRequest(@CurrentUser() user: any, @Body() dto: SendFriendRequestDto) {
    return this.usersService.sendFriendRequest(user.sub, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post('friends/:connectionId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Accept an incoming friend request' })
  @ApiResponse({ status: 404, description: 'Friend request not found' })
  async acceptFriendRequest(@CurrentUser() user: any, @Param('connectionId') connectionId: string) {
    return this.usersService.acceptFriendRequest(user.sub, connectionId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('friends/:connectionId/reject')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Reject an incoming friend request' })
  @ApiResponse({ status: 404, description: 'Friend request not found' })
  async rejectFriendRequest(@CurrentUser() user: any, @Param('connectionId') connectionId: string) {
    return this.usersService.rejectFriendRequest(user.sub, connectionId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('friends')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List accepted friends (with privacy-filtered presence)' })
  async listFriends(@CurrentUser() user: any) {
    return this.usersService.listFriends(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('friends/requests/incoming')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List incoming pending friend requests' })
  async listIncomingFriendRequests(@CurrentUser() user: any) {
    return this.usersService.listIncomingFriendRequests(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('friends/requests/outgoing')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List my outgoing pending friend requests (Phase 7)' })
  async listOutgoingFriendRequests(@CurrentUser() user: any) {
    return this.usersService.listOutgoingFriendRequests(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('friends/requests/outgoing/:connectionId')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cancel my outgoing pending friend request (Phase 7)' })
  @ApiResponse({ status: 200, description: 'Request cancelled' })
  @ApiResponse({ status: 404, description: 'Friend request not found' })
  async cancelOutgoingFriendRequest(@CurrentUser() user: any, @Param('connectionId') connectionId: string) {
    return this.usersService.cancelOutgoingFriendRequest(user.sub, connectionId);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('recommendations')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Recommended people with explainable reasons (Phase 7)' })
  @ApiResponse({ status: 200, description: 'Ranked people cards with shared interests, mutual friends and reasons' })
  async getRecommendations(@CurrentUser() user: any, @Query() query: RecommendationsQueryDto) {
    return this.usersService.getRecommendations(user.sub, query);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('search')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Search people by username/display name, optionally filtered by interest (Phase 7)' })
  @ApiResponse({ status: 200, description: 'Matching people cards with relationship state' })
  async searchPeople(@CurrentUser() user: any, @Query() query: SearchPeopleQueryDto) {
    return this.usersService.searchPeople(user.sub, query);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('me')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete account (soft delete)' })
  @ApiResponse({ status: 200, description: 'Account marked for deletion' })
  async deleteAccount(@CurrentUser() user: any) {
    return this.usersService.deleteAccount(user.sub);
  }
}
