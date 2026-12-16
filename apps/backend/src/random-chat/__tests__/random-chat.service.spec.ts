import { describe, expect, it, vi } from 'vitest';
import { RandomChatService, RANDOM_CHAT_UNAVAILABLE_MESSAGE } from '../random-chat.service.js';

// ---------------------------------------------------------------------------
// In-memory fakes. The fake Redis implements only the command surface the
// service uses; the fake Prisma implements the session/message/user reads.
// ---------------------------------------------------------------------------

class FakeRedis {
  lists = new Map<string, string[]>();
  strings = new Map<string, string>();
  hashes = new Map<string, Record<string, string>>();
  sets = new Map<string, Set<string>>();
  zsets = new Map<string, Map<string, number>>();

  async lpos(key: string, member: string): Promise<any> {
    const arr = this.lists.get(key) ?? [];
    const idx = arr.indexOf(member);
    return idx >= 0 ? idx : null;
  }
  async rpush(key: string, ...members: string[]): Promise<number> {
    const arr = this.lists.get(key) ?? [];
    arr.push(...members);
    this.lists.set(key, arr);
    return arr.length;
  }
  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    const arr = this.lists.get(key) ?? [];
    const end = stop === -1 ? arr.length : stop + 1;
    return arr.slice(start, end);
  }
  async lrem(key: string, count: number, member: string): Promise<number> {
    const arr = this.lists.get(key) ?? [];
    const next = count === 0 ? arr.filter((m) => m !== member) : arr;
    this.lists.set(key, next);
    return arr.length - next.length;
  }
  async get(key: string): Promise<string | null> {
    return this.strings.get(key) ?? null;
  }
  async set(key: string, value: string, ...args: any[]): Promise<string | null> {
    if (args.includes('NX') && this.strings.has(key)) {
      return null;
    }
    this.strings.set(key, value);
    return 'OK';
  }
  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) {
      if (this.strings.delete(key)) removed += 1;
      this.hashes.delete(key);
      this.lists.delete(key);
      this.sets.delete(key);
      this.zsets.delete(key);
    }
    return removed;
  }
  async hset(key: string, objOrField: any, value?: string): Promise<number> {
    const hash = this.hashes.get(key) ?? {};
    if (typeof objOrField === 'string') {
      hash[objOrField] = value ?? '';
    } else {
      Object.assign(hash, objOrField);
    }
    this.hashes.set(key, hash);
    return 1;
  }
  async hgetall(key: string): Promise<Record<string, string>> {
    return { ...(this.hashes.get(key) ?? {}) };
  }
  async sadd(key: string, ...members: string[]): Promise<number> {
    const set = this.sets.get(key) ?? new Set<string>();
    for (const m of members) set.add(m);
    this.sets.set(key, set);
    return members.length;
  }
  async smembers(key: string): Promise<string[]> {
    return [...(this.sets.get(key) ?? new Set<string>())];
  }
  async expire(_key: string, _ttlSeconds: number): Promise<number> {
    return 1;
  }
  async zadd(key: string, score: number, member: string): Promise<string> {
    const zset = this.zsets.get(key) ?? new Map<string, number>();
    zset.set(member, score);
    this.zsets.set(key, zset);
    return 'OK';
  }
  async zrem(key: string, member: string): Promise<number> {
    const zset = this.zsets.get(key);
    if (zset?.delete(member)) return 1;
    return 0;
  }
  async zrangebyscore(key: string, min: any, max: any): Promise<string[]> {
    const zset = this.zsets.get(key) ?? new Map<string, number>();
    const minValue = min === '-inf' ? -Infinity : Number(min);
    const maxValue = max === '+inf' ? Infinity : Number(max);
    return [...zset.entries()]
      .filter(([, score]) => score >= minValue && score <= maxValue)
      .sort((a, b) => a[1] - b[1])
      .map(([member]) => member);
  }
  async incr(key: string): Promise<number> {
    const next = Number(this.strings.get(key) ?? 0) + 1;
    this.strings.set(key, String(next));
    return next;
  }
}

