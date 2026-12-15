import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service.js';
import type { RegisterDeviceDto } from './dto/device.dto.js';

@Injectable()
export class DevicesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registers (or refreshes/reassigns) one device token for the caller.
   * Tokens are globally unique: re-registering a token on a new account
   * moves it to that account, which is the desired behavior after a
   * sign-out/sign-in on a shared device.
   */
  async registerDevice(userId: string, dto: RegisterDeviceDto) {
    return this.prisma.deviceToken.upsert({
      where: { token: dto.token },
      create: { userId, token: dto.token, platform: dto.platform },
      update: { userId, platform: dto.platform },
      select: {
        id: true,
        platform: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async unregisterDevice(userId: string, token: string): Promise<void> {
    const deleted = await this.prisma.deviceToken.deleteMany({
      where: { token, userId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException('Device token not found.');
    }
  }

  async listDevices(userId: string) {
    return this.prisma.deviceToken.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        platform: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }
}
