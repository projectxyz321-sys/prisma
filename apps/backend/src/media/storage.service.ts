import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isPlaceholderValue } from './media.constants.js';

export interface ObjectHead {
  sizeBytes: number;
  contentType: string;
}

/**
 * Reusable Tigris Object Storage service (S3-compatible API).
 * The bucket is private: objects are only ever reached through short-lived
 * presigned URLs minted here after backend authorization checks.
 * Credentials come exclusively from backend environment variables.
 */
export const DEFAULT_TIGRIS_ENDPOINT = 'https://tigris.dev';
export const DEFAULT_TIGRIS_REGION = 'auto';
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly bucketName: string | null;
  private readonly endpoint: string;
  private readonly region: string;
  private readonly accessKeyId: string | null;
  private readonly secretAccessKey: string | null;
  private client: S3Client | null = null;

  constructor(private readonly configService: ConfigService) {
    const configuredEndpoint = configService.get<string>('TIGRIS_ENDPOINT');
    const configuredRegion = configService.get<string>('TIGRIS_REGION');
    const accessKeyId = configService.get<string>('TIGRIS_ACCESS_KEY_ID');
    const secretAccessKey = configService.get<string>('TIGRIS_SECRET_ACCESS_KEY');
    const bucketName = configService.get<string>('TIGRIS_BUCKET_NAME');

    this.endpoint = this.resolveEndpoint(configuredEndpoint);
    this.region = isPlaceholderValue(configuredRegion) ? DEFAULT_TIGRIS_REGION : (configuredRegion as string).trim();
    this.accessKeyId = isPlaceholderValue(accessKeyId) ? null : (accessKeyId as string);
    this.secretAccessKey = isPlaceholderValue(secretAccessKey) ? null : (secretAccessKey as string);
    this.bucketName = isPlaceholderValue(bucketName) ? null : bucketName!.trim();

    if (!this.isConfigured()) {
      this.logger.warn('Tigris object storage is not configured. Media uploads are disabled.');
    }
  }

  isConfigured(): boolean {
    return !!(this.bucketName && this.endpoint && this.accessKeyId && this.secretAccessKey);
  }

  async createPresignedPutUrl(key: string, contentType: string, expiresInSeconds: number): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucketName as string,
      Key: key,
      ContentType: contentType,
    });
    return getSignedUrl(this.getClient(), command, { expiresIn: expiresInSeconds });
  }

  async createPresignedGetUrl(key: string, expiresInSeconds: number): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucketName as string,
      Key: key,
    });
    return getSignedUrl(this.getClient(), command, { expiresIn: expiresInSeconds });
  }

  async headObject(key: string): Promise<ObjectHead | null> {
    try {
      const result = await this.getClient().send(
        new HeadObjectCommand({ Bucket: this.bucketName as string, Key: key }),
      );
      return {
        sizeBytes: result.ContentLength ?? 0,
        contentType: result.ContentType ?? '',
      };
    } catch (error) {
      if (this.isNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  }

  async getObjectPrefix(key: string, byteCount: number): Promise<Uint8Array> {
    const result = await this.getClient().send(
      new GetObjectCommand({
        Bucket: this.bucketName as string,
        Key: key,
        Range: `bytes=0-${Math.max(0, byteCount - 1)}`,
      }),
    );
    if (!result.Body) {
      return new Uint8Array();
    }
    return result.Body.transformToByteArray();
  }

  async deleteObject(key: string): Promise<void> {
    try {
      await this.getClient().send(
        new DeleteObjectCommand({ Bucket: this.bucketName as string, Key: key }),
      );
    } catch (error) {
      if (!this.isNotFoundError(error)) {
        throw error;
      }
    }
  }

  private resolveEndpoint(configuredEndpoint: string | undefined): string {
    if (!isPlaceholderValue(configuredEndpoint)) {
      const endpoint = (configuredEndpoint as string).trim().replace(/\/+$/, '');
      if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
        return endpoint;
      }
    }
    return DEFAULT_TIGRIS_ENDPOINT;
  }

  private getClient(): S3Client {
    if (!this.isConfigured()) {
      throw new Error('Object storage is not configured.');
    }
    if (!this.client) {
      this.client = new S3Client({
        region: this.region,
        endpoint: this.endpoint,
        credentials: {
          accessKeyId: this.accessKeyId as string,
          secretAccessKey: this.secretAccessKey as string,
        },
      });
    }
    return this.client;
  }

  private isNotFoundError(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
      return false;
    }
    const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } };
    return (
      candidate.name === 'NotFound' ||
      candidate.name === 'NoSuchKey' ||
      candidate.name === 'NoSuchObject' ||
      candidate.$metadata?.httpStatusCode === 404
    );
  }
}
