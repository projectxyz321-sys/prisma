-- Create UserRole enum type (required by GlobalRoleChange table; idempotent)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'UserRole') THEN
    CREATE TYPE "UserRole" AS ENUM ('USER', 'ELITE', 'ELITE_PRO', 'GUARDIAN', 'ADMIN', 'ARCHITECT');
  END IF;
END $$;

-- CreateTable
CREATE TABLE "GlobalRoleChange" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorRole" "UserRole" NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "fromRole" "UserRole" NOT NULL,
    "toRole" "UserRole" NOT NULL,
    "reason" TEXT NOT NULL,
    "metadata" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GlobalRoleChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GlobalRoleChange_targetUserId_createdAt_idx" ON "GlobalRoleChange"("targetUserId", "createdAt");

-- CreateIndex
CREATE INDEX "GlobalRoleChange_actorId_createdAt_idx" ON "GlobalRoleChange"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "GlobalRoleChange_createdAt_idx" ON "GlobalRoleChange"("createdAt");

-- CreateIndex (existing tables — idempotent)
CREATE INDEX IF NOT EXISTS "SecurityEvent_eventType_createdAt_idx" ON "SecurityEvent"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SecurityEvent_targetId_createdAt_idx" ON "SecurityEvent"("targetId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IPDeviceRestriction_userId_isActive_idx" ON "IPDeviceRestriction"("userId", "isActive");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IPDeviceRestriction_ipAddress_idx" ON "IPDeviceRestriction"("ipAddress");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IPDeviceRestriction_deviceId_idx" ON "IPDeviceRestriction"("deviceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_targetType_targetId_createdAt_idx" ON "AuditLog"("targetType", "targetId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

