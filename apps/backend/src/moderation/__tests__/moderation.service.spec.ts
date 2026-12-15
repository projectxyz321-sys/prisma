import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ModerationService } from '../moderation.service.js';

const now = new Date('2026-12-15T10:00:00.000Z');

function baseReport(overrides: any = {}) {
  return {
    id: 'report-1',
    reporterId: 'reporter-1',
    targetType: 'POST',
    targetId: 'post-1',
    reason: 'SPAM',
    description: null,
    status: 'OPEN',
    severity: 'LOW',
    reviewedBy: null,
    reviewedAt: null,
    assignedToId: null,
    createdAt: now,
    updatedAt: now,
    reporter: { id: 'reporter-1', profile: { username: 'reporter', displayName: 'Reporter' } },
    ...overrides,
  };
}

function makeService() {
  const prisma: any = {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(async (args: any) => ({
        id: args.where.id,
        role: 'USER',
        isBanned: false,
        suspendedUntil: null,
        restrictedUntil: null,
        ...args.data,
      })),
    },
    report: {
      findUnique: vi.fn(async () => baseReport()),
      findMany: vi.fn(async () => []),
      update: vi.fn(async (args: any) => ({
        ...baseReport(),
        ...args.data,
        reporter: { id: 'reporter-1', profile: { username: 'reporter', displayName: 'Reporter' } },
      })),
    },
    moderationAction: {
      create: vi.fn(async (args: any) => ({
        id: 'action-1',
        ...args.data,
        createdAt: now,
      })),
    },
    post: {
      findUnique: vi.fn(async () => ({ authorId: 'author-1', content: 'buy my stuff' })),
      updateMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(async () => ({})),
    },
    comment: {
      findUnique: vi.fn(async () => ({ authorId: 'author-1', content: 'spammy comment' })),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    message: {
      findUnique: vi.fn(async () => ({ senderId: 'author-1', content: 'spammy message' })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    $transaction: vi.fn(async (fn: any) => fn(prisma)),
  };
  const service = new ModerationService(prisma);
  return { service, prisma };
}

/** Maps user ids to roles for all findUnique selects in the service. */
function mockUsers(prisma: any, roles: Record<string, string>) {
  prisma.user.findUnique.mockImplementation(async (args: any) => {
    const id = args.where.id;
    if (!(id in roles)) return null;
    return { id, role: roles[id] };
  });
}

describe('ModerationService (Phase 6)', () => {
  describe('listReports', () => {
    it('rejects an invalid cursor', async () => {
      const { service, prisma } = makeService();
      prisma.report.findUnique.mockResolvedValue(null);
      await expect(service.listReports({ cursor: 'missing' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('shapes reports with reporter and target summary', async () => {
      const { service, prisma } = makeService();
      prisma.report.findMany.mockResolvedValue([{ ...baseReport(), _count: { actions: 2 } }]);
      const result = await service.listReports({});
      expect(result.nextCursor).toBeNull();
      expect(result.reports).toHaveLength(1);
      expect(result.reports[0]).toMatchObject({
        id: 'report-1',
        targetUserId: 'author-1',
        targetExcerpt: 'buy my stuff',
        reporter: { username: 'reporter' },
        actionsCount: 2,
      });
    });
  });

  describe('assignReport', () => {
    it('assigns to the caller by default and moves to REVIEWING', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'ADMIN' });
      await service.assignReport('mod-1', 'report-1', {});
      expect(prisma.report.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ assignedToId: 'mod-1', status: 'REVIEWING' }),
        }),
      );
    });

    it('rejects assigning to a non-moderator', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'ADMIN', 'u9': 'ELITE' });
      await expect(service.assignReport('mod-1', 'report-1', { assigneeId: 'u9' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('conflicts when the report is already closed', async () => {
      const { service, prisma } = makeService();
      prisma.report.findUnique.mockResolvedValue(baseReport({ status: 'RESOLVED' }));
      await expect(service.assignReport('mod-1', 'report-1', {})).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('updateReportStatus', () => {
    it('audits dismissals with a DISMISS action', async () => {
      const { service, prisma } = makeService();
      await service.updateReportStatus('mod-1', 'report-1', { status: 'DISMISSED', reason: 'Not a violation' });
      expect(prisma.moderationAction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ actionType: 'DISMISS', reason: 'Not a violation' }),
        }),
      );
      expect(prisma.report.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'DISMISSED' }) }),
      );
    });

    it('does not audit plain resolutions', async () => {
      const { service, prisma } = makeService();
      await service.updateReportStatus('mod-1', 'report-1', { status: 'RESOLVED' });
      expect(prisma.moderationAction.create).not.toHaveBeenCalled();
    });
  });

  describe('applyAction', () => {
    const warnDto = { actionType: 'WARN', reason: 'Please review the rules' };

    it('warns and resolves the report', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'ADMIN', 'author-1': 'USER' });
      const result = await service.applyAction('mod-1', 'report-1', warnDto);
      expect(result.action.actionType).toBe('WARN');
      expect(prisma.report.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'RESOLVED' }) }),
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('forbids guardians from banning', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'GUARDIAN', 'author-1': 'USER' });
      await expect(
        service.applyAction('mod-1', 'report-1', { actionType: 'BAN', reason: 'Severe abuse' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('bans with token revocation when an admin acts', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'ADMIN', 'author-1': 'USER' });
      await service.applyAction('mod-1', 'report-1', { actionType: 'BAN', reason: 'Severe abuse' });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'author-1' },
        data: expect.objectContaining({
          isBanned: true,
          bannedReason: 'Severe abuse',
          tokenVersion: { increment: 1 },
        }),
      });
    });

    it('requires durationDays for suspension and sets suspendedUntil', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'ADMIN', 'author-1': 'USER' });
      await expect(
        service.applyAction('mod-1', 'report-1', { actionType: 'SUSPEND', reason: 'Cooling off' }),
      ).rejects.toBeInstanceOf(BadRequestException);

      await service.applyAction('mod-1', 'report-1', {
        actionType: 'SUSPEND',
        reason: 'Cooling off',
        durationDays: 3,
      });
      const call = prisma.user.update.mock.calls.at(-1)[0];
      expect(call.data.suspendedUntil).toBeInstanceOf(Date);
      expect(call.data.suspendedUntil.getTime()).toBeGreaterThan(Date.now());
      expect(call.data.tokenVersion).toEqual({ increment: 1 });
    });

    it('mutes with a default 7-day restriction', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'GUARDIAN', 'author-1': 'USER' });
      const before = Date.now();
      await service.applyAction('mod-1', 'report-1', { actionType: 'MUTE', reason: 'Posting limits' });
      const call = prisma.user.update.mock.calls.at(-1)[0];
      expect(call.data.restrictedUntil.getTime()).toBeGreaterThanOrEqual(before + 6 * 24 * 3600 * 1000);
      expect(call.data.restrictedUntil.getTime()).toBeLessThanOrEqual(Date.now() + 8 * 24 * 3600 * 1000);
    });

    it('remove-content soft-deletes the target post', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'GUARDIAN', 'author-1': 'USER' });
      await service.applyAction('mod-1', 'report-1', { actionType: 'REMOVE_CONTENT', reason: 'Spam' });
      expect(prisma.post.updateMany).toHaveBeenCalledWith({
        where: { id: 'post-1', deletedAt: null },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('rejects REMOVE_CONTENT on user reports', async () => {
      const { service, prisma } = makeService();
      prisma.report.findUnique.mockResolvedValue(baseReport({ targetType: 'USER', targetId: 'author-1' }));
      prisma.user.findUnique.mockImplementation(async (args: any) => {
        const roles: Record<string, string> = { 'mod-1': 'ADMIN', 'author-1': 'USER' };
        const id = args.where.id;
        return id in roles ? { id, role: roles[id], profile: { username: 'a', displayName: 'A' } } : null;
      });
      await expect(
        service.applyAction('mod-1', 'report-1', { actionType: 'REMOVE_CONTENT', reason: 'Spam' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('escalates severity and keeps the case open', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'GUARDIAN', 'author-1': 'USER' });
      const result = await service.applyAction('mod-1', 'report-1', { actionType: 'ESCALATE', reason: 'Needs senior review' });
      expect(prisma.report.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ severity: 'MEDIUM', status: 'REVIEWING' }),
        }),
      );
      expect(result.report.severity).toBeDefined();
    });

    it('caps escalation at CRITICAL', async () => {
      const { service, prisma } = makeService();
      prisma.report.findUnique.mockResolvedValue(baseReport({ severity: 'CRITICAL' }));
      mockUsers(prisma, { 'mod-1': 'GUARDIAN', 'author-1': 'USER' });
      await service.applyAction('mod-1', 'report-1', { actionType: 'ESCALATE', reason: 'Worst case' });
      expect(prisma.report.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ severity: 'CRITICAL' }) }),
      );
    });

    it('forbids moderating yourself', async () => {
      const { service, prisma } = makeService();
      prisma.post.findUnique.mockResolvedValue({ authorId: 'mod-1', content: 'mine' });
      mockUsers(prisma, { 'mod-1': 'ADMIN' });
      await expect(service.applyAction('mod-1', 'report-1', warnDto)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('forbids non-architects from actioning ADMIN targets', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'ADMIN', 'author-1': 'ADMIN' });
      await expect(service.applyAction('mod-1', 'report-1', warnDto)).rejects.toBeInstanceOf(ForbiddenException);

      mockUsers(prisma, { 'mod-1': 'ARCHITECT', 'author-1': 'ADMIN' });
      const result = await service.applyAction('mod-1', 'report-1', warnDto);
      expect(result.action.actionType).toBe('WARN');
    });

    it('conflicts on closed reports', async () => {
      const { service, prisma } = makeService();
      prisma.report.findUnique.mockResolvedValue(baseReport({ status: 'DISMISSED' }));
      await expect(service.applyAction('mod-1', 'report-1', warnDto)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('restoreUser', () => {
    it('clears ban/suspension/restriction and audits RESTORE', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'ADMIN', 'author-1': 'USER' });
      const result = await service.restoreUser('mod-1', 'author-1', { reason: 'Appeal accepted' });
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'author-1' },
          data: { isBanned: false, bannedReason: null, suspendedUntil: null, restrictedUntil: null },
        }),
      );
      expect(prisma.moderationAction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ actionType: 'RESTORE', reportId: null, targetType: 'USER' }),
        }),
      );
      expect(result.user.isBanned).toBe(false);
    });

    it('404s for missing users', async () => {
      const { service, prisma } = makeService();
      mockUsers(prisma, { 'mod-1': 'ADMIN' });
      await expect(service.restoreUser('mod-1', 'ghost', { reason: 'x' })).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
