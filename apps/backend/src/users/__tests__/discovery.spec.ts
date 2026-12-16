import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { UsersService } from '../users.service.js';

const now = new Date('2026-12-15T10:00:00.000Z');

function candidateRow(overrides: any = {}) {
  return {
    userId: 'u2',
    username: 'bob',
    displayName: 'Bob',
    avatarMediaId: null,
    interests: ['programming'],
    profileVisibility: 'PUBLIC',
    createdAt: now,
    avatarMedia: null,
    ...overrides,
  };
}

function makeService(options: { blocksService?: any; pushService?: any } = {}) {
  const prisma: any = {
    user: {
      findUnique: vi.fn(async () => ({
        id: 'u2',
        lastSeenAt: now,
        profile: {
          username: 'bob',
          displayName: 'Bob',
          avatarMediaId: null,
          onlineStatusVisibility: 'EVERYONE',
          lastSeenVisibility: 'EVERYONE',
          avatarMedia: null,
        },
      })),
    },
    profile: {
      findUnique: vi.fn(async () => ({ interests: ['Programming', 'Music'] })),
      findMany: vi.fn(async () => []),
    },
    connection: {
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(),
      create: vi.fn(async () => ({ id: 'conn-1' })),
      update: vi.fn(async () => ({})),
      delete: vi.fn(async () => ({})),
    },
  };
  const service = new UsersService(
    prisma,
    undefined,
    options.blocksService,
    options.pushService,
  );
  return { service, prisma };
}

