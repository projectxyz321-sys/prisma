-- Phase 8A: Random Chat (internal testing only)
-- Additive only: two new enums, two new tables, one opt-in tester flag.
-- No existing columns, tables, or rows are altered or removed.
-- Generated with `prisma migrate diff` against the live database and
-- reviewed by hand before applying via `prisma migrate deploy`.

-- CreateEnum
CREATE TYPE "RandomSessionStatus" AS ENUM ('ACTIVE', 'ENDED');

-- CreateEnum
CREATE TYPE "RandomSessionEndReason" AS ENUM ('EXPIRED', 'LEFT', 'SKIPPED', 'BLOCKED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isRandomChatTester" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "RandomChatSession" (
    "id" TEXT NOT NULL,
    "userAId" TEXT NOT NULL,
    "userBId" TEXT NOT NULL,
    "aliasA" TEXT NOT NULL,
    "aliasB" TEXT NOT NULL,
    "status" "RandomSessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "endReason" "RandomSessionEndReason",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "RandomChatSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RandomChatMessage" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RandomChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RandomChatSession_status_expiresAt_idx" ON "RandomChatSession"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "RandomChatSession_userAId_idx" ON "RandomChatSession"("userAId");

-- CreateIndex
CREATE INDEX "RandomChatSession_userBId_idx" ON "RandomChatSession"("userBId");

-- CreateIndex
CREATE INDEX "RandomChatMessage_sessionId_createdAt_idx" ON "RandomChatMessage"("sessionId", "createdAt");

-- AddForeignKey
ALTER TABLE "RandomChatSession" ADD CONSTRAINT "RandomChatSession_userAId_fkey" FOREIGN KEY ("userAId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RandomChatSession" ADD CONSTRAINT "RandomChatSession_userBId_fkey" FOREIGN KEY ("userBId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RandomChatMessage" ADD CONSTRAINT "RandomChatMessage_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "RandomChatSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RandomChatMessage" ADD CONSTRAINT "RandomChatMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
