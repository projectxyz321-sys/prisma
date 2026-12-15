import { BadRequestException, ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ReportsService } from '../reports.service.js';

function makeService() {
  const prisma: any = {
    user: { findUnique: vi.fn(async () => ({ id: 'u2' })) },
    post: { findUnique: vi.fn(async () => ({ authorId: 'u2', deletedAt: null })) },
    comment: { findUnique: vi.fn(async () => ({ authorId: 'u2', deletedAt: null })) },
    message: { findUnique: vi.fn(async () => ({ senderId: 'u2' })) },
    report: {
      findFirst: vi.fn(async () => null),
      count: vi.fn(async () => 0),
      create: vi.fn(async (args: any) => ({ id: 'report-1', ...args.data, status: 'OPEN', createdAt: new Date() })),
      findMany: vi.fn(async () => []),
    },
  };
  const service = new ReportsService(prisma);
  return { service, prisma };
}

const baseDto = { targetType: 'USER', targetId: 'u2', reason: 'SPAM' };

describe('ReportsService (Phase 6)', () => {
  it('creates a user report with server-derived severity', async () => {
    const { service, prisma } = makeService();
    const result = await service.createReport('u1', baseDto);
    expect(result.id).toBe('report-1');
    expect(prisma.report.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ reporterId: 'u1', targetType: 'USER', reason: 'SPAM', severity: 'LOW' }),
      }),
    );
  });

  it('maps SELF_HARM to CRITICAL severity regardless of client input', async () => {
    const { service, prisma } = makeService();
    await service.createReport('u1', { ...baseDto, reason: 'SELF_HARM' });
    expect(prisma.report.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ severity: 'CRITICAL' }) }),
    );
  });

  it('reports on posts, comments, and messages', async () => {
    const { service, prisma } = makeService();
    await service.createReport('u1', { targetType: 'POST', targetId: 'post-1', reason: 'HARASSMENT' });
    await service.createReport('u1', { targetType: 'COMMENT', targetId: 'comment-1', reason: 'SPAM' });
    await service.createReport('u1', { targetType: 'MESSAGE', targetId: 'msg-1', reason: 'OTHER', description: '  details  ' });
    expect(prisma.report.create).toHaveBeenCalledTimes(3);
    expect(prisma.report.create).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ description: 'details' }) }),
    );
  });

  it('rejects reporting yourself or your own content', async () => {
    const { service, prisma } = makeService();
    await expect(service.createReport('u2', baseDto)).rejects.toBeInstanceOf(BadRequestException);
    prisma.post.findUnique.mockResolvedValue({ authorId: 'u1', deletedAt: null });
    await expect(
      service.createReport('u1', { targetType: 'POST', targetId: 'post-1', reason: 'SPAM' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('404s for missing or deleted targets', async () => {
    const { service, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.createReport('u1', baseDto)).rejects.toBeInstanceOf(NotFoundException);
    prisma.post.findUnique.mockResolvedValue({ authorId: 'u2', deletedAt: new Date() });
    await expect(
      service.createReport('u1', { targetType: 'POST', targetId: 'post-1', reason: 'SPAM' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('conflicts on a duplicate open report but allows re-report after resolution', async () => {
    const { service, prisma } = makeService();
    prisma.report.findFirst.mockResolvedValue({ id: 'report-9' });
    await expect(service.createReport('u1', baseDto)).rejects.toBeInstanceOf(ConflictException);

    prisma.report.findFirst.mockResolvedValue(null);
    const result = await service.createReport('u1', baseDto);
    expect(result.id).toBe('report-1');
  });

  it('rate-limits at 20 reports per hour with HTTP 429', async () => {
    const { service, prisma } = makeService();
    prisma.report.count.mockResolvedValue(20);
    const error = await service.createReport('u1', baseDto).catch((e) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    expect(prisma.report.create).not.toHaveBeenCalled();
  });
});
