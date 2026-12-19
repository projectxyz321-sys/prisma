import { Injectable, Logger } from '@nestjs/common';
import type { Server } from 'socket.io';

@Injectable()
export class CommunityChatRoomService {
  private readonly logger = new Logger(CommunityChatRoomService.name);
  private server: Server | null = null;
  private readonly socketsByUser = new Map<string, Set<string>>();

  setServer(server: Server): void {
    this.server = server;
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

  trackSocket(userId: string, socketId: string): void {
    let sockets = this.socketsByUser.get(userId);
    if (!sockets) {
      sockets = new Set<string>();
      this.socketsByUser.set(userId, sockets);
    }
    sockets.add(socketId);
  }

  untrackSocket(userId: string, socketId: string): boolean {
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

  isUserOnline(userId: string): boolean {
    return (this.socketsByUser.get(userId)?.size ?? 0) > 0;
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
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
}
