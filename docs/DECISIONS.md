# Decisions

## Technology Stack Decisions

| Decision | Rationale |
|----------|-----------|
| React Native + Expo | Android-first, cross-platform ready, simplifies builds |
| Kotlin native module for Bluetooth | Nearby Connections API requires native Android code |
| NestJS + TypeScript | Type-safe backend, modular monolith avoids premature microservices |
| PostgreSQL + Prisma | Relational database for social graph, type-safe ORM |
| Redis + BullMQ | Caching and background job queues |
| Socket.IO | Real-time chat with rooms and reliability features |
| Tigris Object Storage | S3-compatible; replaced Cloudflare R2, which requires billing information |
| Brevo | Transactional email for OTP, free tier available |
| Self-hosted Guardian AI | No API costs, CPU inference sufficient initially |
| Google Play Billing | Official Android subscription billing |

## Firebase Decision

- **Backend:** Firebase Admin SDK with service account credentials (server-side only)
- **Mobile:** Firebase client config only (safe to expose)
- **Reason:** Secure separation of admin and client credentials

## Google Play Billing Decision

- Purchase tokens verified via Google Play Developer API
- Service account credentials stored server-side only
- Real-time Developer Notifications via Pub/Sub to be evaluated

## No End-to-End Encryption

- Server can read messages for moderation (transparent disclosure)
- TLS in transit, encryption at rest
- No hidden administrative access to private conversations

## Age Policy

- 18+ platform with self-declared age gate
- Full DOB minimized; only `is18Plus` and `birthYear` retained
- Self-declaration is NOT identity verification

## Bluetooth Group Chat

- Requires 3+ physical Android devices for full testing
- If 3 devices unavailable, limitation documented, not falsely marked as tested
