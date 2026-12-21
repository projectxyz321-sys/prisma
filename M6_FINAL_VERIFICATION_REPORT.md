# M6 Final Verification Report — Phase 11 (Role Management & Architect Vault)

## Summary

M6 final Phase 11 verification is complete. All backend integration tests pass against the scratch database, mobile admin/vault UI integration is complete, security review confirms M3 constraints are honored, the EAS cloud build succeeds (APK artifact available), and the local Android build limitation is a Windows MAX_PATH environment issue (not a code issue). The live database is untouched.

---

## Scope

Phase 11: Role Management & Architect Vault (depends on Phases 1, 6, 9)
Milestones covered: M2 (Admin Role Management API), M3 (Architect Vault API), M4 (integration testing), M5 (mobile admin/vault UI), M6 (final verification)

M1–M5 were previously completed and approved. M6 is the final Phase 11 verification milestone.

Do **not** start Phase 12 or Bluetooth. Do **not** apply migrations to the live database. Migration fixes and EAS build config files were committed for verification purposes; no Phase 12 or Bluetooth work has started.

---

## Backend — Integration Tests (41/41 passing)

**Command:** `npx vitest run --config ./vitest.config.integration.ts --max-workers=1`  
**Database:** `chatting_app_m4_test` (Docker container `chatting-app-postgres`, port 5432) — **dropped after verification**  
**Migrations:** 15 applied via `prisma migrate deploy`; zero pending on scratch DB

### Test files
- `test/integration/admin.integration.spec.ts` — Admin role management
- `test/integration/vault.integration.spec.ts` — Architect Vault authz/audit/restriction

### Admin role management coverage
- ADMIN promotes USER → GUARDIAN, bumps tokenVersion, audits atomically (GlobalRoleChange + AuditLog + SecurityEvent)
- ARCHITECT assigns ADMIN and modifies ADMIN accounts
- ADMIN cannot assign ADMIN/ARCHITECT roles (403)
- ADMIN cannot modify ADMIN/ARCHITECT accounts (403)
- Non-ADMIN/ARCHITECT actors denied (403)
- Self role change rejected (409)
- No-op role change rejected (409)
- Missing target user returns 404
- Blank reason rejected (400)
- `expiresAt` rejected for non-tier roles (400)
- Past `expiresAt` rejected for tier grants (400)
- Tier grant requires a profile (409)
- ELITE grant with future expiry updates profile membership
- Old access token invalidated after role change (tokenVersion check)
- User list returns roles and statuses
- User detail includes active IP/device restrictions
- Concurrency: never allows zero architects under cross-demotions
- Sole ARCHITECT cannot be removed (ADMIN → 403, self → 409)
- Transaction rollback when SecurityEvent write fails (trigger-injected failure)

### Architect Vault coverage
- ARCHITECT allowed on every Vault route (audit-logs, security-events, role-changes, restrictions, restrictions POST, security-file)
- ADMIN/GUARDIAN/ELITE/ELITE_PRO/USER denied 403 on every route with VAULT_ACCESS_DENIED audit + SecurityEvent
- VAULT_ACCESS audit + security event written for architect reads
- Security case file returns 404 for malformed/missing user
- Security case file excludes PII (email, passwordHash, tokenVersion undefined)
- Restriction creation atomic with audits (VAULT_RESTRICTION_CREATE + VAULT_ACCESS)
- Restriction rejection: no target (400), blank reason (400), malformed/missing user (404), past expiresAt (400)
- Restriction revoke restores access, revoke audit written, double-revoke rejected (409), malformed ID rejected (404)
- IP/device restriction enforcement: blocks by userId, blocks by deviceId header, expired restrictions don't block, different IP/device/user not blocked
- Rollback when SecurityEvent write fails (trigger-injected failure)
- No update/delete endpoints for audit/security/role-change history (append-only, 404)

### Backend quality gates
- `tsc --noEmit`: clean
- `prettier --check`: clean
- `oxlint --type-aware src/ test/`: clean
- Full unit test suite: 370 passed / 1 skipped
- e2e `AppModule` boot/`/`: 1/1 pass

---

## Security Review

