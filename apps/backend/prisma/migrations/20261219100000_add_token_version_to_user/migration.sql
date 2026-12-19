-- Add tokenVersion column to User for JWT rotation on role changes
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
