import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis;
  private isConnected = false;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit(): Promise<void> {
    const redisUrl = this.configService.get<string>('REDIS_URL') ?? 'redis://localhost:7379';
    
    this.client = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times: number) => {
        if (times > 3) {
          this.logger.error('Redis connection failed after 3 retries');
          return null;
        }
        return Math.min(times * 200, 2000);
      },
      lazyConnect: true,
    });

    this.client.on('connect', () => {
      this.isConnected = true;
      this.logger.log('Redis connected');
    });

    this.client.on('ready', () => {
      this.isConnected = true;
      this.logger.log('Redis ready');
    });

    this.client.on('error', (err: Error) => {
      this.isConnected = false;
      this.logger.error(`Redis error: ${err.message}`);
    });

    this.client.on('close', () => {
      this.isConnected = false;
      this.logger.warn('Redis connection closed');
    });

    try {
      await this.client.connect();
    } catch (error) {
      this.logger.error(`Failed to connect to Redis: ${error instanceof Error ? error.message : 'Unknown error'}`);
      throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.quit();
      this.isConnected = false;
      this.logger.log('Redis disconnected');
    }
  }

  getClient(): Redis {
    return this.client;
  }

  isReady(): boolean {
    return this.isConnected && this.client?.status === 'ready';
  }

  async setWithTtl(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    await this.client.setex(key, ttlSeconds, value);
  }

  async get(key: string): Promise<string | null> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    return this.client.get(key);
  }

  async del(key: string): Promise<void> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    await this.client.del(key);
  }

  async exists(key: string): Promise<boolean> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    const result = await this.client.exists(key);
    return result === 1;
  }

  async incr(key: string): Promise<number> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    return this.client.incr(key);
  }

  async expire(key: string, ttlSeconds: number): Promise<void> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    await this.client.expire(key, ttlSeconds);
  }

  async ttl(key: string): Promise<number> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    return this.client.ttl(key);
  }

  async hset(key: string, field: string, value: string): Promise<void> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    await this.client.hset(key, field, value);
  }

  async hget(key: string, field: string): Promise<string | null> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    return this.client.hget(key, field);
  }

  async hgetall(key: string): Promise<Record<string, string>> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    return this.client.hgetall(key);
  }

  async hdel(key: string, field: string): Promise<void> {
    if (!this.isReady()) {
      throw new Error('Redis not connected');
    }
    await this.client.hdel(key, field);
  }
}