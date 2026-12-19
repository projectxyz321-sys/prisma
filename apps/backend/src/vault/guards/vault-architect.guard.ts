import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service.js';

/**
 * Enforces ARCHITECT-only vault access using the current database role and
 * appends a VAULT_ACCESS_DENIED audit/security event for rejected callers.
 * The controller also declares @Roles(ARCHITECT) and the service re-asserts
 * the role, so authorization is enforced at three layers.
 */
@Injectable()
export class VaultArchitectGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const actorId = request.user?.sub as string | undefined;

    if (!actorId) {
      throw new UnauthorizedException(
        'Missing or invalid authorization header.',
      );
    }

    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { id: true, role: true, isActive: true, isBanned: true },
    });

    if (!actor || !actor.isActive || actor.isBanned) {
      throw new UnauthorizedException('Account is disabled or banned.');
    }

    if (actor.role !== UserRole.ARCHITECT) {
      await this.recordDenied(request, actorId, actor.role);
      throw new ForbiddenException(
        'Architect Vault access requires the ARCHITECT role.',
      );
    }

    return true;
  }

  private async recordDenied(
    request: any,
    actorId: string,
    role: string,
  ): Promise<void> {
    try {
      const path: string =
        (request?.originalUrl ?? request?.url ?? '').split('?')[0] ?? '';
      const details = {
        reason: 'INSUFFICIENT_ROLE',
        role,
        method: request?.method,
        path,
        userAgent: request?.headers?.['user-agent'] ?? null,
        deviceId: request?.headers?.['x-device-id'] ?? null,
      };

      await this.prisma.$transaction(async (tx: any) => {
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'VAULT_ACCESS_DENIED',
            targetType: 'VAULT',
            targetId: 'DENIED',
            details,
            ipAddress: request?.ip ?? null,
          },
        });
        await tx.securityEvent.create({
          data: {
            eventType: 'VAULT_ACCESS_DENIED',
            actorId,
            targetId: null,
            ipAddress: request?.ip ?? null,
            deviceId: request?.headers?.['x-device-id'] ?? null,
            details,
          },
        });
      });
    } catch {
      // Never mask the authorization failure because the audit write failed.
    }
  }
}
