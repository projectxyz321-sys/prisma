-- Add Profile columns present in schema but missing from applied migrations
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "interests" TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "isDiscoverable" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "profileVisibility" TEXT NOT NULL DEFAULT 'PUBLIC';
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "friendRequestPermission" TEXT NOT NULL DEFAULT 'EVERYONE';
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "onlineStatusVisibility" TEXT NOT NULL DEFAULT 'EVERYONE';
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "lastSeenVisibility" TEXT NOT NULL DEFAULT 'EVERYONE';
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "pushNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "showMessagePreview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "onboardingCompletedAt" TIMESTAMP(3);
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "avatarMediaId" TEXT;
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "membership" TEXT NOT NULL DEFAULT 'FREE';
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "membershipExpiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Profile_membershipExpiresAt_idx" ON "Profile"("membershipExpiresAt");
