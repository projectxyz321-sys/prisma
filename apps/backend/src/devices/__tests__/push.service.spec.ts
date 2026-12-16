import { describe, expect, it, vi } from 'vitest';
import { PushService, type MessagingLike, type NewChatMessagePushInput } from '../push.service.js';

const baseInput: NewChatMessagePushInput = {
  chatId: 'chat-1',
  messageId: 'm1',
  senderId: 'u1',
  recipientId: 'u2',
  content: 'hello there',
  mediaType: null,
};

function makeService(options: {
  messaging?: MessagingLike | null;
  recipientProfile?: { pushNotificationsEnabled: boolean; showMessagePreview: boolean } | null;
  senderProfile?: { displayName: string | null; username: string } | null;
  devices?: Array<{ token: string }>;
  deleteCount?: number;
} = {}) {
  const prisma: any = {
    profile: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.userId === 'u2') {
          return options.recipientProfile ?? { pushNotificationsEnabled: true, showMessagePreview: false };
        }
        return options.senderProfile ?? { displayName: 'Alice', username: 'alice' };
      }),
    },
    deviceToken: {
      findMany: vi.fn(async () => options.devices ?? [{ token: 'token-a' }, { token: 'token-b' }]),
      deleteMany: vi.fn(async () => ({ count: options.deleteCount ?? 1 })),
    },
  };
  const config: any = { get: () => undefined };
  const messaging = options.messaging === undefined ? undefined : options.messaging;
  const service = new PushService(prisma, config, messaging as any);
  return { service, prisma };
}

function okMessaging(responses?: Array<{ success: boolean; error?: { code?: string } }>) {
  const sendEachForMulticast = vi.fn(async (message: any) => {
    const list =
      responses ??
      message.tokens.map(() => ({ success: true }));
    return {
      successCount: list.filter((r: { success: boolean }) => r.success).length,
      failureCount: list.filter((r: { success: boolean }) => !r.success).length,
      responses: list,
    };
  });
  return { sendEachForMulticast } as MessagingLike & { sendEachForMulticast: any };
}

describe('PushService.notifyNewChatMessage', () => {
  it('never notifies the sender about their own message', async () => {
    const messaging = okMessaging();
    const { service, prisma } = makeService({ messaging });
    const result = await service.notifyNewChatMessage({ ...baseInput, recipientId: 'u1' });
    expect(result.skipped).toBe('self');
    expect(prisma.profile.findUnique).not.toHaveBeenCalled();
    expect(messaging.sendEachForMulticast).not.toHaveBeenCalled();
  });

  it('respects the recipient pushNotificationsEnabled preference', async () => {
    const messaging = okMessaging();
    const { service } = makeService({
      messaging,
      recipientProfile: { pushNotificationsEnabled: false, showMessagePreview: false },
    });
    const result = await service.notifyNewChatMessage(baseInput);
    expect(result.skipped).toBe('disabled');
    expect(messaging.sendEachForMulticast).not.toHaveBeenCalled();
  });

  it('skips when the recipient has no registered devices', async () => {
    const messaging = okMessaging();
    const { service } = makeService({ messaging, devices: [] });
    const result = await service.notifyNewChatMessage(baseInput);
    expect(result.skipped).toBe('no-devices');
    expect(messaging.sendEachForMulticast).not.toHaveBeenCalled();
  });

  it('skips gracefully when FCM is unconfigured', async () => {
    const { service } = makeService({ messaging: null });
    const result = await service.notifyNewChatMessage(baseInput);
    expect(result.skipped).toBe('unconfigured');
    expect(result.attempted).toBe(2);
  });

  it('keeps message content out of the payload unless previews are enabled', async () => {
    const messaging = okMessaging();
    const { service } = makeService({ messaging });
    const result = await service.notifyNewChatMessage(baseInput);
    expect(result).toEqual({ attempted: 2, sent: 2, removed: 0, skipped: null });
    const message = messaging.sendEachForMulticast.mock.calls[0][0];
    expect(message.tokens).toEqual(['token-a', 'token-b']);
    expect(message.notification).toEqual({ title: 'Alice', body: 'You have a new message.' });
    expect(message.data).toEqual(
      expect.objectContaining({ type: 'chat-message', chatId: 'chat-1', messageId: 'm1', senderId: 'u1' }),
    );
    expect(message.android).toEqual(
      expect.objectContaining({ priority: 'high', notification: { channelId: 'messages' } }),
    );
    expect(JSON.stringify(message)).not.toContain('hello there');
  });

  it('includes a truncated preview when the recipient enabled previews', async () => {
    const messaging = okMessaging();
    const { service } = makeService({
      messaging,
      recipientProfile: { pushNotificationsEnabled: true, showMessagePreview: true },
    });
    const longContent = 'x'.repeat(200);
    await service.notifyNewChatMessage({ ...baseInput, content: longContent });
    const message = messaging.sendEachForMulticast.mock.calls[0][0];
    expect(message.notification.body).toBe(`${'x'.repeat(120)}…`);
  });

  it('uses a generic media body and falls back to username for the title', async () => {
    const messaging = okMessaging();
    const { service } = makeService({
      messaging,
      senderProfile: { displayName: null, username: 'alice99' },
    });
    await service.notifyNewChatMessage({ ...baseInput, content: null, mediaType: 'VIDEO' });
    const message = messaging.sendEachForMulticast.mock.calls[0][0];
    expect(message.notification).toEqual({ title: 'alice99', body: 'Sent you a video.' });
  });

  it('removes tokens FCM reports as not registered, keeps others', async () => {
    const messaging = okMessaging([
      { success: true },
      { success: false, error: { code: 'messaging/registration-token-not-registered' } },
    ]);
    const { service, prisma } = makeService({ messaging });
    const result = await service.notifyNewChatMessage(baseInput);
    expect(result).toEqual({ attempted: 2, sent: 1, removed: 1, skipped: null });
    expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({
      where: { token: { in: ['token-b'] } },
    });
  });

  it('removes malformed tokens FCM rejects with invalid-argument', async () => {
    const messaging = okMessaging([
      { success: false, error: { code: 'messaging/invalid-argument' } },
      { success: true },
    ]);
    const { service, prisma } = makeService({ messaging });
    const result = await service.notifyNewChatMessage(baseInput);
    expect(result).toEqual({ attempted: 2, sent: 1, removed: 1, skipped: null });
    expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({
      where: { token: { in: ['token-a'] } },
    });
  });

  it('swallows messaging failures instead of throwing', async () => {
    const messaging: any = {
      sendEachForMulticast: vi.fn(async () => {
        throw new Error('fcm down');
      }),
    };
    const { service } = makeService({ messaging });
    const result = await service.notifyNewChatMessage(baseInput);
    expect(result.skipped).toBe('error');
  });
});

