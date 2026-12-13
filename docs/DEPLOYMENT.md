# Deployment

## Local Development

### Prerequisites
- Node.js 20+
- Java 17+ (Eclipse Temurin/Adoptium JDK 17)
- Android Studio with SDK (API 34, Build-Tools, Platform-Tools, Emulator)
- Docker Desktop

### Android SDK Setup (Required)

1. Launch Android Studio → **More Actions** → **SDK Manager**
2. Install:
   - **Android SDK Platform 34**
   - **Android SDK Build-Tools 34.0.0** (or newer 36+)
   - **Android SDK Platform-Tools**
   - **Android Emulator**
3. Set **User** environment variables (not System):

```powershell
# Run in Admin PowerShell for persistence
[Environment]::SetEnvironmentVariable("ANDROID_HOME", "C:\Users\SudoKid\AppData\Local\Android\Sdk", "User")
[Environment]::SetEnvironmentVariable("JAVA_HOME", "C:\Users\SudoKid\AppData\Local\Programs\Eclipse Adoptium\jdk-17.0.21.10002-hotspot", "User")
$currentPath = [Environment]::GetEnvironmentVariable("PATH", "User")
if ($currentPath -notlike "*Android\Sdk\platform-tools*") {
    [Environment]::SetEnvironmentVariable("PATH", $currentPath + ";C:\Users\SudoKid\AppData\Local\Android\Sdk\platform-tools;C:\Users\SudoKid\AppData\Local\Android\Sdk\emulator", "User")
}
```

4. Restart terminal/PowerShell and verify:
```bash
adb version
emulator -version
npx expo-doctor
```

### Steps

1. Start infrastructure:
   ```bash
   npm run db:up
   ```

2. Copy environment:
   ```bash
   copy .env.example .env
   # Edit .env with your values
   ```

3. Generate Prisma client:
   ```bash
   npm run db:prisma:generate
   ```

4. Run database migrations:
   ```bash
   npm run db:prisma:migrate
   ```

5. Start backend:
   ```bash
   npm run dev:backend
   ```

6. Start mobile app:
   ```bash
   npm run dev:mobile
   ```

## Port Configuration

| Service | Container Port | Host Port | Notes |
|---------|---------------|-----------|-------|
| PostgreSQL | 5432 | 5432 | Standard |
| Redis | 6379 | **7379** | Windows reserves 6379 (range 6347–6446) |

**Redis URL**: `redis://localhost:7379`

## Production Deployment

### Backend
- Deploy NestJS app to a Node.js hosting platform (Railway, Render, or self-hosted VPS)
- Set all production environment variables
- Connect to production PostgreSQL (Neon, Supabase, or self-hosted)
- Connect to production Redis
- Enable HTTPS/TLS

### Mobile
- Build Android APK/AAB using Expo Development Builds or EAS Build
- Sign the APK with a production keystore
- Upload to Google Play Console

### Media Storage (Cloudflare R2 — Phase 3)
- Create a **private** R2 bucket (e.g. `chatting-app-media`). Do **not**
  enable any public access, public development URL, or custom domain —
  the backend serves media exclusively via short-lived presigned URLs
  after authorization checks.
- Create an R2 API token scoped to that bucket with **Object Read &
  Write** permission. Backend environment only — never put these
  credentials (or signed URLs beyond their short TTL) in the mobile app:
  - `R2_ACCOUNT_ID` — from the Cloudflare dashboard R2 overview
  - `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` — from the API token
  - `R2_BUCKET_NAME` — the bucket name
  - `R2_ENDPOINT` — optional override; leave empty/placeholder to derive
    `https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
  - `MEDIA_MAX_PROFILE_PICTURE_MB` / `MEDIA_MAX_IMAGE_MB` /
    `MEDIA_MAX_VIDEO_MB` — optional size-limit overrides (defaults
    5 / 10 / 100 MB)
- While any of these values are placeholders, media endpoints respond
  `503` ("Media storage is not configured") and the rest of the API is
  unaffected.
- Native mobile uploads go directly from the app's HTTP stack to R2, so
  no browser CORS configuration is needed for the native app. (A future
  web client would need a CORS policy allowing PUT/GET from its origin —
  scope it to that origin; never `*` with credentials.)
- Apply the Phase 3 schema before first use: `npx prisma migrate deploy`
  applies the committed migration `20261213140000_phase3_media` (additive:
  enums, `Media` table, `Profile.avatarMediaId`). On a throwaway dev
  database `npx prisma db push` is equivalent.
- Verify credentials end-to-end (opt-in integration test creates and
  deletes one small object):
  `R2_INTEGRATION_TEST=true npm test --workspace=apps/backend -- storage.integration`
- Enable bucket versioning; consider a lifecycle rule for abandoned
  `integration-test/` / partial uploads. The backend lazily deletes
  pending uploads older than 24h on the owner's next initiate.

### Email
- Configure Brevo for production volume
- Set up SPF/DKIM records for email deliverability

### Monitoring
- Configure Sentry DSN for error tracking
- Set up uptime monitoring

## Database Migrations

```bash
# Create a new migration
npx prisma migrate dev --name migration_name

# Deploy migrations to production
npx prisma migrate deploy
```

## Backups

- PostgreSQL: Use `pg_dump` or provider backup
- R2: Enable versioning and lifecycle rules
- Redis: Not critical (cache only)
