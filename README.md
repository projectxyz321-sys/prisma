# Chatting Application

Android-first social networking platform combining traditional social networking, anonymous chatting, AI-based matching, real-time messaging, communities, FaceOff competitions, nearby Bluetooth communication, events, marketplace, and premium memberships.

## Technology Stack

| Layer | Technology |
|-------|-----------|
| Mobile | React Native + Expo + TypeScript |
| Bluetooth | Kotlin native module (Expo Module API) |
| Backend | NestJS + TypeScript + Node.js |
| Database | PostgreSQL + Prisma ORM |
| Cache/Queue | Redis + BullMQ |
| Real-time | Socket.IO |
| Push Notifications | Firebase Cloud Messaging (Admin SDK) |
| Media Storage | Tigris Object Storage |
| Email | Brevo (transactional OTP emails) |
| AI Moderation | Self-hosted open-source models (CPU) |
| Payments | Google Play Billing (Android subscriptions) |
| Monitoring | Sentry |
| CI/CD | GitHub Actions |
| Containers | Docker |

## Project Structure

```
apps/mobile/          # Expo React Native application
apps/backend/         # NestJS API server
services/guardian-ai/ # Python moderation worker
docs/                 # Documentation
```

## Getting Started

### Prerequisites
- Node.js 20+
- Java 17+
- Android Studio with Android SDK
- Docker Desktop

### Phase 0 - Foundation (current)

1. Start infrastructure:
   ```bash
   npm run db:up
   ```

2. Copy environment variables:
   ```bash
   copy .env.example .env
   # Edit .env with your own values
   ```

3. Set up Android SDK:
   - Launch Android Studio once to download the Android SDK
   - Set ANDROID_HOME and JAVA_HOME environment variables

4. Generate Prisma client:
   ```bash
   npm run db:prisma:generate
   ```

## Development Phases

See `docs/ROADMAP.md` for the complete phase-by-phase development plan.

## Testing

```bash
npm run test:backend
npm run test:mobile
```

## Documentation

- `docs/PROJECT_OVERVIEW.md` - Product vision and features
- `docs/ARCHITECTURE.md` - System architecture
- `docs/ROADMAP.md` - Development phases and timeline
- `docs/SECURITY.md` - Security practices
- `docs/PRIVACY.md` - Privacy policy and data handling
- `docs/API_DOCUMENTATION.md` - API reference
- `docs/DATABASE_DESIGN.md` - Database schema
- `docs/AI_EVALUATION.md` - Guardian AI evaluation
- `docs/BLUETOOTH_TEST_REPORT.md` - Bluetooth feasibility results
- `docs/EXTERNAL_INTEGRATIONS.md` - Third-party services
- `docs/DEPLOYMENT.md` - Deployment instructions
- `docs/TESTING.md` - Testing strategy
- `docs/USER_GUIDE.md` - End-user guide
- `docs/CHANGELOG.md` - Version history
- `docs/DECISIONS.md` - Architectural decisions

## License

Private - All rights reserved.
