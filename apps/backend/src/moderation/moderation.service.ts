import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ActionType,
  ModerationSeverity,
  ReportStatus,
  ReportTargetType,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import type {
  AssignReportDto,
  ListReportsQueryDto,
  ModerationActionDto,
  RestoreUserDto,
  UpdateReportStatusDto,
} from './dto/moderation.dto.js';

export const MODERATOR_ROLES: UserRole[] = [UserRole.GUARDIAN, UserRole.ADMIN, UserRole.ARCHITECT];

const CLOSED_STATUSES: ReportStatus[] = [ReportStatus.RESOLVED, ReportStatus.DISMISSED];
const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 50;
const EXCERPT_LENGTH = 200;

const SEVERITY_LADDER: ModerationSeverity[] = [
  ModerationSeverity.LOW,
  ModerationSeverity.MEDIUM,
  ModerationSeverity.HIGH,
  ModerationSeverity.CRITICAL,
];

@Injectable()
export class ModerationService {
  constructor(private readonly prisma: PrismaService) {}

  async listReports(query: ListReportsQueryDto) {
    const limit = Math.min(Math.max(Math.floor(query.limit ?? DEFAULT_PAGE_LIMIT) || DEFAULT_PAGE_LIMIT, 1), MAX_PAGE_LIMIT);
    if (query.cursor) {
      const cursorRow = await this.prisma.report.findUnique({
        where: { id: query.cursor },
        select: { id: true },
      });
      if (!cursorRow) {
        throw new BadRequestException('Invalid pagination cursor.');
      }
    }

    const rows = await this.prisma.report.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.targetType ? { targetType: query.targetType } : {}),
      },
      include: {
        reporter: {
          select: {
            id: true,
            profile: { select: { username: true, displayName: true } },
          },
        },
        _count: { select: { actions: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const reports = await Promise.all(page.map((row: any) => this.toReportView(row)));
    return {
      reports,
      nextCursor: hasMore ? page[page.length - 1].id : null,
    };
  }

  async getReport(reportId: string) {
    const row = await this.prisma.report.findUnique({
      where: { id: reportId },
      include: {
        reporter: {
          select: {
            id: true,
            profile: { select: { username: true, displayName: true } },
          },
        },
        actions: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            moderatorId: true,
            actionType: true,
            targetType: true,
            targetId: true,
            reason: true,
            expiresAt: true,
            createdAt: true,
          },
        },
      },
    });
    if (!row) {
      throw new NotFoundException('Report not found.');
    }
    return this.toReportView(row, true);
  }

  async assignReport(moderatorId: string, reportId: string, dto: AssignReportDto) {
    const report = await this.findReportOrThrow(reportId);
    this.assertReportOpen(report);

    const assigneeId = dto.assigneeId ?? moderatorId;
    const assignee = await this.prisma.user.findUnique({
      where: { id: assigneeId },
      select: { id: true, role: true },
    });
    if (!assignee) {
      throw new NotFoundException('Assignee not found.');
    }
    if (!MODERATOR_ROLES.includes(assignee.role)) {
      throw new BadRequestException('Assignee must be a moderator.');
    }

    const updated = await this.prisma.report.update({
      where: { id: reportId },
      data: {
        assignedToId: assigneeId,
        reviewedBy: moderatorId,
        reviewedAt: new Date(),
        status: ReportStatus.REVIEWING,
      },
      include: {
        reporter: {
          select: {
            id: true,
            profile: { select: { username: true, displayName: true } },
          },
        },
      },
    });
    return this.toReportView(updated);
  }

  async updateReportStatus(moderatorId: string, reportId: string, dto: UpdateReportStatusDto) {
    const report = await this.findReportOrThrow(reportId);
    this.assertReportOpen(report);
    const status = dto.status as ReportStatus;

    const updated = await this.prisma.$transaction(async (tx: any) => {
      if (status === ReportStatus.DISMISSED) {
        await tx.moderationAction.create({
          data: {
            reportId: report.id,
            moderatorId,
            actionType: ActionType.DISMISS,
            targetId: report.targetId,
            targetType: report.targetType,
            reason: dto.reason?.trim() ? dto.reason.trim() : 'Dismissed during review',
          },
        });
      }
      return tx.report.update({
        where: { id: reportId },
        data: { status, reviewedBy: moderatorId, reviewedAt: new Date() },
        include: {
          reporter: {
            select: {
              id: true,
              profile: { select: { username: true, displayName: true } },
            },
          },
        },
      });
    });
    return this.toReportView(updated);
  }

  async applyAction(moderatorId: string, reportId: string, dto: ModerationActionDto) {
    const report = await this.findReportOrThrow(reportId);
    this.assertReportOpen(report);
    const actionType = dto.actionType as ActionType;
    const target = await this.resolveTarget(report);

    const moderatorRole = await this.loadRoleOrThrow(moderatorId);
    await this.assertCanModerateTarget(moderatorRole, moderatorId, target.targetUserId, true);
    if (actionType === ActionType.BAN && moderatorRole === UserRole.GUARDIAN) {
      throw new ForbiddenException('Guardians cannot permanently ban accounts.');
    }
    if (actionType === ActionType.REMOVE_CONTENT && report.targetType === ReportTargetType.USER) {
      throw new BadRequestException('REMOVE_CONTENT is not valid for user reports.');
    }

    const now = new Date();
    let expiresAt: Date | null = null;
    if (actionType === ActionType.SUSPEND) {
      if (!dto.durationDays) {
        throw new BadRequestException('durationDays is required for suspension.');
      }
      expiresAt = new Date(now.getTime() + dto.durationDays * 24 * 60 * 60 * 1000);
    }
    if (actionType === ActionType.MUTE) {
      expiresAt = new Date(now.getTime() + (dto.durationDays ?? 7) * 24 * 60 * 60 * 1000);
    }

    const needsExistingUser =
      actionType === ActionType.WARN ||
      actionType === ActionType.MUTE ||
      actionType === ActionType.SUSPEND ||
      actionType === ActionType.BAN;
    const targetUser = target.targetUserId
      ? await this.prisma.user.findUnique({
          where: { id: target.targetUserId },
          select: { id: true },
        })
      : null;
    if (needsExistingUser && !targetUser) {
      throw new BadRequestException('Target user no longer exists.');
    }

    const escalate = actionType === ActionType.ESCALATE;
    const result = await this.prisma.$transaction(async (tx: any) => {
      if (actionType === ActionType.REMOVE_CONTENT) {
        await this.removeContent(tx, report);
      }
      if (targetUser) {
        if (actionType === ActionType.MUTE) {
          await tx.user.update({
            where: { id: targetUser.id },
            data: { restrictedUntil: expiresAt },
          });
        }
        if (actionType === ActionType.SUSPEND) {
          await tx.user.update({
            where: { id: targetUser.id },
            data: { suspendedUntil: expiresAt, tokenVersion: { increment: 1 } },
          });
        }
        if (actionType === ActionType.BAN) {
          await tx.user.update({
            where: { id: targetUser.id },
            data: {
              isBanned: true,
              bannedReason: dto.reason,
              suspendedUntil: null,
              tokenVersion: { increment: 1 },
            },
          });
        }
      }

      const action = await tx.moderationAction.create({
        data: {
          reportId: report.id,
          moderatorId,
          actionType,
          targetId: report.targetId,
          targetType: report.targetType,
          reason: dto.reason,
          expiresAt,
        },
        select: {
          id: true,
          moderatorId: true,
          actionType: true,
          targetType: true,
          targetId: true,
          reason: true,
          expiresAt: true,
          createdAt: true,
        },
      });

      const updatedReport = await tx.report.update({
        where: { id: report.id },
        data: escalate
          ? {
              severity: this.nextSeverity(report.severity),
              status: ReportStatus.REVIEWING,
              reviewedBy: moderatorId,
              reviewedAt: now,
            }
          : {
              status: ReportStatus.RESOLVED,
              reviewedBy: moderatorId,
              reviewedAt: now,
            },
        include: {
          reporter: {
            select: {
              id: true,
              profile: { select: { username: true, displayName: true } },
            },
          },
        },
      });
      return { action, reportRow: updatedReport };
    });

    return {
      action: result.action,
      report: await this.toReportView(result.reportRow),
    };
  }

  async restoreUser(moderatorId: string, userId: string, dto: RestoreUserDto) {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!target) {
      throw new NotFoundException('User not found.');
    }
    const moderatorRole = await this.loadRoleOrThrow(moderatorId);
    await this.assertCanModerateTarget(moderatorRole, moderatorId, userId, true);

    const restored = await this.prisma.$transaction(async (tx: any) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: {
          isBanned: false,
          bannedReason: null,
          suspendedUntil: null,
          restrictedUntil: null,
        },
        select: { id: true, role: true, isBanned: true, suspendedUntil: true, restrictedUntil: true },
      });
      const action = await tx.moderationAction.create({
        data: {
          reportId: null,
          moderatorId,
          actionType: ActionType.RESTORE,
          targetId: userId,
          targetType: ReportTargetType.USER,
          reason: dto.reason,
        },
        select: { id: true, actionType: true, reason: true, createdAt: true },
      });
      return { user, action };
    });
    return restored;
  }

  private async findReportOrThrow(reportId: string) {
    const report = await this.prisma.report.findUnique({ where: { id: reportId } });
    if (!report) {
      throw new NotFoundException('Report not found.');
    }
    return report;
  }

  private assertReportOpen(report: { status: ReportStatus }) {
    if (CLOSED_STATUSES.includes(report.status)) {
      throw new ConflictException('This report is already closed.');
    }
  }

  private async loadRoleOrThrow(userId: string): Promise<UserRole> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!user) {
      throw new ForbiddenException('Moderator role required.');
    }
    return user.role;
  }

  /**
   * Self-moderation is never allowed. Accounts with ADMIN/ARCHITECT
   * roles can only be actioned by an ARCHITECT.
   */
  private async assertCanModerateTarget(
    moderatorRole: UserRole,
    moderatorId: string,
    targetUserId: string | null,
    loadTargetRole: boolean,
  ) {
    if (!targetUserId) return;
    if (targetUserId === moderatorId) {
      throw new ForbiddenException('You cannot moderate yourself or your own content.');
    }
    if (!loadTargetRole) return;
    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { role: true },
    });
    if (
      target &&
      (target.role === UserRole.ADMIN || target.role === UserRole.ARCHITECT) &&
      moderatorRole !== UserRole.ARCHITECT
    ) {
      throw new ForbiddenException('Only an architect can take action on this account.');
    }
  }

  private nextSeverity(current: ModerationSeverity): ModerationSeverity {
    const index = SEVERITY_LADDER.indexOf(current);
    return SEVERITY_LADDER[Math.min(index + 1, SEVERITY_LADDER.length - 1)];
  }

  private async removeContent(tx: any, report: { targetType: ReportTargetType; targetId: string }) {
    const now = new Date();
    switch (report.targetType) {
      case ReportTargetType.POST:
        await tx.post.updateMany({
          where: { id: report.targetId, deletedAt: null },
          data: { deletedAt: now },
        });
        return;
      case ReportTargetType.COMMENT:
        await tx.comment.updateMany({
          where: { id: report.targetId, deletedAt: null },
          data: { deletedAt: now },
        });
        return;
      case ReportTargetType.MESSAGE:
        await tx.message.deleteMany({ where: { id: report.targetId } });
        return;
      default:
        throw new BadRequestException('REMOVE_CONTENT is not supported for this target type.');
    }
  }

  private async resolveTarget(report: {
    targetType: ReportTargetType;
    targetId: string;
  }): Promise<{ targetUserId: string | null; excerpt: string | null }> {
    switch (report.targetType) {
      case ReportTargetType.USER: {
        const user = await this.prisma.user.findUnique({
          where: { id: report.targetId },
          select: {
            id: true,
            profile: { select: { username: true, displayName: true } },
          },
        });
        return {
          targetUserId: user?.id ?? report.targetId,
          excerpt: user?.profile
            ? `@${user.profile.username ?? 'unknown'}${user.profile.displayName ? ` (${user.profile.displayName})` : ''}`
            : null,
        };
      }
      case ReportTargetType.POST: {
        const post = await this.prisma.post.findUnique({
          where: { id: report.targetId },
          select: { authorId: true, content: true },
        });
        return {
          targetUserId: post?.authorId ?? null,
          excerpt: post?.content ? post.content.slice(0, EXCERPT_LENGTH) : null,
        };
      }
      case ReportTargetType.COMMENT: {
        const comment = await this.prisma.comment.findUnique({
          where: { id: report.targetId },
          select: { authorId: true, content: true },
        });
        return {
          targetUserId: comment?.authorId ?? null,
          excerpt: comment?.content ? comment.content.slice(0, EXCERPT_LENGTH) : null,
        };
      }
      case ReportTargetType.MESSAGE: {
        const message = await this.prisma.message.findUnique({
          where: { id: report.targetId },
          select: { senderId: true, content: true },
        });
        return {
          targetUserId: message?.senderId ?? null,
          excerpt: message?.content ? message.content.slice(0, EXCERPT_LENGTH) : null,
        };
      }
      default:
        return { targetUserId: null, excerpt: null };
    }
  }

  private async toReportView(row: any, withActions = false) {
    const target = await this.resolveTarget(row);
    const view: any = {
      id: row.id,
      targetType: row.targetType,
      targetId: row.targetId,
      targetUserId: target.targetUserId,
      targetExcerpt: target.excerpt,
      reason: row.reason,
      description: row.description,
      status: row.status,
      severity: row.severity,
      reporter: {
        id: row.reporter?.id ?? row.reporterId,
        username: row.reporter?.profile?.username ?? null,
        displayName: row.reporter?.profile?.displayName ?? null,
      },
      assignedToId: row.assignedToId ?? null,
      reviewedBy: row.reviewedBy ?? null,
      reviewedAt: row.reviewedAt ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      actionsCount: row._count?.actions ?? row.actions?.length ?? 0,
    };
    if (withActions) {
      view.actions = row.actions ?? [];
    }
    return view;
  }
}
