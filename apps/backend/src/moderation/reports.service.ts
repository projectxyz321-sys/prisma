import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ModerationSeverity } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import type { CreateReportDto } from './dto/report.dto.js';
import type { ReportReason } from './dto/report.dto.js';

export const REPORT_HOURLY_LIMIT = 20;
const OPEN_STATUSES = ['OPEN', 'REVIEWING'] as const;

const SEVERITY_BY_REASON: Record<ReportReason, ModerationSeverity> = {
  SELF_HARM: ModerationSeverity.CRITICAL,
  VIOLENT_CONTENT: ModerationSeverity.HIGH,
  HATE_SPEECH: ModerationSeverity.HIGH,
  PRIVATE_INFO: ModerationSeverity.HIGH,
  SEXUAL_CONTENT: ModerationSeverity.MEDIUM,
  HARASSMENT: ModerationSeverity.MEDIUM,
  IMPERSONATION: ModerationSeverity.MEDIUM,
  SPAM: ModerationSeverity.LOW,
  OTHER: ModerationSeverity.LOW,
};

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async createReport(reporterId: string, dto: CreateReportDto) {
    const ownerId = await this.resolveTargetOwnerId(dto.targetType, dto.targetId);
    if (ownerId === reporterId) {
      throw new BadRequestException('You cannot report yourself or your own content.');
    }

    const duplicate = await this.prisma.report.findFirst({
      where: {
        reporterId,
        targetType: dto.targetType as any,
        targetId: dto.targetId,
        status: { in: [...OPEN_STATUSES] },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException('You have already reported this. Our moderation team is reviewing it.');
    }

    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recentCount = await this.prisma.report.count({
      where: { reporterId, createdAt: { gte: hourAgo } },
    });
    if (recentCount >= REPORT_HOURLY_LIMIT) {
      throw new HttpException('Report limit reached. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const created = await this.prisma.report.create({
      data: {
        reporterId,
        targetType: dto.targetType as any,
        targetId: dto.targetId,
        reason: dto.reason,
        description: dto.description?.trim() ? dto.description.trim() : null,
        severity: SEVERITY_BY_REASON[dto.reason as ReportReason] ?? ModerationSeverity.LOW,
      },
      select: {
        id: true,
        targetType: true,
        targetId: true,
        reason: true,
        description: true,
        status: true,
        severity: true,
        createdAt: true,
      },
    });
    return created;
  }

  async listMyReports(reporterId: string, limitRaw?: number) {
    const limit = Math.min(Math.max(Math.floor(limitRaw ?? 20) || 20, 1), 50);
    const rows = await this.prisma.report.findMany({
      where: { reporterId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: {
        id: true,
        targetType: true,
        targetId: true,
        reason: true,
        description: true,
        status: true,
        severity: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return { reports: rows };
  }

  /** Returns the owning user's id for a report target, or throws 404. */
  private async resolveTargetOwnerId(targetType: string, targetId: string): Promise<string> {
    switch (targetType) {
      case 'USER': {
        const user = await this.prisma.user.findUnique({
          where: { id: targetId },
          select: { id: true },
        });
        if (!user) throw new NotFoundException('User not found.');
        return user.id;
      }
      case 'POST': {
        const post = await this.prisma.post.findUnique({
          where: { id: targetId },
          select: { authorId: true, deletedAt: true },
        });
        if (!post || post.deletedAt) throw new NotFoundException('Post not found.');
        return post.authorId;
      }
      case 'COMMENT': {
        const comment = await this.prisma.comment.findUnique({
          where: { id: targetId },
          select: { authorId: true, deletedAt: true },
        });
        if (!comment || comment.deletedAt) throw new NotFoundException('Comment not found.');
        return comment.authorId;
      }
      case 'MESSAGE': {
        const message = await this.prisma.message.findUnique({
          where: { id: targetId },
          select: { senderId: true },
        });
        if (!message) throw new NotFoundException('Message not found.');
        return message.senderId;
      }
      default:
        throw new BadRequestException('Unsupported report target type.');
    }
  }
}