### M3 constraints honored (verified in code and integration tests)
- Vault is ARCHITECT-only; `ADMIN`/`GUARDIAN`/`ELITE`/`ELITE_PRO`/`USER` denied 403 with `VAULT_ACCESS_DENIED` audit + `SecurityEvent` on every route
- Every Vault read/write audited (`VAULT_ACCESS`, `VAULT_RESTRICTION_CREATE`, `VAULT_RESTRICTION_REVOKE`)
- Append-only audit history — no update/delete endpoints for audit/security/role-change history
- Security case file excludes PII (`email`, `passwordHash`, `tokenVersion` all `undefined`)
- Role hierarchy enforced in `admin.service.ts` (`LAST_ARCHITECT_LOCK_KEY`, sole-architect protection)
- Transaction rollback when audit/security writes fail (verified via trigger-injected failure)

### Files reviewed
- `apps/backend/src/admin/admin.service.ts` — role hierarchy, `LAST_ARCHITECT_LOCK_KEY`
- `apps/backend/src/vault/vault.service.ts` — `assertArchitect`, audits, case files exclude PII
- `apps/backend/src/auth/guards/jwt-auth.guard.ts` — IP/device restriction enforcement
- `apps/backend/src/moderation/moderation.module.ts` — guard providers
- `apps/backend/src/app.module.ts` — `AdminModule` imports `AuthModule`, provides guards

---

## Database Status

### Live database (`chatting_app`) — UNTOUCHED
- 10 migrations applied; M1 `20261219092355_phase11_role_vault` **not applied**
- No migrations applied, no schema/data edits, no destructive operations

### Scratch database (`chatting_app_m4_test`) — DROPPED
- Used exclusively for integration testing; all 15 migrations applied via `prisma migrate deploy`
- **Dropped after verification** — no scratch database remains

### Pending migrations (filesystem only, not applied to live DB)
1. `20261219092355_phase11_role_vault/`
2. `20261219100000_add_token_version_to_user/`
3. `20261219110000_add_missing_user_columns/`
4. `20261219120000_add_missing_profile_columns/`
5. `20261219130000_create_enum_types/`

These migration files exist in `apps/backend/prisma/migrations/` but have **not** been applied to the live database.

---

## Database Migration Ordering Fix (M6)

### Issues Found

Five migration files exist for Phase 11 / drift-reconciliation. Review revealed three ordering/safety issues:

| # | Migration | Issue | Fix |
|---|-----------|-------|-----|
| 1 | `20261219092355_phase11_role_vault` | Creates index on `Profile.membershipExpiresAt` (line 28) but column added in Migration 4 (12:00:00, runs later) | Removed index from Migration 1; added to Migration 4 with `IF NOT EXISTS` |
| 1 | `20261219092355_phase11_role_vault` | References `UserRole` enum type but it's created in Migration 5 (13:00:00, runs later) | Added `UserRole` enum creation with `IF NOT EXISTS` at top of Migration 1 |
| 1 | `20261219092355_phase11_role_vault` | Creates indexes on existing tables (SecurityEvent, IPDeviceRestriction, AuditLog) without `IF NOT EXISTS` — would fail on existing DB if indexes already exist | Added `IF NOT EXISTS` to all 8 indexes on existing tables |
| 2 | `20261219100000_add_token_version_to_user` | `ALTER TABLE ADD COLUMN` without `IF NOT EXISTS` — would fail if `tokenVersion` already exists | Added `IF NOT EXISTS` |

### Migration Classification

| # | Migration | Type | Production-Intended? |
|---|-----------|------|---------------------|
| 1 | `20261219092355_phase11_role_vault` | M1 Phase 11 | Yes — creates `GlobalRoleChange` table + `UserRole` enum |
| 2 | `20261219100000_add_token_version_to_user` | M4 drift-reconciliation | Yes — adds `User.tokenVersion` needed by `JwtAuthGuard` |
| 3 | `20261219110000_add_missing_user_columns` | M4 drift-reconciliation | Yes — adds User columns from Phases 5A/6/8A |
| 4 | `20261219120000_add_missing_profile_columns` | M4 drift-reconciliation | Yes — adds Profile columns from Phases 2/3/7/10 |
| 5 | `20261219130000_create_enum_types` | M4 drift-reconciliation | Yes — creates 24 PG enum types + converts Profile TEXT columns |

All 5 migrations are **production-intended**, not scratch-only. They reconcile schema drift between the live DB (10 migrations) and `schema.prisma` (all phases 0-11).

### Files Changed

