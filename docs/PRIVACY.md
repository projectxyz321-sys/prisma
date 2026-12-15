# Privacy

## Data Collection Principles

- Collect only what is necessary for the service
- Do not collect Aadhaar, PAN, or biometric information
- Do not collect phone numbers (optional only)
- Do not secretly infer precise location through IP addresses
- Do not use invasive tracking

## User Data

### Publicly Visible (with user consent)
- Username
- Profile picture
- Bio
- Optional location (city-level)
- Optional gender
- Posts and comments
- Community memberships
- Membership badge
- Statistics

### Never Publicly Displayed
- Date of birth
- Email address
- Full location (only city-level if user opts in)
- Authentication credentials

### Stored Internally (Minimized)
- Derived 18+ status (not full DOB)
- Birth year (only if necessary)
- Hashed password (if email/password used)
- Google ID (if Google Sign-in used)
- Device information (for security)
- IP addresses (for security and rate limiting, not for location tracking)

## Anonymous Chat

- Temporary usernames generated automatically (e.g., SilentEagle, BlueGhost)
- No real user identity exposed to other users
- **Anonymous to other users does not mean invisible to the platform**
- Platform retains limited safety evidence when reports are open
- 30-minute session expiry
- Messages deleted after session ends

## Data Retention

- **Anonymous chat messages:** Deleted after 30-minute session
- **Report evidence:** Retained while report is open; deleted after resolution per policy
- **Deleted accounts:** Anonymized after 30 days, hard-deleted after 90 days
- **Security events:** Retained for 2 years
- **Media:** Deleted when associated content is deleted

## User Rights

- View profile data
- Edit profile data
- Control which profile information is public
- Delete account and associated data
- Export personal data
- Report suspected underage accounts
- Block other users

## Age Policy

- 18+ platform (self-declared age gate)
- Self-declaration is NOT identity verification
- Full DOB minimized; only `is18Plus` and `birthYear` retained
- Process available to report suspected underage accounts
- Age re-checked before sensitive features where appropriate

## Third-Party Services

| Service | Data Shared | Purpose |
|---------|------------|---------|
| Firebase (FCM) | Device token | Push notifications |
| Tigris Object Storage | Media files | Image/video storage |
| Brevo | Email address | OTP delivery |
| Google Play | Purchase token | Subscription verification |

## Contact

For privacy questions, contact the platform Architect.
