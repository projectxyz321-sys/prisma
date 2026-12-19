import { Module } from '@nestjs/common';
import { ConfigModuleWrapper } from './common/config/config.module.js';
import { ThrottlerConfigModule } from './common/throttler/throttler-config.module.js';
import { PrismaService } from './common/prisma/prisma.service.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { MediaModule } from './media/media.module.js';
import { PostsModule } from './posts/posts.module.js';
import { ChatsModule } from './chats/chats.module.js';
import { DevicesModule } from './devices/devices.module.js';
import { ModerationModule } from './moderation/moderation.module.js';
import { RandomChatModule } from './random-chat/random-chat.module.js';
import { CommunitiesModule } from './communities/communities.module.js';
import { AdminModule } from './admin/admin.module.js';
import { VaultModule } from './vault/vault.module.js';

@Module({
  imports: [
    ConfigModuleWrapper,
    ThrottlerConfigModule,
    AuthModule,
    UsersModule,
    MediaModule,
    PostsModule,
    ChatsModule,
    DevicesModule,
    ModerationModule,
    RandomChatModule,
    CommunitiesModule,
    AdminModule,
    VaultModule,
  ],
  controllers: [AppController],
  providers: [AppService, PrismaService],
})
export class AppModule {}
