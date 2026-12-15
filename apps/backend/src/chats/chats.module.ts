import { Module, forwardRef } from '@nestjs/common';
import { ChatsController } from './chats.controller.js';
import { ChatsGateway } from './chats.gateway.js';
import { ChatsService } from './chats.service.js';
import { PresenceService } from './presence.service.js';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { MediaModule } from '../media/media.module.js';

@Module({
  imports: [forwardRef(() => AuthModule), MediaModule],
  controllers: [ChatsController],
  providers: [ChatsService, ChatsGateway, PresenceService, PrismaService],
  exports: [ChatsService, PresenceService],
})
export class ChatsModule {}
