# KUPPET E-Voting System - Testing Guide

## 1) Preconditions
- PostgreSQL is running and `.env` is configured.
- Migrations have been applied with `npm run migrate`.
- Seed data is loaded with `npm run seed`.
- Backend is running with `npm run dev`.

## 2) Open the App
- Home page: `http://localhost:3000/` (Get Started)
- Login page: `http://localhost:3000/login.html`
- Voter dashboard: `http://localhost:3000/voter.html`
- Admin operations page: `http://localhost:3000/admin.html`
- Optional via VS Code Live Server: `http://127.0.0.1:5500/public/`
- Important: use one origin per session (`localhost` or `127.0.0.1`) because browser localStorage tokens are origin-specific.

## 3) Core Functional Test (End-to-End)
1. Open `http://localhost:3000/health` and confirm: `{"ok":true,"status":"up"}`.
2. Go to `/login.html` and sign in with `admin@example.com` or `voter@example.com`.
3. Click `Request OTP` and note the returned 6-digit code (dev mode).
4. Enter code and verify; user should be redirected by role:
   - admin -> `/admin.html`
   - voter -> `/voter.html`
5. In voter dashboard `Elections`, click `Refresh` and select one election.
6. In `Cast Your Vote`, click `Load candidates`.
7. Click a candidate card (auto-fills candidate ID), then click `Cast Vote`.
8. Confirm success message with `ballot_id`.
9. Try casting again as the same voter and confirm rejection (`Vote already cast`).
10. In `Live Results`, confirm timer and vote totals update.

## 4) Admin Test
1. Sign in as `admin@example.com` (via `/login.html`) and open `/admin.html`.
2. Create election and set period/status.
3. Add candidate(s) to selected election.
4. Create additional voter(s) if needed, then issue token for target voter/election.
5. Update election period or status and add/remove candidates as needed.
6. Finalize election and confirm winner summary shows candidate name(s) and vote totals.
7. Archive finalized election and confirm it remains visible as archived.
8. Confirm live results panel shows every candidate (including zero votes) with graph bars.
9. Sign in as voter and verify voting works for that election.

## 5) API Smoke Tests (Optional)
- `GET /vote/elections`
- `GET /vote/elections/:id/candidates`
- `POST /auth/request-otp`
- `POST /auth/verify-otp`
- `POST /vote/cast`
- `GET /vote/results/:electionId`
- `GET /vote/blockchain/:electionId`

## 6) Blockchain Integrity Demo (For Lecturers)
1. Cast at least one vote in an election.
2. Call `GET /vote/blockchain/:electionId`.
3. Confirm response includes:
   - `"valid": true`
   - `"total_blocks"` greater than 0
   - `"tip_hash"` present
4. Explain that each block stores the previous hash and current hash, so tampering breaks validation.

## 7) Known Dev-Mode Behaviors
- OTP code is returned in response/UI (for testing only).
- `auth/dev/create-voter` route exists for setup convenience.
- This build is a demo/MVP, not production hardened.
