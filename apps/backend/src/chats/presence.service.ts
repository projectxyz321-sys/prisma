import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service.js';

const PRESENCE_REDIS_TTL_SECONDS = 90;
const PRESENCE_KEY_PREFIX = 'presence:';

/**
 * Socket-presence registry for a single backend instance. The in-memory map
 * of live sockets is the source of truth for `isOnline`; Redis mirrors it
 * (`presence:<userId>`, refreshed by client heartbeats) so presence survives
 * as a coordinated signal and can be read even if the socket map is cold.
 * `lastSeenAt` in PostgreSQL remains the durable fallback.
 */
@Injectable()
export class PresenceService {
  private readonly socketsByUser = new Map<string, Set<string>>();

  constructor(private readonly redis: RedisService) {}

  /** Returns true when this is the user's first live socket. */
  async addSocket(userId: string, socketId: string): Promise<boolean> {
    let sockets = this.socketsByUser.get(userId);
    if (!sockets) {
      sockets = new Set<string>();
      this.socketsByUser.set(userId, sockets);
    }
    sockets.add(socketId);
    const isFirst = sockets.size === 1;
    if (isFirst) {
      await this.writeRedisPresence(userId);
    }
    return isFirst;
  }

  /** Returns true when that was the user's last live socket. */
  async removeSocket(userId: string, socketId: string): Promise<boolean> {
    const sockets = this.socketsByUser.get(userId);
    if (!sockets) {
      return true;
    }
    sockets.delete(socketId);
    if (sockets.size > 0) {
      return false;
    }
    this.socketsByUser.delete(userId);
    try {
      await this.redis.del(this.keyFor(userId));
    } catch {
      // Redis is best-effort for presence; the in-memory map already moved.
    }
    return true;
  }

  isOnline(userId: string): boolean {
    return (this.socketsByUser.get(userId)?.size ?? 0) > 0;
  }

  async isOnlineWithRedis(userId: string): Promise<boolean> {
    if (this.isOnline(userId)) {
      return true;
    }
    try {
      return (await this.redis.get(this.keyFor(userId))) !== null;
    } catch {
      return false;
    }
  }

  async refresh(userId: string): Promise<void> {
    if (this.isOnline(userId)) {
      await this.writeRedisPresence(userId);
    }
  }

  private keyFor(userId: string): string {
    return `${PRESENCE_KEY_PREFIX}${userId}`;
  }

  private async writeRedisPresence(userId: string): Promise<void> {
    try {
      await this.redis.setWithTtl(this.keyFor(userId), '1', PRESENCE_REDIS_TTL_SECONDS);
    } catch {
      // Presence must never break message delivery when Redis is unavailable.
    }
  }
}