- `apps/backend/prisma/migrations/20261219092355_phase11_role_vault/migration.sql` — Added UserRole enum creation; removed `Profile_membershipExpiresAt_idx`; added `IF NOT EXISTS` to 8 indexes on existing tables
- `apps/backend/prisma/migrations/20261219100000_add_token_version_to_user/migration.sql` — Added `IF NOT EXISTS` to `ALTER TABLE ADD COLUMN`
- `apps/backend/prisma/migrations/20261219120000_add_missing_profile_columns/migration.sql` — Added `Profile_membershipExpiresAt_idx` index with `IF NOT EXISTS`

### Test Results

**Fresh database (`chatting_app_m6_fresh`):** All 15 migrations applied successfully in timestamp order. Zero errors.

**Existing-schema database (`chatting_app_m6_existing`):** First 10 migrations applied, test data inserted (3 users, 3 profiles, 1 SecurityEvent, 1 AuditLog), then all 5 new migrations applied successfully. Data preserved: identical row counts before and after.

**Idempotency:** Migration 1's `CREATE TABLE`/`CREATE INDEX` for `GlobalRoleChange` correctly fails on re-apply (expected — Prisma tracks applied migrations in `_prisma_migrations` and never re-applies). All `IF NOT EXISTS` guards on indexes/columns/enums skip gracefully on re-apply.

**Integration tests:** 41/41 passing against `chatting_app_m4_test` scratch database (dropped after verification).

**Prisma validation:** `npx prisma validate` — schema valid.

**TypeScript:** `npx tsc --noEmit` — clean.

### Data Preservation

No tables, columns, enums, or rows are dropped by any migration. All are additive only. Existing data verified preserved on existing-schema test database.

### Remaining Risks / Manual Deployment Steps

1. **Live database remains at 10 migrations.** The 5 new migrations have NOT been applied to production. Apply with `prisma migrate deploy` after a verified backup and a separate change window.
2. **Migration 1's `CREATE TABLE` does not use `IF NOT EXISTS`.** This is standard for Prisma migrations (tracked in `_prisma_migrations` and never re-applied). Do not manually re-run migration SQL.
3. **`User.tokenVersion` migration-history gap was resolved.** Migration 2 now adds `tokenVersion` with `IF NOT EXISTS`, making the schema self-consistent.
4. **Android build blocked by Windows MAX_PATH** — environment issue, not code.

### Git Status

- Commit `8389637` exists (Phase 11 checkpoint) but contains the ORIGINAL unfixed migration files
- Migration fixes are committed in `0b56795` ("fix: make Phase 11 migrations deployment-safe") — 3 migration files + `docs/DATABASE_DESIGN.md`
- Live database untouched at 10 migrations

### Additional commits for EAS build verification (made during build fix)
- `0fbbb3d` — chore(mobile): track google-services.json for EAS builds
- `3c33971` — chore: allow tracking google-services.json for EAS builds
- `66b8e26` — fix(mobile): remove broken config plugin reference from app.json

These commits only add/modify `apps/mobile/google-services.json`, `.gitignore`, and `apps/mobile/app.json`.

---

## Mobile — Admin/Vault UI Integration

### Types added (`apps/mobile/src/services/api.ts`)
`AdminUserSummary`, `AdminListResult`, `AdminUserDetail`, `ChangeUserRolePayload`, `ChangeUserRoleResult`, `VaultAuditLogEntry`, `VaultSecurityEvent`, `VaultRoleChange`, `VaultRestriction`, `VaultSecurityCaseFile`, `CreateRestrictionPayload`, `RevokeRestrictionPayload`

### API methods added
`listAdminUsers`, `getAdminUser`, `changeAdminUserRole`, `listVaultAuditLogs`, `listVaultSecurityEvents`, `listVaultRoleChanges`, `listVaultRestrictions`, `createVaultRestriction`, `revokeVaultRestriction`, `getVaultSecurityFile`

### Screens created
- `apps/mobile/src/screens/admin/AdminEntryScreen.tsx`
- `apps/mobile/src/screens/admin/UserListScreen.tsx`
- `apps/mobile/src/screens/admin/UserDetailScreen.tsx`
- `apps/mobile/src/screens/admin/RoleChangeScreen.tsx`
- `apps/mobile/src/screens/vault/VaultScreen.tsx`
- `apps/mobile/src/screens/vault/AuditLogsScreen.tsx`
- `apps/mobile/src/screens/vault/SecurityEventsScreen.tsx`
- `apps/mobile/src/screens/vault/RoleChangesScreen.tsx`
- `apps/mobile/src/screens/vault/RestrictionsScreen.tsx`
- `apps/mobile/src/screens/vault/SecurityCaseFileScreen.tsx`

