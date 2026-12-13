import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MediaService } from '../media.service.js';
import { vi } from 'vitest';

vi.mock('@prisma/client', () => ({
  PrismaClient: vi.fn().mockImplementation(() => ({})),
  PrismaPg: vi.fn(),
}));

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function makeMedia(overrides: Record<string, any> = {}) {
  return {
    id: 'media-1',
    ownerId: 'owner-1',
    key: 'users/owner-1/image/11111111-1111-1111-1111-111111111111.jpg',
    category: 'IMAGE',
    visibility: 'PRIVATE',
    mimeType: 'image/jpeg',
    sizeBytes: 1000,
    originalFileName: 'photo.jpg',
    setAsAvatar: false,
    status: 'PENDING_UPLOAD',
    confirmedAt: null,
    createdAt: new Date('2026-12-13T00:00:00Z'),
    updatedAt: new Date('2026-12-13T00:00:00Z'),
    ...overrides,
  };
}

function makePrisma() {
  return {
    media: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    profile: {
      findUnique: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    connection: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
  } as any;
}

function makeStorage() {
  return {
    isConfigured: vi.fn().mockReturnValue(true),
    createPresignedPutUrl: vi.fn().mockResolvedValue('https://signed.example/put'),
    createPresignedGetUrl: vi.fn().mockResolvedValue('https://signed.example/get'),
    headObject: vi.fn(),
    getObjectPrefix: vi.fn(),
    deleteObject: vi.fn().mockResolvedValue(undefined),
  } as any;
}

function makeConfig(values: Record<string, string> = {}) {
  return { get: (key: string) => values[key] } as any;
}

describe('MediaService - Phase 3 secure uploads', () => {
  let prisma: ReturnType<typeof makePrisma>;
  let storage: ReturnType<typeof makeStorage>;
  let service: MediaService;

  beforeEach(() => {
    prisma = makePrisma();
    storage = makeStorage();
    service = new MediaService(prisma, storage, makeConfig());
    vi.clearAllMocks();
    prisma.media.findMany.mockResolvedValue([]);
    prisma.connection.findFirst.mockResolvedValue(null);
    storage.isConfigured.mockReturnValue(true);
    storage.createPresignedPutUrl.mockResolvedValue('https://signed.example/put');
    storage.createPresignedGetUrl.mockResolvedValue('https://signed.example/get');
    storage.deleteObject.mockResolvedValue(undefined);
  });

  describe('initiateUpload', () => {
    it('creates a pending media row with a server-generated key and returns a presigned PUT URL', async () => {
      prisma.media.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: 'media-1', status: 'PENDING_UPLOAD', ...data }),
      );

      const result: any = await service.initiateUpload('owner-1', {
        category: 'IMAGE' as any,
        mimeType: 'image/jpeg',
        sizeBytes: 2048,
        fileName: '../../evil/photo.jpg',
      });

      expect(result.uploadUrl).toBe('https://signed.example/put');
      expect(result.expiresInSeconds).toBe(900);
      expect(result.requiredHeaders).toEqual({ 'Content-Type': 'image/jpeg' });

      const createArg = prisma.media.create.mock.calls[0][0];
      expect(createArg.data.key).toMatch(/^users\/owner-1\/image\/[0-9a-f-]{36}\.jpg$/);
      expect(createArg.data.originalFileName).toBe('photo.jpg');
      expect(createArg.data.visibility).toBe('PRIVATE');
      expect(storage.createPresignedPutUrl).toHaveBeenCalledWith(createArg.data.key, 'image/jpeg', 900);
    });

    it('rejects a MIME type not allowed for the category', async () => {
      await expect(
        service.initiateUpload('owner-1', {
          category: 'PROFILE_PICTURE' as any,
          mimeType: 'image/gif',
          sizeBytes: 1000,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.media.create).not.toHaveBeenCalled();
    });

    it('rejects files exceeding per-category size limits', async () => {
      await expect(
        service.initiateUpload('owner-1', { category: 'PROFILE_PICTURE' as any, mimeType: 'image/png', sizeBytes: 6 * 1024 * 1024 }),
      ).rejects.toThrow(/maximum size of 5 MB/);

      await expect(
        service.initiateUpload('owner-1', { category: 'IMAGE' as any, mimeType: 'image/png', sizeBytes: 11 * 1024 * 1024 }),
      ).rejects.toThrow(/maximum size of 10 MB/);

      await expect(
        service.initiateUpload('owner-1', { category: 'VIDEO' as any, mimeType: 'video/mp4', sizeBytes: 101 * 1024 * 1024 }),
      ).rejects.toThrow(/maximum size of 100 MB/);

      expect(prisma.media.create).not.toHaveBeenCalled();
    });

    it('rejects non-positive sizes', async () => {
      await expect(
        service.initiateUpload('owner-1', { category: 'IMAGE' as any, mimeType: 'image/png', sizeBytes: 0 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects setAsAvatar for non-profile-picture categories', async () => {
      await expect(
        service.initiateUpload('owner-1', {
          category: 'IMAGE' as any,
          mimeType: 'image/jpeg',
          sizeBytes: 100,
          setAsAvatar: true,
        }),
      ).rejects.toThrow(/Only profile pictures/);
    });

    it('honors env-configured size limits', async () => {
      const limited = new MediaService(prisma, storage, makeConfig({ MEDIA_MAX_IMAGE_MB: '1' }));

      await expect(
        limited.initiateUpload('owner-1', { category: 'IMAGE' as any, mimeType: 'image/png', sizeBytes: 2 * 1024 * 1024 }),
      ).rejects.toThrow(/maximum size of 1 MB/);
    });

    it('returns 503 and creates nothing when storage is not configured', async () => {
      storage.isConfigured.mockReturnValue(false);

      await expect(
        service.initiateUpload('owner-1', { category: 'IMAGE' as any, mimeType: 'image/jpeg', sizeBytes: 100 }),
      ).rejects.toThrow(ServiceUnavailableException);
      expect(prisma.media.create).not.toHaveBeenCalled();
    });

    it('cleans up stale pending uploads for the user before initiating', async () => {
      prisma.media.findMany.mockResolvedValueOnce([
        { id: 'stale-1', key: 'users/owner-1/image/stale.jpg' },
      ]);
      prisma.media.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: 'media-2', status: 'PENDING_UPLOAD', ...data }),
      );

      await service.initiateUpload('owner-1', { category: 'IMAGE' as any, mimeType: 'image/jpeg', sizeBytes: 100 });

      expect(storage.deleteObject).toHaveBeenCalledWith('users/owner-1/image/stale.jpg');
      expect(prisma.media.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['stale-1'] } } });
    });
  });

  describe('confirmUpload', () => {
    function stubHappyConfirm(mediaOverrides: Record<string, any> = {}, headOverrides: Record<string, any> = {}, prefix = JPEG_BYTES) {
      const media = makeMedia({ sizeBytes: 1000, ...mediaOverrides });
      prisma.media.findUnique.mockResolvedValue(media);
      storage.headObject.mockResolvedValue({ sizeBytes: 1000, contentType: media.mimeType, ...headOverrides });
      storage.getObjectPrefix.mockResolvedValue(prefix);
      prisma.media.update.mockImplementation(({ data }: any) => Promise.resolve({ ...media, ...data }));
      return media;
    }

    it('verifies object existence, size, content type and magic bytes, then marks READY', async () => {
      stubHappyConfirm();

      const result: any = await service.confirmUpload('owner-1', 'media-1');

      expect(result.alreadyConfirmed).toBe(false);
      expect(result.media.status).toBe('READY');
      expect(prisma.media.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'READY' }) }),
      );
      expect(storage.deleteObject).not.toHaveBeenCalled();
    });

    it('sets the profile avatar on confirm for profile pictures', async () => {
      const media = stubHappyConfirm({ category: 'PROFILE_PICTURE', setAsAvatar: true });

      await service.confirmUpload('owner-1', 'media-1');

      expect(prisma.profile.updateMany).toHaveBeenCalledWith({
        where: { userId: 'owner-1' },
        data: { avatarUrl: media.key, avatarMediaId: 'media-1' },
      });
    });

    it('is idempotent for already-READY media', async () => {
      prisma.media.findUnique.mockResolvedValue(makeMedia({ status: 'READY' }));

      const result: any = await service.confirmUpload('owner-1', 'media-1');

      expect(result.alreadyConfirmed).toBe(true);
      expect(storage.headObject).not.toHaveBeenCalled();
    });

    it('throws NotFound for unknown media', async () => {
      prisma.media.findUnique.mockResolvedValue(null);

      await expect(service.confirmUpload('owner-1', 'nope')).rejects.toThrow(NotFoundException);
    });

    it('throws Forbidden when confirming another user’s media', async () => {
      prisma.media.findUnique.mockResolvedValue(makeMedia());

      await expect(service.confirmUpload('attacker', 'media-1')).rejects.toThrow(ForbiddenException);
      expect(storage.headObject).not.toHaveBeenCalled();
    });

    it('throws Conflict (and keeps PENDING) when the object is not in storage yet', async () => {
      prisma.media.findUnique.mockResolvedValue(makeMedia());
      storage.headObject.mockResolvedValue(null);

      await expect(service.confirmUpload('owner-1', 'media-1')).rejects.toThrow(ConflictException);
      expect(prisma.media.update).not.toHaveBeenCalled();
    });

    it('deletes the object and marks FAILED on size mismatch', async () => {
      const media = stubHappyConfirm({}, { sizeBytes: 999 });

      await expect(service.confirmUpload('owner-1', 'media-1')).rejects.toThrow(/size does not match/);
      expect(storage.deleteObject).toHaveBeenCalledWith(media.key);
      expect(prisma.media.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'FAILED' } }),
      );
    });

    it('deletes the object and marks FAILED on content-type mismatch', async () => {
      stubHappyConfirm({}, { contentType: 'image/png' });

      await expect(service.confirmUpload('owner-1', 'media-1')).rejects.toThrow(/content type does not match/);
      expect(prisma.media.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'FAILED' } }));
    });

    it('deletes the object and marks FAILED when magic bytes do not match the declared type', async () => {
      stubHappyConfirm({}, {}, PNG_BYTES);

      await expect(service.confirmUpload('owner-1', 'media-1')).rejects.toThrow(/content does not match/);
      expect(storage.deleteObject).toHaveBeenCalled();
      expect(prisma.media.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'FAILED' } }));
    });
  });

  describe('createAccessUrl (authorization-aware)', () => {
    it('allows the owner', async () => {
      prisma.media.findUnique.mockResolvedValue(makeMedia({ status: 'READY' }));

      const result: any = await service.createAccessUrl('owner-1', 'media-1');

      expect(result.url).toBe('https://signed.example/get');
      expect(result.expiresInSeconds).toBe(900);
    });

    it('allows any authenticated user for PUBLIC general media', async () => {
      prisma.media.findUnique.mockResolvedValue(makeMedia({ status: 'READY', visibility: 'PUBLIC' }));

      const result: any = await service.createAccessUrl('stranger', 'media-1');

      expect(result.url).toBe('https://signed.example/get');
      expect(prisma.connection.findFirst).not.toHaveBeenCalled();
    });

    it('denies strangers for PRIVATE general media', async () => {
      prisma.media.findUnique.mockResolvedValue(makeMedia({ status: 'READY', visibility: 'PRIVATE' }));

      await expect(service.createAccessUrl('stranger', 'media-1')).rejects.toThrow(ForbiddenException);
      expect(storage.createPresignedGetUrl).not.toHaveBeenCalled();
    });

    it('allows accepted friends for FRIENDS general media, denies non-friends', async () => {
      prisma.media.findUnique.mockResolvedValue(makeMedia({ status: 'READY', visibility: 'FRIENDS' }));
      prisma.connection.findFirst.mockResolvedValue({ id: 'conn-1' });

      await expect(service.createAccessUrl('friend', 'media-1')).resolves.toMatchObject({
        url: 'https://signed.example/get',
      });

      prisma.connection.findFirst.mockResolvedValue(null);
      await expect(service.createAccessUrl('stranger', 'media-1')).rejects.toThrow(ForbiddenException);
    });

    it('allows everyone (authenticated) for the current avatar of a PUBLIC profile', async () => {
      prisma.media.findUnique.mockResolvedValue(
        makeMedia({ status: 'READY', category: 'PROFILE_PICTURE', visibility: 'PRIVATE' }),
      );
      prisma.profile.findUnique.mockResolvedValue({ profileVisibility: 'PUBLIC' });

      await expect(service.createAccessUrl('stranger', 'media-1')).resolves.toMatchObject({
        url: 'https://signed.example/get',
      });
    });

    it('allows accepted friends only for the current avatar of a FRIENDS profile', async () => {
      prisma.media.findUnique.mockResolvedValue(
        makeMedia({ status: 'READY', category: 'PROFILE_PICTURE', visibility: 'PRIVATE' }),
      );
      prisma.profile.findUnique.mockResolvedValue({ profileVisibility: 'FRIENDS' });
      prisma.connection.findFirst.mockResolvedValue({ id: 'conn-1' });

      await expect(service.createAccessUrl('friend', 'media-1')).resolves.toMatchObject({
        url: 'https://signed.example/get',
      });

      prisma.connection.findFirst.mockResolvedValue(null);
      await expect(service.createAccessUrl('stranger', 'media-1')).rejects.toThrow(ForbiddenException);
    });

    it('denies non-owners for the current avatar of a PRIVATE profile', async () => {
      prisma.media.findUnique.mockResolvedValue(
        makeMedia({ status: 'READY', category: 'PROFILE_PICTURE', visibility: 'PRIVATE' }),
      );
      prisma.profile.findUnique.mockResolvedValue({ profileVisibility: 'PRIVATE' });

      await expect(service.createAccessUrl('stranger', 'media-1')).rejects.toThrow(ForbiddenException);
    });

    it('denies non-owners for a superseded (non-current) profile picture with PRIVATE visibility', async () => {
      prisma.media.findUnique.mockResolvedValue(
        makeMedia({ status: 'READY', category: 'PROFILE_PICTURE', visibility: 'PRIVATE' }),
      );
      prisma.profile.findUnique.mockResolvedValue(null);

      await expect(service.createAccessUrl('stranger', 'media-1')).rejects.toThrow(ForbiddenException);
    });

    it('returns Conflict for the owner when media is not READY', async () => {
      prisma.media.findUnique.mockResolvedValue(makeMedia({ status: 'PENDING_UPLOAD' }));

      await expect(service.createAccessUrl('owner-1', 'media-1')).rejects.toThrow(ConflictException);
    });

    it('throws NotFound for unknown media', async () => {
      prisma.media.findUnique.mockResolvedValue(null);

      await expect(service.createAccessUrl('owner-1', 'nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('getMyMedia / deleteMedia', () => {
    it('getMyMedia returns own media and forbids others’', async () => {
      prisma.media.findUnique.mockResolvedValue(makeMedia());

      await expect(service.getMyMedia('owner-1', 'media-1')).resolves.toMatchObject({ id: 'media-1' });
      await expect(service.getMyMedia('attacker', 'media-1')).rejects.toThrow(ForbiddenException);
    });

    it('deleteMedia removes the object, clears avatar references and marks DELETED', async () => {
      const media = makeMedia({ category: 'PROFILE_PICTURE', setAsAvatar: true });
      prisma.media.findUnique.mockResolvedValue(media);
      prisma.media.update.mockImplementation(({ data }: any) => Promise.resolve({ ...media, ...data }));

      const result: any = await service.deleteMedia('owner-1', 'media-1');

      expect(result).toEqual({ deleted: true, mediaId: 'media-1' });
      expect(storage.deleteObject).toHaveBeenCalledWith(media.key);
      expect(prisma.profile.updateMany).toHaveBeenCalledWith({
        where: { avatarMediaId: 'media-1' },
        data: { avatarMediaId: null, avatarUrl: null },
      });
      expect(prisma.media.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'DELETED' } }),
      );
    });

    it('deleteMedia forbids non-owners and does not delete anything', async () => {
      prisma.media.findUnique.mockResolvedValue(makeMedia());

      await expect(service.deleteMedia('attacker', 'media-1')).rejects.toThrow(ForbiddenException);
      expect(storage.deleteObject).not.toHaveBeenCalled();
      expect(prisma.media.update).not.toHaveBeenCalled();
    });
  });
});
