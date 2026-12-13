import { Injectable, UnauthorizedException, ConflictException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { EmailService } from '../email/email.service.js';
import { SendOtpDto, VerifyOtpDto, GoogleAuthDto, RefreshTokenDto, DeviceInfoDto } from './dto/auth.dto.js';
import { UserRole } from '@prisma/client';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly OTP_KEY_PREFIX = 'otp:';
  private readonly OTP_ATTEMPTS_KEY_PREFIX = 'otp:attempts:';
  private readonly OTP_RESEND_KEY_PREFIX = 'otp:resend:';

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly redisService: RedisService,
    private readonly emailService: EmailService,
  ) {}

  private getOtpKey(email: string): string {
    return `${this.OTP_KEY_PREFIX}${email.toLowerCase().trim()}`;
  }

  private getAttemptsKey(email: string): string {
    return `${this.OTP_ATTEMPTS_KEY_PREFIX}${email.toLowerCase().trim()}`;
  }

  private getResendKey(email: string): string {
    return `${this.OTP_RESEND_KEY_PREFIX}${email.toLowerCase().trim()}`;
  }

  private async hashOtp(otp: string): Promise<string> {
    return bcrypt.hash(otp, 10);
  }

  private async verifyOtpHash(otp: string, hash: string): Promise<boolean> {
    return bcrypt.compare(otp, hash);
  }

  async sendOtp(dto: SendOtpDto): Promise<{ message: string }> {
    const { email } = dto;
    const normalizedEmail = email.toLowerCase().trim();
    const now = Date.now();

    if (!this.redisService.isReady()) {
      this.logger.warn('Redis not connected, OTP storage unavailable');
      throw new ConflictException('Service temporarily unavailable. Please try again later.');
    }

    // Check rate limiting for resends
    const resendKey = this.getResendKey(normalizedEmail);
    const resendData = await this.redisService.hgetall(resendKey);
    
    if (resendData && Object.keys(resendData).length > 0) {
      const resendCount = parseInt(resendData.resendCount || '0', 10);
      const lastResendAt = parseInt(resendData.lastResendAt || '0', 10);
      
      const resendCooldown = this.configService.get<number>('OTP_RESEND_COOLDOWN_SECONDS') ?? 60;
      const maxResendsPerHour = this.configService.get<number>('OTP_MAX_RESENDS_PER_HOUR') ?? 3;
      
      if (resendCount >= maxResendsPerHour) {
        const hourAgo = now - 60 * 60 * 1000;
        if (lastResendAt > hourAgo) {
          throw new ConflictException('Too many OTP requests. Please try again later.');
        }
      }
      
      if (now < lastResendAt + resendCooldown * 1000) {
        throw new ConflictException(`Please wait ${resendCooldown} seconds before requesting another OTP.`);
      }
    }

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpiryMinutes = this.configService.get<number>('OTP_EXPIRY_MINUTES') ?? 10;
    const ttlSeconds = otpExpiryMinutes * 60;

    // Hash OTP before storing
    const otpHash = await this.hashOtp(otp);
    const otpKey = this.getOtpKey(normalizedEmail);

    // Store OTP hash with TTL
    await this.redisService.setWithTtl(otpKey, otpHash, ttlSeconds);

    // Initialize attempts counter with same TTL
    const attemptsKey = this.getAttemptsKey(normalizedEmail);
    await this.redisService.setWithTtl(attemptsKey, '0', ttlSeconds);

    // Update resend tracking (keep for 1 hour)
    const resendTtlSeconds = 60 * 60;
    await this.redisService.hset(resendKey, 'resendCount', String((parseInt(resendData.resendCount || '0', 10)) + 1));
    await this.redisService.hset(resendKey, 'lastResendAt', String(now));
    await this.redisService.expire(resendKey, resendTtlSeconds);

    // Send OTP via email (Brevo)
    const emailSent = await this.emailService.sendOtpEmail(normalizedEmail, otp, otpExpiryMinutes);
    
    if (!emailSent) {
      // Rollback: delete OTP and attempts if email fails
      await this.redisService.del(otpKey);
      await this.redisService.del(attemptsKey);
      // Decrement resend count since we rolled back
      const currentCount = parseInt(resendData.resendCount || '0', 10) + 1;
      if (currentCount > 1) {
        await this.redisService.hset(resendKey, 'resendCount', String(currentCount - 1));
      } else {
        await this.redisService.del(resendKey);
      }
      throw new ConflictException('Failed to send verification email. Please try again later.');
    }

    // In development, log OTP for testing (never in production)
    if (this.configService.get<string>('NODE_ENV') === 'development') {
      this.logger.debug(`OTP for ${normalizedEmail}: ${otp}`);
    }

    return { message: `OTP sent to ${normalizedEmail}` };
  }

  async verifyOtp(dto: VerifyOtpDto, deviceInfo?: DeviceInfoDto): Promise<{ accessToken: string; refreshToken: string; user: any }> {
    const { email, otp, is18Plus, birthYear } = dto;
    const normalizedEmail = email.toLowerCase().trim();

    if (!this.redisService.isReady()) {
      this.logger.warn('Redis not connected, OTP verification unavailable');
      throw new UnauthorizedException('Service temporarily unavailable. Please try again later.');
    }

    const otpKey = this.getOtpKey(normalizedEmail);
    const attemptsKey = this.getAttemptsKey(normalizedEmail);

    // Check if OTP exists
    const storedHash = await this.redisService.get(otpKey);
    if (!storedHash) {
      throw new UnauthorizedException('OTP not found or expired. Please request a new one.');
    }

    // Check attempts
    const attemptsStr = await this.redisService.get(attemptsKey);
    const attempts = attemptsStr ? parseInt(attemptsStr, 10) : 0;

    if (attempts >= 5) {
      // Too many attempts - delete OTP and attempts
      await this.redisService.del(otpKey);
      await this.redisService.del(attemptsKey);
      throw new UnauthorizedException('Too many failed attempts. Please request a new OTP.');
    }

    // Verify OTP
    const isValid = await this.verifyOtpHash(otp, storedHash);
    if (!isValid) {
      // Increment attempts counter
      await this.redisService.incr(attemptsKey);
      throw new UnauthorizedException('Invalid OTP. Please try again.');
    }

    // OTP valid - delete both keys (single-use)
    await this.redisService.del(otpKey);
    await this.redisService.del(attemptsKey);

    // Find or create user
    let user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { profile: true },
    });

    if (!user) {
      // Create new user
      user = await this.prisma.user.create({
        data: {
          email: normalizedEmail,
          isEmailVerified: true,
          is18Plus: is18Plus ?? false,
          birthYear: birthYear ?? null,
          role: UserRole.USER,
        },
        include: { profile: true },
      });
    } else {
      // Update age gate if provided
      if (is18Plus !== undefined || birthYear !== undefined) {
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: {
            is18Plus: is18Plus ?? user.is18Plus,
            birthYear: birthYear ?? user.birthYear,
          },
          include: { profile: true },
        });
      }
    }

    if (!user.isActive || user.isBanned) {
      throw new UnauthorizedException('Account is disabled or banned.');
    }

    // Generate tokens
    const tokens = await this.generateTokens(user.id, user.role, user.tokenVersion, deviceInfo);
    
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: this.sanitizeUser(user),
    };
  }

  async googleAuth(dto: GoogleAuthDto, deviceInfo?: DeviceInfoDto): Promise<{ accessToken: string; refreshToken: string; user: any }> {
    // TODO: Verify Google ID token with Google OAuth2 client
    // For now, extract email from token (implement proper verification in production)
    const { idToken, is18Plus, birthYear } = dto;
    
    // In production: verify idToken with Google, get email, googleId
    // For now, we'll use a placeholder - implement proper Google OAuth verification
    throw new UnauthorizedException('Google OAuth not yet implemented. Use email OTP for now.');
  }

  async refreshTokens(dto: RefreshTokenDto): Promise<{ accessToken: string; refreshToken: string }> {
    const { refreshToken } = dto;

    try {
      const payload = this.jwtService.verify(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });

      // Check if session exists and is valid
      const session = await this.prisma.session.findUnique({
        where: { refreshToken },
        include: { user: true },
      });

      if (!session || session.expiresAt < new Date()) {
        throw new UnauthorizedException('Session expired or invalid.');
      }

      if (!session.user.isActive || session.user.isBanned) {
        throw new UnauthorizedException('Account is disabled or banned.');
      }

      // Rotate refresh token
      await this.prisma.session.delete({ where: { id: session.id } });
      const tokens = await this.generateTokens(session.user.id, session.user.role, session.user.tokenVersion, {
        deviceId: session.deviceId ?? undefined,
        deviceInfo: session.deviceInfo ?? undefined,
      });

      return tokens;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Invalid refresh token.');
    }
  }

  async logout(userId: string, refreshToken: string): Promise<{ message: string }> {
    await this.prisma.session.deleteMany({
      where: { userId, refreshToken },
    });
    return { message: 'Logged out successfully.' };
  }

  async logoutAllDevices(userId: string): Promise<{ message: string }> {
    // Bump tokenVersion so every outstanding access token (stateless JWTs that
    // carry the old "tv" claim) is rejected immediately by JwtAuthGuard, and
    // delete all sessions so every refresh token is revoked as well.
    await this.prisma.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
    await this.prisma.session.deleteMany({ where: { userId } });
    return { message: 'Logged out from all devices.' };
  }

  async validateUser(userId: string): Promise<any> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });
    if (!user || !user.isActive || user.isBanned) {
      return null;
    }
    return this.sanitizeUser(user);
  }

  private async generateTokens(userId: string, role: UserRole, tokenVersion: number, deviceInfo?: DeviceInfoDto): Promise<{ accessToken: string; refreshToken: string }> {
    const payload = { sub: userId, role, tv: tokenVersion };
    
    const accessToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      expiresIn: (this.configService.get<string>('JWT_ACCESS_EXPIRY') ?? '15m') as any,
    });

    const refreshToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      expiresIn: (this.configService.get<string>('JWT_REFRESH_EXPIRY') ?? '7d') as any,
    });

    const refreshExpiryDays = 7;
    const expiresAt = new Date(Date.now() + refreshExpiryDays * 24 * 60 * 60 * 1000);

    await this.prisma.session.create({
      data: {
        userId,
        refreshToken,
        deviceId: deviceInfo?.deviceId,
        deviceInfo: deviceInfo?.deviceInfo,
        ipAddress: deviceInfo?.deviceId ? 'unknown' : undefined,
        expiresAt,
      },
    });

    return { accessToken, refreshToken };
  }

  private sanitizeUser(user: any): any {
    const { passwordHash, tokenVersion, ...sanitized } = user;
    return sanitized;
  }
}