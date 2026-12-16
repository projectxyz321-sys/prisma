import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'node:fs';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getMessaging, type Messaging, type MulticastMessage } from 'firebase-admin/messaging';
import { PrismaService } from '../common/prisma/prisma.service.js';

export const FCM_MESSAGING = 'FCM_MESSAGING';

export interface MessagingLike {
  sendEachForMulticast(message: MulticastMessage): Promise<{
    successCount: number;
    failureCount: number;
    responses: Array<{ success: boolean; error?: { code?: string; message?: string } }>;
  }>;
}

export interface PushSendResult {
  attempted: number;
  sent: number;
  removed: number;
  skipped: 'self' | 'disabled' | 'no-devices' | 'unconfigured' | 'error' | null;
}

export interface NewChatMessagePushInput {
  chatId: string;
  messageId: string;
  senderId: string;
  recipientId: string;
  content: string | null;
  mediaType: string | null;
}

const PUSH_CHANNEL_ID = 'messages';
const PREVIEW_MAX_LENGTH = 120;
const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  // Malformed token strings fail per-token with invalid-argument; our
  // payload is fixed-shape, so this code means the token itself is bad.
  'messaging/invalid-argument',
]);

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private messagingResolved = false;
  private messagingClient: MessagingLike | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional()
    @Inject(FCM_MESSAGING)
    private readonly messagingOverride?: MessagingLike | null,
  ) {}

  isConfigured(): boolean {
    return this.resolveMessaging() !== null;
  }

  /**
   * Sends a "new chat message" push to every registered device of the
   * recipient. Never throws: push delivery must not fail message sends.
   * Message content is only included when the recipient enabled previews;
   * otherwise the body stays generic for lock-screen privacy.
   */
  async notifyNewChatMessage(input: NewChatMessagePushInput): Promise<PushSendResult> {
    const empty: PushSendResult = { attempted: 0, sent: 0, removed: 0, skipped: null };
    try {
      if (input.recipientId === input.senderId) {
        return { ...empty, skipped: 'self' };
      }

      const [recipientProfile, senderProfile] = await Promise.all([
        this.prisma.profile.findUnique({
          where: { userId: input.recipientId },
          select: { pushNotificationsEnabled: true, showMessagePreview: true },
        }),
        this.prisma.profile.findUnique({
          where: { userId: input.senderId },
          select: { displayName: true, username: true },
        }),
      ]);

      if (!recipientProfile || !recipientProfile.pushNotificationsEnabled) {
        return { ...empty, skipped: 'disabled' };
      }

      const devices = await this.prisma.deviceToken.findMany({
        where: { userId: input.recipientId },
        select: { token: true },
      });
      const tokens = devices.map((device) => device.token);
      if (tokens.length === 0) {
        return { ...empty, skipped: 'no-devices' };
      }

      const title =
        senderProfile?.displayName?.trim() || senderProfile?.username || 'New message';
      const body = this.buildBody({
        showPreview: recipientProfile.showMessagePreview,
        content: input.content,
        mediaType: input.mediaType,
      });

      return await this.sendMulticast(input.recipientId, tokens, {
        notification: { title, body },
        data: {
          type: 'chat-message',
          chatId: input.chatId,
          messageId: input.messageId,
          senderId: input.senderId,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`Push notification failed: ${message}`);
      return { ...empty, skipped: 'error' };
    }
  }

  /**
   * Phase 7: friend-request lifecycle push ("X sent you a friend
   * request." / "X accepted your friend request."). Same delivery
   * guarantees as chat pushes: never throws, respects the recipient's
   * push preference, prunes invalid tokens, carries ids only.
   */
  async notifyFriendRequest(input: {
    recipientId: string;
    senderId: string;
    kind: 'request' | 'accepted';
    connectionId: string;
    /** Phase 8A: random-chat-originated requests must not reveal the
     *  sender's name/handle in the notification. */
    anonymous?: boolean;
  }): Promise<PushSendResult> {
    const empty: PushSendResult = { attempted: 0, sent: 0, removed: 0, skipped: null };
    try {
      if (input.recipientId === input.senderId) {
        return { ...empty, skipped: 'self' };
      }

      const [recipientProfile, senderProfile] = await Promise.all([
        this.prisma.profile.findUnique({
          where: { userId: input.recipientId },
          select: { pushNotificationsEnabled: true },
        }),
        this.prisma.profile.findUnique({
          where: { userId: input.senderId },
          select: { displayName: true, username: true },
        }),
      ]);

      if (!recipientProfile || !recipientProfile.pushNotificationsEnabled) {
        return { ...empty, skipped: 'disabled' };
      }

      const devices = await this.prisma.deviceToken.findMany({
        where: { userId: input.recipientId },
        select: { token: true },
      });
      const tokens = devices.map((device) => device.token);
      if (tokens.length === 0) {
        return { ...empty, skipped: 'no-devices' };
      }

      const title = input.anonymous
        ? 'Random Chat'
        : senderProfile?.displayName?.trim() || senderProfile?.username || 'Friend request';
      const body = input.anonymous
        ? input.kind === 'accepted'
          ? 'Someone you chatted with accepted your friend request.'
          : 'Someone you chatted with sent you a friend request.'
        : input.kind === 'accepted'
          ? 'accepted your friend request.'
          : 'sent you a friend request.';

      return await this.sendMulticast(input.recipientId, tokens, {
        notification: { title, body },
        data: {
          type: 'friend-request',
          kind: input.kind,
          ...(input.anonymous ? {} : { senderId: input.senderId }),
          connectionId: input.connectionId,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`Friend-request push notification failed: ${message}`);
      return { ...empty, skipped: 'error' };
    }
  }

  private async sendMulticast(
    recipientId: string,
    tokens: string[],
    message: {
      notification: { title: string; body: string };
      data: Record<string, string>;
    },
  ): Promise<PushSendResult> {
    const messaging = this.resolveMessaging();
    if (!messaging) {
      return { attempted: tokens.length, sent: 0, removed: 0, skipped: 'unconfigured' };
    }

    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: message.notification,
      data: message.data,
      android: {
        priority: 'high',
        notification: { channelId: PUSH_CHANNEL_ID },
      },
    });

    const invalidTokens: string[] = [];
    response.responses.forEach((result, index) => {
      const code = result.error?.code;
      if (!result.success && code && INVALID_TOKEN_CODES.has(code)) {
        invalidTokens.push(tokens[index]);
      }
    });

    let removed = 0;
    if (invalidTokens.length > 0) {
      const deleted = await this.prisma.deviceToken.deleteMany({
        where: { token: { in: invalidTokens } },
      });
      removed = deleted.count;
      this.logger.log(`Removed ${removed} invalid FCM token(s) for user ${recipientId}.`);
    }

    return {
      attempted: tokens.length,
      sent: response.successCount,
      removed,
      skipped: null,
    };
  }

  private buildBody(input: {
    showPreview: boolean;
    content: string | null;
    mediaType: string | null;
  }): string {
    if (input.showPreview && input.content) {
      const trimmed = input.content.trim();
      return trimmed.length > PREVIEW_MAX_LENGTH
        ? `${trimmed.slice(0, PREVIEW_MAX_LENGTH)}…`
        : trimmed;
    }
    if (input.mediaType === 'IMAGE') {
      return 'Sent you a photo.';
    }
    if (input.mediaType === 'VIDEO') {
      return 'Sent you a video.';
    }
    return 'You have a new message.';
  }

  private resolveMessaging(): MessagingLike | null {
    if (this.messagingResolved) {
      return this.messagingClient;
    }
    this.messagingResolved = true;

    if (this.messagingOverride !== undefined) {
      this.messagingClient = this.messagingOverride;
      return this.messagingClient;
    }

    const serviceAccountPath = this.config.get<string>('FIREBASE_SERVICE_ACCOUNT_PATH')?.trim();
    if (!serviceAccountPath) {
      this.logger.warn(
        'FCM is not configured (FIREBASE_SERVICE_ACCOUNT_PATH unset); push sending disabled.',
      );
      this.messagingClient = null;
      return null;
    }

    try {
      const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, 'utf8')) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      const app: App =
        getApps()[0] ??
        initializeApp({
          credential: cert({
            projectId: serviceAccount.project_id,
            clientEmail: serviceAccount.client_email,
            privateKey: serviceAccount.private_key,
          }),
        });
      const messaging: Messaging = getMessaging(app);
      this.messagingClient = messaging as unknown as MessagingLike;
      this.logger.log('FCM push sending enabled.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`FCM init failed; push sending disabled: ${message}`);
      this.messagingClient = null;
    }
    return this.messagingClient;
  }
}
