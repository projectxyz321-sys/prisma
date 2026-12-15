import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { CreateReportDto } from './dto/report.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Report a user, post, comment, or message' })
  @ApiResponse({ status: 201, description: 'Report created' })
  @ApiResponse({ status: 400, description: 'Invalid target, reason, or self-report' })
  @ApiResponse({ status: 404, description: 'Target not found' })
  @ApiResponse({ status: 409, description: 'Already reported and still under review' })
  @ApiResponse({ status: 429, description: 'Report rate limit reached' })
  async createReport(@CurrentUser() user: any, @Body() dto: CreateReportDto) {
    return this.reportsService.createReport(user.sub, dto);
  }

  @Get('me')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'List the signed-in user’s submitted reports' })
  async listMyReports(@CurrentUser() user: any, @Query('limit') limit?: string) {
    return this.reportsService.listMyReports(user.sub, limit ? Number(limit) : undefined);
  }
}
