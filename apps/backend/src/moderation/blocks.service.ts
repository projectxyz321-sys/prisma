import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { StorageService } from '../media/storage.service.js';

/**
 * Phase 6 user blocking. Blocking is enforced server-side everywhere it
 * matters (chat sends, friend requests, feed, profiles, likes/comments);
 * the mobile UI merely reflects it. This is separate from the legacy
 * Connection BLOCKED status, which chats still honor.
 */
@Injectable()
export class BlocksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage?: StorageService,
  ) {}

  async blockUser(blockerId: string, blockedId: string) {
    if (blockerId === blockedId) {
      throw new BadRequestException('You cannot block yourself.');
    }
    const target = await this.prisma.user.findUnique({
      where: { id: blockedId },
      select: { id: true },
    });
    if (!target) {
      throw new NotFoundException('User not found.');
    }

    const existing = await this.prisma.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId, blockedId } },
      select: { blockerId: true, blockedId: true, createdAt: true },
    });
    if (existing) {
      return { ...existing, alreadyBlocked: true };
    }

    const created = await this.prisma.userBlock.create({
      data: { blockerId, blockedId },
      select: { blockerId: true, blockedId: true, createdAt: true },
    });
    return { ...created, alreadyBlocked: false };
  }

  async unblockUser(blockerId: string, blockedId: string): Promise<void> {
    const deleted = await this.prisma.userBlock.deleteMany({
      where: { blockerId, blockedId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException('Block not found.');
    }
  }

  async listBlocked(userId: string) {
    const rows = await this.prisma.userBlock.findMany({
      where: { blockerId: userId },
      orderBy: { createdAt: 'desc' },
      select: {
        blockedId: true,
        createdAt: true,
        blocked: {
          select: {
            id: true,
            profile: {
              select: {
                username: true,
                displayName: true,
                avatarMediaId: true,
                avatarMedia: { select: { key: true, status: true } },
              },
            },
          },
        },
      },
    });

    const blocked = await Promise.all(
      rows.map(async (row: any) => ({
        userId: row.blockedId,
        username: row.blocked?.profile?.username ?? null,
        displayName: row.blocked?.profile?.displayName ?? null,
        avatarUrl: await this.presignAvatar(row.blocked?.profile),
        blockedAt: row.createdAt,
      })),
    );
    return { blocked };
  }

  /** True when either user has blocked the other (Phase 6 UserBlock). */
  async isBlockedBetween(a: string, b: string): Promise<boolean> {
    if (a === b) return false;
    const row = await this.prisma.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: a, blockedId: b },
          { blockerId: b, blockedId: a },
        ],
      },
      select: { id: true },
    });
    return !!row;
  }

  /** Ids the user blocked (outgoing only). */
  async getBlockedIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.userBlock.findMany({
      where: { blockerId: userId },
      select: { blockedId: true },
    });
    return rows.map((row: any) => row.blockedId);
  }

  /**
   * Every user whose content should be hidden from (and who cannot
   * interact with) this user: people they blocked plus people who
   * blocked them.
   */
  async getHiddenUserIds(userId: string): Promise<string[]> {
    const [given, received] = await Promise.all([
      this.prisma.userBlock.findMany({
        where: { blockerId: userId },
        select: { blockedId: true },
      }),
      this.prisma.userBlock.findMany({
        where: { blockedId: userId },
        select: { blockerId: true },
      }),
    ]);
    return [
      ...new Set([
        ...given.map((row: any) => row.blockedId),
        ...received.map((row: any) => row.blockerId),
      ]),
    ];
  }

  private async presignAvatar(profile: any): Promise<string | null> {
    if (!this.storage?.isConfigured()) return null;
    if (!profile?.avatarMediaId || profile.avatarMedia?.status !== 'READY') return null;
    try {
      return await this.storage.createPresignedGetUrl(profile.avatarMedia.key, 900);
    } catch {
      return null;
    }
  }
}
