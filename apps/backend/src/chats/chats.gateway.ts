import { Injectable, Logger } from '@nestjs/common';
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
import { ChatsService } from './chats.service.js';
import { PresenceService } from './presence.service.js';

const SEND_RATE_LIMIT_PER_MINUTE = 30;
const MAX_CLIENT_MESSAGE_ID_LENGTH = 100;

@WebSocketGateway({
  cors: { origin: getAllowedCorsOrigins(), credentials: true },
})
@Injectable()
export class ChatsGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(ChatsGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly prisma: PrismaService,
    private readonly chatsService: ChatsService,
    private readonly presence: PresenceService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redis: RedisService,
  ) {}

  /**
   * Handshake middleware: authenticate before the socket connects so invalid
   * or revoked tokens never establish a session (client gets connect_error).
   */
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
    const isFirstSocket = await this.presence.addSocket(userId, client.id);
    client.join(this.userRoom(userId));

    try {
      const chatIds = await this.chatsService.listUserChatIds(userId);
      for (const chatId of chatIds) {
        client.join(this.chatRoom(chatId));
      }
    } catch (error) {
      this.logger.warn(`Failed to join chat rooms for user ${userId}: ${(error as Error).message}`);
    }

    if (isFirstSocket) {
      await this.chatsService.touchLastSeen(userId);
      await this.broadcastPresence(userId, true, null);
    }

    try {
      const snapshot = await this.chatsService.getPresenceSnapshotForUser(userId);
      client.emit('presence:snapshot', snapshot);
    } catch {
      // Snapshot is best-effort; clients also refetch presence via REST.
    }
  }

  async handleDisconnect(@ConnectedSocket() client: Socket): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId) {
      return;
    }
    const wasLastSocket = await this.presence.removeSocket(userId, client.id);
    if (!wasLastSocket) {
      return;
    }
    const now = new Date();
    try {
      await this.prisma.user.update({ where: { id: userId }, data: { lastSeenAt: now } });
    } catch {
      // Best-effort bookkeeping only.
    }
    await this.broadcastPresence(userId, false, now);
  }

  @SubscribeMessage('presence:heartbeat')
  async handleHeartbeat(@ConnectedSocket() client: Socket): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (userId) {
      await this.presence.refresh(userId);
    }
  }

  @SubscribeMessage('message:send')
  async handleSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    const clientMessageId: string | null =
      typeof payload?.clientMessageId === 'string' ? payload.clientMessageId : null;

    if (!userId) {
      client.emit('message:ack', { clientMessageId, ok: false, error: 'Unauthorized.' });
      return;
    }
    if (!payload || typeof payload.chatId !== 'string' || payload.chatId.length === 0) {
      client.emit('message:ack', { clientMessageId, ok: false, error: 'Invalid message payload.' });
      return;
    }
    if (clientMessageId && clientMessageId.length > MAX_CLIENT_MESSAGE_ID_LENGTH) {
      client.emit('message:ack', { clientMessageId, ok: false, error: 'Invalid client message id.' });
      return;
    }

    try {
      if (await this.isSendRateLimited(userId)) {
        client.emit('message:ack', {
          clientMessageId,
          ok: false,
          error: 'You are sending messages too quickly. Please wait a moment.',
        });
        return;
      }

      const result = await this.chatsService.sendMessage(userId, payload.chatId, {
        content: typeof payload.content === 'string' ? payload.content : undefined,
        mediaId: typeof payload.mediaId === 'string' ? payload.mediaId : undefined,
        clientMessageId: clientMessageId ?? undefined,
      });

      if (!result.deduped) {
        await this.emitNewMessage(result.message, userId);
      }
      client.emit('message:ack', {
        clientMessageId,
        ok: true,
        message: result.message,
        deduped: result.deduped,
      });
    } catch (error) {
      client.emit('message:ack', {
        clientMessageId,
        ok: false,
        error: (error as Error).message ?? 'Could not send message.',
      });
    }
  }

  @SubscribeMessage('message:delivered')
  async handleDelivered(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId || typeof payload?.messageId !== 'string') {
      return;
    }
    try {
      const result = await this.chatsService.markDeliveredByRecipient(userId, payload.messageId);
      this.emitStatus(result.chatId, {
        messageId: result.messageId,
        status: result.status,
        deliveredAt: result.deliveredAt,
      });
    } catch (error) {
      this.logger.debug(`message:delivered rejected for user ${userId}: ${(error as Error).message}`);
    }
  }

  @SubscribeMessage('message:read')
  async handleRead(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId || typeof payload?.chatId !== 'string') {
      return;
    }
    try {
      const result = await this.chatsService.markRead(
        userId,
        payload.chatId,
        typeof payload.messageId === 'string' ? payload.messageId : undefined,
      );
      this.emitStatus(result.chatId, {
        upToMessageId: result.upToMessageId,
        status: 'READ',
        readAt: result.readAt,
      });
    } catch (error) {
      this.logger.debug(`message:read rejected for user ${userId}: ${(error as Error).message}`);
    }
  }

  /** Broadcast a REST-created message (and auto-delivery) to the chat room. */
  async broadcastNewMessage(message: any, senderId: string): Promise<void> {
    await this.emitNewMessage(message, senderId);
  }

  broadcastReadStatus(chatId: string, upToMessageId: string | null, readAt: Date | null): void {
    this.emitStatus(chatId, { upToMessageId, status: 'READ', readAt });
  }

  private async emitNewMessage(message: any, senderId: string): Promise<void> {
    if (!this.server) {
      return;
    }
    this.server.to(this.chatRoom(message.chatId)).emit('message:new', message);

    const recipientId = await this.chatsService.getDirectChatOtherUserId(message.chatId, senderId);
    if (recipientId && this.presence.isOnline(recipientId)) {
      const transition = await this.chatsService.markDeliveredSystem(message.id, recipientId);
      if (transition.changed) {
        this.emitStatus(message.chatId, {
          messageId: message.id,
          status: 'DELIVERED',
          deliveredAt: transition.deliveredAt,
        });
      }
    }
  }

  private emitStatus(chatId: string, payload: any): void {
    if (this.server) {
      this.server.to(this.chatRoom(chatId)).emit('message:status', payload);
    }
  }

  private async broadcastPresence(userId: string, isOnline: boolean, lastSeenAt: Date | null): Promise<void> {
    if (!this.server) {
      return;
    }
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { profile: { select: { onlineStatusVisibility: true } } },
      });
      if (!user?.profile || user.profile.onlineStatusVisibility === 'NOBODY') {
        return;
      }
      const friendIds = await this.chatsService.getAcceptedFriendIds(userId);
      for (const friendId of friendIds) {
        this.server.to(this.userRoom(friendId)).emit('presence:update', {
          userId,
          isOnline,
          lastSeenAt: isOnline ? null : lastSeenAt,
        });
      }
    } catch (error) {
      this.logger.warn(`Presence broadcast failed for user ${userId}: ${(error as Error).message}`);
    }
  }

  private async isSendRateLimited(userId: string): Promise<boolean> {
    try {
      const key = `chat:send:${userId}`;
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

  private chatRoom(chatId: string): string {
    return `chat:${chatId}`;
  }
}
