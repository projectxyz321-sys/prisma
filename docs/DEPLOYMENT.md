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

### Media Storage (Tigris Object Storage — Phase 3)
- Create a Tigris account, then a **private** bucket (e.g.
  `chatting-app-media`). Do **not** enable any public access — the
  backend serves media exclusively via short-lived presigned URLs after
  authorization checks.
- Create an access key for the project (Tigris Console → project →
  Access Keys). Backend environment only — never put these credentials
  (or signed URLs beyond their short TTL) in the mobile app:
  - `TIGRIS_ACCESS_KEY_ID` / `TIGRIS_SECRET_ACCESS_KEY` — from the access key
  - `TIGRIS_BUCKET_NAME` — the bucket name
  - `TIGRIS_ENDPOINT` — optional; defaults to `https://tigris.dev`
  - `TIGRIS_REGION` — optional; defaults to `auto`
  - `MEDIA_MAX_PROFILE_PICTURE_MB` / `MEDIA_MAX_IMAGE_MB` /
    `MEDIA_MAX_VIDEO_MB` — optional size-limit overrides (defaults
    5 / 10 / 100 MB)
- While any of these values are placeholders, media endpoints respond
  `503` ("Media storage is not configured") and the rest of the API is
  unaffected.
- Native mobile uploads stream directly from the app to Tigris via
  `expo-file-system` `UploadTask` (no JS Blob round-trip), so no browser
  CORS is involved for native. Expo Web (`expo start --web`) uploads and
  downloads go browser-direct to Tigris presigned URLs and need CORS in
  two places:
  - Backend API: set `CORS_ORIGINS` (comma-separated allowed origins;
    falls back to legacy `SOCKET_IO_CORS_ORIGIN`). Outside production the
    loopback Expo dev origins (`localhost`/`127.0.0.1` on 8081 and 19006)
    are always allowed. Never use `*` with credentials.
  - Tigris bucket: add a CORS rule (Dashboard → bucket → Settings →
    CORS, or `PutBucketCors` with an Editor/Admin key — the app's
    ReadWrite key cannot change bucket configuration and receives
    `AccessDenied`). For local web dev:
    - AllowedOrigins: `http://localhost:8081`, `http://localhost:19006`,
      `http://127.0.0.1:8081`, `http://127.0.0.1:19006` (add the deployed
      web origin in production)
    - AllowedMethods: `PUT`, `GET`, `HEAD`
    - AllowedHeaders: `Content-Type`
    - ExposeHeaders: `ETag`, `Content-Length`
    - MaxAgeSeconds: `3600`
  Until the bucket rule exists, browser preflight requests to Tigris
  return no `Access-Control-Allow-*` headers and web uploads/downloads
  fail in the browser (native apps and non-browser clients unaffected).
- Apply the Phase 3 schema before first use: `npx prisma migrate deploy`
  applies the committed migration `20261213140000_phase3_media` (additive:
  enums, `Media` table, `Profile.avatarMediaId`). On a throwaway dev
  database `npx prisma db push` is equivalent.
- Verify credentials end-to-end (opt-in integration test creates and
  deletes one small object):
  `TIGRIS_INTEGRATION_TEST=true npm test --workspace=apps/backend -- storage.integration`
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
- Tigris: Enable versioning and lifecycle rules
- Redis: Not critical (cache only)
