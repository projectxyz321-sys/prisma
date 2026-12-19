-- Create all Prisma enum types as PostgreSQL ENUM types (idempotent)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'UserRole') THEN
    CREATE TYPE "UserRole" AS ENUM ('USER', 'ELITE', 'ELITE_PRO', 'GUARDIAN', 'ADMIN', 'ARCHITECT');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'Membership') THEN
    CREATE TYPE "Membership" AS ENUM ('FREE', 'ELITE', 'ELITE_PRO');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProfileVisibility') THEN
    CREATE TYPE "ProfileVisibility" AS ENUM ('PUBLIC', 'FRIENDS', 'PRIVATE');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'VisibilityScope') THEN
    CREATE TYPE "VisibilityScope" AS ENUM ('EVERYONE', 'FRIENDS', 'NOBODY');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MediaCategory') THEN
    CREATE TYPE "MediaCategory" AS ENUM ('PROFILE_PICTURE', 'IMAGE', 'VIDEO');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MediaStatus') THEN
    CREATE TYPE "MediaStatus" AS ENUM ('PENDING_UPLOAD', 'READY', 'FAILED', 'DELETED');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MediaVisibility') THEN
    CREATE TYPE "MediaVisibility" AS ENUM ('PUBLIC', 'FRIENDS', 'PRIVATE');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PostVisibility') THEN
    CREATE TYPE "PostVisibility" AS ENUM ('PUBLIC', 'FRIENDS', 'PRIVATE');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ChatType') THEN
    CREATE TYPE "ChatType" AS ENUM ('SOCIAL', 'ANONYMOUS', 'COMMUNITY');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MessageStatus') THEN
    CREATE TYPE "MessageStatus" AS ENUM ('SENT', 'DELIVERED', 'READ', 'FAILED');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ConnectionStatus') THEN
    CREATE TYPE "ConnectionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'BLOCKED');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MemberRole') THEN
    CREATE TYPE "MemberRole" AS ENUM ('MEMBER', 'GUARDIAN', 'OWNER');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CommunityJoinRequestStatus') THEN
    CREATE TYPE "CommunityJoinRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReportTargetType') THEN
    CREATE TYPE "ReportTargetType" AS ENUM ('USER', 'POST', 'COMMENT', 'MESSAGE', 'COMMUNITY', 'LISTING');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReportStatus') THEN
    CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED', 'PENDING_UPLOAD');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ModerationSeverity') THEN
    CREATE TYPE "ModerationSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ActionType') THEN
    CREATE TYPE "ActionType" AS ENUM ('WARN', 'MUTE', 'SUSPEND', 'BAN', 'REMOVE_CONTENT', 'ESCALATE', 'DISMISS', 'RESTORE');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CompetitionStatus') THEN
    CREATE TYPE "CompetitionStatus" AS ENUM ('ACTIVE', 'VOTING', 'COMPLETED');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ListingStatus') THEN
    CREATE TYPE "ListingStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'REMOVED');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SubscriptionType') THEN
    CREATE TYPE "SubscriptionType" AS ENUM ('ELITE', 'ELITE_PRO');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EventStatus') THEN
    CREATE TYPE "EventStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'COMPLETED', 'CANCELLED');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PaymentStatus') THEN
    CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'REFUNDED', 'FAILED');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RandomSessionStatus') THEN
    CREATE TYPE "RandomSessionStatus" AS ENUM ('ACTIVE', 'ENDED');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RandomSessionEndReason') THEN
    CREATE TYPE "RandomSessionEndReason" AS ENUM ('EXPIRED', 'LEFT', 'SKIPPED', 'BLOCKED');
  END IF;
END $$;

-- Convert Profile TEXT columns to proper enum types (drop defaults first, then restore)
ALTER TABLE "Profile" ALTER COLUMN "profileVisibility" DROP DEFAULT;
ALTER TABLE "Profile" ALTER COLUMN "profileVisibility" TYPE "ProfileVisibility" USING "profileVisibility"::"ProfileVisibility";
ALTER TABLE "Profile" ALTER COLUMN "profileVisibility" SET DEFAULT 'PUBLIC'::"ProfileVisibility";

ALTER TABLE "Profile" ALTER COLUMN "friendRequestPermission" DROP DEFAULT;
ALTER TABLE "Profile" ALTER COLUMN "friendRequestPermission" TYPE "VisibilityScope" USING "friendRequestPermission"::"VisibilityScope";
ALTER TABLE "Profile" ALTER COLUMN "friendRequestPermission" SET DEFAULT 'EVERYONE'::"VisibilityScope";

ALTER TABLE "Profile" ALTER COLUMN "onlineStatusVisibility" DROP DEFAULT;
ALTER TABLE "Profile" ALTER COLUMN "onlineStatusVisibility" TYPE "VisibilityScope" USING "onlineStatusVisibility"::"VisibilityScope";
ALTER TABLE "Profile" ALTER COLUMN "onlineStatusVisibility" SET DEFAULT 'EVERYONE'::"VisibilityScope";

ALTER TABLE "Profile" ALTER COLUMN "lastSeenVisibility" DROP DEFAULT;
ALTER TABLE "Profile" ALTER COLUMN "lastSeenVisibility" TYPE "VisibilityScope" USING "lastSeenVisibility"::"VisibilityScope";
ALTER TABLE "Profile" ALTER COLUMN "lastSeenVisibility" SET DEFAULT 'EVERYONE'::"VisibilityScope";

ALTER TABLE "Profile" ALTER COLUMN "membership" DROP DEFAULT;
ALTER TABLE "Profile" ALTER COLUMN "membership" TYPE "Membership" USING "membership"::"Membership";
ALTER TABLE "Profile" ALTER COLUMN "membership" SET DEFAULT 'FREE'::"Membership";