function pairKey(a: string, b: string): string {
  return [a, b].sort().join('|');
}

function makeHarness(options: { enabled?: boolean } = {}) {
  const redis = new FakeRedis();
  const users = new Map<string, any>();
  const sessions = new Map<string, any>();
  const messages = new Map<string, any>();
  const friendships = new Set<string>();
  const blockedPairs = new Set<string>();
  let sessionSeq = 0;
  let messageSeq = 0;

  const prisma: any = {
    user: {
      findUnique: vi.fn(async ({ where }: any) => users.get(where.id) ?? null),
    },
    connection: {
      findFirst: vi.fn(async ({ where }: any) => {
        for (const pair of where.OR ?? []) {
          if (friendships.has(pairKey(pair.requesterId, pair.addresseeId))) {
            return { id: 'conn-1' };
          }
        }
        return null;
      }),
    },
    randomChatSession: {
      create: vi.fn(async ({ data }: any) => {
        sessionSeq += 1;
        const row = {
          id: `session-${sessionSeq}`,
          ...data,
          status: 'ACTIVE',
          endReason: null,
          endedAt: null,
          createdAt: new Date(),
        };
        sessions.set(row.id, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) => sessions.get(where.id) ?? null),
      findFirst: vi.fn(async ({ where }: any) => {
        const wanted = where.OR?.[0]?.userAId ?? where.OR?.[1]?.userBId;
        const rows = [...sessions.values()]
          .filter((s) => s.status === 'ACTIVE' && (s.userAId === wanted || s.userBId === wanted))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return rows[0] ?? null;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const row = sessions.get(where.id);
        if (!row || row.status !== where.status) {
          return { count: 0 };
        }
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
    randomChatMessage: {
      create: vi.fn(async ({ data }: any) => {
        messageSeq += 1;
        const row = {
          id: `msg-${messageSeq}`,
          ...data,
          createdAt: new Date(Date.now() + messageSeq),
        };
        messages.set(row.id, row);
        return row;
      }),
      findMany: vi.fn(async ({ where, take }: any) => {
        let rows = [...messages.values()].filter((m) => m.sessionId === where.sessionId);
        if (where.createdAt?.lt) {
          rows = rows.filter((m) => m.createdAt < where.createdAt.lt);
        }
        rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return rows.slice(0, take);
      }),
      deleteMany: vi.fn(async ({ where }: any) => {
        let count = 0;
        for (const [id, row] of [...messages.entries()]) {
          if (row.sessionId === where.sessionId) {
            messages.delete(id);
            count += 1;
          }
        }
        return { count };
      }),
    },
  };

  const blocksService: any = {
    isBlockedBetween: vi.fn(async (a: string, b: string) => blockedPairs.has(pairKey(a, b))),
    blockUser: vi.fn(async (blockerId: string, blockedId: string) => {
      blockedPairs.add(pairKey(blockerId, blockedId));
      return { blockerId, blockedId, alreadyBlocked: false };
    }),
  };

  const reportsService: any = {
    createReport: vi.fn(async (reporterId: string, dto: any) => ({
      id: 'report-1',
      reporterId,
      ...dto,
    })),
  };

  const usersService: any = {
    sendFriendRequest: vi.fn(async (userId: string, dto: any) => ({
      connectionId: 'conn-9',
      status: 'PENDING',
      friend: { id: dto.userId, username: 'should-not-leak', email: 'not-real@example.com' },
    })),
  };

  const emitted: { userId: string; event: string; payload: any }[] = [];
  const roomEmitted: { sessionId: string; event: string; payload: any }[] = [];
  const gateway: any = {
    isUserOnline: vi.fn(() => true),
    emitToUser: vi.fn((userId: string, event: string, payload: any) => {
      emitted.push({ userId, event, payload });
    }),
    emitToSessionRoom: vi.fn((sessionId: string, event: string, payload: any) => {
      roomEmitted.push({ sessionId, event, payload });
    }),
    placeUsersInSessionRoom: vi.fn(),
    removeUsersFromSessionRoom: vi.fn(),
  };

  const redisService: any = {
    getClient: () => redis,
    incr: (key: string) => redis.incr(key),
    expire: (key: string, ttl: number) => redis.expire(key, ttl),
  };

  const config: any = {
    enabled: options.enabled ?? true,
    get: (key: string) => (key === 'RANDOM_CHAT_ENABLED' ? (config.enabled ? 'true' : 'false') : undefined),
  };

  const service = new RandomChatService(
    prisma,
    redisService,
    config,
    blocksService,
    reportsService,
    usersService,
  );
  service.registerEmitter(gateway);

  const addUser = (id: string, overrides: any = {}) => {
    const user = {
      id,
      isRandomChatTester: true,
      isActive: true,
      isBanned: false,
      suspendedUntil: null,
      restrictedUntil: null,
      email: `${id}@example.com`,
      profile: { username: `real-${id}` },
      ...overrides,
    };
    users.set(id, user);
    return user;
  };

  const matchTwo = async (a: string, b: string) => {
    const first = await service.joinQueue(a);
    expect(first.status).toBe('queued');
    const second = await service.joinQueue(b);
    expect(second.status).toBe('matched');
    return (second as any).session as any;
  };

  return {
    service, redis, users, sessions, messages, friendships, blockedPairs,
    blocksService, reportsService, usersService, gateway, emitted, roomEmitted,
    addUser, matchTwo, config,
  };
}

// ---------------------------------------------------------------------------

describe('RandomChatService availability gate (Phase 8A)', () => {
  it('rejects queue joins with the generic unavailable message when the kill-switch is off', async () => {
    const h = makeHarness({ enabled: false });
    h.addUser('alice');
    const status = await h.service.getStatus('alice');
    expect(status).toEqual({ enabled: false, authorized: true, available: false });
    await expect(h.service.joinQueue('alice')).rejects.toThrow(RANDOM_CHAT_UNAVAILABLE_MESSAGE);
  });

  it('rejects non-tester accounts even when the feature is enabled', async () => {
    const h = makeHarness();
    h.addUser('alice', { isRandomChatTester: false });
    await expect(h.service.joinQueue('alice')).rejects.toThrow(RANDOM_CHAT_UNAVAILABLE_MESSAGE);
    expect(h.redis.lists.get('random:queue') ?? []).toHaveLength(0);
  });

  it.each([
    ['banned', { isBanned: true }],
    ['suspended', { suspendedUntil: new Date(Date.now() + 60_000) }],
    ['restricted', { restrictedUntil: new Date(Date.now() + 60_000) }],
    ['inactive', { isActive: false }],
  ])('rejects %s tester accounts', async (_label, overrides) => {
    const h = makeHarness();
    h.addUser('alice', overrides);
    await expect(h.service.joinQueue('alice')).rejects.toThrow(RANDOM_CHAT_UNAVAILABLE_MESSAGE);
  });
});

describe('RandomChatService matchmaking', () => {
  it('is idempotent for duplicate queue joins and never matches a user with themselves', async () => {
    const h = makeHarness();
    h.addUser('alice');
    expect((await h.service.joinQueue('alice')).status).toBe('queued');
    expect((await h.service.joinQueue('alice')).status).toBe('queued');
    expect(h.redis.lists.get('random:queue')).toEqual(['alice']);
    expect(h.sessions.size).toBe(0);
  });

  it('matches two testers with distinct aliases and 30-minute sessions, leaking no identity', async () => {
    const h = makeHarness();
    h.addUser('alice');
    h.addUser('bob');
    const session = await h.matchTwo('alice', 'bob');

    expect(session.myAlias).not.toBe(session.partnerAlias);
    const serialized = JSON.stringify(session);
    for (const forbidden of ['alice', 'bob', 'real-alice', 'real-bob', '@example.com']) {
      expect(serialized).not.toContain(forbidden);
    }

    const row = [...h.sessions.values()][0];
    const ttlMs = row.expiresAt.getTime() - row.createdAt.getTime();
    expect(ttlMs).toBeGreaterThan(29 * 60_000);
    expect(ttlMs).toBeLessThanOrEqual(30 * 60_000);

    const matchedEmits = h.emitted.filter((e) => e.event === 'random:matched');
    expect(matchedEmits.map((e) => e.userId).sort()).toEqual(['alice', 'bob']);
    for (const emit of matchedEmits) {
      const payload = JSON.stringify(emit.payload);
      expect(payload).not.toContain('real-');
      expect(payload).not.toContain('@example.com');
    }
    // Alice's stored view: bob is the partner under bob's alias.
    const aliceView = matchedEmits.find((e) => e.userId === 'alice')!.payload;
    expect(aliceView.partnerAlias).toBe(session.myAlias);
    expect(aliceView.myAlias).toBe(session.partnerAlias);
    // Both removed from the queue and mapped to the session in Redis.
    expect(h.redis.lists.get('random:queue') ?? []).toHaveLength(0);
    expect(h.redis.strings.get('random:user:alice')).toBe(row.id);
    expect(h.redis.strings.get('random:user:bob')).toBe(row.id);
  });

  it('never matches blocked pairs, but still matches other waiters', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob'); h.addUser('carol');
    h.blockedPairs.add(pairKey('alice', 'bob'));

    await h.service.joinQueue('alice');
    const bobJoin = await h.service.joinQueue('bob');
    expect(bobJoin.status).toBe('queued'); // bob waits, alice is ineligible

    const carolJoin = await h.service.joinQueue('carol');
    expect(carolJoin.status).toBe('matched');
    const row = [...h.sessions.values()][0];
    expect([row.userAId, row.userBId].sort()).toEqual(['alice', 'carol']);
  });

  it('never matches existing friends', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob');
    h.friendships.add(pairKey('alice', 'bob'));
    await h.service.joinQueue('alice');
    expect((await h.service.joinQueue('bob')).status).toBe('queued');
    expect(h.sessions.size).toBe(0);
  });

  it('prefers non-recent partners when alternatives exist', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob'); h.addUser('carol');
    const first = await h.matchTwo('alice', 'bob');
    await h.service.leaveSession('alice', first.sessionId);

    // Hold bob+carol in the queue without matching (temporary block),
    // so alice faces a choice between recent bob and new carol.
    h.blockedPairs.add(pairKey('bob', 'carol'));
    await h.service.joinQueue('bob');
    await h.service.joinQueue('carol');
    h.blockedPairs.delete(pairKey('bob', 'carol'));

    const aliceJoin = await h.service.joinQueue('alice');
    expect(aliceJoin.status).toBe('matched');
    const latest = [...h.sessions.values()].pop()!;
    expect([latest.userAId, latest.userBId].sort()).toEqual(['alice', 'carol']);
  });

  it('removes disconnected waiters from the queue but keeps active sessions alive', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob');
    await h.service.joinQueue('alice');
    await h.service.handleUserDisconnect('alice');
    expect(h.redis.lists.get('random:queue') ?? []).toHaveLength(0);

    const session = await h.matchTwo('alice', 'bob');
    h.emitted.length = 0;
    await h.service.handleUserDisconnect('alice');
    expect(h.emitted).toContainEqual(
      expect.objectContaining({ userId: 'bob', event: 'random:partner-disconnected' }),
    );
    expect([...h.sessions.values()][0].status).toBe('ACTIVE');
    expect(session.sessionId).toBe([...h.sessions.keys()][0]);
  });
});

