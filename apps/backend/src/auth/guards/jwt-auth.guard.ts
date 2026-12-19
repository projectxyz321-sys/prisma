import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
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
      throw new UnauthorizedException(
        'Missing or invalid authorization header.',
      );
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

      // Phase 6 moderation restrictions (DB-backed, so they apply to
      // already-issued access tokens immediately):
      // - suspendedUntil in the future blocks all authenticated access.
      // - restrictedUntil in the future blocks mutating requests, except
      //   session maintenance (refresh/logout) and device registration.
      const now = new Date();
      if (user.suspendedUntil && user.suspendedUntil > now) {
        throw new UnauthorizedException('Account temporarily suspended.');
      }
      if (user.restrictedUntil && user.restrictedUntil > now) {
        const method = ((request as any).method ?? 'GET') as string;
        const url = ((request as any).originalUrl ??
          (request as any).url ??
          '') as string;
        const exempt =
          url.startsWith('/auth/refresh') ||
          url.startsWith('/auth/logout') ||
          url.startsWith('/devices');
        if (
          !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase()) &&
          !exempt
        ) {
          throw new ForbiddenException(
            'Account temporarily restricted from posting.',
          );
        }
      }

      // Revocation check: access tokens carry the user's tokenVersion ("tv")
      // at issuance. Logout-all bumps it, instantly invalidating every
      // previously issued access token. Tokens issued before this claim
      // existed are treated as version 0.
      if ((payload.tv ?? 0) !== user.tokenVersion) {
        throw new UnauthorizedException('Token has been revoked.');
      }

      // Phase 11 IP/device restrictions: an active, non-expired restriction
      // matching the caller's user, IP, or device blocks all access.
      const requestIp = (request as any).ip as string | undefined;
      const requestDeviceId = (request.headers as any)?.['x-device-id'] as
        string | undefined;
      const restriction = await this.prisma.iPDeviceRestriction.findFirst({
        where: {
          isActive: true,
          OR: [
            { userId: user.id },
            ...(requestIp ? [{ ipAddress: requestIp }] : []),
            ...(requestDeviceId ? [{ deviceId: requestDeviceId }] : []),
          ],
          AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }],
        },
        select: { id: true },
      });
      if (restriction) {
        throw new ForbiddenException(
          'Access blocked by an administrator restriction.',
        );
      }

      // Best-effort last-seen touch (throttled to once per minute) so other
      // users' online/last-seen privacy views stay reasonably fresh.
      try {
        if (
          !user.lastSeenAt ||
          Date.now() - new Date(user.lastSeenAt).getTime() > 60_000
        ) {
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
      // Preserve intentional authz outcomes (suspended/restricted); only
      // genuine token verification failures become a generic 401.
      if (error instanceof HttpException) throw error;
      throw new UnauthorizedException('Invalid or expired token.');
    }
  }
}
