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
import { CommunitiesService } from './communities.service.js';

const SEND_RATE_LIMIT_PER_MINUTE = 30;
const MAX_CLIENT_MESSAGE_ID_LENGTH = 100;
const TYPING_MIN_INTERVAL_MS = 400;

@WebSocketGateway({
  cors: { origin: getAllowedCorsOrigins(), credentials: true },
})
@Injectable()
export class CommunityChatGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleInit {
  private readonly logger = new Logger(CommunityChatGateway.name);
  private readonly socketsByUser = new Map<string, Set<string>>();
  private readonly lastTypingAtBySocket = new Map<string, number>();

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly prisma: PrismaService,
    private readonly communitiesService: CommunitiesService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit(): void {
    // CommunitiesService registers this gateway as emitter if needed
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
      const chatIds = await this.getUserCommunityChatIds(userId);
      for (const chatId of chatIds) {
        client.join(this.chatRoom(chatId));
      }
    } catch (error) {
      this.logger.warn(`Failed to join community chat rooms for user ${userId}: ${(error as Error).message}`);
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
  }

  @SubscribeMessage('community:message:send')
  async handleSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    const clientMessageId: string | null =
      typeof payload?.clientMessageId === 'string' ? payload.clientMessageId : null;

    if (!userId) {
      client.emit('community:message:ack', { clientMessageId, ok: false, error: 'Unauthorized.' });
      return;
    }
    if (!payload || typeof payload.chatId !== 'string' || payload.chatId.length === 0) {
      client.emit('community:message:ack', {
        clientMessageId,
        ok: false,
        error: 'Invalid message payload.',
      });
      return;
    }
    if (clientMessageId && clientMessageId.length > MAX_CLIENT_MESSAGE_ID_LENGTH) {
      client.emit('community:message:ack', {
        clientMessageId,
        ok: false,
        error: 'Invalid client message id.',
      });
      return;
    }

    try {
      if (await this.isSendRateLimited(userId)) {
        client.emit('community:message:ack', {
          clientMessageId,
          ok: false,
          error: 'You are sending messages too quickly. Please wait a moment.',
        });
        return;
      }

      const result = await this.communitiesService.sendCommunityChatMessage(userId, payload.chatId, {
        content: typeof payload.content === 'string' ? payload.content : undefined,
        mediaId: typeof payload.mediaId === 'string' ? payload.mediaId : undefined,
        clientMessageId: clientMessageId ?? undefined,
      });

      if (!result.deduped) {
        await this.emitNewMessage(result.message, userId);
      }
      client.emit('community:message:ack', {
        clientMessageId,
        ok: true,
        message: result.message,
        deduped: result.deduped,
      });
    } catch (error) {
      client.emit('community:message:ack', {
        clientMessageId,
        ok: false,
        error: (error as Error).message ?? 'Could not send message.',
      });
    }
  }

  @SubscribeMessage('community:message:delivered')
  async handleDelivered(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId || typeof payload?.messageId !== 'string') {
      return;
    }
    try {
      const result = await this.communitiesService.markCommunityChatDelivered(userId, payload.messageId);
      this.emitStatus(result.chatId, {
        messageId: result.messageId,
        status: result.status,
        deliveredAt: result.deliveredAt,
      });
    } catch (error) {
      this.logger.debug(`community:message:delivered rejected for user ${userId}: ${(error as Error).message}`);
    }
  }

  @SubscribeMessage('community:message:read')
  async handleRead(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId || typeof payload?.chatId !== 'string') {
      return;
    }
    try {
      const result = await this.communitiesService.markCommunityChatRead(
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
      this.logger.debug(`community:message:read rejected for user ${userId}: ${(error as Error).message}`);
    }
  }

  @SubscribeMessage('community:typing')
  async handleTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): Promise<void> {
    const userId = (client.data as any)?.userId as string | undefined;
    if (!userId || typeof payload?.chatId !== 'string') {
      return;
    }
    const now = Date.now();
    const last = this.lastTypingAtBySocket.get(client.id) ?? 0;
    if (now - last < TYPING_MIN_INTERVAL_MS) {
      return;
    }
    this.lastTypingAtBySocket.set(client.id, now);
    try {
      const participantIds = await this.getCommunityChatParticipantIds(payload.chatId, userId);
      for (const participantId of participantIds) {
        this.emitToUser(participantId, 'community:typing', {
          chatId: payload.chatId,
          userId,
          isTyping: payload.isTyping === true,
        });
      }
    } catch {
      // Typing signals are best-effort.
    }
  }

  async broadcastNewMessage(message: any, senderId: string): Promise<void> {
    await this.emitNewMessage(message, senderId);
  }

  broadcastReadStatus(chatId: string, upToMessageId: string | null, readAt: Date | null): void {
    this.emitStatus(chatId, { upToMessageId, status: 'READ', readAt });
  }

  revokeUserAccess(chatId: string, userId: string): void {
    if (!this.server) {
      return;
    }
    const socketIds = this.socketsByUser.get(userId);
    if (!socketIds) {
      return;
    }
    for (const socketId of socketIds) {
      this.server.in(socketId).socketsLeave(this.chatRoom(chatId));
    }
  }

  private async emitNewMessage(message: any, senderId: string): Promise<void> {
    if (!this.server) {
      return;
    }
    this.server.to(this.chatRoom(message.chatId)).emit('community:message:new', message);

    const recipientIds = await this.getCommunityChatParticipantIds(message.chatId, senderId);
    for (const recipientId of recipientIds) {
      const isOnline = await this.isUserOnline(recipientId);
      if (isOnline) {
        const transition = await this.communitiesService.markCommunityChatDeliveredSystem(message.id, recipientId);
        if (transition.changed) {
          this.emitStatus(message.chatId, {
            messageId: message.id,
            status: 'DELIVERED',
            deliveredAt: transition.deliveredAt,
          });
        }
      }
    }
  }

  private emitStatus(chatId: string, payload: any): void {
    if (this.server) {
      this.server.to(this.chatRoom(chatId)).emit('community:message:status', payload);
    }
  }

  private async isSendRateLimited(userId: string): Promise<boolean> {
    try {
      const key = `community:chat:send:${userId}`;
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

  private async getUserCommunityChatIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.chatParticipant.findMany({
      where: {
        userId,
        leftAt: null,
        chat: { type: 'COMMUNITY' },
      },
      select: { chatId: true },
    });
    return rows.map((row) => row.chatId);
  }

  private async getCommunityChatParticipantIds(chatId: string, excludeUserId: string): Promise<string[]> {
    const rows = await this.prisma.chatParticipant.findMany({
      where: { chatId, userId: { not: excludeUserId }, leftAt: null },
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }

  private isUserOnline(userId: string): boolean {
    return (this.socketsByUser.get(userId)?.size ?? 0) > 0;
  }

  private emitToUser(userId: string, event: string, payload: unknown): void {
    if (!this.server) {
      return;
    }
    this.server.to(this.userRoom(userId)).emit(event, payload);
  }

  private userRoom(userId: string): string {
    return `user:${userId}`;
  }

  private chatRoom(chatId: string): string {
    return `chat:${chatId}`;
  }

  private trackSocket(userId: string, socketId: string): void {
    let sockets = this.socketsByUser.get(userId);
    if (!sockets) {
      sockets = new Set<string>();
      this.socketsByUser.set(userId, sockets);
    }
    sockets.add(socketId);
  }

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
}
