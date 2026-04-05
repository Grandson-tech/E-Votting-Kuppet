# KUPPET E-Voting System - Remaining Work

## High Priority (Before Final Academic Submission)
1. Replace dev OTP with real delivery provider (email/SMS).
2. Store OTP securely (hashed), with expiry and attempt limits.
3. Add request validation and stronger error handling for all endpoints.
4. Remove or guard dev-only route `/auth/dev/create-voter`.
5. Add test evidence (screenshots, logs, API proof) for report appendix.

## Security and Reliability
1. Add rate limiting for auth and voting endpoints.
2. Improve audit integrity (hash chaining fully implemented and verified).
3. Add role hardening and optional token revocation workflow.
4. Add basic automated tests for authentication and vote transaction paths.
5. Add blockchain anchoring (periodically store chain tip hash externally) for stronger anti-tamper evidence.

## Feature Improvements (Optional, Phase 2)
1. Real-time push results using WebSocket/SSE.
2. CSV bulk import for voters with validation report.
3. Export signed result report (PDF/CSV + checksum).
4. Multi-node/distributed blockchain deployment for institutional trust beyond a single server.

## Deployment Readiness
1. Set production `.env` with secure secrets.
2. Configure strict CORS for official frontend domain(s).
3. Deploy with HTTPS and backup/restore plan.
4. Add monitoring/logging and crash recovery process.

## Definition of Done for Project Milestone
- End-to-end flow passes from login to vote to live results.
- One-vote protection confirmed in testing.
- Admin can create and configure election lifecycle.
- Documentation and objective-mapping submitted with demo evidence.
