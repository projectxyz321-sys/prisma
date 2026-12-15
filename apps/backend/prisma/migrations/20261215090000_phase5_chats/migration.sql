-- Phase 5: Social Chat (additive only — existing rows preserved)
-- Message.content becomes nullable so a message may carry only media;
-- mediaId links a message to an existing Phase 3 Media row (SET NULL on delete);
-- clientMessageId is the client-generated idempotency key (unique per sender);
-- deliveredAt/readAt record first DELIVERED / READ transitions;
-- ChatParticipant gains a last-read marker for unread counts.

ALTER TABLE "ChatParticipant" ADD COLUMN "lastReadAt" TIMESTAMP(3);
ALTER TABLE "ChatParticipant" ADD COLUMN "lastReadMessageId" TEXT;

ALTER TABLE "Message" ALTER COLUMN "content" DROP NOT NULL;
ALTER TABLE "Message" ADD COLUMN "mediaId" TEXT;
ALTER TABLE "Message" ADD COLUMN "clientMessageId" TEXT;
ALTER TABLE "Message" ADD COLUMN "deliveredAt" TIMESTAMP(3);
ALTER TABLE "Message" ADD COLUMN "readAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Message_mediaId_key" ON "Message"("mediaId");
CREATE UNIQUE INDEX "Message_senderId_clientMessageId_key" ON "Message"("senderId", "clientMessageId");
CREATE INDEX "Message_chatId_createdAt_idx" ON "Message"("chatId", "createdAt");

ALTER TABLE "Message" ADD CONSTRAINT "Message_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;
