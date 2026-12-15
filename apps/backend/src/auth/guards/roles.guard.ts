import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';

/**
 * Role check backed by the database (never the token alone), so role
 * changes and suspensions take effect immediately. Membership tiers
 * (ELITE / ELITE_PRO) are ordinary-user roles here: they never satisfy
 * a moderator role requirement.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const userId = request.user?.sub as string | undefined;
    if (!userId) {
      throw new ForbiddenException('Moderator role required.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!user || !required.includes(user.role)) {
      throw new ForbiddenException('Moderator role required.');
    }
    return true;
  }
}
