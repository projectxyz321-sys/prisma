# Testing

## Backend Testing

**Framework:** Jest + Supertest

### Test Types
- Unit tests - Individual functions and services
- API tests - HTTP endpoint testing
- Integration tests - Database + API together
- Authentication tests - OTP, JWT, Google Sign-in
- Permission tests - Role-based access control
- Database tests - Prisma queries and relationships

### Running Tests
```bash
npm run test:backend
```

## Mobile Testing

**Framework:** React Native Testing Library + Jest

### Test Types
- Component tests - UI components render correctly
- Navigation tests - Bottom navigation and screen transitions
- API integration tests - Mock API calls
- Android build tests - APK builds successfully

### Running Tests
```bash
npm run test:mobile
```

## Real-Time Communication Testing

**Tool:** Socket.IO test client

### Test Scenarios
- Message delivery between two clients
- Reconnection after network interruption
- Duplicate message detection
- Network interruption recovery
- Concurrent users (load testing)

## AI Testing

**Framework:** Python + pytest

### Test Scenarios
- Accuracy on labelled evaluation dataset
- Precision and recall per language (English, Hindi, Hinglish)
- False positive rate
- False negative rate
- Load testing (concurrent moderation requests)
- Worker outage recovery

## Security Testing

### Test Scenarios
- Unauthorized access to protected endpoints
- Role escalation (USER attempting ADMIN actions)
- API abuse and rate limit enforcement
- File upload validation (malicious files, incorrect MIME types)
- Session security (refresh token rotation, logout from devices)

## Bluetooth Testing

**Required:** Physical Android devices

### Test Scenarios
- Device discovery (2 phones)
- Connection establishment
- Text message delivery
- Connection termination
- Permissions granted correctly
- Offline reporting queue
- Background submission with WorkManager
- Group communication (3+ devices required)

**Note:** Emulator cannot replace real-device Nearby Connections testing.

## Test Completion Rule

No feature is marked complete until its relevant tests pass. Physical-device testing is required for Bluetooth features.
