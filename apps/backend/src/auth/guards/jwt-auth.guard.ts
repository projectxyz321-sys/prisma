import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/prisma/prisma.service.js';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing or invalid authorization header.');
    }

    const token = authHeader.substring(7);

    try {
      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });

      // Verify user exists and is active
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
      });

      if (!user || !user.isActive || user.isBanned) {
        throw new UnauthorizedException('User not found or account disabled.');
      }

      // Revocation check: access tokens carry the user's tokenVersion ("tv")
      // at issuance. Logout-all bumps it, instantly invalidating every
      // previously issued access token. Tokens issued before this claim
      // existed are treated as version 0.
      if ((payload.tv ?? 0) !== user.tokenVersion) {
        throw new UnauthorizedException('Token has been revoked.');
      }

      // Best-effort last-seen touch (throttled to once per minute) so other
      // users' online/last-seen privacy views stay reasonably fresh.
      try {
        if (!user.lastSeenAt || Date.now() - new Date(user.lastSeenAt).getTime() > 60_000) {
          await this.prisma.user.update({
            where: { id: user.id },
            data: { lastSeenAt: new Date() },
          });
        }
      } catch {
        // Ignore: presence tracking must never break authentication
      }

      request.user = payload;
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Invalid or expired token.');
    }
  }
}