describe('RandomChatService messaging', () => {
  it('persists member messages and rejects non-members, empties and post-end sends', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob'); h.addUser('carol');
    const session = await h.matchTwo('alice', 'bob');

    const sent = await h.service.sendMessage('alice', session.sessionId, '  hello there  ');
    expect(sent.message.content).toBe('hello there');
    // `session` is bob's view (he joined second), so alice's alias is partnerAlias there.
    expect(sent.message.alias).toBe(session.partnerAlias);
    expect(sent.partnerId).toBe('bob');
    expect(h.messages.size).toBe(1);
    expect(JSON.stringify(sent)).not.toContain('bob@');
    expect(JSON.stringify(sent.message)).not.toContain('real-bob');

    await expect(h.service.sendMessage('carol', session.sessionId, 'intruder')).rejects.toThrow('Session not found.');
    await expect(h.service.sendMessage('alice', session.sessionId, '   ')).rejects.toThrow('Message cannot be empty.');
    await expect(h.service.sendMessage('alice', session.sessionId, 'x'.repeat(2001))).rejects.toThrow('Message is too long.');

    await h.service.leaveSession('alice', session.sessionId);
    await expect(h.service.sendMessage('bob', session.sessionId, 'still here?')).rejects.toThrow('This session has ended.');
  });

  it('rejects messages after expiry and purges stored messages', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob');
    const session = await h.matchTwo('alice', 'bob');
    await h.service.sendMessage('alice', session.sessionId, 'before expiry');

    const hash = h.redis.hashes.get(`random:session:${session.sessionId}`)!;
    hash.expiresAtMs = String(Date.now() - 1000);

    await expect(h.service.sendMessage('alice', session.sessionId, 'too late')).rejects.toThrow('This session has expired.');
    // Let the fire-and-forget endSession settle.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([...h.sessions.values()][0].status).toBe('ENDED');
    expect(h.messages.size).toBe(0);
  });

  it('serves history to participants only, in chronological order with mine flags', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob'); h.addUser('carol');
    const session = await h.matchTwo('alice', 'bob');
    await h.service.sendMessage('alice', session.sessionId, 'one');
    await h.service.sendMessage('bob', session.sessionId, 'two');

    const history = await h.service.listMessages('alice', session.sessionId, { limit: 50 });
    expect(history.messages.map((m) => m.content)).toEqual(['one', 'two']);
    expect(history.messages.map((m) => m.mine)).toEqual([true, false]);
    expect(JSON.stringify(history)).not.toContain('real-');
    await expect(h.service.listMessages('carol', session.sessionId, {})).rejects.toThrow('Session not found.');
  });
});