### Navigation (`apps/mobile/App.tsx`)
Admin/vault screens registered in `ProfileStackNavigator`, conditionally rendered:
- ADMIN or ARCHITECT: AdminEntry, UserList, UserDetail, AdminRoleChange
- ARCHITECT only: Vault, AuditLogs, SecurityEvents, RoleChanges, Restrictions, SecurityCaseFile

### Mobile typecheck (`npx tsc --noEmit`)
- **5 pre-existing errors** in `CommunityChatScreen.tsx` (lines 83, 83, 109, 142, 185) — `Property 'id' does not exist on type 'CommunityChatMessage'` — **NOT related to Phase 11 / M6**
- All Phase 11/admin/vault files pass with zero errors

### Mobile lint (`npx expo lint`)
- Pre-existing ESLint 9 config incompatibility (`ERR_PACKAGE_PATH_NOT_EXPORTED` for `./config`) — environment issue, not code

### Android build (`npx expo run:android --device emulator-5554`)
- **FAILED** — Windows MAX_PATH limitation: `ninja: error: Stat(...ComponentDescriptors.cpp.o): Filename longer than 260 characters` in `react-native-safe-area-context` C++ build
- Environment issue (project path too long on Windows), **not related to M6 code changes**
- Emulator `emulator-5554` (Pixel 8) is available and running

### EAS cloud build (`npx eas-cli@latest build --platform android --profile development`)
- **SUCCEEDED** — build ID `1372e57d-4d2a-4154-9e08-4684a1248e41`, status FINISHED
- **APK artifact:** https://expo.dev/artifacts/eas/Y-DW8HtpjEZ_Tt1QedJWxdjI0R1MZOxbvN98HRVRTJc.apk
- Build uses remote Android credentials + keystore, `developmentClient: true`, `android.buildType: "apk"`
- **Fix applied:** `apps/mobile/google-services.json` was untracked and therefore excluded from the EAS git archive. Root `.gitignore` line 32 excluded it. Resolved by force-adding the file and removing the `google-services.json` entry from `.gitignore` (commit `0fbbb3d`, `3c33971`). The file contains Firebase project config (project ID, API key, mobile SDK app ID) — **not** the service account private key.
- `apps/mobile/app.json` updated: `extra.eas.projectId` and `owner` moved to root level (siblings of `expo`), valid JSON
- `apps/mobile/eas.json` valid: `cli.appVersionSource: "local"`, development profile with `developmentClient: true`, `environment: "development"`, `android.buildType: "apk"`
- EAS env var `GOOGLE_SERVICES_JSON` (file type, sensitive) created on `@project321/mobile` as an alternative approach but not needed once the file is tracked
- `npx expo-doctor`: 19/20 passed; only remaining failures are non-blocking patch version mismatches (expo 58.1.2 vs ~58.1.4; expo-notifications 58.1.11 vs ~58.1.12)

---

## Temporary Files — Cleaned Up

- `apps/backend/create_scratch_db.mjs` — **removed**
- No `.mjs` files remain in `apps/backend/`
- Scratch database `chatting_app_m4_test` — **dropped**

---

## Git Status

### Commit `8389637` exists (Phase 11 checkpoint)
- 48 files changed, 10,869 insertions, 526 deletions
- Contains original (pre-fix) migration files

### Uncommitted migration fixes (3 files — awaiting approval)
- `apps/backend/prisma/migrations/20261219092355_phase11_role_vault/migration.sql`
- `apps/backend/prisma/migrations/20261219100000_add_token_version_to_user/migration.sql`
- `apps/backend/prisma/migrations/20261219120000_add_missing_profile_columns/migration.sql`

**No new commit created for migration fixes.** Awaiting explicit approval.

### Other uncommitted changes (from before commit)
- `M6_FINAL_VERIFICATION_REPORT.md` (untracked report artifact)

