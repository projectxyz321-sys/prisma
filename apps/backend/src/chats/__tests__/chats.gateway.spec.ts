import { describe, expect, it, vi } from 'vitest';
import { ChatsGateway } from '../chats.gateway.js';

function makeGateway() {
  const prisma: any = {
    user: {
      findUnique: vi.fn(async () => ({ id: 'u1', isActive: true, isBanned: false, tokenVersion: 0 })),
      update: vi.fn(async () => ({})),
    },
  };
  const chats: any = {
    listUserChatIds: vi.fn(async () => ['chat-1']),
    getPresenceSnapshotForUser: vi.fn(async () => []),
    getAcceptedFriendIds: vi.fn(async () => new Set()),
    touchLastSeen: vi.fn(async () => undefined),
  };
  const presence: any = { addSocket: vi.fn(async () => true), removeSocket: vi.fn(async () => true) };
  const jwt: any = { verify: vi.fn(() => ({ sub: 'u1', tv: 0 })) };
  const config: any = { get: vi.fn(() => 'test-secret') };
  const redis: any = { incr: vi.fn(async () => 1), expire: vi.fn(async () => undefined) };
  const gateway = new ChatsGateway(prisma, chats, presence, jwt, config, redis);
  return { gateway, prisma, chats, presence, jwt };
}

function makeClient(token: string | null) {
  return {
    id: 'sock-1',
    handshake: { auth: token ? { token } : {}, headers: {} },
    data: {} as any,
    join: vi.fn(),
    emit: vi.fn(),
    disconnect: vi.fn(),
  } as any;
}

describe('ChatsGateway authentication', () => {
  it('joins user and chat rooms for a valid token', async () => {
    const { gateway } = makeGateway();
    const client = makeClient('valid-token');
    await gateway.handleConnection(client);
    expect(client.join).toHaveBeenCalledWith('user:u1');
    expect(client.join).toHaveBeenCalledWith('chat:chat-1');
    expect(client.emit).toHaveBeenCalledWith('presence:snapshot', []);
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(client.data.userId).toBe('u1');
  });

  it('disconnects sockets without a token', async () => {
    const { gateway } = makeGateway();
    const client = makeClient(null);
    await gateway.handleConnection(client);
    expect(client.emit).toHaveBeenCalledWith('auth:error', expect.anything());
    expect(client.disconnect).toHaveBeenCalledWith(true);
  });

  it('disconnects sockets whose token was revoked (tokenVersion bump)', async () => {
    const { gateway, jwt } = makeGateway();
    jwt.verify.mockReturnValue({ sub: 'u1', tv: 7 });
    const client = makeClient('revoked-token');
    await gateway.handleConnection(client);
    expect(client.disconnect).toHaveBeenCalledWith(true);
  });
});
