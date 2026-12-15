import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { UserRole } from '@prisma/client';
import {
  AssignReportDto,
  ListReportsQueryDto,
  ModerationActionDto,
  RestoreUserDto,
  UpdateReportStatusDto,
} from './dto/moderation.dto.js';
import { MODERATOR_ROLES, ModerationService } from './moderation.service.js';

@ApiTags('Moderation (admin)')
@ApiBearerAuth()
@Controller('moderation')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MODERATOR_ROLES)
export class ModerationController {
  constructor(private readonly moderationService: ModerationService) {}

  @Get('reports')
  @ApiOperation({ summary: 'List moderation cases (reports) for moderators' })
  @ApiResponse({ status: 200, description: 'Paginated reports' })
  @ApiResponse({ status: 403, description: 'Moderator role required' })
  async listReports(@Query() query: ListReportsQueryDto) {
    return this.moderationService.listReports(query);
  }

  @Get('reports/:id')
  @ApiOperation({ summary: 'Get one moderation case with its audit history' })
  async getReport(@Param('id') id: string) {
    return this.moderationService.getReport(id);
  }

  @Patch('reports/:id/assign')
  @ApiOperation({ summary: 'Assign a case to a moderator (defaults to the caller)' })
  async assignReport(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: AssignReportDto) {
    return this.moderationService.assignReport(user.sub, id, dto);
  }

  @Patch('reports/:id/status')
  @ApiOperation({ summary: 'Move a case to REVIEWING, RESOLVED, or DISMISSED (dismissals are audited)' })
  async updateReportStatus(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateReportStatusDto,
  ) {
    return this.moderationService.updateReportStatus(user.sub, id, dto);
  }

  @Post('reports/:id/actions')
  @ApiOperation({
    summary:
      'Apply a moderation action (WARN, MUTE, SUSPEND, BAN, REMOVE_CONTENT, ESCALATE). ' +
      'Guardians cannot BAN; ADMIN/ARCHITECT targets require an ARCHITECT.',
  })
  async applyAction(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: ModerationActionDto) {
    return this.moderationService.applyAction(user.sub, id, dto);
  }

  @Post('users/:userId/restore')
  @ApiOperation({ summary: 'Clear ban/suspension/restriction for a user (audited as RESTORE)' })
  async restoreUser(@CurrentUser() user: any, @Param('userId') userId: string, @Body() dto: RestoreUserDto) {
    return this.moderationService.restoreUser(user.sub, userId, dto);
  }
}