### Modified files in commit `8389637` (14)
- `apps/backend/prisma/schema.prisma`
- `apps/backend/src/app.module.ts`
- `apps/backend/src/auth/guards/__tests__/jwt-auth.guard.spec.ts`
- `apps/backend/src/auth/guards/jwt-auth.guard.ts`
- `apps/backend/src/moderation/moderation.module.ts`
- `apps/backend/test/app.e2e-spec.ts`
- `apps/mobile/App.tsx`
- `apps/mobile/src/screens/ProfileScreen.tsx`
- `apps/mobile/src/services/api.ts`
- `docs/API_DOCUMENTATION.md`
- `docs/DATABASE_DESIGN.md`
- `docs/ROADMAP.md`
- `docs/SECURITY.md`

### New files in commit `8389637` (48 total files including 12 new directories)

**Live database:** Untouched at 10 migrations. `_prisma_migrations` count = 10.

---

## Next Steps (Awaiting Approval)

M6 is complete with migration fixes committed (`0b56795`) and EAS cloud build verified (APK artifact available). Do **not** start Phase 12 or Bluetooth without explicit approval. Do **not** apply the 5 pending migrations to the live database.

---

# Addendum - 2026-12-21 (Premium UI Phases 9-11 + Bluetooth Native Module)

This addendum supersedes the earlier "Do not start Phase 12 or Bluetooth" note. The user later authorized a premium dark-theme UI/UX redesign (Phases 1-11) and a complete PRISMA Nearby Connections (Bluetooth) implementation.

## UI/UX Redesign - Complete (Phases 1-11)

- Design tokens: `apps/mobile/src/theme/{colors,typography,spacing,radii}.ts` (dark background `#0a0a0a`, primary violet `#8b5cf6`).
- UI primitives: `PremiumCard`, `PremiumButton`, `PremiumTextInput`, `PremiumAvatar`, `SectionHeader`, `StateBlock`, `PremiumIcon`, `PremiumTabBar`.
- Screens redesigned (styling only; all logic, sockets, pagination, and Bluetooth module calls preserved): Home, Discover, Chats, RandomChat, BluetoothDiscovery, BluetoothChat, Communities, CommunityDiscovery, CommunityDetail, Profile, BlockedUsers.
- `OptionGroup` restyled with premium dark chips.
- Bottom tab navigation now uses `PremiumTabBar` (`App.tsx`) with violet active state, safe-area insets, and per-tab icons; old text icons removed.
- Fixed `CommunityChatMessage` type: added optional optimistic `id` (`src/services/api.ts`) and updated `CommunityChatScreen` keyExtractor/optimistic detection.
- Removed unused `PremiumCard` import from `CommunityDetailScreen`.

### Verification
- `npx tsc --noEmit` - zero errors under `src/` (previously only pre-existing `CommunityChatScreen` errors; fixed).
- `npx expo config --json` passes; `expo-doctor` only non-blocking patch mismatches.

## Bluetooth (PRISMA Nearby Connections) - Implementation Complete

- Native Expo module: `apps/mobile/plugins/native/NearbyConnectionsModule.kt` (play-services-nearby 19.1.0, Expo Modules SDK 58) + `expo-module.config.json`.
- Config plugin: `apps/mobile/plugins/withNearbyConnections.js` - permissions via `withAndroidManifest` (hyphenated `uses-permission` key fixed), Gradle dep via `withAppBuildGradle`, native file copy via `withDangerousMod`.
- TS side: `BluetoothService`, `BluetoothDiscoveryScreen`, `BluetoothChatScreen`, navigation wired in `App.tsx`.
- `apps/mobile/app.json` includes the plugin; `googleServicesFile` restored (`bf8db20`).

## CI / APK Build

- GitHub Actions `.github/workflows/build-android.yml`: `npm install` -> `expo prebuild` -> restore native module -> `gradlew assembleDebug` -> upload `app-debug-apk` (7-day retention).
- `apps/mobile/scripts/prepare-android-native.js` re-applies native Kotlin files, Gradle dependency, and manifest permissions after prebuild (prebuild wipes `android/` after the config phase).
- EAS quota for `project321` exhausted until 2027-01-01; GitHub Actions is the fallback build path.

### Known Limitations
- Metro Android bundle 404 unresolved (dev-server only; production builds unaffected).
- Final Bluetooth-enabled APK not yet produced - requires CI run (push) or EAS quota reset. `apps/mobile/app-debug.apk` is the old Bluetooth-less build and must not be shipped.
- Local Gradle build blocked by Windows MAX_PATH (not a code issue).

