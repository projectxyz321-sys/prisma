import { Module, forwardRef } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { MediaModule } from '../media/media.module.js';
import { BlocksController } from './blocks.controller.js';
import { BlocksService } from './blocks.service.js';
import { ModerationController } from './moderation.controller.js';
import { ModerationService } from './moderation.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [forwardRef(() => AuthModule), MediaModule],
  controllers: [BlocksController, ReportsController, ModerationController],
  providers: [
    BlocksService,
    ReportsService,
    ModerationService,
    JwtAuthGuard,
    RolesGuard,
    PrismaService,
  ],
  exports: [BlocksService, ReportsService, ModerationService],
})
export class ModerationModule {}
