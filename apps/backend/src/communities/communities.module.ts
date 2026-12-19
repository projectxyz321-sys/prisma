import { Module, forwardRef } from '@nestjs/common';
import { CommunitiesController } from './communities.controller.js';
import { CommunitiesService } from './communities.service.js';
import { CommunityChatGateway } from './community-chat.gateway.js';
import { CommunityChatRoomService } from './community-chat-room.service.js';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { MediaModule } from '../media/media.module.js';
import { ModerationModule } from '../moderation/moderation.module.js';
import { DevicesModule } from '../devices/devices.module.js';

@Module({
  imports: [forwardRef(() => AuthModule), MediaModule, ModerationModule, DevicesModule],
  controllers: [CommunitiesController],
  providers: [CommunitiesService, CommunityChatGateway, CommunityChatRoomService, PrismaService],
  exports: [CommunitiesService, CommunityChatGateway, CommunityChatRoomService],
})
export class CommunitiesModule {}