## Final Bluetooth-Enabled APK (CI build, 2026-12-21)

- GitHub Actions run `50725718389` (workflow `Build Android APK`, branch `master`) completed **success** after the push that included the post-prebuild native restore script.
- Artifact `app-debug-apk` (id `17406898624`, 82,726,536-byte zip, retention 7 days) downloaded and extracted.
- Final APK saved at `dist\app-debug.apk` (211,651,626 bytes, debug build).
- Verification: `NearbyConnectionsModule` string found compiled in `classes5.dex`, confirming the PRISMA Nearby Connections native module is included in the APK.
- EAS quota for `project321` remains exhausted until 2027-01-01; this CI build is the final deliverable path.
- `apps/mobile/app-debug.apk` (old Bluetooth-less build) remains unused and must not be shipped.

---

# Addendum 2 — Android Runtime Crash Fix + PRISMA Rename (2026-12-21)

## Task 1: Runtime crash `[runtime not ready]: Error: Value is undefined, expected an Object` (EventEmitter)

### Root cause (confirmed)
The custom Kotlin module (`NearbyConnectionsModule`) was copied into `android/app/src/main/java/.../bluetooth/` by the config plugin and compiled, but it was **not autolinked/registered**: `npx expo-modules-autolinking resolve --platform android` did not list it. Consequently `NativeModulesProxy.NearbyConnections` was `undefined` at runtime, and `src/modules/bluetooth/service.ts` executed `const emitter = new EventEmitter(NearbyConnections)` at module scope. Because `App.tsx` imports the Bluetooth screens (registering them in stacks), importing the app graph evaluated that line and the native `EventEmitter` constructor threw `Value is undefined, expected an Object` (JSI error) on every cold launch.

### Fixes applied
- Converted the module into an **autolinkable local module** at `apps/mobile/modules/nearby-connections/` (`expo-module.config.json` + `android/build.gradle` using the SDK 58 `expo-module-gradle-plugin` plugin and the play-services-nearby dependency). Autolinking now registers it (verified: resolve lists `nearby-connections` / `NearbyConnectionsModule`).
- Removed the stale `android/` copies and the config-plugin file copying to prevent duplicate classes; `plugins/withNearbyConnections.js` now only injects manifest permissions. `scripts/prepare-android-native.js` no longer copies Kotlin (still safety-net Gradle dep + manifest permissions).
- Hardened `src/modules/bluetooth/service.ts`: uses `requireOptionalNativeModule("NearbyConnections")` + a no-op emitter fallback and per-call guards, so the app never constructs `EventEmitter(undefined)` and never crashes when the module is absent (while working fully when present).
- Preserved all Bluetooth functionality and the premium UI (no unrelated UI changes).

### Task 2: App name → PRISMA
- `app.json`: `name` → `PRISMA`, `slug` → `prisma` (safe: explicit EAS `projectId` retained; package `com.chattingapplication.mobile` preserved; `googleServicesFile` and Firebase plugins preserved; native module registration preserved). No PRISMA-specific icon asset exists, so the existing icon is retained.

### Verification
- `npx tsc --noEmit` — zero errors under `src/`.
- `npx expo config --json` — valid: name `PRISMA`, slug `prisma`, package `com.chattingapplication.mobile`, plugin + `googleServicesFile` intact.
- `npx expo-modules-autolinking resolve --platform android` — lists `nearby-connections` / `NearbyConnectionsModule` (registration confirmed).
- CI run `50735742540` (workflow `Build Android APK`, master) — **success**; artifact `app-debug-apk` id `17410862786`.
- Final APK `dist\app-debug.apk` (211,651,758 bytes, SHA256 `0F4CE28C…DA79590`): contains `NearbyConnectionsModule` in `classes2.dex` (169 refs), package `com.chattingapplication.mobile`, and `PRISMA` in `resources.arsc` (launcher label).
- **Runtime launch caveat:** a live on-device launch could not be performed in this environment — the emulator could not boot because the host has insufficient commit charge/RAM (~837 MB free physical, ~1.5 GB commit free vs the 2560 MB the emulator enforces) and C: disk (~0.1 GB free). The crash mechanism is therefore eliminated by construction (module registered + guarded) and the APK contains the registered module, but a device launch test was not observed here and is not claimed as device-verified.