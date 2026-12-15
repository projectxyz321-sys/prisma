import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ChatType, MessageStatus } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { StorageService } from '../media/storage.service.js';
import { PushService, type NewChatMessagePushInput } from '../devices/push.service.js';
import { BlocksService } from '../moderation/blocks.service.js';
import { PresenceService } from './presence.service.js';
import type {
  ListChatsQueryDto,
  ListMessagesQueryDto,
  SendMessageDto,
} from './dto/chat.dto.js';

const DEFAULT_PAGE_LIMIT = 30;
const MAX_PAGE_LIMIT = 50;
const PRESIGNED_GET_TTL_SECONDS = 900;

const MESSAGE_INCLUDE = {
  media: {
    select: { id: true, key: true, mimeType: true, category: true, status: true, ownerId: true },
  },
} as const;

const OTHER_USER_INCLUDE = {
  user: {
    select: {
      id: true,
      lastSeenAt: true,
      profile: {
        select: {
          username: true,
          displayName: true,
          avatarMediaId: true,
          onlineStatusVisibility: true,
          lastSeenVisibility: true,
          avatarMedia: { select: { key: true, status: true } },
        },
      },
    },
  },
} as const;

const CHAT_INCLUDE = {
  participants: { include: OTHER_USER_INCLUDE },
  messages: { orderBy: { createdAt: 'desc' as const }, take: 1, include: MESSAGE_INCLUDE },
} as const;

export interface SendMessageResult {
  message: any;
  deduped: boolean;
}

