import { ConflictException, NotFoundException } from '@nestjs/common';
import { UsersService } from '../users.service.js';
import { vi } from 'vitest';

vi.mock('@prisma/client', () => ({
  PrismaClient: vi.fn().mockImplementation(() => ({})),
  PrismaPg: vi.fn(),
  UserRole: { USER: 'USER', ELITE: 'ELITE', ELITE_PRO: 'ELITE_PRO', GUARDIAN: 'GUARDIAN', ADMIN: 'ADMIN', ARCHITECT: 'ARCHITECT' },
  Membership: { FREE: 'FREE', ELITE: 'ELITE', ELITE_PRO: 'ELITE_PRO' },
  ProfileVisibility: { PUBLIC: 'PUBLIC', FRIENDS: 'FRIENDS', PRIVATE: 'PRIVATE' },
  VisibilityScope: { EVERYONE: 'EVERYONE', FRIENDS: 'FRIENDS', NOBODY: 'NOBODY' },
  ConnectionStatus: { PENDING: 'PENDING', ACCEPTED: 'ACCEPTED', REJECTED: 'REJECTED', BLOCKED: 'BLOCKED' },
}));

function makeProfile(overrides: Record<string, any> = {}) {
  return {
    id: 'profile-1',
    userId: 'owner-1',
    username: 'johndoe',
    displayName: 'John Doe',
    bio: 'Hello there',
    avatarUrl: 'https://example.com/a.jpg',
    gender: 'male',
    location: 'Berlin',
    isLocationPublic: false,
    isGenderPublic: true,
    isEmailPublic: false,
    interests: ['Music'],
    profileVisibility: 'PUBLIC',
    friendRequestPermission: 'EVERYONE',
    onlineStatusVisibility: 'EVERYONE',
    lastSeenVisibility: 'EVERYONE',
    onboardingCompletedAt: null,
    membership: 'FREE',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    user: {
      id: 'owner-1',
      role: 'USER',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      email: 'owner@example.com',
      lastSeenAt: new Date(),
    },
    ...overrides,
  };
}

function makePrisma() {
  return {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    profile: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    connection: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
    session: {
      deleteMany: vi.fn(),
    },
  } as any;
}