describe('RandomChatService session endings', () => {
  it('leave ends the session for both sides with per-user mapped reasons', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob');
    const session = await h.matchTwo('alice', 'bob');
    await h.service.sendMessage('alice', session.sessionId, 'hi');

    h.emitted.length = 0;
    await h.service.leaveSession('alice', session.sessionId);

    const row = [...h.sessions.values()][0];
    expect(row.status).toBe('ENDED');
    expect(row.endReason).toBe('LEFT');
    expect(h.messages.size).toBe(0); // retention purge
    expect(h.redis.strings.has('random:user:alice')).toBe(false);
    expect(h.redis.strings.has('random:user:bob')).toBe(false);
    const ended = h.emitted.filter((e) => e.event === 'random:session-ended');
    expect(ended).toContainEqual(expect.objectContaining({ userId: 'alice', payload: expect.objectContaining({ reason: 'LEFT' }) }));
    expect(ended).toContainEqual(expect.objectContaining({ userId: 'bob', payload: expect.objectContaining({ reason: 'PARTNER_LEFT' }) }));
  });

  it('skip ends the session and immediately re-queues the skipper into a new match', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob'); h.addUser('carol');
    const first = await h.matchTwo('alice', 'bob');
    await h.service.joinQueue('carol'); // carol waiting

    const result = await h.service.skipSession('alice', first.sessionId);
    expect(result?.status).toBe('matched');
    const latest = [...h.sessions.values()].pop()!;
    expect([latest.userAId, latest.userBId].sort()).toEqual(['alice', 'carol']);
    const bobEnded = h.emitted.filter((e) => e.event === 'random:session-ended' && e.userId === 'bob');
    expect(bobEnded[0].payload.reason).toBe('PARTNER_LEFT');
  });

  it('sweeper warns once before expiry and ends+purg­es due sessions', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob');
    const session = await h.matchTwo('alice', 'bob');
    await h.service.sendMessage('bob', session.sessionId, 'secret words');

    const zset = h.redis.zsets.get('random:sessions:expiry')!;
    zset.set(session.sessionId, Date.now() + 30_000);
    await h.service.runExpirySweep();
    expect(h.roomEmitted.filter((e) => e.event === 'random:expiring')).toHaveLength(1);
    await h.service.runExpirySweep();
    expect(h.roomEmitted.filter((e) => e.event === 'random:expiring')).toHaveLength(1); // warned once only

    zset.set(session.sessionId, Date.now() - 1000);
    h.emitted.length = 0;
    await h.service.runExpirySweep();
    const row = [...h.sessions.values()][0];
    expect(row.status).toBe('ENDED');
    expect(row.endReason).toBe('EXPIRED');
    expect(h.messages.size).toBe(0);
    const ended = h.emitted.filter((e) => e.event === 'random:session-ended');
    expect(ended.every((e) => e.payload.reason === 'EXPIRED')).toBe(true);
    expect(ended.map((e) => e.userId).sort()).toEqual(['alice', 'bob']);
  });
});

