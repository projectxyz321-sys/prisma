import { Module, forwardRef } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { DevicesController } from './devices.controller.js';
import { DevicesService } from './devices.service.js';
import { PushService } from './push.service.js';

@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [DevicesController],
  providers: [DevicesService, PushService, PrismaService],
  exports: [PushService],
})
export class DevicesModule {}
