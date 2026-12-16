import { Module, forwardRef } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { ModerationModule } from '../moderation/moderation.module.js';
import { UsersModule } from '../users/users.module.js';
import { RandomChatController } from './random-chat.controller.js';
import { RandomChatGateway } from './random-chat.gateway.js';
import { RandomChatService } from './random-chat.service.js';

@Module({
  imports: [forwardRef(() => AuthModule), ModerationModule, UsersModule],
  controllers: [RandomChatController],
  providers: [RandomChatService, RandomChatGateway, PrismaService],
  exports: [RandomChatService],
})
export class RandomChatModule {}
