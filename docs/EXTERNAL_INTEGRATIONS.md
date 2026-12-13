# External Integrations

## Integration Checklist

| # | Integration | Free? | Account Required | Where to Get Credentials | Env Vars | Used For |
|---|------------|-------|-----------------|-------------------------|----------|----------|
| 1 | GitHub | Yes | GitHub account | GitHub Settings | GITHUB_TOKEN | Source control, CI/CD |
| 2 | Android Studio/SDK | Yes | None | Android Studio download | ANDROID_HOME, JAVA_HOME | Android builds |
| 3 | Expo | Yes (tiered) | Expo account | Expo dashboard | EXPO_TOKEN | Mobile builds, updates |
| 4 | PostgreSQL | Yes (Docker local) | None | Local Docker | DATABASE_URL | Database |
| 5 | Redis | Yes (Docker local) | None | Local Docker | REDIS_URL | Cache, queues |
| 6 | Firebase FCM | Yes (tiered) | Firebase project | Firebase Console > Project Settings | FIREBASE_* | Push notifications |
| 7 | Cloudflare R2 | Yes (10 GB free) | Cloudflare account | Cloudflare Dashboard > R2 | R2_* | Media storage |
| 8 | Brevo | Yes (300 emails/day) | Brevo account | Brevo Dashboard > SMTP & API | BREVO_API_KEY | OTP email |
| 9 | Sentry | Yes (tiered) | Sentry account | Sentry dashboard | SENTRY_DSN | Error monitoring |
| 10 | Google Play Console | $25 one-time | Google account | Play Console > Setup > API access | GOOGLE_PLAY_* | Subscriptions, publishing |
| 11 | Google OAuth | Yes | Google Cloud Console | Google Cloud Console > Credentials | GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | Optional sign-in |
| 12 | Razorpay | Yes to sign up | Razorpay account | Razorpay Dashboard | RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET | Permitted transactions only |
| 13 | Guardian AI | Yes (self-hosted) | None | Local models | None | Content moderation |
| 14 | Domain/DNS | Varies | Domain registrar | Domain provider | None | Production deployment |

## Configuration Instructions

### Firebase Admin SDK (Backend Only)

1. Go to Firebase Console > Project Settings > Service Accounts
2. Click "Generate new private key"
3. Save the JSON file outside the project (not in Git)
4. Add the values to `.env`:
   - `FIREBASE_PROJECT_ID`
   - `FIREBASE_CLIENT_EMAIL`
   - `FIREBASE_PRIVATE_KEY`
5. **Never** put these in the mobile app

### Firebase Client Config (Mobile App Only)

These are safe to expose in the mobile app:
- `FIREBASE_API_KEY`
- `FIREBASE_AUTH_DOMAIN`
- `FIREBASE_MESSAGING_SENDER_ID`
- `FIREBASE_APP_ID`
- `FIREBASE_VAPID_KEY`

### Brevo Email

1. Create Brevo account
2. Go to SMTP & API > API Keys
3. Create an API key
4. Add `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` to `.env`

### Cloudflare R2

1. Create Cloudflare account
2. Go to R2 > Manage R2 API Tokens
3. Create an API token with read/write access
4. Add R2 credentials to `.env`

### Google Play Billing

1. Create Google Play Console account ($25 one-time fee)
2. Set up API access in Play Console
3. Create a service account and download JSON key
4. Add service account path to `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`
5. **Never** expose service account in mobile app

## Testing Each Integration

- **Firebase:** Send a test push notification from backend
- **Brevo:** Send a test OTP email
- **R2:** Upload a test image and verify it's accessible
- **Google Play:** Test purchase verification in sandbox mode
- **Sentry:** Trigger a test error and verify it appears in dashboard

## Limitations

- Brevo free tier: 300 emails/day (verify current limits)
- R2 free tier: 10 GB storage, 10 GB egress
- Firebase FCM free tier: Unlimited messages, some analytics limits
- Sentry free tier: 5,000 errors/month
