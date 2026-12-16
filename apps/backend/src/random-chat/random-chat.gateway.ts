import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { getAllowedCorsOrigins } from '../common/config/cors-origins.js';
import { RedisService } from '../redis/redis.service.js';
import { RandomChatService } from './random-chat.service.js';

const SEND_RATE_LIMIT_PER_MINUTE = 30;
const MAX_CLIENT_MESSAGE_ID_LENGTH = 100;
const TYPING_MIN_INTERVAL_MS = 400;

/**
 * Phase 8A: Socket.IO gateway for internal-testing random chat. Shares
 * the default namespace and JWT handshake rules with the social chats
 * gateway, but uses its own `random:*` events and rooms. Every payload
 * emitted here is alias-only — no user ids, usernames, emails or avatar
 * data ever crosses this boundary. Identity always comes from the
 * authenticated handshake (`socket.data.userId`), never from payloads.
 */
@WebSocketGateway({
  cors: { origin: getAllowedCorsOrigins(), credentials: true },
})
@Injectable()
export class RandomChatGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleInit {
  private readonly logger = new Logger(RandomChatGateway.name);
  private readonly socketsByUser = new Map<string, Set<string>>();
  private readonly lastTypingAtBySocket = new Map<string, number>();

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly prisma: PrismaService,
    private readonly randomChatService: RandomChatService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit(): void {
    this.randomChatService.registerEmitter(this);
  }

  afterInit(server: Server): void {
    server.use(async (socket: Socket, next: (err?: Error) => void) => {
      const userId = await this.authenticate(socket);
      if (!userId) {
        next(new Error('Unauthorized.'));
        return;
      }
      (socket.data as any).userId = userId;
      next();
    });
  }

  async handleConnection(@ConnectedSocket() client: Socket): Promise<void> {
    const userId =
      ((client.data as any)?.userId as string | undefined) ?? (await this.authenticate(client));
    if (!userId) {
      client.emit('auth:error', { message: 'Unauthorized.' });
      client.disconnect(true);
      return;
    }

    (client.data as any).userId = userId;
    this.trackSocket(userId, client.id);
    client.join(this.userRoom(userId));

    try {
      const reconnect = await this.randomChatService.getReconnectContext(userId);
      if (reconnect) {
        client.join(this.sessionRoom(reconnect.view.sessionId));
        client.emit('random:session', reconnect.view);
        this.emitToUser(reconnect.partnerId, 'random:partner-reconnected', {
          sessionId: reconnect.view.sessionId,
        });
      } else if (await this.randomChatService.isQueued(userId)) {
        client.emit('random:queue-status', { status: 'queued' });
      }
    } catch (error) {
      this.logger.debug(
        `Random-chat reconnect resync failed for user ${userId}: ${(error as Error).message}`,
      );
    }
  }