describe('UsersService - Phase 2 profiles, privacy & onboarding', () => {
  let prisma: ReturnType<typeof makePrisma>;
  let service: UsersService;

  beforeEach(() => {
    prisma = makePrisma();
    service = new UsersService(prisma);
    vi.clearAllMocks();
  });

  describe('checkUsername', () => {
    it('returns available=true for a free username and queries normalized (lowercase)', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(null);

      const result = await service.checkUsername({ username: 'NewUser' } as any);

      expect(result).toEqual({ available: true });
      expect(prisma.profile.findUnique).toHaveBeenCalledWith({ where: { username: 'newuser' } });
    });

    it('returns available=false for a taken username regardless of case', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile());

      const result = await service.checkUsername({ username: 'JohnDoe' } as any);

      expect(result).toEqual({ available: false });
      expect(prisma.profile.findUnique).toHaveBeenCalledWith({ where: { username: 'johndoe' } });
    });

    it('returns available=false for reserved usernames without hitting the DB', async () => {
      const result = await service.checkUsername({ username: 'Admin' } as any);

      expect(result).toEqual({ available: false });
      expect(prisma.profile.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('createProfile', () => {
    it('creates profile with normalized username and normalized interests', async () => {
      prisma.profile.findUnique
        .mockResolvedValueOnce(null) // no existing profile for user
        .mockResolvedValueOnce(null); // username free
      prisma.profile.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'p1', ...data }));

      const result: any = await service.createProfile('owner-1', {
        username: 'JohnDoe',
        displayName: 'John Doe',
        interests: [' Music ', 'music', 'Gaming', ''],
      } as any);

      expect(result.username).toBe('johndoe');
      expect(prisma.profile.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ username: 'johndoe', interests: ['Music', 'Gaming'] }),
        }),
      );
    });

    it('rejects when the user already has a profile', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile());

      await expect(
        service.createProfile('owner-1', { username: 'other' } as any),
      ).rejects.toThrow(ConflictException);
      expect(prisma.profile.create).not.toHaveBeenCalled();
    });

    it('rejects a taken username (case-insensitive)', async () => {
      prisma.profile.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(makeProfile());

      await expect(
        service.createProfile('someone-else', { username: 'JOHNDOE' } as any),
      ).rejects.toThrow('Username is already taken.');
      expect(prisma.profile.create).not.toHaveBeenCalled();
    });

    it('rejects reserved usernames', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.createProfile('owner-1', { username: 'support' } as any),
      ).rejects.toThrow('reserved');
      expect(prisma.profile.create).not.toHaveBeenCalled();
    });
  });

  describe('updateProfile', () => {
    it('throws NotFound when profile does not exist', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(null);

      await expect(service.updateProfile('owner-1', { bio: 'x' })).rejects.toThrow(NotFoundException);
    });

    it('allows changing username to a free one (stored normalized)', async () => {
      prisma.profile.findUnique
        .mockResolvedValueOnce(makeProfile())
        .mockResolvedValueOnce(null);
      prisma.profile.update.mockImplementation(({ data }: any) => Promise.resolve({ ...makeProfile(), ...data, username: data.username }));

      const result: any = await service.updateProfile('owner-1', { username: 'NewName' });

      expect(result.username).toBe('newname');
    });

    it('rejects changing username to a taken one', async () => {
      prisma.profile.findUnique
        .mockResolvedValueOnce(makeProfile())
        .mockResolvedValueOnce(makeProfile({ userId: 'other-user' }));
      prisma.profile.update.mockResolvedValue(makeProfile());

      await expect(service.updateProfile('owner-1', { username: 'taken_name' })).rejects.toThrow(
        'Username is already taken.',
      );
      expect(prisma.profile.update).not.toHaveBeenCalled();
    });

    it('allows keeping the same username with different casing without a uniqueness lookup', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile());
      prisma.profile.update.mockImplementation(({ data }: any) => Promise.resolve({ ...makeProfile(), ...data }));

      await service.updateProfile('owner-1', { username: 'JohnDoe' });

      // Only the initial profile lookup happened; no availability query against own name
      expect(prisma.profile.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.profile.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ username: 'johndoe' }) }),
      );
    });

    it('normalizes interests on update', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile());
      prisma.profile.update.mockImplementation(({ data }: any) => Promise.resolve({ ...makeProfile(), ...data }));

      await service.updateProfile('owner-1', { interests: [' Travel ', 'travel', 'Art'] as any });

      expect(prisma.profile.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ interests: ['Travel', 'Art'] }) }),
      );
    });
  });

  describe('getProfileByUsername (privacy enforcement)', () => {
    const viewer = 'viewer-1';
    const owner = 'owner-1';

    it('PUBLIC profile: full view for other users, field flags still gate location/email', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile({
        isLocationPublic: false,
        isGenderPublic: true,
        isEmailPublic: false,
      }));
      prisma.connection.findFirst.mockResolvedValueOnce(null);

      const result: any = await service.getProfileByUsername(viewer, 'JohnDoe');

      expect(result.bio).toBe('Hello there');
      expect(result.interests).toEqual(['Music']);
      expect(result.location).toBeUndefined();
      expect(result.gender).toBe('male');
      expect(result.email).toBeUndefined();
      expect(result.isOnline).toBe(true);
      expect(result.lastSeenAt).toBeDefined();
    });

    it('PUBLIC profile with public flags exposes location and email', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile({
        isLocationPublic: true,
        isEmailPublic: true,
      }));
      prisma.connection.findFirst.mockResolvedValueOnce(null);

      const result: any = await service.getProfileByUsername(viewer, 'johndoe');

      expect(result.location).toBe('Berlin');
      expect(result.email).toBe('owner@example.com');
    });

    it('PRIVATE profile: limited card only for other users', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile({ profileVisibility: 'PRIVATE' }));
      prisma.connection.findFirst.mockResolvedValueOnce(null);

      const result: any = await service.getProfileByUsername(viewer, 'johndoe');

      expect(result.username).toBe('johndoe');
      expect(result.displayName).toBe('John Doe');
      expect(result.bio).toBeUndefined();
      expect(result.interests).toBeUndefined();
      expect(result.location).toBeUndefined();
      expect(result.gender).toBeUndefined();
      expect(result.email).toBeUndefined();
      expect(result.isOnline).toBeUndefined();
      expect(result.lastSeenAt).toBeUndefined();
    });

    it('FRIENDS profile: full view for accepted friends, limited for others', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile({ profileVisibility: 'FRIENDS' }));
      prisma.connection.findFirst.mockResolvedValueOnce({ id: 'conn-1' });

      const friendResult: any = await service.getProfileByUsername(viewer, 'johndoe');
      expect(friendResult.bio).toBe('Hello there');

      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile({ profileVisibility: 'FRIENDS' }));
      prisma.connection.findFirst.mockResolvedValueOnce(null);

      const strangerResult: any = await service.getProfileByUsername(viewer, 'johndoe');
      expect(strangerResult.bio).toBeUndefined();
      expect(strangerResult.username).toBe('johndoe');
    });

    it('owner always sees the full profile including presence', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile({
        profileVisibility: 'PRIVATE',
        onlineStatusVisibility: 'NOBODY',
        lastSeenVisibility: 'NOBODY',
      }));

      const result: any = await service.getProfileByUsername(owner, 'johndoe');

      expect(result.bio).toBe('Hello there');
      expect(result.isOnline).toBe(true);
      expect(result.lastSeenAt).toBeDefined();
      expect(prisma.connection.findFirst).not.toHaveBeenCalled();
    });

    it('presence scopes hide online/last-seen independently for other users', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile({
        onlineStatusVisibility: 'NOBODY',
        lastSeenVisibility: 'EVERYONE',
      }));
      prisma.connection.findFirst.mockResolvedValueOnce(null);

      const result: any = await service.getProfileByUsername(viewer, 'johndoe');

      expect(result.isOnline).toBeUndefined();
      expect(result.lastSeenAt).toBeDefined();

      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile({
        onlineStatusVisibility: 'EVERYONE',
        lastSeenVisibility: 'FRIENDS',
      }));
      prisma.connection.findFirst.mockResolvedValueOnce(null);

      const result2: any = await service.getProfileByUsername(viewer, 'johndoe');

      expect(result2.isOnline).toBe(true);
      expect(result2.lastSeenAt).toBeUndefined();
    });

    it('reports isOnline=false when last seen was long ago', async () => {
      const profile = makeProfile();
      profile.user.lastSeenAt = new Date(Date.now() - 60 * 60 * 1000);
      prisma.profile.findUnique.mockResolvedValueOnce(profile);
      prisma.connection.findFirst.mockResolvedValueOnce(null);

      const result: any = await service.getProfileByUsername(viewer, 'johndoe');

      expect(result.isOnline).toBe(false);
    });

    it('throws NotFound for unknown username', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(null);

      await expect(service.getProfileByUsername(viewer, 'nosuchuser')).rejects.toThrow(NotFoundException);
    });
  });

  describe('privacy settings', () => {
    it('getPrivacySettings returns stored settings', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce({
        profileVisibility: 'FRIENDS',
        friendRequestPermission: 'FRIENDS',
        onlineStatusVisibility: 'NOBODY',
        lastSeenVisibility: 'EVERYONE',
      });

      const result = await service.getPrivacySettings('owner-1');

      expect(result.profileVisibility).toBe('FRIENDS');
      expect(result.friendRequestPermission).toBe('FRIENDS');
      expect(result.onlineStatusVisibility).toBe('NOBODY');
    });

    it('getPrivacySettings throws NotFound without a profile', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(null);

      await expect(service.getPrivacySettings('owner-1')).rejects.toThrow(NotFoundException);
    });

    it('updatePrivacySettings updates only provided fields', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce({ profileVisibility: 'PUBLIC' });
      prisma.profile.update.mockResolvedValueOnce({
        profileVisibility: 'PRIVATE',
        friendRequestPermission: 'EVERYONE',
        onlineStatusVisibility: 'EVERYONE',
        lastSeenVisibility: 'EVERYONE',
      });

      const result: any = await service.updatePrivacySettings('owner-1', {
        profileVisibility: 'PRIVATE' as any,
      });

      expect(result.profileVisibility).toBe('PRIVATE');
      expect(prisma.profile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'owner-1' },
          data: expect.objectContaining({ profileVisibility: 'PRIVATE' }),
        }),
      );
    });
  });

  describe('completeOnboarding', () => {
    it('sets completion timestamp, interests and privacy preferences', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile({ onboardingCompletedAt: null }));
      prisma.profile.update.mockImplementation(({ data }: any) =>
        Promise.resolve({ ...makeProfile(), ...data }),
      );

      const result: any = await service.completeOnboarding('owner-1', {
        interests: ['Gaming', 'gaming', ' Art '],
        profileVisibility: 'FRIENDS' as any,
        lastSeenVisibility: 'NOBODY' as any,
      });

      expect(result.onboardingCompleted).toBe(true);
      expect(result.completedAt).toBeInstanceOf(Date);
      expect(result.profile.interests).toEqual(['Gaming', 'Art']);
      expect(result.privacy.profileVisibility).toBe('FRIENDS');
      expect(result.privacy.lastSeenVisibility).toBe('NOBODY');
    });

    it('keeps the original completion timestamp when called again', async () => {
      const original = new Date('2026-06-01T00:00:00Z');
      prisma.profile.findUnique.mockResolvedValueOnce(makeProfile({ onboardingCompletedAt: original }));
      prisma.profile.update.mockImplementation(({ data }: any) =>
        Promise.resolve({ ...makeProfile(), ...data }),
      );

      const result: any = await service.completeOnboarding('owner-1', {});

      expect(result.completedAt).toEqual(original);
    });

    it('throws NotFound without a profile', async () => {
      prisma.profile.findUnique.mockResolvedValueOnce(null);

      await expect(service.completeOnboarding('owner-1', {})).rejects.toThrow(NotFoundException);
      expect(prisma.profile.update).not.toHaveBeenCalled();
    });
  });
});
