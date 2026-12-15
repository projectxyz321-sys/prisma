import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ChatsService } from '../chats.service.js';

const now = new Date('2026-12-15T10:00:00.000Z');

function makeService(pushService?: any, blocksService?: any) {
  const tx: any = {
    chatParticipant: { update: vi.fn(async () => ({})) },
    message: {
      findMany: vi.fn(async () => [{ id: 'm1' }]),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    messageStatusLog: { createMany: vi.fn(async () => ({ count: 1 })) },
  };

  const prisma: any = {
    user: { findUnique: vi.fn() },
    connection: { findMany: vi.fn(), findFirst: vi.fn() },
    chat: { findFirst: vi.fn(), create: vi.fn(), findUnique: vi.fn() },
    chatParticipant: {
      findUnique: vi.fn(async () => ({ chatId: 'chat-1', userId: 'u1', leftAt: null, lastReadAt: null })),
      findFirst: vi.fn(async () => ({ userId: 'u2' })),
      findMany: vi.fn(async () => []),
      update: vi.fn(async () => ({})),
    },
    message: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(async () => []),
      create: vi.fn(),
      count: vi.fn(async () => 0),
      update: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    media: { findUnique: vi.fn() },
    messageStatusLog: {
      create: vi.fn(async () => ({})),
      createMany: vi.fn(async () => ({ count: 0 })),
    },
    $transaction: vi.fn(async (arg: any) => {
      if (typeof arg === 'function') {
        return arg(tx);
      }
      return Promise.all(arg);
    }),
  };

  const storage: any = { isConfigured: () => false, createPresignedGetUrl: vi.fn() };
  const presence: any = { isOnline: () => false, isOnlineWithRedis: vi.fn(async () => false) };
  const service = new ChatsService(prisma, storage, presence, pushService, blocksService);
  return { service, prisma, tx, presence };
}

function otherParticipant(overrides: any = {}) {
  return {
    userId: 'u2',
    user: {
      id: 'u2',
      lastSeenAt: now,
      profile: {
        username: 'bob',
        displayName: 'Bob',
        avatarMediaId: null,
        onlineStatusVisibility: 'EVERYONE',
        lastSeenVisibility: 'EVERYONE',
        avatarMedia: null,
        ...overrides,
      },
    },
  };
}

function chatObject(overrides: any = {}) {
  return {
    id: 'chat-1',
    type: 'SOCIAL',
    createdAt: now,
    updatedAt: now,
    participants: [
      { userId: 'u1', user: { id: 'u1', lastSeenAt: now, profile: null } },
      otherParticipant(),
    ],
    messages: [],
    ...overrides,
  };
}

function setupFriends(prisma: any) {
  prisma.connection.findFirst.mockResolvedValue(null);
  prisma.connection.findMany.mockResolvedValue([{ requesterId: 'u1', addresseeId: 'u2' }]);
  prisma.user.findUnique.mockResolvedValue({ id: 'u2' });
}

describe('ChatsService.createOrGetDirectChat', () => {
  it('rejects chatting with yourself', async () => {
    const { service } = makeService();
    await expect(service.createOrGetDirectChat('u1', 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects non-friends', async () => {
    const { service, prisma } = makeService();
    prisma.connection.findFirst.mockResolvedValue(null);
    prisma.connection.findMany.mockResolvedValue([]);
    prisma.user.findUnique.mockResolvedValue({ id: 'u2' });
    await expect(service.createOrGetDirectChat('u1', 'u2')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects blocked users even if previously friends', async () => {
    const { service, prisma } = makeService();
    prisma.connection.findFirst.mockResolvedValue({ id: 'conn-blocked' });
    prisma.user.findUnique.mockResolvedValue({ id: 'u2' });
    await expect(service.createOrGetDirectChat('u1', 'u2')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns the existing direct chat instead of creating a duplicate', async () => {
    const { service, prisma } = makeService();
    setupFriends(prisma);
    prisma.chat.findFirst.mockResolvedValue(chatObject());
    const view = await service.createOrGetDirectChat('u1', 'u2');
    expect(view.id).toBe('chat-1');
    expect(view.otherUser.username).toBe('bob');
    expect(view.unreadCount).toBe(0);
    expect(prisma.chat.create).not.toHaveBeenCalled();
  });

  it('creates a chat with exactly both participants for new friends', async () => {
    const { service, prisma } = makeService();
    setupFriends(prisma);
    prisma.chat.findFirst.mockResolvedValue(null);
    prisma.chat.create.mockResolvedValue(chatObject());
    const view = await service.createOrGetDirectChat('u1', 'u2');
    expect(view.id).toBe('chat-1');
    expect(prisma.chat.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          participants: { create: [{ userId: 'u1' }, { userId: 'u2' }] },
        }),
      }),
    );
  });
});

describe('ChatsService.sendMessage', () => {
  it('hides chats from non-participants', async () => {
    const { service, prisma } = makeService();
    prisma.chatParticipant.findUnique.mockResolvedValue(null);
    await expect(service.sendMessage('u9', 'chat-1', { content: 'hi' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('rejects empty text without media', async () => {
    const { service } = makeService();
    await expect(service.sendMessage('u1', 'chat-1', { content: '   ' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('returns the existing message for a duplicate clientMessageId', async () => {
    const { service, prisma } = makeService();
    const existing = {
      id: 'm1',
      chatId: 'chat-1',
      senderId: 'u1',
      content: 'hi',
      clientMessageId: 'c-1',
      status: 'SENT',
      deliveredAt: null,
      readAt: null,
      createdAt: now,
      media: null,
    };
    prisma.message.findUnique.mockResolvedValue(existing);
    const result = await service.sendMessage('u1', 'chat-1', { content: 'hi', clientMessageId: 'c-1' });
    expect(result.deduped).toBe(true);
    expect(result.message.id).toBe('m1');
    expect(prisma.message.create).not.toHaveBeenCalled();
  });

  it('rejects attaching someone else\u2019s media', async () => {
    const { service, prisma } = makeService();
    prisma.media.findUnique.mockResolvedValue({ id: 'med-1', ownerId: 'u2', status: 'READY', category: 'IMAGE' });
    await expect(
      service.sendMessage('u1', 'chat-1', { mediaId: '11111111-1111-1111-1111-111111111111' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects not-ready media with a conflict', async () => {
    const { service, prisma } = makeService();
    prisma.media.findUnique.mockResolvedValue({ id: 'med-1', ownerId: 'u1', status: 'PENDING_UPLOAD', category: 'IMAGE' });
    await expect(
      service.sendMessage('u1', 'chat-1', { mediaId: '11111111-1111-1111-1111-111111111111' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('persists a new message with its clientMessageId', async () => {
    const { service, prisma } = makeService();
    prisma.message.findUnique.mockResolvedValue(null);
    prisma.message.create.mockResolvedValue({
      id: 'm2',
      chatId: 'chat-1',
      senderId: 'u1',
      content: 'hello',
      clientMessageId: 'c-2',
      status: 'SENT',
      deliveredAt: null,
      readAt: null,
      createdAt: now,
      media: null,
    });
    const result = await service.sendMessage('u1', 'chat-1', { content: 'hello', clientMessageId: 'c-2' });
    expect(result.deduped).toBe(false);
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ chatId: 'chat-1', senderId: 'u1', clientMessageId: 'c-2' }),
      }),
    );
  });

  it('maps a media unique violation to a conflict', async () => {
    const { service, prisma } = makeService();
    prisma.media.findUnique.mockResolvedValue({ id: 'med-1', ownerId: 'u1', status: 'READY', category: 'IMAGE' });
    prisma.message.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    await expect(
      service.sendMessage('u1', 'chat-1', { mediaId: '11111111-1111-1111-1111-111111111111' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('notifies the recipient via push for a new message when they are offline', async () => {
    const pushService: any = {
      notifyNewChatMessage: vi.fn(async () => ({ attempted: 1, sent: 1, removed: 0, skipped: null })),
    };
    const { service, prisma } = makeService(pushService);
    prisma.message.findUnique.mockResolvedValue(null);
    prisma.message.create.mockResolvedValue({
      id: 'm2',
      chatId: 'chat-1',
      senderId: 'u1',
      content: 'hello',
      clientMessageId: 'c-2',
      status: 'SENT',
      deliveredAt: null,
      readAt: null,
      createdAt: now,
      media: null,
    });
    const result = await service.sendMessage('u1', 'chat-1', { content: 'hello', clientMessageId: 'c-2' });
    expect(result.deduped).toBe(false);
    expect(pushService.notifyNewChatMessage).toHaveBeenCalledTimes(1);
    expect(pushService.notifyNewChatMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: 'chat-1',
        messageId: 'm2',
        senderId: 'u1',
        recipientId: 'u2',
        content: 'hello',
        mediaType: null,
      }),
    );
  });

  it('skips push when the recipient already has a live socket', async () => {
    const pushService: any = { notifyNewChatMessage: vi.fn(async () => ({})) };
    const { service, prisma, presence } = makeService(pushService);
    presence.isOnline = () => true;
    prisma.message.findUnique.mockResolvedValue(null);
    prisma.message.create.mockResolvedValue({
      id: 'm2',
      chatId: 'chat-1',
      senderId: 'u1',
      content: 'hello',
      clientMessageId: 'c-2',
      status: 'SENT',
      deliveredAt: null,
      readAt: null,
      createdAt: now,
      media: null,
    });
    await service.sendMessage('u1', 'chat-1', { content: 'hello', clientMessageId: 'c-2' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pushService.notifyNewChatMessage).not.toHaveBeenCalled();
  });

  it('does not push for a deduped message', async () => {
    const pushService: any = { notifyNewChatMessage: vi.fn(async () => ({})) };
    const { service, prisma } = makeService(pushService);
    prisma.message.findUnique.mockResolvedValue({
      id: 'm1',
      chatId: 'chat-1',
      senderId: 'u1',
      content: 'hi',
      clientMessageId: 'c-1',
      status: 'SENT',
      deliveredAt: null,
      readAt: null,
      createdAt: now,
      media: null,
    });
    const result = await service.sendMessage('u1', 'chat-1', { content: 'hi', clientMessageId: 'c-1' });
    expect(result.deduped).toBe(true);
    expect(pushService.notifyNewChatMessage).not.toHaveBeenCalled();
  });

  it('rejects sending when a Phase 6 block exists between participants', async () => {
    const blocksService: any = { isBlockedBetween: vi.fn(async () => true) };
    const { service, prisma } = makeService(undefined, blocksService);
    prisma.message.findUnique.mockResolvedValue(null);
    prisma.message.create.mockResolvedValue({
      id: 'm2',
      chatId: 'chat-1',
      senderId: 'u1',
      content: 'hello',
      clientMessageId: 'c-9',
      status: 'SENT',
      deliveredAt: null,
      readAt: null,
      createdAt: now,
      media: null,
    });
    await expect(
      service.sendMessage('u1', 'chat-1', { content: 'hello', clientMessageId: 'c-9' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.message.create).not.toHaveBeenCalled();
  });

  it('rejects sending while the sender is temporarily restricted (Phase 6 mute)', async () => {
    const { service, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValue({
      suspendedUntil: null,
      restrictedUntil: new Date(Date.now() + 60 * 60 * 1000),
    });
    prisma.message.findUnique.mockResolvedValue(null);
    await expect(
      service.sendMessage('u1', 'chat-1', { content: 'hello', clientMessageId: 'c-10' }),
    ).rejects.toThrow('temporarily restricted');
    expect(prisma.message.create).not.toHaveBeenCalled();
  });
});

describe('ChatsService receipts', () => {
  it('rejects marking your own message delivered', async () => {
    const { service, prisma } = makeService();
    prisma.message.findUnique.mockResolvedValue({
      id: 'm1',
      chatId: 'chat-1',
      senderId: 'u1',
      status: 'SENT',
      deliveredAt: null,
      readAt: null,
    });
    await expect(service.markDeliveredByRecipient('u1', 'm1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('transitions SENT to DELIVERED for the recipient', async () => {
    const { service, prisma } = makeService();
    prisma.message.findUnique.mockResolvedValue({
      id: 'm1',
      chatId: 'chat-1',
      senderId: 'u2',
      status: 'SENT',
      deliveredAt: null,
      readAt: null,
    });
    const result = await service.markDeliveredByRecipient('u1', 'm1');
    expect(result.status).toBe('DELIVERED');
    expect(result.deliveredAt).toBeInstanceOf(Date);
  });

  it('markRead advances the last-read marker and counts updated messages', async () => {
    const { service, prisma, tx } = makeService();
    prisma.message.findFirst.mockResolvedValue({ id: 'm9', createdAt: now });
    const result = await service.markRead('u1', 'chat-1');
    expect(result.upToMessageId).toBe('m9');
    expect(result.updatedCount).toBe(1);
    expect(tx.chatParticipant.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lastReadMessageId: 'm9' }),
      }),
    );
    expect(prisma.$transaction).toHaveBeenCalled();
  });
});

describe('ChatsService privacy', () => {
  it('hides presence and last-seen when the other user set NOBODY', async () => {
    const { service, prisma } = makeService();
    const chat = chatObject({
      participants: [
        { userId: 'u1', user: { id: 'u1', lastSeenAt: now, profile: null } },
        otherParticipant({ onlineStatusVisibility: 'NOBODY', lastSeenVisibility: 'NOBODY' }),
      ],
    });
    prisma.chat.findUnique.mockResolvedValue(chat);
    const view = await service.getChat('u1', 'chat-1');
    expect(view.otherUser.isOnline).toBe(false);
    expect(view.otherUser.lastSeenAt).toBeNull();
  });
});