  async handleDisconnect(@ConnectedSocket() client: Socket): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    this.lastTypingAtBySocket.delete(client.id);
    if (!userId) {
      return;
    }
    const wasLast = this.untrackSocket(userId, client.id);
    if (!wasLast) {
      return;
    }
    try {
      await this.randomChatService.handleUserDisconnect(userId);
    } catch (error) {
      this.logger.debug(`Random-chat disconnect handling failed: ${(error as Error).message}`);
    }
  }

  @SubscribeMessage('random:join-queue')
  async handleJoinQueue(@ConnectedSocket() client: Socket): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId) {
      client.emit('random:error', { code: 'UNAUTHORIZED', message: 'Unauthorized.' });
      return;
    }
    try {
      const result = await this.randomChatService.joinQueue(userId);
      if (result.status === 'queued') {
        client.emit('random:queue-status', { status: 'queued' });
      }
      // A match (if any) is delivered to both users as `random:matched`
      // by the service via emitToUser.
    } catch (error) {
      client.emit('random:error', {
        code: 'JOIN_FAILED',
        message: (error as Error).message ?? 'Could not join the queue.',
      });
    }
  }

  @SubscribeMessage('random:leave-queue')
  async handleLeaveQueue(@ConnectedSocket() client: Socket): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId) {
      return;
    }
    try {
      await this.randomChatService.leaveQueue(userId);
      client.emit('random:queue-status', { status: 'left' });
    } catch {
      // Best-effort: queue entries are also pruned on match/disconnect.
    }
  }

  @SubscribeMessage('random:message:send')
  async handleSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    const clientMessageId: string | null =
      typeof payload?.clientMessageId === 'string' ? payload.clientMessageId : null;

    if (!userId) {
      client.emit('random:message:ack', { clientMessageId, ok: false, error: 'Unauthorized.' });
      return;
    }
    if (!payload || typeof payload.sessionId !== 'string' || payload.sessionId.length === 0) {
      client.emit('random:message:ack', {
        clientMessageId,
        ok: false,
        error: 'Invalid message payload.',
      });
      return;
    }
    if (clientMessageId && clientMessageId.length > MAX_CLIENT_MESSAGE_ID_LENGTH) {
      client.emit('random:message:ack', {
        clientMessageId,
        ok: false,
        error: 'Invalid client message id.',
      });
      return;
    }

    try {
      if (await this.isSendRateLimited(userId)) {
        client.emit('random:message:ack', {
          clientMessageId,
          ok: false,
          error: 'You are sending messages too quickly. Please wait a moment.',
        });
        return;
      }

      const result = await this.randomChatService.sendMessage(
        userId,
        payload.sessionId,
        typeof payload.content === 'string' ? payload.content : undefined,
      );

      this.emitToUser(result.partnerId, 'random:message', {
        ...result.message,
        sessionId: result.sessionId,
        mine: false,
      });
      client.emit('random:message:ack', {
        clientMessageId,
        ok: true,
        message: { ...result.message, sessionId: result.sessionId, mine: true },
      });
    } catch (error) {
      client.emit('random:message:ack', {
        clientMessageId,
        ok: false,
        error: (error as Error).message ?? 'Could not send message.',
      });
    }
  }

  @SubscribeMessage('random:typing')
  async handleTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId || typeof payload?.sessionId !== 'string') {
      return;
    }
    const now = Date.now();
    const last = this.lastTypingAtBySocket.get(client.id) ?? 0;
    if (now - last < TYPING_MIN_INTERVAL_MS) {
      return;
    }
    this.lastTypingAtBySocket.set(client.id, now);
    try {
      const partnerId = await this.randomChatService.getPartnerIdIfParticipant(
        userId,
        payload.sessionId,
      );
      if (partnerId) {
        this.emitToUser(partnerId, 'random:typing', {
          sessionId: payload.sessionId,
          isTyping: payload.isTyping === true,
        });
      }
    } catch {
      // Typing signals are best-effort.
    }
  }

  @SubscribeMessage('random:leave')
  async handleLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId || typeof payload?.sessionId !== 'string') {
      return;
    }
    try {
      await this.randomChatService.leaveSession(userId, payload.sessionId);
    } catch {
      // Session-end events are the source of truth; ignore stale leaves.
    }
  }

  @SubscribeMessage('random:skip')
  async handleSkip(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId || typeof payload?.sessionId !== 'string') {
      return;
    }
    try {
      const result = await this.randomChatService.skipSession(userId, payload.sessionId);
      if (result?.status === 'queued') {
        client.emit('random:queue-status', { status: 'queued' });
      }
      // A new match is delivered as `random:matched` by the service.
    } catch (error) {
      client.emit('random:error', {
        code: 'SKIP_FAILED',
        message: (error as Error).message ?? 'Could not skip.',
      });
    }
  }

  // ---- Emission API used by RandomChatService ----

  isUserOnline(userId: string): boolean {
    return (this.socketsByUser.get(userId)?.size ?? 0) > 0;
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    if (!this.server) {
      return;
    }
    this.server.to(this.userRoom(userId)).emit(event, payload);
  }

  emitToSessionRoom(sessionId: string, event: string, payload: unknown): void {
    if (!this.server) {
      return;
    }
    this.server.to(this.sessionRoom(sessionId)).emit(event, payload);
  }

  placeUsersInSessionRoom(sessionId: string, userIds: string[]): void {
    if (!this.server) {
      return;
    }
    for (const userId of userIds) {
      const socketIds = this.socketsByUser.get(userId);
      if (!socketIds) {
        continue;
      }
      for (const socketId of socketIds) {
        this.server.in(socketId).socketsJoin(this.sessionRoom(sessionId));
      }
    }
  }

  removeUsersFromSessionRoom(sessionId: string, userIds: string[]): void {
    if (!this.server) {
      return;
    }
    for (const userId of userIds) {
      const socketIds = this.socketsByUser.get(userId);
      if (!socketIds) {
        continue;
      }
      for (const socketId of socketIds) {
        this.server.in(socketId).socketsLeave(this.sessionRoom(sessionId));
      }
    }
  }

  private trackSocket(userId: string, socketId: string): void {
    let sockets = this.socketsByUser.get(userId);
    if (!sockets) {
      sockets = new Set<string>();
      this.socketsByUser.set(userId, sockets);
    }
    sockets.add(socketId);
  }

  /** Returns true when that was the user's last tracked socket. */
  private untrackSocket(userId: string, socketId: string): boolean {
    const sockets = this.socketsByUser.get(userId);
    if (!sockets) {
      return true;
    }
    sockets.delete(socketId);
    if (sockets.size > 0) {
      return false;
    }
    this.socketsByUser.delete(userId);
    return true;
  }

  private async isSendRateLimited(userId: string): Promise<boolean> {
    try {
      const key = `random:chat:send:${userId}`;
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.expire(key, 60);
      }
      return count > SEND_RATE_LIMIT_PER_MINUTE;
    } catch {
      return false;
    }
  }

  private async authenticate(client: Socket): Promise<string | null> {
    const authToken = (client.handshake.auth as any)?.token;
    const header = client.handshake.headers?.authorization;
    const token =
      typeof authToken === 'string' && authToken.length > 0
        ? authToken
        : typeof header === 'string' && header.startsWith('Bearer ')
          ? header.substring(7)
          : null;
    if (!token) {
      return null;
    }

    try {
      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
      if (!user || !user.isActive || user.isBanned) {
        return null;
      }
      if (user.suspendedUntil && user.suspendedUntil > new Date()) {
        return null;
      }
      if ((payload.tv ?? 0) !== user.tokenVersion) {
        return null;
      }
      return user.id;
    } catch {
      return null;
    }
  }

  private userRoom(userId: string): string {
    return `user:${userId}`;
  }

  private sessionRoom(sessionId: string): string {
    return `random:${sessionId}`;
  }
}