describe('UsersService cancel/list outgoing (Phase 7)', () => {
  it('cancels only my own pending outgoing request', async () => {
    const { service, prisma } = makeService();
    prisma.connection.findUnique.mockResolvedValue({
      id: 'conn-1',
      requesterId: 'u1',
      addresseeId: 'u2',
      status: 'PENDING',
    });
    const result = await service.cancelOutgoingFriendRequest('u1', 'conn-1');
    expect(result).toEqual({ cancelled: true, connectionId: 'conn-1' });
    expect(prisma.connection.delete).toHaveBeenCalledWith({ where: { id: 'conn-1' } });
  });

  it('404s when the addressee (not requester) tries to cancel', async () => {
    const { service, prisma } = makeService();
    prisma.connection.findUnique.mockResolvedValue({
      id: 'conn-1',
      requesterId: 'u2',
      addresseeId: 'u1',
      status: 'PENDING',
    });
    await expect(service.cancelOutgoingFriendRequest('u1', 'conn-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.connection.delete).not.toHaveBeenCalled();
  });

  it('404s for non-pending (already accepted) connections', async () => {
    const { service, prisma } = makeService();
    prisma.connection.findUnique.mockResolvedValue({
      id: 'conn-1',
      requesterId: 'u1',
      addresseeId: 'u2',
      status: 'ACCEPTED',
    });
    await expect(service.cancelOutgoingFriendRequest('u1', 'conn-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lists outgoing pending requests and hides blocked users', async () => {
    const blocksService: any = { getHiddenUserIds: vi.fn(async () => ['u3']) };
    const { service, prisma } = makeService({ blocksService });
    prisma.connection.findMany.mockResolvedValue([
      { id: 'c1', addresseeId: 'u2', createdAt: now },
      { id: 'c2', addresseeId: 'u3', createdAt: now },
    ]);
    const result = await service.listOutgoingFriendRequests('u1');
    expect(result.requests).toHaveLength(1);
    expect(result.requests[0].connectionId).toBe('c1');
  });
});

describe('UsersService friend-request notifications (Phase 7)', () => {
  it('pushes a request notification to the addressee on send', async () => {
    const pushService: any = { notifyFriendRequest: vi.fn(async () => ({})) };
    const { service } = makeService({ pushService });
    await service.sendFriendRequest('u1', { userId: 'u2' });
    expect(pushService.notifyFriendRequest).toHaveBeenCalledWith(
      expect.objectContaining({ recipientId: 'u2', senderId: 'u1', kind: 'request' }),
    );
  });

  it('does not re-notify when the request is already pending', async () => {
    const pushService: any = { notifyFriendRequest: vi.fn(async () => ({})) };
    const { service, prisma } = makeService({ pushService });
    prisma.connection.findMany.mockResolvedValue([
      { id: 'conn-1', requesterId: 'u1', addresseeId: 'u2', status: 'PENDING' },
    ]);
    await service.sendFriendRequest('u1', { userId: 'u2' });
    expect(pushService.notifyFriendRequest).not.toHaveBeenCalled();
  });

  it('Phase 8A: anonymous sends thread the flag through to the push', async () => {
    const pushService: any = { notifyFriendRequest: vi.fn(async () => ({})) };
    const { service } = makeService({ pushService });
    await service.sendFriendRequest('u1', { userId: 'u2' }, { anonymous: true });
    expect(pushService.notifyFriendRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: 'u2',
        senderId: 'u1',
        kind: 'request',
        anonymous: true,
      }),
    );
  });

  it('pushes an accepted notification to the requester on accept', async () => {
    const pushService: any = { notifyFriendRequest: vi.fn(async () => ({})) };
    const { service, prisma } = makeService({ pushService });
    prisma.connection.findUnique.mockResolvedValue({
      id: 'conn-1',
      requesterId: 'u1',
      addresseeId: 'u2',
      status: 'PENDING',
    });
    await service.acceptFriendRequest('u2', 'conn-1');
    expect(pushService.notifyFriendRequest).toHaveBeenCalledWith(
      expect.objectContaining({ recipientId: 'u1', senderId: 'u2', kind: 'accepted' }),
    );
  });
});

describe('UsersService recommendations (Phase 7)', () => {
  function setupRecommendationMocks(prisma: any) {
    const viewerConnections = [
      { id: 'conn-friend', requesterId: 'u1', addresseeId: 'u3', status: 'ACCEPTED' },
    ];
    prisma.connection.findMany.mockImplementation(async (args: any) => {
      const where = args?.where ?? {};
      const isCandidateQuery = JSON.stringify(where).includes('"in"');
      if (isCandidateQuery) return [];
      return viewerConnections;
    });
    // shared-interests pool (hasSome), then recent pool
    prisma.profile.findMany
      .mockResolvedValueOnce([
        candidateRow({ userId: 'u2', interests: ['programming', 'Gaming'] }),
        candidateRow({ userId: 'u3', username: 'carol', interests: ['Music'] }),
      ])
      .mockResolvedValueOnce([
        candidateRow({ userId: 'u2', interests: ['programming', 'Gaming'] }),
        candidateRow({ userId: 'u4', username: 'dave', interests: [] }),
        candidateRow({ userId: 'u3', username: 'carol', interests: ['Music'] }),
      ]);
  }

  it('excludes existing friends and ranks shared interests first with reasons', async () => {
    const { service, prisma } = makeService();
    setupRecommendationMocks(prisma);
    const result = await service.getRecommendations('u1', { limit: 10 });
    const ids = result.people.map((p: any) => p.userId);
    expect(ids).not.toContain('u3');
    expect(ids[0]).toBe('u2');
    const bob = result.people.find((p: any) => p.userId === 'u2');
    expect(bob.sharedInterests).toEqual(['Programming']);
    expect(bob.reasons).toContain('You both like Programming.');
    expect(bob.relationship).toBe('NONE');
    // Pool query must scope to PUBLIC + discoverable profiles.
    const recentCall = prisma.profile.findMany.mock.calls[1][0];
    expect(recentCall.where.profileVisibility).toBe('PUBLIC');
    expect(recentCall.where.isDiscoverable).toBe(true);
  });

  it('rejects an invalid cursor', async () => {
    const { service } = makeService();
    await expect(service.getRecommendations('u1', { cursor: 'bogus!!' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('filters by interest case-insensitively', async () => {
    const { service, prisma } = makeService();
    setupRecommendationMocks(prisma);
    const result = await service.getRecommendations('u1', { interest: 'PROGRAMMING' });
    expect(result.people.map((p: any) => p.userId)).toEqual(['u2']);
  });
});

describe('UsersService searchPeople (Phase 7)', () => {
  it('never enumerates PRIVATE profiles and excludes hidden/blocked ids', async () => {
    const blocksService: any = { getHiddenUserIds: vi.fn(async () => ['u9']) };
    const { service, prisma } = makeService({ blocksService });
    prisma.profile.findMany.mockResolvedValue([]);
    await service.searchPeople('u1', { q: 'bo' });
    const where = prisma.profile.findMany.mock.calls[0][0].where;
    expect(where.profileVisibility).toEqual({ in: ['PUBLIC', 'FRIENDS'] });
    expect(where.userId.notIn).toContain('u1');
    expect(where.userId.notIn).toContain('u9');
    expect(where.isDiscoverable).toBe(true);
  });

  it('returns limited cards for FRIENDS-visibility non-friends', async () => {
    const { service, prisma } = makeService();
    prisma.profile.findMany.mockResolvedValue([
      candidateRow({ userId: 'u2', profileVisibility: 'FRIENDS', interests: ['programming'] }),
    ]);
    prisma.connection.findMany.mockResolvedValue([]);
    const result = await service.searchPeople('u1', { q: 'bob' });
    expect(result.people).toHaveLength(1);
    const card = result.people[0];
    expect(card.sharedInterests).toEqual([]);
    expect(card.reasons).toEqual([]);
    expect(card.mutualFriends).toBe(0);
    expect(card.relationship).toBe('NONE');
  });

  it('marks outgoing/incoming pending relationships with connection ids', async () => {
    const { service, prisma } = makeService();
    prisma.profile.findMany.mockResolvedValue([
      candidateRow({ userId: 'u2' }),
      candidateRow({ userId: 'u3', username: 'carol' }),
    ]);
    prisma.connection.findMany.mockResolvedValue([
      { id: 'c-out', requesterId: 'u1', addresseeId: 'u2', status: 'PENDING' },
      { id: 'c-in', requesterId: 'u3', addresseeId: 'u1', status: 'PENDING' },
    ]);
    const result = await service.searchPeople('u1', {});
    const byId = Object.fromEntries(result.people.map((p: any) => [p.userId, p]));
    expect(byId.u2.relationship).toBe('OUTGOING_PENDING');
    expect(byId.u2.connectionId).toBe('c-out');
    expect(byId.u3.relationship).toBe('INCOMING_PENDING');
    expect(byId.u3.connectionId).toBe('c-in');
  });
});
