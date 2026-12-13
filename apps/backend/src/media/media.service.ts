import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { StorageService } from './storage.service.js';
import type { InitiateMediaUploadDto } from './dto/media.dto.js';
import {
  ALLOWED_MIME_TYPES_BY_CATEGORY,
  DEFAULT_MAX_IMAGE_BYTES,
  DEFAULT_MAX_PROFILE_PICTURE_BYTES,
  DEFAULT_MAX_VIDEO_BYTES,
  EXPECTED_MAGIC_KINDS_BY_MIME_TYPE,
  EXTENSION_BY_MIME_TYPE,
  MAGIC_PREFIX_BYTES,
  MEDIA_GET_URL_TTL_SECONDS,
  MEDIA_PUT_URL_TTL_SECONDS,
  STALE_PENDING_UPLOAD_HOURS,
  sniffMediaKind,
} from './media.constants.js';

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly maxBytesByCategory: Record<string, number>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly configService: ConfigService,
  ) {
    this.maxBytesByCategory = {
      PROFILE_PICTURE: this.readLimitBytes('MEDIA_MAX_PROFILE_PICTURE_MB', DEFAULT_MAX_PROFILE_PICTURE_BYTES),
      IMAGE: this.readLimitBytes('MEDIA_MAX_IMAGE_MB', DEFAULT_MAX_IMAGE_BYTES),
      VIDEO: this.readLimitBytes('MEDIA_MAX_VIDEO_MB', DEFAULT_MAX_VIDEO_BYTES),
    };
  }

  async initiateUpload(ownerId: string, dto: InitiateMediaUploadDto) {
    const category = dto.category as unknown as string;
    const mimeType = dto.mimeType.toLowerCase().trim().split(';')[0].trim();

    const allowedMimeTypes = ALLOWED_MIME_TYPES_BY_CATEGORY[category] ?? [];
    if (!allowedMimeTypes.includes(mimeType)) {
      throw new BadRequestException(`Unsupported MIME type "${mimeType}" for category ${category}.`);
    }

    if (dto.setAsAvatar && category !== 'PROFILE_PICTURE') {
      throw new BadRequestException('Only profile pictures can be set as the avatar.');
    }

    const maxBytes = this.maxBytesByCategory[category];
    if (!Number.isInteger(dto.sizeBytes) || dto.sizeBytes < 1) {
      throw new BadRequestException('sizeBytes must be a positive integer.');
    }
    if (dto.sizeBytes > maxBytes) {
      const limitMb = Math.round(maxBytes / (1024 * 1024));
      throw new BadRequestException(`File exceeds the maximum size of ${limitMb} MB for category ${category}.`);
    }

    if (!this.storage.isConfigured()) {
      throw new ServiceUnavailableException('Media storage is not configured. Please try again later.');
    }

    await this.cleanupStalePendingUploads(ownerId);

    const extension = EXTENSION_BY_MIME_TYPE[mimeType] ?? '';
    const key = `users/${ownerId}/${category.toLowerCase()}/${crypto.randomUUID()}${extension}`;
    const visibility = category === 'PROFILE_PICTURE' ? 'PRIVATE' : ((dto.visibility as string | undefined) ?? 'PRIVATE');

    const media = await this.prisma.media.create({
      data: {
        ownerId,
        key,
        category: dto.category,
        visibility: visibility as any,
        mimeType,
        sizeBytes: dto.sizeBytes,
        originalFileName: this.sanitizeFileName(dto.fileName),
        setAsAvatar: category === 'PROFILE_PICTURE' ? !!dto.setAsAvatar : false,
      },
    });

    const uploadUrl = await this.storage.createPresignedPutUrl(key, mimeType, MEDIA_PUT_URL_TTL_SECONDS);

    return {
      mediaId: media.id,
      key: media.key,
      uploadUrl,
      expiresInSeconds: MEDIA_PUT_URL_TTL_SECONDS,
      requiredHeaders: { 'Content-Type': mimeType },
      category: media.category,
      mimeType: media.mimeType,
      sizeBytes: media.sizeBytes,
      status: media.status,
    };
  }

  async confirmUpload(ownerId: string, mediaId: string) {
    const media = await this.findMediaOrThrow(mediaId);
    this.assertOwner(media, ownerId);

    if (media.status === 'READY') {
      return { media, alreadyConfirmed: true };
    }
    if (media.status !== 'PENDING_UPLOAD') {
      throw new ConflictException(`Media cannot be confirmed from status ${media.status}.`);
    }
    if (!this.storage.isConfigured()) {
      throw new ServiceUnavailableException('Media storage is not configured. Please try again later.');
    }

    const head = await this.storage.headObject(media.key);
    if (!head) {
      throw new ConflictException('The uploaded file was not found in storage. Please upload it again.');
    }

    if (head.sizeBytes !== media.sizeBytes) {
      await this.failAndDeleteObject(media, 'File size does not match the size declared at initiation.');
    }

    const actualContentType = (head.contentType || '').split(';')[0].trim().toLowerCase();
    if (actualContentType !== media.mimeType) {
      await this.failAndDeleteObject(media, 'File content type does not match the declared MIME type.');
    }

    const prefix = await this.storage.getObjectPrefix(media.key, MAGIC_PREFIX_BYTES);
    const detectedKind = sniffMediaKind(prefix);
    const expectedKinds = EXPECTED_MAGIC_KINDS_BY_MIME_TYPE[media.mimeType] ?? [];
    if (!detectedKind || !expectedKinds.includes(detectedKind)) {
      await this.failAndDeleteObject(media, 'File content does not match its declared type.');
    }

    const updated = await this.prisma.media.update({
      where: { id: media.id },
      data: { status: 'READY', confirmedAt: new Date() },
    });

    if (updated.setAsAvatar && updated.category === 'PROFILE_PICTURE') {
      await this.prisma.profile.updateMany({
        where: { userId: ownerId },
        data: { avatarUrl: updated.key, avatarMediaId: updated.id },
      });
    }

    return { media: updated, alreadyConfirmed: false };
  }

  async getMyMedia(ownerId: string, mediaId: string) {
    const media = await this.findMediaOrThrow(mediaId);
    this.assertOwner(media, ownerId);
    return media;
  }

  async listMyMedia(ownerId: string) {
    return this.prisma.media.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async createAccessUrl(requesterId: string, mediaId: string) {
    const media = await this.findMediaOrThrow(mediaId);
    await this.assertCanAccess(requesterId, media);

    if (media.status !== 'READY') {
      throw new ConflictException('Media is not ready for access yet.');
    }
    if (!this.storage.isConfigured()) {
      throw new ServiceUnavailableException('Media storage is not configured. Please try again later.');
    }

    const url = await this.storage.createPresignedGetUrl(media.key, MEDIA_GET_URL_TTL_SECONDS);
    return { url, expiresInSeconds: MEDIA_GET_URL_TTL_SECONDS, mediaId: media.id };
  }

  async deleteMedia(ownerId: string, mediaId: string) {
    const media = await this.findMediaOrThrow(mediaId);
    this.assertOwner(media, ownerId);

    if (media.status !== 'DELETED') {
      if (this.storage.isConfigured()) {
        try {
          await this.storage.deleteObject(media.key);
        } catch (error) {
          this.logger.warn(`Failed to delete stored object for media ${media.id}: ${(error as Error).message}`);
        }
      }
      await this.prisma.profile.updateMany({
        where: { avatarMediaId: media.id },
        data: { avatarMediaId: null, avatarUrl: null },
      });
      await this.prisma.media.update({
        where: { id: media.id },
        data: { status: 'DELETED' },
      });
    }

    return { deleted: true, mediaId: media.id };
  }

  private async assertCanAccess(requesterId: string, media: any): Promise<void> {
    if (media.ownerId === requesterId) {
      return;
    }
    if (media.status !== 'READY') {
      throw new ForbiddenException('You do not have access to this media.');
    }

    if (media.category === 'PROFILE_PICTURE') {
      const profile = await this.prisma.profile.findUnique({
        where: { avatarMediaId: media.id },
        select: { profileVisibility: true },
      });
      if (profile) {
        if (profile.profileVisibility === 'PUBLIC') {
          return;
        }
        if (profile.profileVisibility === 'FRIENDS' && (await this.isAcceptedFriend(media.ownerId, requesterId))) {
          return;
        }
        throw new ForbiddenException('You do not have access to this media.');
      }
    }

    if (media.visibility === 'PUBLIC') {
      return;
    }
    if (media.visibility === 'FRIENDS' && (await this.isAcceptedFriend(media.ownerId, requesterId))) {
      return;
    }
    throw new ForbiddenException('You do not have access to this media.');
  }

  private async isAcceptedFriend(userA: string, userB: string): Promise<boolean> {
    const connection = await this.prisma.connection.findFirst({
      where: {
        status: 'ACCEPTED',
        OR: [
          { requesterId: userA, addresseeId: userB },
          { requesterId: userB, addresseeId: userA },
        ],
      },
      select: { id: true },
    });
    return !!connection;
  }

  private async cleanupStalePendingUploads(ownerId: string): Promise<void> {
    try {
      const cutoff = new Date(Date.now() - STALE_PENDING_UPLOAD_HOURS * 60 * 60 * 1000);
      const stale = await this.prisma.media.findMany({
        where: { ownerId, status: 'PENDING_UPLOAD', createdAt: { lt: cutoff } },
        select: { id: true, key: true },
        take: 20,
      });
      if (stale.length === 0) {
        return;
      }
      for (const item of stale) {
        try {
          await this.storage.deleteObject(item.key);
        } catch (error) {
          this.logger.warn(`Failed to delete stale pending object ${item.key}: ${(error as Error).message}`);
        }
      }
      await this.prisma.media.deleteMany({ where: { id: { in: stale.map((item: any) => item.id) } } });
    } catch (error) {
      this.logger.warn(`Stale pending-upload cleanup failed for user ${ownerId}: ${(error as Error).message}`);
    }
  }

  private async failAndDeleteObject(media: any, reason: string): Promise<never> {
    try {
      await this.storage.deleteObject(media.key);
    } catch (error) {
      this.logger.warn(`Failed to delete rejected object for media ${media.id}: ${(error as Error).message}`);
    }
    await this.prisma.media.update({
      where: { id: media.id },
      data: { status: 'FAILED' },
    });
    throw new BadRequestException(reason);
  }

  private async findMediaOrThrow(mediaId: string) {
    const media = await this.prisma.media.findUnique({ where: { id: mediaId } });
    if (!media) {
      throw new NotFoundException('Media not found.');
    }
    return media;
  }

  private assertOwner(media: any, ownerId: string): void {
    if (media.ownerId !== ownerId) {
      throw new ForbiddenException('You do not own this media.');
    }
  }

  private sanitizeFileName(fileName?: string): string | null {
    if (!fileName) {
      return null;
    }
    const baseName = fileName.split(/[\\/]/).pop()?.trim() ?? '';
    return baseName.length > 0 ? baseName.slice(0, 255) : null;
  }

  private readLimitBytes(envKey: string, defaultBytes: number): number {
    const raw = this.configService.get<string>(envKey);
    if (raw) {
      const parsed = Number.parseFloat(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.round(parsed * 1024 * 1024);
      }
    }
    return defaultBytes;
  }
}
