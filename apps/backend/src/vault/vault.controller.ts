import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { VaultArchitectGuard } from './guards/vault-architect.guard.js';
import { VaultService, type VaultRequestContext } from './vault.service.js';
import {
  CreateRestrictionDto,
  ListAuditLogsQueryDto,
  ListRestrictionsQueryDto,
  ListRoleChangesQueryDto,
  ListSecurityEventsQueryDto,
  RevokeRestrictionDto,
  SecurityCaseFileQueryDto,
} from './dto/vault.dto.js';

@ApiTags('Architect Vault')
@ApiBearerAuth()
@Controller('vault')
@UseGuards(JwtAuthGuard, VaultArchitectGuard, RolesGuard)
@Roles(UserRole.ARCHITECT)
export class VaultController {
  constructor(private readonly vaultService: VaultService) {}

  @Get('audit-logs')
  @ApiOperation({
    summary:
      'List audit-log history with actor/action/target/date filters and offset pagination. ' +
      'ARCHITECT only. Every read writes a VAULT_ACCESS audit and security event.',
  })
  @ApiResponse({ status: 200, description: 'Paginated audit entries' })
  @ApiResponse({ status: 400, description: 'Invalid cursor or date filter' })
  @ApiResponse({ status: 403, description: 'ARCHITECT required' })
  async listAuditLogs(
    @CurrentUser() user: any,
    @Req() req: any,
    @Query() query: ListAuditLogsQueryDto,
  ) {
    return this.vaultService.listAuditLogs(user.sub, query, this.context(req));
  }

  @Get('security-events')
  @ApiOperation({
    summary:
      'List security events with event type/actor/target/device/date filters and offset pagination. ' +
      'ARCHITECT only. Every read writes a VAULT_ACCESS audit and security event.',
  })
  @ApiResponse({ status: 200, description: 'Paginated security events' })
  @ApiResponse({ status: 400, description: 'Invalid cursor or date filter' })
  @ApiResponse({ status: 403, description: 'ARCHITECT required' })
  async listSecurityEvents(
    @CurrentUser() user: any,
    @Req() req: any,
    @Query() query: ListSecurityEventsQueryDto,
  ) {
    return this.vaultService.listSecurityEvents(
      user.sub,
      query,
      this.context(req),
    );
  }

  @Get('role-changes')
  @ApiOperation({
    summary:
      'List global role changes from GlobalRoleChange with actor/target/role/date filters and offset pagination. ' +
      'ARCHITECT only. Every read writes a VAULT_ACCESS audit and security event.',
  })
  @ApiResponse({ status: 200, description: 'Paginated role changes' })
  @ApiResponse({ status: 400, description: 'Invalid cursor or date filter' })
  @ApiResponse({ status: 403, description: 'ARCHITECT required' })
  async listRoleChanges(
    @CurrentUser() user: any,
    @Req() req: any,
    @Query() query: ListRoleChangesQueryDto,
  ) {
    return this.vaultService.listRoleChanges(
      user.sub,
      query,
      this.context(req),
    );
  }

  @Get('restrictions')
  @ApiOperation({
    summary:
      'List IP/device restrictions with user/active/IP/device/creator/date filters and offset pagination. ' +
      'ARCHITECT only. Every read writes a VAULT_ACCESS audit and security event.',
  })
  @ApiResponse({ status: 200, description: 'Paginated restrictions' })
  @ApiResponse({ status: 400, description: 'Invalid cursor or date filter' })
  @ApiResponse({ status: 403, description: 'ARCHITECT required' })
  async listRestrictions(
    @CurrentUser() user: any,
    @Req() req: any,
    @Query() query: ListRestrictionsQueryDto,
  ) {
    return this.vaultService.listRestrictions(
      user.sub,
      query,
      this.context(req),
    );
  }

  @Post('restrictions')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Create an IP/device/user restriction. Requires at least one target, a reason, and an optional future expiry. ' +
      'ARCHITECT only. Writes the restriction plus VAULT_ACCESS and VAULT_RESTRICTION_CREATE audit/security events atomically.',
  })
  @ApiResponse({ status: 201, description: 'Restriction created' })
  @ApiResponse({
    status: 400,
    description: 'Missing target, blank reason, or invalid expiry',
  })
  @ApiResponse({ status: 403, description: 'ARCHITECT required' })
  @ApiResponse({ status: 404, description: 'Target user not found' })
  async createRestriction(
    @CurrentUser() user: any,
    @Req() req: any,
    @Body() dto: CreateRestrictionDto,
  ) {
    return this.vaultService.createRestriction(
      user.sub,
      dto,
      this.context(req),
    );
  }

  @Post('restrictions/:id/revoke')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Revoke an active IP/device restriction. Requires a reason. ' +
      'ARCHITECT only. Writes the revocation plus VAULT_ACCESS and VAULT_RESTRICTION_REVOKE audit/security events atomically.',
  })
  @ApiResponse({ status: 200, description: 'Restriction revoked' })
  @ApiResponse({ status: 400, description: 'Blank reason' })
  @ApiResponse({ status: 403, description: 'ARCHITECT required' })
  @ApiResponse({ status: 404, description: 'Restriction not found' })
  @ApiResponse({ status: 409, description: 'Restriction already revoked' })
  async revokeRestriction(
    @CurrentUser() user: any,
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: RevokeRestrictionDto,
  ) {
    return this.vaultService.revokeRestriction(
      user.sub,
      id,
      dto,
      this.context(req),
    );
  }

  @Get('users/:id/security-file')
  @ApiOperation({
    summary:
      'Build a curated security case file for a user: profile summary, counts, and recent audit logs, security events, role changes, and restrictions. ' +
      'ARCHITECT only. Excludes email, tokens, sessions, device tokens, message content, and profile content. ' +
      'Every read writes a VAULT_ACCESS audit and security event.',
  })
  @ApiResponse({ status: 200, description: 'Curated security case file' })
  @ApiResponse({ status: 400, description: 'Invalid per-category limit' })
  @ApiResponse({ status: 403, description: 'ARCHITECT required' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async securityFile(
    @CurrentUser() user: any,
    @Req() req: any,
    @Param('id') id: string,
    @Query() query: SecurityCaseFileQueryDto,
  ) {
    return this.vaultService.getSecurityCaseFile(
      user.sub,
      id,
      query,
      this.context(req),
    );
  }

  private context(req: any): VaultRequestContext {
    return {
      ipAddress: req?.ip,
      userAgent: req?.headers?.['user-agent'],
      deviceId: req?.headers?.['x-device-id'],
    };
  }
}
