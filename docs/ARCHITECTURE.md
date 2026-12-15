# Architecture

## System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Mobile App (Expo/React Native)          │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │   Home      │  │  Discover   │  │     Chats (Socket.IO)   │ │
│  │   Feed      │  │  Random     │  │  Social + Anonymous     │ │
│  │             │  │  Find People│  │  Community Group Chat   │ │
│  └─────────────┘  │  AI Matching│  └─────────────────────────┘ │
│  ┌─────────────┐  └─────────────┘  └─────────────────────────┘ │
│  │ Communities │  ┌─────────────────────────────────────────┐ │
│  │   Posts     │  │         Profile                         │ │
│  │   Chat      │  │  Settings, Privacy, Membership          │ │
│  └─────────────┘  └─────────────────────────────────────────┘ │
│  ┌───────────────────────────────────────────────────────────┐ │
│  │   Bluetooth Module (Kotlin - Nearby Connections API)     │ │
│  └───────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
                              │ HTTPS/WSS
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Backend API (NestJS)                       │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │   Auth      │  │   Users     │  │       Posts             │ │
│  │   (OTP)     │  │  Profiles   │  │  Likes, Comments        │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │    Chats    │  │ Communities │  │   Moderation            │ │
│  │ (Socket.IO) │  │   Group     │  │  Reports, Appeals       │ │
│  └─────────────┘  │    Chat     │  │  Guardian AI Queue      │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │ Matching    │  │  FaceOff    │  │   Marketplace           │ │
│  │  (Scoring)  │  │  Competitions│  │  Listings, Moderation   │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │  Events     │  │Subscriptions│  │   Admin & Vault         │ │
│  │  & Sponsor  │  │  (Play Billing)│ │  Role Mgmt, Audit     │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
                              │
          ┌───────────────────┼───────────────────┐
          ▼                   ▼                   ▼
    ┌───────────┐       ┌───────────┐       ┌───────────┐
    │ PostgreSQL│       │    Redis  │       │   Tigris  │
    │  (Prisma) │       │ (BullMQ)  │       │  Storage  │
    └───────────┘       └───────────┘       └───────────┘
                              │
                              ▼
                    ┌─────────────────┐
                    │ Guardian AI     │
                    │ (Python Worker) │
                    │  (Self-hosted)  │
                    └─────────────────┘
                              │
                              ▼
                    ┌─────────────────┐
                    │ Firebase FCM    │
                    │  (Push Notif)   │
                    └─────────────────┘
```

## Data Flow

1. Client sends HTTPS request to NestJS backend
2. Backend validates authentication (JWT access token)
3. Backend reads/writes PostgreSQL via Prisma ORM
4. Backend publishes events to Redis (BullMQ queues)
5. Socket.IO handles real-time chat via WebSocket connections
6. Media uploads go directly to Tigris Object Storage via presigned URLs
7. Guardian AI worker processes moderation queue from Redis
8. Firebase Admin SDK sends push notifications

## Security Boundaries

- **All secrets server-side:** Firebase service account, Tigris keys, Brevo API key, Google Play service account, JWT secrets
- **Mobile app only has:** Firebase client config (safe to expose), public API keys
- **No end-to-end encryption:** Server can read messages for moderation (transparent disclosure)
- **TLS in transit:** All API and Socket.IO traffic over HTTPS/WSS
- **Encryption at rest:** PostgreSQL and Tigris encryption enabled by providers

## Module Boundaries

Each NestJS module owns its domain logic:
- `auth` - OTP, Google Sign-in, JWT, sessions
- `users` - User accounts, roles, device management
- `profiles` - Profile data, privacy settings
- `posts` - Feed posts, likes, comments
- `chats` - Social and anonymous messaging
- `communities` - Community CRUD, membership, moderation
- `matching` - Explainable scoring algorithm
- `moderation` - Reports, blocking, appeals, anti-spam
- `faceoff` - Weekly competitions, voting
- `marketplace` - Listings, moderation
- `events` - Event proposals, approvals
- `subscriptions` - ELITE/ELITE PRO, Google Play Billing
- `admin` - Platform-wide administration
- `vault` - Security events, audit logs

## Communication Protocols

- **REST API:** Standard CRUD operations (HTTPS)
- **Socket.IO:** Real-time chat, typing indicators, delivery status
- **Firebase FCM:** Push notifications to Android devices
- **Presigned URLs:** Direct client-to-Tigris media uploads
- **Redis BullMQ:** Background job processing (media validation, moderation, emails)
