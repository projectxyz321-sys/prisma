import { Module, forwardRef } from '@nestjs/common';
import { MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';
import { StorageService } from './storage.service.js';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [MediaController],
  providers: [MediaService, StorageService, PrismaService],
  exports: [MediaService, StorageService],
})
export class MediaModule {}
