-- Add deletedAt to Community for soft delete.
ALTER TABLE "Community" ADD COLUMN "deletedAt" TIMESTAMP(3);
