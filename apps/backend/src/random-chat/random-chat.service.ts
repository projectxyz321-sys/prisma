import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { BlocksService } from '../moderation/blocks.service.js';
import { ReportsService } from '../moderation/reports.service.js';
import type { CreateReportDto } from '../moderation/dto/report.dto.js';
import { UsersService } from '../users/users.service.js';
import { generateAliasPair } from './aliases.js';
import type { RandomMessagesQueryDto, RandomReportDto } from './dto/random-chat.dto.js';

export const RANDOM_CHAT_UNAVAILABLE_MESSAGE = 'Random Chat is currently unavailable.';
export const RANDOM_SESSION_TTL_MS = 30 * 60 * 1000;
const EXPIRY_WARN_MS = 60_000;
const MAX_CONTENT_LENGTH = 2000;
const RECENT_PAIR_TTL_SECONDS = 3600;
const MATCH_LOCK_KEY = 'random:match:lock';
const MATCH_LOCK_TTL_MS = 5000;
const MAX_CANDIDATES_INSPECTED = 40;
const SWEEP_INTERVAL_MS = 10_000;

const QUEUE_KEY = 'random:queue';
const EXPIRY_KEY = 'random:sessions:expiry';

export interface RandomSessionView {
  sessionId: string;
  myAlias: string;
  partnerAlias: string;
  partnerOnline: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface RandomMessageView {
  id: string;
  alias: string;
  mine: boolean;
  content: string;
  createdAt: string;
}

export type RandomJoinResult =
  | { status: 'queued' }
  | { status: 'matched'; session: RandomSessionView };

interface InternalSession {
  id: string;
  userAId: string;
  userBId: string;
  aliasA: string;
  aliasB: string;
  status: 'ACTIVE' | 'ENDED';
  expiresAtMs: number;
  createdAtMs: number;
}

type EndReason = 'EXPIRED' | 'LEFT' | 'SKIPPED' | 'BLOCKED';

/**
 * Socket emission surface implemented by RandomChatGateway and
 * registered at startup. Keeping this as an interface (registered by
 * the gateway, not injected) avoids a gateway<->service module cycle.
 */
export interface RandomChatEmitter {
  isUserOnline(userId: string): boolean;
  emitToUser(userId: string, event: string, payload: unknown): void;
  emitToSessionRoom(sessionId: string, event: string, payload: unknown): void;
  placeUsersInSessionRoom(sessionId: string, userIds: string[]): void;
  removeUsersFromSessionRoom(sessionId: string, userIds: string[]): void;
}

/**
 * Phase 8A: internal-testing-only anonymous matchmaking + temporary
 * 1:1 text chat. All identity stays server-side: clients only ever see
 * session ids, aliases, message content and timestamps. Queue/session
 * state lives in Redis; sessions/messages persist in PostgreSQL for the
 * session lifetime only (messages are hard-deleted when a session ends).
 */
@Injectable()
export class RandomChatService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RandomChatService.name);
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private sweepRunning = false;
  private emitter: RandomChatEmitter | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configService: ConfigService,
    private readonly blocksService: BlocksService,
    private readonly reportsService: ReportsService,
    private readonly usersService: UsersService,
  ) {}

  registerEmitter(emitter: RandomChatEmitter): void {
    this.emitter = emitter;
  }

  onModuleInit(): void {
    this.sweepTimer = setInterval(() => {
      void this.runExpirySweep().catch((error) => {
        this.logger.warn(`Random-chat expiry sweep failed: ${(error as Error).message}`);
      });
    }, SWEEP_INTERVAL_MS);
    this.sweepTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  private client() {
    return this.redis.getClient();
  }

  private featureEnabled(): boolean {
    const raw = this.configService.get<string>('RANDOM_CHAT_ENABLED') ?? '';
    return raw.trim().toLowerCase() === 'true';
  }

  // ---- Availability / eligibility ----

  async getStatus(userId: string): Promise<{ enabled: boolean; authorized: boolean; available: boolean }> {
    const enabled = this.featureEnabled();
    const authorized = await this.isAccountEligible(userId);
    return { enabled, authorized, available: enabled && authorized };
  }

  private async isAccountEligible(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        isRandomChatTester: true,
        isActive: true,
        isBanned: true,
        suspendedUntil: true,
        restrictedUntil: true,
      },
    });
    if (!user || !user.isRandomChatTester || !user.isActive || user.isBanned) {
      return false;
    }
    const now = new Date();
    if (user.suspendedUntil && user.suspendedUntil > now) {
      return false;
    }
    if (user.restrictedUntil && user.restrictedUntil > now) {
      return false;
    }
    return true;
  }

  private async assertAvailable(userId: string): Promise<void> {
    const status = await this.getStatus(userId);
    if (!status.available) {
      throw new ForbiddenException(RANDOM_CHAT_UNAVAILABLE_MESSAGE);
    }
  }

  private async assertNotRestricted(userId: string): Promise<void> {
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

  // ---- Queue + matching ----

  async joinQueue(userId: string): Promise<RandomJoinResult> {
    await this.assertAvailable(userId);

    const current = await this.getActiveSessionInternalForUser(userId);
    if (current) {
      return { status: 'matched', session: this.toView(current, userId) };
    }

    if (!(await this.isQueued(userId))) {
      await this.client().rpush(QUEUE_KEY, userId);
    }

    const matched = await this.tryMatch(userId);
    if (matched) {
      return { status: 'matched', session: this.toView(matched, userId) };
    }
    return { status: 'queued' };
  }

  async leaveQueue(userId: string): Promise<{ left: true }> {
    await this.client().lrem(QUEUE_KEY, 0, userId).catch(() => undefined);
    return { left: true };
  }

  async isQueued(userId: string): Promise<boolean> {
    try {
      const pos = await this.client().lpos(QUEUE_KEY, userId);
      return pos !== null && pos !== undefined && pos >= 0;
    } catch {
      return false;
    }
  }

  private async tryMatch(userId: string): Promise<InternalSession | null> {
    const lockToken = await this.acquireMatchLock();
    if (!lockToken) {
      return null;
    }
    try {
      if (!(await this.isQueued(userId))) {
        return null;
      }
      if (await this.getUserSessionId(userId)) {
        return null;
      }

      const queue = await this.client().lrange(QUEUE_KEY, 0, -1);
      const candidates = queue.filter((candidate) => candidate !== userId);
      const recent = new Set(await this.client().smembers(this.recentKey(userId)).catch(() => [] as string[]));

      // Two passes: prefer partners we have not recently chatted with,
      // but allow a recent partner when no alternative is waiting.
      const passes = [candidates.filter((c) => !recent.has(c)), candidates];
      let inspected = 0;
      for (const pass of passes) {
        for (const candidate of pass) {
          inspected += 1;
          if (inspected > MAX_CANDIDATES_INSPECTED) {
            return null;
          }
          if (await this.isCandidateEligible(userId, candidate)) {
            return await this.createMatchedSession(userId, candidate);
          }
        }
      }
      return null;
    } finally {
      await this.releaseMatchLock(lockToken);
    }
  }

  private async isCandidateEligible(me: string, candidate: string): Promise<boolean> {
    if (candidate === me) {
      return false;
    }
    if (await this.getUserSessionId(candidate)) {
      return false;
    }
    if (!(await this.isQueued(candidate))) {
      return false;
    }
    if (!(await this.isAccountEligible(candidate))) {
      return false;
    }
    if (await this.blocksService.isBlockedBetween(me, candidate)) {
      return false;
    }
    const friendship = await this.prisma.connection.findFirst({
      where: {
        status: 'ACCEPTED',
        OR: [
          { requesterId: me, addresseeId: candidate },
          { requesterId: candidate, addresseeId: me },
        ],
      },
      select: { id: true },
    });
    return !friendship;
  }

  private async createMatchedSession(userAId: string, userBId: string): Promise<InternalSession> {
    const { aliasA, aliasB } = generateAliasPair();
    const now = Date.now();
    const expiresAtMs = now + RANDOM_SESSION_TTL_MS;

    const row = await this.prisma.randomChatSession.create({
      data: {
        userAId,
        userBId,
        aliasA,
        aliasB,
        expiresAt: new Date(expiresAtMs),
      },
    });

    const session: InternalSession = {
      id: row.id,
      userAId,
      userBId,
      aliasA,
      aliasB,
      status: 'ACTIVE',
      expiresAtMs,
      createdAtMs: now,
    };

    await this.client().lrem(QUEUE_KEY, 0, userAId).catch(() => undefined);
    await this.client().lrem(QUEUE_KEY, 0, userBId).catch(() => undefined);
    await this.persistSessionToRedis(session);

    // Recent-pair memory (both directions) so the same pair is not
    // rematched repeatedly while alternatives exist.
    for (const [owner, partner] of [
      [userAId, userBId],
      [userBId, userAId],
    ] as const) {
      await this.client()
        .sadd(this.recentKey(owner), partner)
        .catch(() => undefined);
      await this.client()
        .expire(this.recentKey(owner), RECENT_PAIR_TTL_SECONDS)
        .catch(() => undefined);
    }

    this.emitter?.placeUsersInSessionRoom(session.id, [userAId, userBId]);
    this.emitter?.emitToUser(userAId, 'random:matched', this.toView(session, userAId));
    this.emitter?.emitToUser(userBId, 'random:matched', this.toView(session, userBId));
    return session;
  }

  private async acquireMatchLock(): Promise<string | null> {
    const token = `${process.pid}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        const result = await this.client().set(MATCH_LOCK_KEY, token, 'PX', MATCH_LOCK_TTL_MS, 'NX');
        if (result === 'OK') {
          return token;
        }
      } catch {
        return null;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return null;
  }

  private async releaseMatchLock(token: string): Promise<void> {
    try {
      const current = await this.client().get(MATCH_LOCK_KEY);
      if (current === token) {
        await this.client().del(MATCH_LOCK_KEY);
      }
    } catch {
      // Lock expires on its own; release is best-effort.
    }
  }

  // ---- Session state (Redis + DB) ----

  private sessionKey(sessionId: string): string {
    return `random:session:${sessionId}`;
  }

  private userSessionKey(userId: string): string {
    return `random:user:${userId}`;
  }

  private recentKey(userId: string): string {
    return `random:recent:${userId}`;
  }

  private async persistSessionToRedis(session: InternalSession): Promise<void> {
    const client = this.client();
    const ttlSeconds = Math.max(1, Math.ceil((session.expiresAtMs - Date.now()) / 1000)) + 60;
    await client.hset(this.sessionKey(session.id), {
      userAId: session.userAId,
      userBId: session.userBId,
      aliasA: session.aliasA,
      aliasB: session.aliasB,
      expiresAtMs: String(session.expiresAtMs),
      createdAtMs: String(session.createdAtMs),
      warned: '0',
    });
    await client.set(this.userSessionKey(session.userAId), session.id, 'EX', ttlSeconds);
    await client.set(this.userSessionKey(session.userBId), session.id, 'EX', ttlSeconds);
    await client.zadd(EXPIRY_KEY, session.expiresAtMs, session.id);
  }

  private async getUserSessionId(userId: string): Promise<string | null> {
    try {
      return await this.client().get(this.userSessionKey(userId));
    } catch {
      return null;
    }
  }

  private async loadSession(sessionId: string): Promise<InternalSession | null> {
    try {
      const hash = await this.client().hgetall(this.sessionKey(sessionId));
      if (hash && hash.userAId && hash.userBId) {
        return {
          id: sessionId,
          userAId: hash.userAId,
          userBId: hash.userBId,
          aliasA: hash.aliasA ?? '',
          aliasB: hash.aliasB ?? '',
          status: 'ACTIVE',
          expiresAtMs: Number(hash.expiresAtMs ?? 0),
          createdAtMs: Number(hash.createdAtMs ?? 0),
        };
      }
    } catch {
      // Fall through to the durable DB row.
    }

    const row = await this.prisma.randomChatSession.findUnique({ where: { id: sessionId } });
    if (!row) {
      return null;
    }
    const session: InternalSession = {
      id: row.id,
      userAId: row.userAId,
      userBId: row.userBId,
      aliasA: row.aliasA,
      aliasB: row.aliasB,
      status: row.status === 'ENDED' ? 'ENDED' : 'ACTIVE',
      expiresAtMs: row.expiresAt.getTime(),
      createdAtMs: row.createdAt.getTime(),
    };
    if (session.status === 'ACTIVE' && session.expiresAtMs > Date.now()) {
      await this.persistSessionToRedis(session).catch(() => undefined);
    }
    return session;
  }

  private async getActiveSessionInternalForUser(userId: string): Promise<InternalSession | null> {
    const sessionId = await this.getUserSessionId(userId);
    if (sessionId) {
      const session = await this.loadSession(sessionId);
      if (session && session.status === 'ACTIVE' && session.expiresAtMs > Date.now()) {
        return session;
      }
    }
    const row = await this.prisma.randomChatSession.findFirst({
      where: {
        status: 'ACTIVE',
        OR: [{ userAId: userId }, { userBId: userId }],
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!row || row.expiresAt.getTime() <= Date.now()) {
      return null;
    }
    const session: InternalSession = {
      id: row.id,
      userAId: row.userAId,
      userBId: row.userBId,
      aliasA: row.aliasA,
      aliasB: row.aliasB,
      status: 'ACTIVE',
      expiresAtMs: row.expiresAt.getTime(),
      createdAtMs: row.createdAt.getTime(),
    };
    await this.persistSessionToRedis(session).catch(() => undefined);
    return session;
  }

  private otherUserId(session: InternalSession, userId: string): string {
    return session.userAId === userId ? session.userBId : session.userAId;
  }

  private myAlias(session: InternalSession, userId: string): string {
    return session.userAId === userId ? session.aliasA : session.aliasB;
  }

  private partnerAlias(session: InternalSession, userId: string): string {
    return session.userAId === userId ? session.aliasB : session.aliasA;
  }

  private toView(session: InternalSession, viewerId: string): RandomSessionView {
    const partnerId = this.otherUserId(session, viewerId);
    return {
      sessionId: session.id,
      myAlias: this.myAlias(session, viewerId),
      partnerAlias: this.partnerAlias(session, viewerId),
      partnerOnline: this.emitter?.isUserOnline(partnerId) ?? false,
      expiresAt: new Date(session.expiresAtMs).toISOString(),
      createdAt: new Date(session.createdAtMs).toISOString(),
    };
  }

  /** Membership check that never confirms a session to non-participants. */
  private async resolveParticipantSession(
    userId: string,
    sessionId: string,
  ): Promise<InternalSession> {
    const session = await this.loadSession(sessionId);
    if (!session || (session.userAId !== userId && session.userBId !== userId)) {
      throw new NotFoundException('Session not found.');
    }
    return session;
  }

  async getPartnerIdIfParticipant(userId: string, sessionId: string): Promise<string | null> {
    const session = await this.loadSession(sessionId).catch(() => null);
    if (!session || (session.userAId !== userId && session.userBId !== userId)) {
      return null;
    }
    return this.otherUserId(session, userId);
  }

  async getCurrentSession(userId: string): Promise<{ available: boolean; session: RandomSessionView | null }> {
    const status = await this.getStatus(userId);
    if (!status.available) {
      return { available: false, session: null };
    }
    const session = await this.getActiveSessionInternalForUser(userId);
    return { available: true, session: session ? this.toView(session, userId) : null };
  }

  async getReconnectContext(
    userId: string,
  ): Promise<{ view: RandomSessionView; partnerId: string } | null> {
    const session = await this.getActiveSessionInternalForUser(userId);
    if (!session) {
      return null;
    }
    return { view: this.toView(session, userId), partnerId: this.otherUserId(session, userId) };
  }

  // ---- Messaging ----

  async sendMessage(
    userId: string,
    sessionId: string,
    rawContent: string | undefined,
  ): Promise<{ sessionId: string; partnerId: string; message: Omit<RandomMessageView, 'mine'> }> {
    const content = typeof rawContent === 'string' ? rawContent.trim() : '';
    if (!content) {
      throw new BadRequestException('Message cannot be empty.');
    }
    if (content.length > MAX_CONTENT_LENGTH) {
      throw new BadRequestException('Message is too long.');
    }

    const session = await this.resolveParticipantSession(userId, sessionId);
    if (session.status !== 'ACTIVE') {
      throw new BadRequestException('This session has ended.');
    }
    if (session.expiresAtMs <= Date.now()) {
      void this.endSession(session.id, 'EXPIRED').catch(() => undefined);
      throw new BadRequestException('This session has expired.');
    }
    await this.assertNotRestricted(userId);

    const message = await this.prisma.randomChatMessage.create({
      data: { sessionId: session.id, senderId: userId, content },
    });

    return {
      sessionId: session.id,
      partnerId: this.otherUserId(session, userId),
      message: {
        id: message.id,
        alias: this.myAlias(session, userId),
        content: message.content,
        createdAt: message.createdAt.toISOString(),
      },
    };
  }

  async listMessages(
    userId: string,
    sessionId: string,
    query: RandomMessagesQueryDto,
  ): Promise<{ messages: RandomMessageView[]; expiresAt: string }> {
    const session = await this.resolveParticipantSession(userId, sessionId);
    if (session.status !== 'ACTIVE' || session.expiresAtMs <= Date.now()) {
      throw new NotFoundException('Session not found.');
    }
    const limit = Math.min(Math.max(Math.floor(query.limit ?? 50) || 50, 1), 50);
    const rows = await this.prisma.randomChatMessage.findMany({
      where: {
        sessionId: session.id,
        ...(query.before ? { createdAt: { lt: new Date(query.before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    rows.reverse();
    return {
      messages: rows.map((row) => ({
        id: row.id,
        alias: row.senderId === session.userAId ? session.aliasA : session.aliasB,
        mine: row.senderId === userId,
        content: row.content,
        createdAt: row.createdAt.toISOString(),
      })),
      expiresAt: new Date(session.expiresAtMs).toISOString(),
    };
  }

  // ---- Ending sessions (leave / skip / block / expiry) ----

  async leaveSession(userId: string, sessionId: string): Promise<{ left: true }> {
    const session = await this.resolveParticipantSession(userId, sessionId);
    await this.endSession(session.id, 'LEFT', userId);
    return { left: true };
  }

  async skipSession(userId: string, sessionId: string): Promise<RandomJoinResult | null> {
    const session = await this.resolveParticipantSession(userId, sessionId);
    const ended = await this.endSession(session.id, 'SKIPPED', userId);
    if (!ended) {
      return null;
    }
    return this.joinQueue(userId);
  }

  private async endSession(sessionId: string, reason: EndReason, actorId?: string): Promise<boolean> {
    const session = await this.loadSession(sessionId);
    if (!session) {
      return false;
    }

    const updated = await this.prisma.randomChatSession.updateMany({
      where: { id: sessionId, status: 'ACTIVE' },
      data: { status: 'ENDED', endReason: reason, endedAt: new Date() },
    });
    if (updated.count === 0) {
      return false;
    }

    // Retention: message content is purged the moment a session ends.
    await this.prisma.randomChatMessage
      .deleteMany({ where: { sessionId } })
      .catch(() => undefined);

    try {
      const client = this.client();
      await client.del(this.sessionKey(sessionId));
      for (const participantId of [session.userAId, session.userBId]) {
        const key = this.userSessionKey(participantId);
        const mapped = await client.get(key).catch(() => null);
        if (mapped === sessionId) {
          await client.del(key).catch(() => undefined);
        }
      }
      await client.zrem(EXPIRY_KEY, sessionId).catch(() => undefined);
    } catch {
      // Redis cleanup is best-effort; DB state is authoritative.
    }

    for (const participantId of [session.userAId, session.userBId]) {
      this.emitter?.emitToUser(participantId, 'random:session-ended', {
        sessionId,
        reason: this.mapEndReasonForClient(reason, participantId === actorId),
      });
    }
    this.emitter?.removeUsersFromSessionRoom(sessionId, [session.userAId, session.userBId]);
    return true;
  }

  private mapEndReasonForClient(reason: EndReason, isActor: boolean): string {
    if (reason === 'EXPIRED') {
      return 'EXPIRED';
    }
    if (!isActor) {
      return 'PARTNER_LEFT';
    }
    return reason;
  }

  async handleUserDisconnect(userId: string): Promise<void> {
    if (await this.isQueued(userId)) {
      await this.leaveQueue(userId);
    }
    const session = await this.getActiveSessionInternalForUser(userId).catch(() => null);
    if (session) {
      this.emitter?.emitToUser(this.otherUserId(session, userId), 'random:partner-disconnected', {
        sessionId: session.id,
      });
    }
  }

  // ---- Expiry sweeper ----

  async runExpirySweep(): Promise<void> {
    if (this.sweepRunning) {
      return;
    }
    this.sweepRunning = true;
    try {
      const client = this.client();
      const now = Date.now();

      const due = await client.zrangebyscore(EXPIRY_KEY, '-inf', now).catch(() => [] as string[]);
      for (const sessionId of due) {
        await this.endSession(sessionId, 'EXPIRED').catch((error) => {
          this.logger.warn(
            `Failed to expire random session ${sessionId}: ${(error as Error).message}`,
          );
        });
      }

      const soon = await client
        .zrangebyscore(EXPIRY_KEY, now, now + EXPIRY_WARN_MS)
        .catch(() => [] as string[]);
      for (const sessionId of soon) {
        const hash = await client.hgetall(this.sessionKey(sessionId)).catch(() => null);
        if (!hash || !hash.expiresAtMs || hash.warned === '1') {
          continue;
        }
        await client.hset(this.sessionKey(sessionId), 'warned', '1').catch(() => undefined);
        const expiresAtMs = Number(hash.expiresAtMs);
        this.emitter?.emitToSessionRoom(sessionId, 'random:expiring', {
          sessionId,
          expiresAt: new Date(expiresAtMs).toISOString(),
          secondsLeft: Math.max(0, Math.ceil((expiresAtMs - now) / 1000)),
        });
      }
    } finally {
      this.sweepRunning = false;
    }
  }

  // ---- Moderation + conversion (identity resolved server-side) ----

  async reportSession(
    userId: string,
    sessionId: string,
    dto: RandomReportDto,
  ): Promise<{ reported: true; reportId: string }> {
    const session = await this.resolveParticipantSession(userId, sessionId);
    const partnerId = this.otherUserId(session, userId);
    const report = await this.reportsService.createReport(userId, {
      targetType: 'USER',
      targetId: partnerId,
      reason: dto.reason,
      description: dto.description,
    } as CreateReportDto);
    // Sanitized: the raw report (which contains the partner's user id)
    // must never reach the client.
    return { reported: true, reportId: report.id };
  }

  async blockSession(userId: string, sessionId: string): Promise<{ blocked: true }> {
    const session = await this.resolveParticipantSession(userId, sessionId);
    const partnerId = this.otherUserId(session, userId);
    await this.blocksService.blockUser(userId, partnerId);
    await this.endSession(session.id, 'BLOCKED', userId);
    // Sanitized: no blocker/blocked ids in the response.
    return { blocked: true };
  }

  async friendRequestSession(
    userId: string,
    sessionId: string,
  ): Promise<{ sent: true; status: string }> {
    const session = await this.resolveParticipantSession(userId, sessionId);
    const partnerId = this.otherUserId(session, userId);
    const result = await this.usersService.sendFriendRequest(
      userId,
      { userId: partnerId },
      { anonymous: true },
    );
    // Sanitized: the Phase 7 friend summary (identity) is stripped —
    // identities are only revealed through the normal friend surfaces
    // after the recipient chooses to engage there.
    return { sent: true, status: result.status };
  }
}