describe('RandomChatService report/block/friend-request (identity-safe)', () => {
  it('creates a real USER report against the partner without returning their id', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob');
    const session = await h.matchTwo('alice', 'bob');

    const result: any = await h.service.reportSession('alice', session.sessionId, {
      reason: 'HARASSMENT',
    } as any);
    expect(result).toEqual({ reported: true, reportId: 'report-1' });
    expect(h.reportsService.createReport).toHaveBeenCalledWith('alice', {
      targetType: 'USER',
      targetId: 'bob', // resolved server-side; moderators see the real target
      reason: 'HARASSMENT',
      description: undefined,
    });
    expect(JSON.stringify(result)).not.toContain('bob');

    h.addUser('carol');
    await expect(
      h.service.reportSession('carol', session.sessionId, { reason: 'SPAM' } as any),
    ).rejects.toThrow('Session not found.');
  });

  it('blocks via the existing block system, ends the session, and prevents rematching', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob');
    const session = await h.matchTwo('alice', 'bob');

    const result: any = await h.service.blockSession('alice', session.sessionId);
    expect(result).toEqual({ blocked: true });
    expect(JSON.stringify(result)).not.toContain('bob');
    expect(h.blocksService.blockUser).toHaveBeenCalledWith('alice', 'bob');
    expect([...h.sessions.values()][0].status).toBe('ENDED');

    expect((await h.service.joinQueue('alice')).status).toBe('queued');
    expect((await h.service.joinQueue('bob')).status).toBe('queued');
    expect([...h.sessions.values()].filter((s) => s.status === 'ACTIVE')).toHaveLength(0);
  });

  it('converts to an anonymous Phase 7 friend request and strips the friend summary', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob');
    const session = await h.matchTwo('alice', 'bob');

    const result: any = await h.service.friendRequestSession('alice', session.sessionId);
    expect(result).toEqual({ sent: true, status: 'PENDING' });
    expect(h.usersService.sendFriendRequest).toHaveBeenCalledWith(
      'alice',
      { userId: 'bob' },
      { anonymous: true },
    );
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('bob');
    expect(serialized).not.toContain('should-not-leak');
    expect(serialized).not.toContain('conn-9');
  });

  it('still resolves the partner for conversion after the session has ended', async () => {
    const h = makeHarness();
    h.addUser('alice'); h.addUser('bob');
    const session = await h.matchTwo('alice', 'bob');
    await h.service.leaveSession('bob', session.sessionId);
    expect(h.messages.size).toBe(0);

    const result: any = await h.service.friendRequestSession('alice', session.sessionId);
    expect(result).toEqual({ sent: true, status: 'PENDING' });
  });
});
