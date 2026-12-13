import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { RedisService } from '../../redis/redis.service.js';
import { EmailService } from '../../email/email.service.js';
import { AuthService } from '../auth.service.js';
import { SendOtpDto, VerifyOtpDto, DeviceInfoDto } from '../dto/auth.dto.js';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { vi, Mocked } from 'vitest';

vi.mock('@prisma/client', () => ({
  PrismaClient: vi.fn().mockImplementation(() => ({
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    session: {
      create: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    $connect: vi.fn(),
    $disconnect: vi.fn(),
  })),
  UserRole: { USER: 'USER', MODERATOR: 'MODERATOR', ADMIN: 'ADMIN' },
  PrismaPg: vi.fn(),
}));

describe('AuthService - Redis OTP', () => {
  let service: AuthService;
  let prismaService: Mocked<PrismaService>;
  let redisService: Mocked<RedisService>;
  let configService: Mocked<ConfigService>;
  let jwtService: Mocked<JwtService>;
  let emailService: Mocked<EmailService>;

  const mockUser = {
    id: 'user-123',
    email: 'test@example.com',
    isEmailVerified: true,
    is18Plus: true,
    birthYear: 1990,
    role: UserRole.USER,
    tokenVersion: 0,
    isActive: true,
    isBanned: false,
    passwordHash: null,
    profile: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    const mockPrisma = {
      user: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      session: {
        create: vi.fn(),
        findUnique: vi.fn(),
        delete: vi.fn(),
        deleteMany: vi.fn(),
      },
      $connect: vi.fn(),
      $disconnect: vi.fn(),
    };

    const mockRedis = {
      isReady: vi.fn().mockReturnValue(true),
      setWithTtl: vi.fn().mockResolvedValue(undefined),
      get: vi.fn().mockResolvedValue(null),
      del: vi.fn().mockResolvedValue(undefined),
      exists: vi.fn().mockResolvedValue(false),
      incr: vi.fn().mockResolvedValue(1),
      expire: vi.fn().mockResolvedValue(undefined),
      ttl: vi.fn().mockResolvedValue(600),
      hset: vi.fn().mockResolvedValue(undefined),
      hget: vi.fn().mockResolvedValue(null),
      hgetall: vi.fn().mockResolvedValue({}),
      hdel: vi.fn().mockResolvedValue(undefined),
      onModuleInit: vi.fn().mockResolvedValue(undefined),
      onModuleDestroy: vi.fn().mockResolvedValue(undefined),
    };

    const mockConfig = {
      get: vi.fn((key: string) => {
        const config: Record<string, any> = {
          OTP_EXPIRY_MINUTES: 10,
          OTP_RESEND_COOLDOWN_SECONDS: 60,
          OTP_MAX_RESENDS_PER_HOUR: 3,
          JWT_ACCESS_SECRET: 'test-access-secret',
          JWT_REFRESH_SECRET: 'test-refresh-secret',
          JWT_ACCESS_EXPIRY: '15m',
          JWT_REFRESH_EXPIRY: '7d',
        };
        return config[key];
      }),
    };

    const mockJwt = {
      sign: vi.fn().mockReturnValue('mock-token'),
      verify: vi.fn().mockReturnValue({ sub: 'user-123', role: UserRole.USER }),
    };

    const mockEmail = {
      sendOtpEmail: vi.fn().mockResolvedValue(true),
      isConfigured: vi.fn().mockReturnValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        { provide: ConfigService, useValue: mockConfig },
        { provide: JwtService, useValue: mockJwt },
        { provide: EmailService, useValue: mockEmail },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    prismaService = module.get(PrismaService);
    redisService = module.get(RedisService);
    configService = module.get(ConfigService);
    jwtService = module.get(JwtService);
    emailService = module.get(EmailService);

    vi.clearAllMocks();
  });

  describe('sendOtp', () => {
    it('should send OTP and store in Redis with TTL', async () => {
      const dto: SendOtpDto = { email: 'test@example.com' };
      
      const result = await service.sendOtp(dto);
      
      expect(result.message).toBe('OTP sent to test@example.com');
      expect(redisService.setWithTtl).toHaveBeenCalledWith(
        'otp:test@example.com',
        expect.any(String),
        600
      );
      expect(redisService.setWithTtl).toHaveBeenCalledWith(
        'otp:attempts:test@example.com',
        '0',
        600
      );
      expect(redisService.hset).toHaveBeenCalledWith(
        'otp:resend:test@example.com',
        'resendCount',
        '1'
      );
      expect(redisService.hset).toHaveBeenCalledWith(
        'otp:resend:test@example.com',
        'lastResendAt',
        expect.any(String)
      );
    });

    it('should send the generated OTP via email', async () => {
      const dto: SendOtpDto = { email: 'Test@Example.com ' };

      const result = await service.sendOtp(dto);

      expect(result.message).toBe('OTP sent to test@example.com');
      expect(emailService.sendOtpEmail).toHaveBeenCalledTimes(1);
      const [toEmail, otp, expiryMinutes] = emailService.sendOtpEmail.mock.calls[0];
      expect(toEmail).toBe('test@example.com');
      expect(otp).toMatch(/^\d{6}$/);
      expect(expiryMinutes).toBe(10);
      // OTP must not be deleted on successful delivery
      expect(redisService.del).not.toHaveBeenCalledWith('otp:test@example.com');
    });

    it('should roll back the stored OTP and create no account/session when email delivery fails', async () => {
      emailService.sendOtpEmail.mockResolvedValueOnce(false);
      const dto: SendOtpDto = { email: 'test@example.com' };

      await expect(service.sendOtp(dto)).rejects.toThrow(ConflictException);

      expect(emailService.sendOtpEmail).toHaveBeenCalledTimes(1);
      expect(redisService.del).toHaveBeenCalledWith('otp:test@example.com');
      expect(redisService.del).toHaveBeenCalledWith('otp:attempts:test@example.com');
      // No user/account or session is created when OTP delivery fails
      expect((prismaService.user as any).create).not.toHaveBeenCalled();
      expect((prismaService.session as any).create).not.toHaveBeenCalled();
    });

    it('should enforce resend cooldown', async () => {
      const dto: SendOtpDto = { email: 'test@example.com' };
      
      redisService.hgetall.mockResolvedValueOnce({
        resendCount: '1',
        lastResendAt: String(Date.now()),
      });
      
      await expect(service.sendOtp(dto)).rejects.toThrow(ConflictException);
    });

    it('should enforce max resends per hour', async () => {
      const dto: SendOtpDto = { email: 'test@example.com' };
      
      redisService.hgetall.mockResolvedValueOnce({
        resendCount: '3',
        lastResendAt: String(Date.now()),
      });
      
      await expect(service.sendOtp(dto)).rejects.toThrow(ConflictException);
    });

    it('should throw when Redis is not ready', async () => {
      redisService.isReady.mockReturnValueOnce(false);
      const dto: SendOtpDto = { email: 'test@example.com' };
      
      await expect(service.sendOtp(dto)).rejects.toThrow(ConflictException);
    });
  });

  describe('verifyOtp', () => {
    const mockOtpHash = '$2b$10$hashedotpvalue';

  beforeEach(() => {
    (prismaService.user.findUnique as any).mockResolvedValue(mockUser);
    (prismaService.user.create as any).mockResolvedValue(mockUser);
    (prismaService.user.update as any).mockResolvedValue(mockUser);
    (prismaService.session.create as any).mockResolvedValue({} as any);
  });

    it('should throw when OTP not found in Redis', async () => {
      redisService.get.mockResolvedValueOnce(null);
      
      const dto: VerifyOtpDto = { email: 'test@example.com', otp: '123456' };
      
      await expect(service.verifyOtp(dto)).rejects.toThrow(UnauthorizedException);
    });

    it('should throw when too many failed attempts', async () => {
      redisService.get
        .mockResolvedValueOnce(mockOtpHash)
        .mockResolvedValueOnce('5');
      
      const dto: VerifyOtpDto = { email: 'test@example.com', otp: '123456' };
      
      await expect(service.verifyOtp(dto)).rejects.toThrow(UnauthorizedException);
      expect(redisService.del).toHaveBeenCalledWith('otp:test@example.com');
      expect(redisService.del).toHaveBeenCalledWith('otp:attempts:test@example.com');
    });

    it('should increment attempts on wrong OTP', async () => {
      redisService.get
        .mockResolvedValueOnce(mockOtpHash)
        .mockResolvedValueOnce('0');
      
      const dto: VerifyOtpDto = { email: 'test@example.com', otp: '000000' };
      
      await expect(service.verifyOtp(dto)).rejects.toThrow(UnauthorizedException);
      expect(redisService.incr).toHaveBeenCalledWith('otp:attempts:test@example.com');
    });

    it('should verify correct OTP and delete keys', async () => {
      const realOtp = '123456';
      const hashedOtp = await bcrypt.hash(realOtp, 10);
      
      redisService.get
        .mockResolvedValueOnce(hashedOtp)
        .mockResolvedValueOnce('0');
      
      const dto: VerifyOtpDto = { email: 'test@example.com', otp: realOtp };
      
      const result = await service.verifyOtp(dto);
      
      expect(result.accessToken).toBe('mock-token');
      expect(result.refreshToken).toBe('mock-token');
      expect(redisService.del).toHaveBeenCalledWith('otp:test@example.com');
      expect(redisService.del).toHaveBeenCalledWith('otp:attempts:test@example.com');
    });

    it('should create new user if not exists', async () => {
      const realOtp = '123456';
      const hashedOtp = await bcrypt.hash(realOtp, 10);
      
      redisService.get
        .mockResolvedValueOnce(hashedOtp)
        .mockResolvedValueOnce('0');
      
      (prismaService.user.findUnique as any).mockResolvedValueOnce(null);
      (prismaService.user.create as any).mockResolvedValueOnce(mockUser);
      
      const dto: VerifyOtpDto = { email: 'test@example.com', otp: realOtp, is18Plus: true, birthYear: 1990 };
      
      await service.verifyOtp(dto);
      
      expect(prismaService.user.create).toHaveBeenCalledWith({
        data: {
          email: 'test@example.com',
          isEmailVerified: true,
          is18Plus: true,
          birthYear: 1990,
          role: UserRole.USER,
        },
        include: { profile: true },
      });
    });

    it('should update age gate for existing user', async () => {
      const realOtp = '123456';
      const hashedOtp = await bcrypt.hash(realOtp, 10);
      
      redisService.get
        .mockResolvedValueOnce(hashedOtp)
        .mockResolvedValueOnce('0');
      
      const dto: VerifyOtpDto = { email: 'test@example.com', otp: realOtp, is18Plus: false, birthYear: 2010 };
      
      await service.verifyOtp(dto);
      
      expect(prismaService.user.update).toHaveBeenCalledWith({
        where: { id: 'user-123' },
        data: { is18Plus: false, birthYear: 2010 },
        include: { profile: true },
      });
    });

    it('should throw when Redis is not ready', async () => {
      redisService.isReady.mockReturnValueOnce(false);
      const dto: VerifyOtpDto = { email: 'test@example.com', otp: '123456' };
      
      await expect(service.verifyOtp(dto)).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('logoutAllDevices (token revocation)', () => {
    it('should bump tokenVersion and delete all sessions', async () => {
      const result = await service.logoutAllDevices('user-123');

      expect(result.message).toBe('Logged out from all devices.');
      expect((prismaService.user as any).update).toHaveBeenCalledWith({
        where: { id: 'user-123' },
        data: { tokenVersion: { increment: 1 } },
      });
      expect((prismaService.session as any).deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-123' },
      });
    });
  });
});