# Security

## Security Principles

1. **No secrets in the mobile app** - All sensitive credentials (Firebase service account, R2 keys, Brevo API key, Google Play service account, JWT secrets) remain server-side only
2. **TLS in transit** - All API and Socket.IO traffic over HTTPS/WSS
3. **Encryption at rest** - PostgreSQL and Cloudflare R2 encryption enabled by providers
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

## Data Privacy

- **Date of birth:** Not stored as full DOB; only derived `is18Plus` and `birthYear`
- **Email:** Not publicly displayed
- **Location:** Optional, city-level only, user-controlled visibility
- **Gender:** Optional, user-controlled visibility
- **Anonymous chats:** Temporary identities, no real user IDs exposed

## Audit Logging

- All moderation actions logged with actor, target, timestamp
- All admin actions logged
- All Vault access logged
- IP/device restriction history maintained
- Tamper-evident audit history in Architect Vault

## Security Testing Checklist

- [ ] Unauthorized access to protected endpoints
- [ ] Role escalation attempts (USER → ADMIN)
- [ ] API abuse and rate limit enforcement
- [ ] File upload validation (malicious files, wrong MIME types)
- [x] Session security (refresh token rotation, logout, logout-all tokenVersion revocation)
- [ ] OTP rate limiting
- [ ] SQL injection protection
