import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/prisma/prisma.service.js';

/**
 * Best-effort authentication for guest-readable endpoints (feed, post
 * detail, comments list, public profiles). A valid Bearer token populates
 * `request.user` exactly like JwtAuthGuard; a missing/invalid/revoked token
 * degrades to an anonymous (guest) request instead of failing with 401.
 * Mutating endpoints must still use JwtAuthGuard.
 */
@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    request.user = null;

    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return true;
    }

    const token = authHeader.substring(7);
    try {
      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
      });
      if (!user || !user.isActive || user.isBanned || (user.suspendedUntil && user.suspendedUntil > new Date())) {
        return true;
      }
      if ((payload.tv ?? 0) !== user.tokenVersion) {
        return true;
      }

      try {
        if (!user.lastSeenAt || Date.now() - new Date(user.lastSeenAt).getTime() > 60_000) {
          await this.prisma.user.update({
            where: { id: user.id },
            data: { lastSeenAt: new Date() },
          });
        }
      } catch {
        // Ignore: presence tracking must never break guest browsing
      }

      request.user = payload;
    } catch {
      request.user = null;
    }
    return true;
  }
}
