-- Phase 7: Find People & Explainable Matching
-- Additive only: one opt-out discoverability column with a safe default.
-- No existing columns, tables, or rows are altered or removed.

-- AlterTable: users appear in discovery/search unless they opt out.
ALTER TABLE "Profile" ADD COLUMN "isDiscoverable" BOOLEAN NOT NULL DEFAULT true;