@Injectable()
export class ChatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly presence: PresenceService,
    @Optional() private readonly pushService?: PushService,
    @Optional() private readonly blocksService?: BlocksService,
  ) {}

  async createOrGetDirectChat(userId: string, participantId: string): Promise<any> {
    if (participantId === userId) {
      throw new BadRequestException('You cannot start a chat with yourself.');
    }

    const otherUser = await this.prisma.user.findUnique({
      where: { id: participantId },
      select: { id: true },
    });
    if (!otherUser) {
      throw new NotFoundException('User not found.');
    }

    await this.assertAcceptedFriend(userId, participantId);

    const existing = await this.findDirectChat(userId, participantId);
    if (existing) {
      return this.buildChatView(existing, userId, new Map());
    }

    const chat = await this.prisma.chat.create({
      data: {
        type: ChatType.SOCIAL,
        participants: {
          create: [{ userId }, { userId: participantId }],
        },
      },
      include: CHAT_INCLUDE,
    });

    return this.buildChatView(chat, userId, new Map());
  }

  async listChats(userId: string, query: ListChatsQueryDto): Promise<any> {
    const limit = this.normalizeLimit(query.limit);
    const beforeDate = query.before ? new Date(query.before) : null;
    if (query.before && (beforeDate === null || Number.isNaN(beforeDate.getTime()))) {
      throw new BadRequestException('Invalid cursor.');
    }

    const myParticipants = await this.prisma.chatParticipant.findMany({
      where: { userId, leftAt: null },
      include: { chat: { include: CHAT_INCLUDE } },
    });

    const urlCache = new Map<string, string | null>();
    const rows = await Promise.all(
      myParticipants.map(async (participant: any) => {
        const chat = participant.chat;
        const other = chat.participants.find((p: any) => p.userId !== userId);
        if (!other) {
          return null;
        }
        const view = await this.buildChatView(chat, userId, urlCache, participant);
        const activityAt: Date = view.lastMessage?.createdAt ?? chat.updatedAt;
        return { view, activityAt };
      }),
    );

    const sorted = rows
      .filter((row) => row !== null)
      .sort((a: any, b: any) => b.activityAt.getTime() - a.activityAt.getTime())
      .filter((row: any) => !beforeDate || row.activityAt.getTime() < beforeDate.getTime());

    const page = sorted.slice(0, limit);
    const nextCursor =
      sorted.length > limit ? page[page.length - 1].activityAt.toISOString() : null;

    return { chats: page.map((row: any) => row.view), nextCursor };
  }

  async getChat(userId: string, chatId: string): Promise<any> {
    const participant = await this.getParticipantOrThrow(userId, chatId);
    const chat = await this.prisma.chat.findUnique({
      where: { id: chatId },
      include: CHAT_INCLUDE,
    });
    if (!chat) {
      throw new NotFoundException('Chat not found.');
    }
    return this.buildChatView(chat, userId, new Map(), participant);
  }

  async listMessages(userId: string, chatId: string, query: ListMessagesQueryDto): Promise<any> {
    await this.getParticipantOrThrow(userId, chatId);
    const limit = this.normalizeLimit(query.limit);

    const where: any = { chatId };
    if (query.before) {
      const cursor = await this.prisma.message.findUnique({
        where: { id: query.before },
        select: { id: true, chatId: true, createdAt: true },
      });
      if (!cursor || cursor.chatId !== chatId) {
        throw new BadRequestException('Invalid cursor.');
      }
      where.OR = [
        { createdAt: { lt: cursor.createdAt } },
        { AND: [{ createdAt: cursor.createdAt }, { id: { lt: cursor.id } }] },
      ];
    }

    const rows = await this.prisma.message.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: MESSAGE_INCLUDE,
    });

    const hasMore = rows.length > limit;
    const pageDesc = hasMore ? rows.slice(0, limit) : rows;
    const urlCache = new Map<string, string | null>();
    const messages = await Promise.all(
      [...pageDesc].reverse().map((message: any) => this.toMessageView(message, urlCache)),
    );

    return {
      messages,
      nextCursor: hasMore ? pageDesc[pageDesc.length - 1].id : null,
    };
  }

  async sendMessage(userId: string, chatId: string, dto: SendMessageDto): Promise<SendMessageResult> {
    await this.getParticipantOrThrow(userId, chatId);
    await this.assertUserCanPost(userId);

    const otherUserId = await this.getDirectChatOtherUserId(chatId, userId);
    if (!otherUserId) {
      throw new BadRequestException('This chat has no other participant.');
    }
    if (await this.isBlockedBetween(userId, otherUserId)) {
      throw new ForbiddenException('You cannot message this user.');
    }

    const content = dto.content?.trim() ? dto.content.trim() : null;
    const mediaId = dto.mediaId ?? null;
    const clientMessageId = dto.clientMessageId ?? null;

    if (!content && !mediaId) {
      throw new BadRequestException('A message must have text or an attachment.');
    }

    if (clientMessageId) {
      const existing = await this.prisma.message.findUnique({
        where: { senderId_clientMessageId: { senderId: userId, clientMessageId } },
        include: MESSAGE_INCLUDE,
      });
      if (existing) {
        return { message: await this.toMessageView(existing, new Map()), deduped: true };
      }
    }

    let mediaType: string | null = null;
    if (mediaId) {
      const media = await this.prisma.media.findUnique({
        where: { id: mediaId },
        select: { id: true, ownerId: true, status: true, category: true },
      });
      if (!media) {
        throw new BadRequestException('Attached media was not found.');
      }
      if (media.ownerId !== userId) {
        throw new ForbiddenException('You can only attach your own media.');
      }
      if (media.status !== 'READY') {
        throw new ConflictException('Attached media is not ready yet.');
      }
      if (media.category === 'PROFILE_PICTURE') {
        throw new BadRequestException('Profile pictures cannot be attached to messages.');
      }
      mediaType = media.category;
    }

    try {
      const created = await this.prisma.message.create({
        data: {
          chatId,
          senderId: userId,
          content,
          mediaId,
          mediaType,
          clientMessageId,
          status: MessageStatus.SENT,
        },
        include: MESSAGE_INCLUDE,
      });
      const message = await this.toMessageView(created, new Map());
      this.notifyRecipientInBackground({
        chatId,
        messageId: created.id,
        senderId: userId,
        recipientId: otherUserId,
        content,
        mediaType,
      });
      return { message, deduped: false };
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        if (clientMessageId) {
          const existing = await this.prisma.message.findUnique({
            where: { senderId_clientMessageId: { senderId: userId, clientMessageId } },
            include: MESSAGE_INCLUDE,
          });
          if (existing) {
            return { message: await this.toMessageView(existing, new Map()), deduped: true };
          }
        }
        if (mediaId) {
          throw new ConflictException('This media is already attached to a message.');
        }
      }
      throw error;
    }
  }

  /**
   * Best-effort FCM push for a newly persisted message. Skipped when the
   * recipient already has a live socket (they receive it in realtime) and
   * never allowed to fail the send itself.
   */
  private notifyRecipientInBackground(input: NewChatMessagePushInput): void {
    void (async () => {
      try {
        if (!this.pushService || input.recipientId === input.senderId) {
          return;
        }
        if (this.presence.isOnline(input.recipientId)) {
          return;
        }
        await this.pushService.notifyNewChatMessage(input);
      } catch {
        // Push delivery is best-effort; persistence and socket delivery
        // have already succeeded.
      }
    })();
  }

  async markDeliveredByRecipient(userId: string, messageId: string): Promise<any> {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, chatId: true, senderId: true, status: true, deliveredAt: true, readAt: true },
    });
    if (!message) {
      throw new NotFoundException('Message not found.');
    }
    if (message.senderId === userId) {
      throw new BadRequestException('You cannot mark your own message as delivered.');
    }
    await this.getParticipantOrThrow(userId, message.chatId);

    const transition = await this.transitionToDelivered(message.id, userId);
    return {
      messageId: message.id,
      chatId: message.chatId,
      status: transition.status,
      deliveredAt: transition.deliveredAt,
    };
  }

  /** Server-side delivery: the recipient had a live socket when the message was emitted. */
  async markDeliveredSystem(messageId: string, recipientId: string): Promise<any> {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, chatId: true, senderId: true, status: true },
    });
    if (!message || message.senderId === recipientId) {
      return { changed: false };
    }
    const transition = await this.transitionToDelivered(message.id, recipientId);
    return { ...transition, changed: transition.status === MessageStatus.DELIVERED && !!transition.deliveredAt, chatId: message.chatId };
  }

  async markRead(userId: string, chatId: string, upToMessageId?: string): Promise<any> {
    await this.getParticipantOrThrow(userId, chatId);

    let target: { id: string; createdAt: Date } | null = null;
    if (upToMessageId) {
      const message = await this.prisma.message.findUnique({
        where: { id: upToMessageId },
        select: { id: true, chatId: true, createdAt: true },
      });
      if (!message || message.chatId !== chatId) {
        throw new BadRequestException('Invalid message.');
      }
      target = message;
    } else {
      target = await this.prisma.message.findFirst({
        where: { chatId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, createdAt: true },
      });
    }

    if (!target) {
      return { chatId, upToMessageId: null, updatedCount: 0, readAt: null };
    }

    const now = new Date();
    const updatedCount = await this.prisma.$transaction(async (tx) => {
      await tx.chatParticipant.update({
        where: { chatId_userId: { chatId, userId } },
        data: { lastReadAt: target!.createdAt, lastReadMessageId: target!.id },
      });

      const toRead = await tx.message.findMany({
        where: {
          chatId,
          senderId: { not: userId },
          createdAt: { lte: target!.createdAt },
          status: { in: [MessageStatus.SENT, MessageStatus.DELIVERED] },
        },
        select: { id: true },
      });

      if (toRead.length > 0) {
        const ids = toRead.map((m) => m.id);
        await tx.message.updateMany({
          where: { id: { in: ids }, deliveredAt: null },
          data: { deliveredAt: now },
        });
        await tx.message.updateMany({
          where: { id: { in: ids } },
          data: { status: MessageStatus.READ, readAt: now },
        });
        await tx.messageStatusLog.createMany({
          data: ids.map((id) => ({ messageId: id, userId, status: MessageStatus.READ })),
        });
      }

      return toRead.length;
    });

    return { chatId, upToMessageId: target.id, updatedCount, readAt: now };
  }

  async getDirectChatOtherUserId(chatId: string, userId: string): Promise<string | null> {
    const other = await this.prisma.chatParticipant.findFirst({
      where: { chatId, userId: { not: userId }, leftAt: null },
      select: { userId: true },
    });
    return other?.userId ?? null;
  }

  async listUserChatIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.chatParticipant.findMany({
      where: { userId, leftAt: null },
      select: { chatId: true },
    });
    return rows.map((row) => row.chatId);
  }

  async getAcceptedFriendIds(userId: string): Promise<Set<string>> {
    const connections = await this.prisma.connection.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [{ requesterId: userId }, { addresseeId: userId }],
      },
      select: { requesterId: true, addresseeId: true },
    });
    const ids = new Set<string>();
    for (const conn of connections) {
      ids.add(conn.requesterId === userId ? conn.addresseeId : conn.requesterId);
    }
    return ids;
  }

  async getPresenceSnapshotForUser(userId: string): Promise<any[]> {
    const friendIds = await this.getAcceptedFriendIds(userId);
    if (friendIds.size === 0) {
      return [];
    }
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...friendIds] } },
      select: {
        id: true,
        lastSeenAt: true,
        profile: { select: { onlineStatusVisibility: true, lastSeenVisibility: true } },
      },
    });
    return users.map((user: any) => {
      const profile = user.profile;
      const hideOnline = !profile || profile.onlineStatusVisibility === 'NOBODY';
      const hideLastSeen = !profile || profile.lastSeenVisibility === 'NOBODY';
      return {
        userId: user.id,
        isOnline: hideOnline ? false : this.presence.isOnline(user.id),
        lastSeenAt: hideLastSeen ? null : user.lastSeenAt,
      };
    });
  }

  async touchLastSeen(userId: string): Promise<void> {
    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: { lastSeenAt: new Date() },
      });
    } catch {
      // Presence bookkeeping must never break the socket lifecycle.
    }
  }

  private async transitionToDelivered(messageId: string, recipientId: string): Promise<any> {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, status: true, deliveredAt: true, readAt: true },
    });
    if (!message) {
      throw new NotFoundException('Message not found.');
    }
    if (message.status !== MessageStatus.SENT) {
      return {
        messageId: message.id,
        status: message.status,
        deliveredAt: message.deliveredAt,
        readAt: message.readAt,
      };
    }
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.message.update({
        where: { id: message.id },
        data: { status: MessageStatus.DELIVERED, deliveredAt: now },
      }),
      this.prisma.messageStatusLog.create({
        data: { messageId: message.id, userId: recipientId, status: MessageStatus.DELIVERED },
      }),
    ]);
    return { messageId: message.id, status: MessageStatus.DELIVERED, deliveredAt: now, readAt: message.readAt };
  }

  private async assertAcceptedFriend(userId: string, otherId: string): Promise<void> {
    if (await this.isBlockedBetween(userId, otherId)) {
      throw new ForbiddenException('You cannot message this user.');
    }
    const friendIds = await this.getAcceptedFriendIds(userId);
    if (!friendIds.has(otherId)) {
      throw new ForbiddenException('You can only chat with accepted friends.');
    }
  }

  /**
   * Phase 6: suspended/restricted accounts cannot send chat messages.
   * Enforced here (not only in the HTTP guard) because the Socket.IO
   * gateway calls sendMessage directly.
   */
  private async assertUserCanPost(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { suspendedUntil: true, restrictedUntil: true },
    });
    const now = new Date();
    if (user?.suspendedUntil && user.suspendedUntil > now) {
      throw new ForbiddenException('Account temporarily suspended.');
    }
    if (user?.restrictedUntil && user.restrictedUntil > now) {
      throw new ForbiddenException('Account temporarily restricted from posting.');
    }
  }

  private async isBlockedBetween(a: string, b: string): Promise<boolean> {
    // Phase 6: dedicated user blocks (either direction).
    if (this.blocksService && (await this.blocksService.isBlockedBetween(a, b))) {
      return true;
    }
    // Legacy Connection BLOCKED status is still honored.
    const blocked = await this.prisma.connection.findFirst({
      where: {
        status: 'BLOCKED',
        OR: [
          { requesterId: a, addresseeId: b },
          { requesterId: b, addresseeId: a },
        ],
      },
      select: { id: true },
    });
    return !!blocked;
  }

  private async findDirectChat(userId: string, otherId: string): Promise<any | null> {
    const pair = [userId, otherId];
    return this.prisma.chat.findFirst({
      where: {
        type: ChatType.SOCIAL,
        participants: {
          every: { userId: { in: pair }, leftAt: null },
          some: { userId },
        },
        AND: [{ participants: { some: { userId: otherId } } }],
      },
      include: CHAT_INCLUDE,
    });
  }

  private async getParticipantOrThrow(userId: string, chatId: string): Promise<any> {
    const participant = await this.prisma.chatParticipant.findUnique({
      where: { chatId_userId: { chatId, userId } },
    });
    if (!participant || participant.leftAt) {
      throw new NotFoundException('Chat not found.');
    }
    return participant;
  }

  private async buildChatView(
    chat: any,
    viewerId: string,
    urlCache: Map<string, string | null>,
    myParticipant?: any,
  ): Promise<any> {
    const other = chat.participants.find((p: any) => p.userId !== viewerId);
    const mine =
      myParticipant ??
      (await this.prisma.chatParticipant.findUnique({
        where: { chatId_userId: { chatId: chat.id, userId: viewerId } },
      }));

    const otherUserId = other?.userId ?? null;
    const unreadCount = otherUserId
      ? await this.prisma.message.count({
          where: {
            chatId: chat.id,
            senderId: otherUserId,
            ...(mine?.lastReadAt ? { createdAt: { gt: mine.lastReadAt } } : {}),
          },
        })
      : 0;

    const lastRow = chat.messages?.[0] ?? null;
    return {
      id: chat.id,
      type: chat.type,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      otherUser: other ? await this.toOtherUserView(other.user, urlCache) : null,
      lastMessage: lastRow ? await this.toMessageView(lastRow, urlCache) : null,
      unreadCount,
    };
  }

  private async toOtherUserView(user: any, urlCache: Map<string, string | null>): Promise<any> {
    const profile = user?.profile ?? null;
    const hideOnline = !profile || profile.onlineStatusVisibility === 'NOBODY';
    const hideLastSeen = !profile || profile.lastSeenVisibility === 'NOBODY';
    const isOnline = !hideOnline && (await this.presence.isOnlineWithRedis(user.id));

    let avatarUrl: string | null = null;
    if (profile?.avatarMediaId && profile.avatarMedia?.status === 'READY') {
      avatarUrl = await this.presign(profile.avatarMedia.key, urlCache);
    }

    return {
      id: user.id,
      username: profile?.username ?? null,
      displayName: profile?.displayName ?? null,
      avatarUrl,
      isOnline,
      lastSeenAt: hideLastSeen ? null : (user.lastSeenAt ?? null),
    };
  }

  private async toMessageView(message: any, urlCache: Map<string, string | null>): Promise<any> {
    let media: any = null;
    if (message.media) {
      media = {
        id: message.media.id,
        category: message.media.category,
        mimeType: message.media.mimeType,
        url: message.media.status === 'READY' ? await this.presign(message.media.key, urlCache) : null,
      };
    }
    return {
      id: message.id,
      chatId: message.chatId,
      senderId: message.senderId,
      content: message.content ?? null,
      clientMessageId: message.clientMessageId ?? null,
      status: message.status,
      deliveredAt: message.deliveredAt ?? null,
      readAt: message.readAt ?? null,
      createdAt: message.createdAt,
      media,
    };
  }

  private async presign(key: string, urlCache: Map<string, string | null>): Promise<string | null> {
    const cached = urlCache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    let url: string | null = null;
    if (this.storage.isConfigured()) {
      try {
        url = await this.storage.createPresignedGetUrl(key, PRESIGNED_GET_TTL_SECONDS);
      } catch {
        url = null;
      }
    }
    urlCache.set(key, url);
    return url;
  }

  private normalizeLimit(limit?: number): number {
    if (!limit || Number.isNaN(limit)) {
      return DEFAULT_PAGE_LIMIT;
    }
    return Math.min(MAX_PAGE_LIMIT, Math.max(1, Math.floor(limit)));
  }
}
