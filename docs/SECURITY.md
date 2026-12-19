# Security

## Security Principles

1. **No secrets in the mobile app** - All sensitive credentials (Firebase service account, Tigris keys, Brevo API key, Google Play service account, JWT secrets) remain server-side only
2. **TLS in transit** - All API and Socket.IO traffic over HTTPS/WSS
3. **Encryption at rest** - PostgreSQL and Tigris encryption enabled by providers
4. **No end-to-end encryption claims** - Server can read messages for moderation; this is transparently disclosed to users
5. **No hidden administrative access** - Administrators only access evidence through the reporting and moderation process
6. **Role-based access control** - Architect, Admin, Guardian, Elite roles with community-scoped permissions

## Authentication

- **Email OTP:** 6-digit code, expires in 10 minutes, max 3 resends per hour, 60-second resend cooldown, max 5 verification attempts. OTPs are stored in Redis only as bcrypt hashes with a TTL, are single-use (deleted on successful verification), and are never logged in production
- **Google Sign-in:** Optional, server-side token verification
- **JWT Access Token:** 15-minute expiry, stateless; carries the user's `tokenVersion` as the `tv` claim
- **JWT Refresh Token:** 7-day expiry, stored server-side as a session row, rotation on use
- **Password hashing:** bcrypt with salt (if passwords are used)
- **Logout from current device:** The device's refresh token is revoked immediately (session deleted). Its access token remains valid for at most 15 minutes because access tokens are stateless
- **Logout from all devices (compromise response):** Increments the user's `tokenVersion` and deletes all sessions. `JwtAuthGuard` rejects any access token whose `tv` claim no longer matches, and refresh fails because no session exists — so **both** token types are invalidated immediately. Use this whenever tokens may have been exposed

## Rate Limiting

- OTP requests: Max 3 per hour per email
- API requests: 100 per 15-minute window per IP
- Auth endpoints: Stricter limits
- File uploads: Size and frequency limits

## Input Validation

- All API inputs validated with NestJS class-validator and class-sanitizer
- SQL injection protection via Prisma ORM (parameterized queries)
- File upload validation: MIME type checked against actual file content (not extension)
- Image/Video/Audio size limits enforced server-side

## Secrets Management

- Environment variables via `.env` (never committed)
- `.env.example` provided without real credentials
- `.gitignore` excludes `.env`, `*.pem`, `*.key`, `service-account-*.json`, `google-services.json`
- Firebase service account JSON stored outside the mobile app bundle
- Google Play service account JSON stored server-side only

## Role-Based Access Control

| Role | Can Create Community | Can Moderate Own Community | Can Moderate All | Can Ban Users | Can Access Vault |
|------|---------------------|---------------------------|------------------|---------------|------------------|
| USER | Yes | No | No | No | No |
| ELITE | Yes | No | No | No | No |
| ELITE_PRO | Yes | No | No | No | No |
| GUARDIAN | Yes | Yes (assigned only) | No | No | No |
| ADMIN | Yes | Yes | Yes | Yes | No |
| ARCHITECT | Yes | Yes | Yes | Yes | Yes |

Only `ARCHITECT` can access the Architect Vault. `ADMIN`, `GUARDIAN`, `ELITE`, `ELITE_PRO`, and `USER` receive `403` on every `/vault/*` route and cannot read or write Vault data.

## Architect Vault (Phase 11 M3)

- Access is `ARCHITECT`-only. Enforcement is tripled: `JwtAuthGuard` → `VaultArchitectGuard` (re-reads the current DB role and active/banned state, writing a denial audit on rejection) → `RolesGuard` (`@Roles(ARCHITECT)`); the service re-asserts the role before any query.
- Every Vault read writes an `AuditLog` (`VAULT_ACCESS`) and `SecurityEvent` (`VAULT_ACCESS`) with operation/filters/result/user agent. Denied attempts write `VAULT_ACCESS_DENIED` to both. Restriction create/revoke additionally writes `VAULT_RESTRICTION_CREATE`/`VAULT_RESTRICTION_REVOKE` in the same Prisma transaction as the data change.
- Audit/security history is append-only: there are no update/delete endpoints. `GlobalRoleChange` and `AuditLog` have no foreign keys so history survives user deletion.
- The security case file is curated: profile summary, counts, and recent audit/security/role-change/restriction records. It excludes email, tokens, sessions, device tokens, message content, and profile content.
- Restrictions require at least one of `ipAddress`/`deviceId`/`userId`, a non-blank reason, and an optional future `expiresAt`; missing users return `404`, malformed IDs `404`, and revoking an already-revoked restriction returns `409`. Such failures are audited where applicable.
- Security events are retained 2 years. Audit/role-change history is retained per policy (no deletion endpoint).
- **Offset pagination:** Vault list endpoints use offset-based cursors (`{ offset }`, base64url), default 20 / max 100, not keyset pagination. Deep pages can be slower and results can shift under writes; this is a known limitation, not a stability guarantee.
- **Migration-history gap:** `User.tokenVersion` is enforced by `JwtAuthGuard` but no named migration in `prisma/migrations` adds it. Verify the column exists (and align migrations) before depending on logout-all/role-change token revocation in any environment; do not reset migration history.
- **Production risks:** no audit hashing/Merkle tree or external WORM storage yet (tamper-evidence is operational/access-based, not cryptographic); no Vault-specific rate limiting beyond global limits; case-file aggregation is not cached. Restrict Vault access by network/SSO where possible.

## Data Privacy

- **Date of birth:** Not stored as full DOB; only derived `is18Plus` and `birthYear`
- **Email:** Not publicly displayed
- **Location:** Optional, city-level only, user-controlled visibility
- **Gender:** Optional, user-controlled visibility
- **Anonymous chats:** Temporary identities, no real user IDs exposed

## Audit Logging

- All moderation actions logged with actor, target, timestamp
- All admin actions logged
- All Vault access logged (`VAULT_ACCESS` reads, `VAULT_ACCESS_DENIED` rejections, and `VAULT_RESTRICTION_CREATE`/`_REVOKE` writes), with operation/filters/result/user agent
- IP/device restriction history maintained (`IPDeviceRestriction` + restriction audit events)
- Tamper-evident audit history in Architect Vault (append-only; no hashing/WORM yet — see production risks)

## Security Testing Checklist

- [x] Unauthorized access to protected endpoints
- [x] Role escalation attempts (USER → ADMIN) and non-ARCHITECT Vault access (all non-architect roles receive 403 with denial audits)
- [x] Session security (refresh token rotation, logout, logout-all tokenVersion revocation)
- [ ] API abuse and rate limit enforcement
- [ ] File upload validation (malicious files, wrong MIME types)
- [ ] OTP rate limiting
- [ ] SQL injection protection
- [ ] Vault audit tamper-evidence (hash chain / external WORM storage)
- [ ] Vault-specific rate limiting and deep-page/offset-pagination abuse controls