describe('PushService.notifyFriendRequest (Phase 7)', () => {
  const base = { recipientId: 'u2', senderId: 'u1', kind: 'request' as const, connectionId: 'conn-1' };

  it('sends a generic friend-request push with ids-only data', async () => {
    const messaging = okMessaging();
    const { service } = makeService({ messaging });
    const result = await service.notifyFriendRequest(base);
    expect(result.sent).toBe(2);
    const message = (messaging.sendEachForMulticast as any).mock.calls[0][0];
    expect(message.notification).toEqual({ title: 'Alice', body: 'sent you a friend request.' });
    expect(message.data).toEqual({
      type: 'friend-request',
      kind: 'request',
      senderId: 'u1',
      connectionId: 'conn-1',
    });
  });

  it('uses the accepted body when kind=accepted', async () => {
    const messaging = okMessaging();
    const { service } = makeService({ messaging });
    await service.notifyFriendRequest({ ...base, kind: 'accepted' });
    const message = (messaging.sendEachForMulticast as any).mock.calls[0][0];
    expect(message.notification.body).toBe('accepted your friend request.');
    expect(message.data.kind).toBe('accepted');
  });

  it('skips when the recipient disabled push notifications', async () => {
    const messaging = okMessaging();
    const { service } = makeService({
      messaging,
      recipientProfile: { pushNotificationsEnabled: false, showMessagePreview: false },
    });
    const result = await service.notifyFriendRequest(base);
    expect(result.skipped).toBe('disabled');
    expect(messaging.sendEachForMulticast).not.toHaveBeenCalled();
  });

  it('never notifies users about their own actions and swallows failures', async () => {
    const messaging = okMessaging();
    const { service } = makeService({ messaging });
    const self = await service.notifyFriendRequest({ ...base, recipientId: 'u1' });
    expect(self.skipped).toBe('self');

    const failing: any = {
      sendEachForMulticast: vi.fn(async () => {
        throw new Error('fcm down');
      }),
    };
    const { service: failingService } = makeService({ messaging: failing });
    const result = await failingService.notifyFriendRequest(base);
    expect(result.skipped).toBe('error');
  });

  it('Phase 8A: anonymous random-chat requests hide the sender name and id', async () => {
    const messaging = okMessaging();
    const { service } = makeService({ messaging });
    await service.notifyFriendRequest({ ...base, anonymous: true });
    const message = (messaging.sendEachForMulticast as any).mock.calls[0][0];
    expect(message.notification.title).toBe('Random Chat');
    expect(message.notification.body).toBe('Someone you chatted with sent you a friend request.');
    expect(JSON.stringify(message)).not.toContain('Alice');
    expect(message.data.senderId).toBeUndefined();
    expect(message.data).toEqual({
      type: 'friend-request',
      kind: 'request',
      connectionId: 'conn-1',
    });

    await service.notifyFriendRequest({ ...base, kind: 'accepted', anonymous: true });
    const accepted = (messaging.sendEachForMulticast as any).mock.calls[1][0];
    expect(accepted.notification.body).toBe('Someone you chatted with accepted your friend request.');
  });
});
