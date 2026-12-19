import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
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
import { AdminService } from './admin.service.js';
import { ListUsersQueryDto, UpdateUserRoleDto } from './dto/admin.dto.js';

@ApiTags('Admin (role management)')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.ARCHITECT)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('users')
  @ApiOperation({
    summary:
      'List users with search, role/status filters, and offset pagination',
  })
  @ApiResponse({ status: 200, description: 'Paginated user summaries' })
  @ApiResponse({ status: 400, description: 'Invalid cursor or filter' })
  @ApiResponse({ status: 403, description: 'ADMIN or ARCHITECT required' })
  async listUsers(@Query() query: ListUsersQueryDto) {
    return this.adminService.listUsers(query);
  }

  @Get('users/:id')
  @ApiOperation({
    summary:
      'Get a user with profile, community memberships, and active IP/device restrictions',
  })
  @ApiResponse({
    status: 200,
    description:
      'User detail (no role-change history; that is ARCHITECT Vault only)',
  })
  @ApiResponse({ status: 403, description: 'ADMIN or ARCHITECT required' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async getUser(@Param('id') id: string) {
    return this.adminService.getUser(id);
  }

  @Patch('users/:id/role')
  @ApiOperation({
    summary:
      'Change a user global role. ADMIN cannot assign/modify ADMIN/ARCHITECT; ' +
      'self and no-op changes are rejected; the last ARCHITECT cannot be removed. ' +
      'Every change bumps tokenVersion and writes GlobalRoleChange, AuditLog, and SecurityEvent.',
  })
  @ApiResponse({ status: 200, description: 'Role changed' })
  @ApiResponse({ status: 400, description: 'Invalid input or expiresAt usage' })
  @ApiResponse({
    status: 403,
    description: 'Insufficient role or target protection',
  })
  @ApiResponse({ status: 404, description: 'User not found' })
  @ApiResponse({
    status: 409,
    description: 'Self/no-op change or last ARCHITECT',
  })
  async changeUserRole(
    @CurrentUser() user: any,
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateUserRoleDto,
  ) {
    return this.adminService.changeUserRole(user.sub, id, dto, {
      ipAddress: req?.ip,
      userAgent: req?.headers?.['user-agent'],
      deviceId: req?.headers?.['x-device-id'],
    });
  }
}
